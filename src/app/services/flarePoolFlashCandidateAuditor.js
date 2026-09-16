import { getAddress } from "ethers";

import {
  estimateTransientPoolFlashExecution,
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../../adapters/evm/simulateTransientPoolFlashExecutor.js";
import { evaluatePoolFlashCandidate } from "./evaluatePoolFlashCandidate.js";
import {
  FLARE_CHAIN_ID,
  FLARE_TOKENS,
  flareExecutorConfiguration,
} from "../../config/markets/flareReviewMarkets.js";
import {
  FlareFtsoV2PriceReader,
  flareNativeWeiToFxrpBaseUnits,
} from "../../adapters/flare/flareFtsoV2PriceReader.js";

function quantity(value) {
  return `0x${BigInt(value).toString(16)}`;
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

function sameAddress(left, right) {
  return getAddress(left) === getAddress(right);
}

function requireSelection(spec, selected) {
  if (!selected?.plan?.locallyProfitable) {
    throw new TypeError("a locally profitable selected plan is required");
  }
  if (selected.funding?.id !== spec.funding?.candidates?.[0]?.id) {
    throw new Error(`market ${spec.id} selected an unsupported flash lender`);
  }
  if (!Array.isArray(selected.route?.poolIds) || selected.route.poolIds.length === 0) {
    throw new Error(`market ${spec.id} selected an invalid exit route`);
  }
}

export function flarePrimarySharePpm(spec, selected) {
  requireSelection(spec, selected);
  if (selected.route.kind === "parallel-split") {
    const value = selected.plan.primarySharePpm;
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) {
      throw new Error(`market ${spec.id} selected an invalid split share`);
    }
    return value;
  }
  const primaryPoolId = spec.exitPools?.[0]?.id;
  const selectedPoolId = selected.route.poolIds[0];
  if (selectedPoolId === primaryPoolId) return 1_000_000;
  if (selectedPoolId === spec.exitPools?.[1]?.id) return 0;
  throw new Error(`market ${spec.id} selected an unbound exit pool`);
}

/** Values native FLR gas in the deposit token without another RPC read when
 * WFLR is already one side of the reviewed route. */
export async function priceFlareNativeCost({
  spec,
  selected,
  marketView,
  nativeCostWei,
  fxrpEquivalent = null,
}) {
  if (typeof nativeCostWei !== "bigint" || nativeCostWei <= 0n) {
    throw new TypeError("nativeCostWei must be a positive bigint");
  }
  const depositIndex = spec.vaultSpec.expectedDepositTokenIndex ?? 1;
  const tokenAddresses = [
    spec.vaultSpec.token0Address,
    spec.vaultSpec.token1Address,
  ];
  const depositToken = tokenAddresses[depositIndex];
  const pairedToken = tokenAddresses[1 - depositIndex];
  let quoteInputToken = pairedToken;
  if (sameAddress(depositToken, FLARE_TOKENS.WFLR.address)) {
    return nativeCostWei;
  }
  if (!sameAddress(pairedToken, FLARE_TOKENS.WFLR.address)) {
    if (sameAddress(depositToken, FLARE_TOKENS.FXRP.address)) {
      if (typeof fxrpEquivalent !== "bigint" || fxrpEquivalent <= 0n) {
        throw new Error(`market ${spec.id} requires a valid FTSO FXRP gas value`);
      }
      return fxrpEquivalent;
    }
    if (!sameAddress(pairedToken, FLARE_TOKENS.FXRP.address)) {
      throw new Error(`market ${spec.id} has no supported native gas pricing path`);
    }
    if (typeof fxrpEquivalent !== "bigint" || fxrpEquivalent <= 0n) {
      throw new Error(`market ${spec.id} requires a valid FTSO FXRP gas value`);
    }
    nativeCostWei = fxrpEquivalent;
    quoteInputToken = FLARE_TOKENS.FXRP.address;
  }
  if (!marketView || typeof marketView.quoteExactInput !== "function") {
    throw new TypeError("marketView must quote exact-input routes");
  }
  const outputs = await Promise.all(
    selected.route.poolIds.map(async (poolId) => {
      const quote = await marketView.quoteExactInput(
        poolId,
        quoteInputToken,
        nativeCostWei,
      );
      if (typeof quote?.amountOut !== "bigint" || quote.amountOut <= 0n) {
        throw new Error(`market ${spec.id} returned an invalid native gas quote`);
      }
      return quote.amountOut;
    }),
  );
  return outputs.reduce((maximum, value) =>
    value > maximum ? value : maximum,
  );
}

/** Read-only Flare shadow audit. Results are cached only for unchanged local
 * state and periodically refreshed; they never authorize transaction submit. */
export class FlarePoolFlashCandidateAuditor {
  #rpcClient;
  #executorArtifact;
  #gasLimitMultiplierBps;
  #refreshBlocks;
  #ftsoPriceReader;
  #preparations = new Map();
  #audits = new Map();

  constructor({
    rpcClient,
    executorArtifact,
    gasLimitMultiplierBps = 12_000n,
    refreshBlocks = 60,
  }) {
    if (!rpcClient || typeof rpcClient.request !== "function") {
      throw new TypeError("rpcClient must implement request");
    }
    if (!executorArtifact?.abi || !executorArtifact?.bytecode) {
      throw new TypeError("executorArtifact is required");
    }
    if (typeof gasLimitMultiplierBps !== "bigint" || gasLimitMultiplierBps < 10_000n) {
      throw new TypeError("gasLimitMultiplierBps must be at least 10000");
    }
    if (!Number.isInteger(refreshBlocks) || refreshBlocks <= 0) {
      throw new TypeError("refreshBlocks must be a positive integer");
    }
    this.#rpcClient = rpcClient;
    this.#executorArtifact = executorArtifact;
    this.#gasLimitMultiplierBps = gasLimitMultiplierBps;
    this.#refreshBlocks = refreshBlocks;
    this.#ftsoPriceReader = new FlareFtsoV2PriceReader({ rpcClient });
  }

  async audit({ spec, block, marketView, selected }) {
    if (spec?.chainId !== FLARE_CHAIN_ID) {
      throw new Error("Flare exact auditor only accepts Flare markets");
    }
    requireSelection(spec, selected);
    if (!Number.isSafeInteger(block?.number) || typeof block?.hash !== "string") {
      throw new TypeError("canonical block identity is required");
    }
    const primarySharePpm = flarePrimarySharePpm(spec, selected);
    const candidateKey = json({
      fundingId: selected.funding.id,
      routeId: selected.route.id,
      amount: selected.plan.candidate.amount,
      primarySharePpm,
      localProfit: selected.plan.localNetProfitBaseUnits,
      fingerprint: selected.plan.marketFingerprint,
    });
    const previous = this.#audits.get(spec.id);
    if (
      previous?.candidateKey === candidateKey &&
      block.number - previous.blockNumber < this.#refreshBlocks
    ) {
      return Object.freeze({ ...previous.result, reused: true });
    }

    const blockParameter = quantity(block.number);
    const [header, gasPriceHex, prepared] = await Promise.all([
      this.#rpcClient.request("eth_getBlockByNumber", [blockParameter, false]),
      this.#rpcClient.request("eth_gasPrice", []),
      this.#preparation(spec, blockParameter),
    ]);
    if (String(header?.hash).toLowerCase() !== block.hash.toLowerCase()) {
      throw new Error(`exact RPC disagrees with canonical block ${block.number}`);
    }
    const gasPriceWei = BigInt(gasPriceHex);
    const common = {
      rpcClient: this.#rpcClient,
      prepared,
      amount: selected.plan.candidate.amount,
      primarySharePpm,
      deadline: BigInt(block.timestamp) + 300n,
      blockParameter,
    };
    const result = await evaluatePoolFlashCandidate({
      localProfit: selected.plan.localNetProfitBaseUnits,
      gasPriceWei,
      gasLimitMultiplierBps: this.#gasLimitMultiplierBps,
      estimateExecution: ({ minimumProfit }) =>
        estimateTransientPoolFlashExecution({ ...common, minimumProfit }),
      simulateExecution: ({ minimumProfit, gasLimit }) =>
        simulateTransientPoolFlashExecution({
          ...common,
          minimumProfit,
          gasLimit,
        }),
      priceNativeCost: async ({ nativeCostWei }) => {
        const depositIndex = spec.vaultSpec.expectedDepositTokenIndex ?? 1;
        const tokens = [
          spec.vaultSpec.token0Address,
          spec.vaultSpec.token1Address,
        ];
        const needsFtso =
          !sameAddress(tokens[depositIndex], FLARE_TOKENS.WFLR.address) &&
          !sameAddress(tokens[1 - depositIndex], FLARE_TOKENS.WFLR.address);
        let fxrpEquivalent = null;
        if (needsFtso) {
          const prices = await this.#ftsoPriceReader.read({
            blockParameter,
            blockTimestamp: block.timestamp,
          });
          fxrpEquivalent = flareNativeWeiToFxrpBaseUnits({
            nativeCostWei,
            flrUsdWei: prices.flrUsdWei,
            xrpUsdWei: prices.xrpUsdWei,
          });
        }
        return priceFlareNativeCost({
          spec,
          selected,
          marketView,
          nativeCostWei,
          fxrpEquivalent,
        });
      },
    });
    const audit = Object.freeze({
      ...result,
      reused: false,
      gasPriceWei,
      exactBlockNumber: block.number,
      exactBlockHash: block.hash,
      runtimeHash: prepared.runtimeHash,
    });
    this.#audits.set(
      spec.id,
      Object.freeze({ candidateKey, blockNumber: block.number, result: audit }),
    );
    return audit;
  }

  async #preparation(spec, blockParameter) {
    const existing = this.#preparations.get(spec.id);
    if (existing) return existing;
    const task = prepareTransientPoolFlashExecutor({
      rpcClient: this.#rpcClient,
      executorArtifact: this.#executorArtifact,
      configuration: flareExecutorConfiguration(spec),
      blockParameter,
    });
    this.#preparations.set(spec.id, task);
    try {
      return await task;
    } catch (error) {
      this.#preparations.delete(spec.id);
      throw error;
    }
  }
}
