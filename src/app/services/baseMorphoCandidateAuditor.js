import { simulateTransientMorphoExecutor } from "../../adapters/base/simulateTransientMorphoExecutor.js";
import { evaluatePoolFlashCandidate } from "./evaluatePoolFlashCandidate.js";

const BASE_CHAIN_ID = 8453;
const MARKET_ID = "base-usdc-weth";
const ROUTE_ID = "pancake-1bp";
const VAULT_ADDRESS = "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6";
const PANCAKE_POOL_ADDRESS = "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38";
const Q192 = 1n << 192n;

function divideRoundingUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

function sameHex(left, right) {
  return typeof left === "string" &&
    typeof right === "string" &&
    left.toLowerCase() === right.toLowerCase();
}

function requireSupportedMarket(spec) {
  const pancake = spec?.exitPools?.find(({ id }) => id === ROUTE_ID);
  if (
    spec?.chainId !== BASE_CHAIN_ID ||
    spec?.id !== MARKET_ID ||
    !sameHex(spec?.vaultSpec?.vaultAddress, VAULT_ADDRESS) ||
    !sameHex(pancake?.poolAddress, PANCAKE_POOL_ADDRESS) ||
    spec?.funding?.protocol !== "morpho" ||
    spec?.funding?.expectedPremiumBps !== 0
  ) {
    throw new Error(
      "Base Morpho exact auditor only accepts the reviewed USDC/Pancake market",
    );
  }
}

function requireCanonicalBlock(block) {
  if (
    !Number.isSafeInteger(block?.number) ||
    typeof block?.hash !== "string" ||
    !Number.isSafeInteger(block?.timestamp)
  ) {
    throw new TypeError("canonical block identity is required");
  }
}

function executablePlan(spec, routePlans) {
  requireSupportedMarket(spec);
  if (!Array.isArray(routePlans)) {
    throw new TypeError("routePlans must be an array");
  }
  const selected = routePlans.find(
    ({ route, funding }) =>
      route?.id === ROUTE_ID &&
      funding?.protocol === "morpho" &&
      funding?.feeBps === 0,
  );
  if (!selected) {
    throw new Error(`market ${spec.id} has no executable ${ROUTE_ID} Morpho route`);
  }
  return selected;
}

const FINGERPRINT_FIELDS = Object.freeze([
  ["vaultTotal0", "vaultTotalWETH"],
  ["vaultTotal1", "vaultTotalUSDC"],
  ["vaultDeposit1Max", "vaultDepositLimitUSDC"],
  ["vaultTotalSupply", "vaultTotalSupply"],
  ["vaultBaseLiquidity", "vaultBaseLiquidity"],
  ["vaultBase0", "vaultBaseWETH"],
  ["vaultBase1", "vaultBaseUSDC"],
  ["vaultLimitLiquidity", "vaultLimitLiquidity"],
  ["vaultLimit0", "vaultLimitWETH"],
  ["vaultLimit1", "vaultLimitUSDC"],
  ["sourceSqrtPriceX96", "sourceSqrtPriceX96"],
  ["sourceTick", "sourceTick"],
  ["vaultFree0", "vaultFreeWETH"],
  ["vaultFree1", "vaultFreeUSDC"],
  ["exitSqrtPriceX96", "pancakeSqrtPriceX96"],
  ["exitTick", "pancakeTick"],
  ["exitLiquidity", "pancakeLiquidity"],
]);

export function baseMorphoMarketFingerprintMatches(local, exact) {
  return (
    local?.exitRouteId === ROUTE_ID &&
    local?.exitPoolId === ROUTE_ID &&
    local?.exitFeePips === 100 &&
    FINGERPRINT_FIELDS.every(
      ([localField, exactField]) => local?.[localField] === exact?.[exactField],
    )
  );
}

