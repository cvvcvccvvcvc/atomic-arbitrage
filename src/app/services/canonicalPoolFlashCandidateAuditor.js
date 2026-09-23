import {
  estimateTransientPoolFlashExecution,
  poolFlashExecutionCall,
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../../adapters/evm/simulateTransientPoolFlashExecutor.js";
import { evaluateGasInclusiveExactCandidate } from "./evaluateGasInclusiveExactCandidate.js";

function quantity(value) {
  return `0x${BigInt(value).toString(16)}`;
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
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

export function poolFlashPrimarySharePpm(spec, selected) {
  if (selected?.plan?.locallyProfitable !== true) {
    throw new TypeError("a locally profitable selected plan is required");
  }
  if (selected.route?.kind === "parallel-split") {
    const value = selected.plan.primarySharePpm;
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) {
      throw new Error(`market ${spec.id} selected an invalid split share`);
    }
    return value;
  }
  if (!Array.isArray(selected.route?.poolIds) || selected.route.poolIds.length === 0) {
    throw new Error(`market ${spec.id} selected an invalid exit route`);
  }
  if (
    selected.route.id === spec.routes?.[0]?.id ||
    (spec.routes === undefined &&
      selected.route.poolIds.length === 1 &&
      selected.route.poolIds[0] === spec.exitPools?.[0]?.id)
  ) return 1_000_000;
  if (
    selected.route.id === spec.routes?.[1]?.id ||
    (spec.routes === undefined &&
      selected.route.poolIds.length === 1 &&
      selected.route.poolIds[0] === spec.exitPools?.[1]?.id)
  ) return 0;
  throw new Error(`market ${spec.id} selected an unbound exit route`);
}

function supportedSelection(spec, candidates, isCandidateSupported) {
  return candidates.find(
    (candidate) =>
      candidate?.plan?.locallyProfitable === true &&
      isCandidateSupported({ spec, selected: candidate }),
  );
}

function executionAmount(selected) {
  const amount = selected?.plan?.strategyKind === "entry-swap"
    ? selected?.plan?.principal?.amount
    : selected?.plan?.candidate?.amount;
  if (typeof amount !== "bigint" || amount <= 0n) {
    throw new TypeError("selected plan must contain a positive execution amount");
  }
  return amount;
}

/** Gas-inclusive exact auditor for one immutable pool-flash executor per market. */
export class CanonicalPoolFlashCandidateAuditor {
  #rpcClient;
  #executorArtifact;
  #configurationForSpec;
  #isCandidateSupported;
  #priceNativeCost;
  #gasLimitMultiplierBps;
  #estimateReviewedExecution;
  #refreshBlocks;
  #prepare;
  #estimate;
  #simulate;
  #evaluate;
  #preparations = new Map();
  #audits = new Map();

  constructor({
    rpcClient,
    executorArtifact,
    configurationForSpec,
    isCandidateSupported,
    priceNativeCost,
    gasLimitMultiplierBps = 12_000n,
    estimateReviewedExecution = false,
    refreshBlocks = 60,
    prepare = prepareTransientPoolFlashExecutor,
    estimate = estimateTransientPoolFlashExecution,
    simulate = simulateTransientPoolFlashExecution,
    evaluate = evaluateGasInclusiveExactCandidate,
  }) {
    if (!rpcClient || typeof rpcClient.request !== "function") {
      throw new TypeError("rpcClient must implement request");
    }
    if (!executorArtifact?.abi || !executorArtifact?.bytecode) {
      throw new TypeError("executorArtifact is required");
    }
    for (const [name, value] of Object.entries({
      configurationForSpec,
      isCandidateSupported,
      priceNativeCost,
    })) {
      if (typeof value !== "function") {
        throw new TypeError(`${name} must be a function`);
      }
    }
    if (
      typeof gasLimitMultiplierBps !== "bigint" ||
      gasLimitMultiplierBps < 10_000n
    ) {
      throw new TypeError("gasLimitMultiplierBps must be at least 10000");
    }
    if (!Number.isInteger(refreshBlocks) || refreshBlocks <= 0) {
      throw new TypeError("refreshBlocks must be a positive integer");
    }
    if (typeof estimateReviewedExecution !== "boolean") {
      throw new TypeError("estimateReviewedExecution must be a boolean");
    }
    this.#rpcClient = rpcClient;
    this.#executorArtifact = executorArtifact;
    this.#configurationForSpec = configurationForSpec;
    this.#isCandidateSupported = isCandidateSupported;
    this.#priceNativeCost = priceNativeCost;
    this.#gasLimitMultiplierBps = gasLimitMultiplierBps;
    this.#estimateReviewedExecution = estimateReviewedExecution;
    this.#refreshBlocks = refreshBlocks;
    this.#prepare = prepare;
    this.#estimate = estimate;
    this.#simulate = simulate;
    this.#evaluate = evaluate;
  }

  async audit({
    spec,
    block,
    marketView,
    selected,
    routePlans = null,
    forceFresh = false,
    reviewedGasLimit = null,
    minimumNetProfitBaseUnits = 1n,
  }) {
    requireCanonicalBlock(block);
    if (typeof forceFresh !== "boolean") {
      throw new TypeError("forceFresh must be a boolean");
    }
    const candidates = routePlans ?? [selected];
    if (!Array.isArray(candidates)) {
      throw new TypeError("routePlans must be an array");
    }
    selected = supportedSelection(spec, candidates, this.#isCandidateSupported);
    if (!selected) {
      return Object.freeze({
        auditable: false,
        executable: false,
        gasProfitable: false,
        reason: "no-supported-profitable-pool-flash-route",
        reused: false,
      });
    }
    const primarySharePpm = poolFlashPrimarySharePpm(spec, selected);
    const amount = executionAmount(selected);
    const candidateKey = json({
      fundingId: selected.funding.id,
      routeId: selected.route.id,
      amount,
      primarySharePpm,
      localProfit: selected.plan.localNetProfitBaseUnits,
      fingerprint: selected.plan.marketFingerprint,
      reviewedGasLimit,
      minimumNetProfitBaseUnits,
    });
    const previous = this.#audits.get(spec.id);
    if (
      !forceFresh &&
      previous?.candidateKey === candidateKey &&
      block.number - previous.blockNumber < this.#refreshBlocks
    ) {
      return Object.freeze({ ...previous.result, reused: true });
    }

    const blockParameter = quantity(block.number);
    const [header, gasPriceHex, prepared] = await Promise.all([
      this.#rpcClient.request("eth_getBlockByNumber", [blockParameter, false]),
      this.#rpcClient.request("eth_gasPrice", []),
      this.#preparation(spec, blockParameter, forceFresh),
    ]);
    if (String(header?.hash).toLowerCase() !== block.hash.toLowerCase()) {
      throw new Error(`exact RPC disagrees with canonical block ${block.number}`);
    }
    const gasPriceWei = BigInt(gasPriceHex);
    const common = {
      rpcClient: this.#rpcClient,
      prepared,
      amount,
      primarySharePpm,
      deadline: BigInt(block.timestamp) + 300n,
      blockParameter,
      blockHeader: header,
    };
    const result = await this.#evaluate({
      localProfit: selected.plan.localNetProfitBaseUnits,
      gasPriceWei,
      gasLimitMultiplierBps: this.#gasLimitMultiplierBps,
      reviewedGasLimit,
      minimumNetProfitBaseUnits,
      estimateReviewedExecution: this.#estimateReviewedExecution,
      estimateExecution: ({ minimumProfit, gasLimit }) =>
        this.#estimate({
          ...common,
          minimumProfit,
          ...(gasLimit === undefined ? {} : { gasLimit }),
        }),
      simulateExecution: ({ minimumProfit, gasLimit }) =>
        this.#simulate({ ...common, minimumProfit, gasLimit }),
      priceNativeCost: (gas) =>
        this.#priceNativeCost({
          ...gas,
          spec,
          selected,
          marketView,
          block,
          blockParameter,
          rpcClient: this.#rpcClient,
        }),
    });
    const audit = Object.freeze({
      ...result,
      reused: false,
      submissionFresh: forceFresh,
      gasPriceWei,
      exactBlockNumber: block.number,
      exactBlockHash: block.hash,
      configuredRouteId: selected.route.id,
      configuredFundingId: selected.funding.id,
      primarySharePpm,
      executorMode: prepared.mode ?? null,
      executorAddress: prepared.executorAddress ?? null,
      executorOperator: prepared.operator ?? null,
      runtimeHash: prepared.runtimeHash,
      preparationLatencyMs: prepared.preparationLatencyMs ?? null,
    });
    if (!forceFresh) {
      this.#audits.set(
        spec.id,
        Object.freeze({ candidateKey, blockNumber: block.number, result: audit }),
      );
    }
    return audit;
  }

  /** Builds reviewed deployed-executor calldata without executing it in RPC. */
  async prepareExecution({
    spec,
    block,
    selected,
    routePlans = null,
    minimumProfit,
    gasLimit,
  }) {
    requireCanonicalBlock(block);
    if (typeof minimumProfit !== "bigint" || minimumProfit <= 0n) {
      throw new TypeError("minimumProfit must be a positive bigint");
    }
    if (typeof gasLimit !== "bigint" || gasLimit <= 0n) {
      throw new TypeError("gasLimit must be a positive bigint");
    }
    const candidates = routePlans ?? [selected];
    if (!Array.isArray(candidates)) {
      throw new TypeError("routePlans must be an array");
    }
    selected = supportedSelection(spec, candidates, this.#isCandidateSupported);
    if (!selected) {
      return Object.freeze({
        ready: false,
        reason: "no-supported-profitable-pool-flash-route",
      });
    }
    const primarySharePpm = poolFlashPrimarySharePpm(spec, selected);
    const amount = executionAmount(selected);
    const blockParameter = quantity(block.number);
    const prepared = await this.#preparation(spec, blockParameter, true);
    if (prepared.mode !== "deployed") {
      throw new Error("direct execution requires a deployed executor");
    }
    return Object.freeze({
      ready: true,
      preflighted: false,
      executorMode: prepared.mode,
      executorAddress: prepared.executorAddress,
      executorOperator: prepared.operator,
      runtimeHash: prepared.runtimeHash,
      blockNumber: block.number,
      blockHash: block.hash,
      gasLimit,
      transactionMinimumProfit: minimumProfit,
      configuredRouteId: selected.route.id,
      configuredFundingId: selected.funding.id,
      primarySharePpm,
      executionCall: poolFlashExecutionCall({
        prepared,
        amount,
        primarySharePpm,
        minimumProfit,
        deadline: BigInt(block.timestamp) + 300n,
        gasLimit,
      }),
    });
  }

  async #preparation(spec, blockParameter, forceFresh) {
    const existing = this.#preparations.get(spec.id);
    if (existing) {
      if (!forceFresh) return existing;
      const prepared = await existing;
      if (prepared?.mode === "deployed") return prepared;
    }
    const task = this.#prepare({
      rpcClient: this.#rpcClient,
      executorArtifact: this.#executorArtifact,
      configuration: this.#configurationForSpec(spec),
      spec,
      blockParameter,
    });
    if (!forceFresh) this.#preparations.set(spec.id, task);
    try {
      const prepared = await task;
      if (forceFresh && prepared?.mode === "deployed") {
        this.#preparations.set(spec.id, Promise.resolve(prepared));
      }
      return prepared;
    } catch (error) {
      if (this.#preparations.get(spec.id) === task) {
        this.#preparations.delete(spec.id);
      }
      throw error;
    }
  }
}