export function baseNativeCostInUsdc({
  executionNativeCostWei,
  estimate,
  priceMultiplierBps = 10_100n,
}) {
  if (typeof executionNativeCostWei !== "bigint" || executionNativeCostWei <= 0n) {
    throw new TypeError("executionNativeCostWei must be a positive bigint");
  }
  if (typeof priceMultiplierBps !== "bigint" || priceMultiplierBps < 10_000n) {
    throw new TypeError("priceMultiplierBps must be at least 10000");
  }
  const bounds = estimate?.feeUpperBounds;
  const sqrtPriceX96 = estimate?.marketFingerprint?.pancakeSqrtPriceX96;
  if (
    typeof bounds?.l1DataFeeUpperBoundWei !== "bigint" ||
    typeof bounds?.operatorFeeWei !== "bigint" ||
    typeof sqrtPriceX96 !== "bigint" ||
    sqrtPriceX96 <= 0n
  ) {
    throw new Error("Base exact estimate is missing fee or WETH/USDC price bounds");
  }
  const totalNativeCostWei =
    executionNativeCostWei +
    bounds.l1DataFeeUpperBoundWei +
    bounds.operatorFeeWei;
  return divideRoundingUp(
    totalNativeCostWei * sqrtPriceX96 * sqrtPriceX96 * priceMultiplierBps,
    Q192 * 10_000n,
  );
}

function validateSimulation({ result, block, localFingerprint }) {
  if (
    result?.simulationContext?.number !== block.number + 1 ||
    !sameHex(result?.simulationContext?.parentHash, block.hash)
  ) {
    throw new Error(`exact simulation does not extend canonical block ${block.number}`);
  }
  if (!baseMorphoMarketFingerprintMatches(localFingerprint, result.marketFingerprint)) {
    throw new Error(`exact simulation disagrees with local market ${MARKET_ID}`);
  }
  return result;
}

/** Read-only exact audit for the reviewed Base Morpho/Pancake executor. */
export class BaseMorphoCandidateAuditor {
  #rpcClient;
  #executorArtifact;
  #gasLimitMultiplierBps;
  #priceMultiplierBps;
  #refreshBlocks;
  #minimumBlockAgeMs;
  #readinessRetryMs;
  #wallClockMs;
  #wait;
  #simulate;
  #evaluate;
  #audit = null;

  constructor({
    rpcClient,
    executorArtifact,
    gasLimitMultiplierBps = 12_000n,
    priceMultiplierBps = 10_100n,
    refreshBlocks = 60,
    minimumBlockAgeMs = 5_000,
    readinessRetryMs = 1_000,
    wallClockMs = () => Date.now(),
    wait = (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
    simulate = simulateTransientMorphoExecutor,
    evaluate = evaluatePoolFlashCandidate,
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
    if (typeof priceMultiplierBps !== "bigint" || priceMultiplierBps < 10_000n) {
      throw new TypeError("priceMultiplierBps must be at least 10000");
    }
    if (!Number.isInteger(refreshBlocks) || refreshBlocks <= 0) {
      throw new TypeError("refreshBlocks must be a positive integer");
    }
    if (!Number.isInteger(minimumBlockAgeMs) || minimumBlockAgeMs < 0) {
      throw new TypeError("minimumBlockAgeMs must be a non-negative integer");
    }
    if (!Number.isInteger(readinessRetryMs) || readinessRetryMs < 0) {
      throw new TypeError("readinessRetryMs must be a non-negative integer");
    }
    if (typeof wallClockMs !== "function" || typeof wait !== "function") {
      throw new TypeError("wallClockMs and wait must be functions");
    }
    this.#rpcClient = rpcClient;
    this.#executorArtifact = executorArtifact;
    this.#gasLimitMultiplierBps = gasLimitMultiplierBps;
    this.#priceMultiplierBps = priceMultiplierBps;
    this.#refreshBlocks = refreshBlocks;
    this.#minimumBlockAgeMs = minimumBlockAgeMs;
    this.#readinessRetryMs = readinessRetryMs;
    this.#wallClockMs = wallClockMs;
    this.#wait = wait;
    this.#simulate = simulate;
    this.#evaluate = evaluate;
  }

  async audit({ spec, block, routePlans }) {
    requireCanonicalBlock(block);
    const selected = executablePlan(spec, routePlans);
    if (selected.plan?.locallyProfitable !== true) {
      return Object.freeze({
        auditable: false,
        executable: false,
        gasProfitable: false,
        reason: "configured-route-not-locally-profitable",
        reused: false,
      });
    }
    const localFingerprint = selected.plan.marketFingerprint;
    const candidateKey = json({
      amount: selected.plan.candidate.amount,
      localProfit: selected.plan.localNetProfitBaseUnits,
      fingerprint: localFingerprint,
    });
    if (
      this.#audit?.candidateKey === candidateKey &&
      block.number - this.#audit.blockNumber < this.#refreshBlocks
    ) {
      return Object.freeze({ ...this.#audit.result, reused: true });
    }

    const blockParameter = `0x${BigInt(block.number).toString(16)}`;
    const readinessWaitMs = Math.max(
      0,
      block.timestamp * 1_000 + this.#minimumBlockAgeMs - this.#wallClockMs(),
    );
    if (readinessWaitMs > 0) await this.#wait(readinessWaitMs);
    const gasPriceWei = BigInt(
      await this.#rpcClient.request("eth_gasPrice", []),
    );
    const common = {
      rpcClient: this.#rpcClient,
      executorArtifact: this.#executorArtifact,
      amountInUSDC: selected.plan.candidate.amount,
      deadline: BigInt(block.timestamp) + 300n,
      blockParameter,
    };
    const runSimulation = async ({ minimumProfit, gasLimit }) => {
      const simulate = () =>
        this.#simulate({
          ...common,
          minimumSurplusUSDC: minimumProfit,
          ...(gasLimit === undefined ? {} : { gasLimit }),
        });
      let simulated;
      try {
        simulated = await simulate();
      } catch (error) {
        if (
          this.#readinessRetryMs === 0 ||
          error?.message !== "transient executor deployment failed in simulation"
        ) {
          throw error;
        }
        await this.#wait(this.#readinessRetryMs);
        simulated = await simulate();
      }
      const result = validateSimulation({
        result: simulated,
        block,
        localFingerprint,
      });
      return Object.freeze({
        ...result,
        ...(result.executable ? { profit: result.surplusUSDC } : {}),
      });
    };
    const result = await this.#evaluate({
      localProfit: selected.plan.localNetProfitBaseUnits,
      gasPriceWei,
      gasLimitMultiplierBps: this.#gasLimitMultiplierBps,
      estimateExecution: runSimulation,
      simulateExecution: runSimulation,
      priceNativeCost: ({ nativeCostWei, estimate }) =>
        baseNativeCostInUsdc({
          executionNativeCostWei: nativeCostWei,
          estimate,
          priceMultiplierBps: this.#priceMultiplierBps,
        }),
    });
    const additionalNativeCostWei = result.estimate?.feeUpperBounds
      ? result.estimate.feeUpperBounds.l1DataFeeUpperBoundWei +
        result.estimate.feeUpperBounds.operatorFeeWei
      : null;
    const audit = Object.freeze({
      ...result,
      reused: false,
      gasPriceWei,
      exactBlockNumber: block.number,
      exactBlockHash: block.hash,
      configuredRouteId: ROUTE_ID,
      additionalNativeCostWei,
      maximumTotalNativeCost:
        result.maximumNativeGasCost === undefined || additionalNativeCostWei === null
          ? null
          : result.maximumNativeGasCost + additionalNativeCostWei,
    });
    this.#audit = Object.freeze({
      candidateKey,
      blockNumber: block.number,
      result: audit,
    });
    return audit;
  }
}
