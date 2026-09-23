import {
  estimateTransientMorphoV3Execution,
  morphoV3ExecutionCall,
  prepareTransientMorphoV3Executor,
  simulateTransientMorphoV3Execution,
} from "../../adapters/evm/simulateTransientMorphoV3Executor.js";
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

function requireSelection(spec, selected) {
  if (selected?.plan?.locallyProfitable !== true) {
    throw new TypeError("a locally profitable selected plan is required");
  }
  if (
    selected.funding?.protocol !== "morpho" ||
    selected.funding?.feeBps !== 0
  ) {
    throw new Error(`market ${spec.id} selected unsupported Morpho funding`);
  }
  if (
    selected.route?.kind === "parallel-split" ||
    !Array.isArray(selected.route?.poolIds) ||
    selected.route.poolIds.length === 0
  ) {
    throw new Error(`market ${spec.id} selected an unsupported route`);
  }
}

function executionAmount(selected) {
  const amount = selected.plan?.strategyKind === "entry-swap"
    ? selected.plan?.principal?.amount
    : selected.plan?.candidate?.amount;
  if (typeof amount !== "bigint" || amount <= 0n) {
    throw new TypeError("a positive execution principal is required");
  }
  return amount;
}

function supportedSelection(spec, candidates, isCandidateSupported) {
  return candidates.find(
    (candidate) =>
      candidate?.plan?.locallyProfitable === true &&
      candidate?.funding?.protocol === "morpho" &&
      candidate?.funding?.feeBps === 0 &&
      candidate?.route?.kind !== "parallel-split" &&
      Array.isArray(candidate?.route?.poolIds) &&
      candidate.route.poolIds.length > 0 &&
      isCandidateSupported({ spec, selected: candidate }),
  );
}

/** Canonical read-only exact auditor for immutable Morpho-funded executors. */
export class CanonicalMorphoV3CandidateAuditor {
  #rpcClient;
  #executorArtifactForCandidate;
  #configurationForCandidate;
  #isCandidateSupported;
  #priceNativeCost;
  #gasLimitMultiplierBps;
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
    executorArtifactForCandidate = null,
    configurationForCandidate,
    isCandidateSupported = () => true,
    priceNativeCost,
    gasLimitMultiplierBps = 12_000n,
    refreshBlocks = 60,
    prepare = prepareTransientMorphoV3Executor,
    estimate = estimateTransientMorphoV3Execution,
    simulate = simulateTransientMorphoV3Execution,
    evaluate = evaluateGasInclusiveExactCandidate,
  }) {
    if (!rpcClient || typeof rpcClient.request !== "function") {
      throw new TypeError("rpcClient must implement request");
    }
    if (
      executorArtifactForCandidate !== null &&
      typeof executorArtifactForCandidate !== "function"
    ) {
      throw new TypeError("executorArtifactForCandidate must be a function");
    }
    if (
      executorArtifactForCandidate === null &&
      (!executorArtifact?.abi || !executorArtifact?.bytecode)
    ) {
      throw new TypeError("executorArtifact is required");
    }
    if (typeof configurationForCandidate !== "function") {
      throw new TypeError("configurationForCandidate must be a function");
    }
    if (typeof isCandidateSupported !== "function") {
      throw new TypeError("isCandidateSupported must be a function");
    }
    if (typeof priceNativeCost !== "function") {
      throw new TypeError("priceNativeCost must be a function");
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
    this.#rpcClient = rpcClient;
    this.#executorArtifactForCandidate =
      executorArtifactForCandidate ?? (() => executorArtifact);
    this.#configurationForCandidate = configurationForCandidate;
    this.#isCandidateSupported = isCandidateSupported;
    this.#priceNativeCost = priceNativeCost;
    this.#gasLimitMultiplierBps = gasLimitMultiplierBps;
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
    const executable = supportedSelection(
      spec,
      candidates,
      this.#isCandidateSupported,
    );
    if (!executable) {
      return Object.freeze({
        auditable: false,
        executable: false,
        gasProfitable: false,
        reason: "no-supported-profitable-morpho-route",
        reused: false,
      });
    }
    selected = executable;
    requireSelection(spec, selected);
    const candidateKey = json({
      fundingId: selected.funding.id,
      routeId: selected.route.id,
      amount: executionAmount(selected),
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
      this.#preparation({ spec, selected, blockParameter, forceFresh }),
    ]);
    if (String(header?.hash).toLowerCase() !== block.hash.toLowerCase()) {
      throw new Error(`exact RPC disagrees with canonical block ${block.number}`);
    }
    const gasPriceWei = BigInt(gasPriceHex);
    const common = {
      rpcClient: this.#rpcClient,
      prepared,
      amount: executionAmount(selected),
      deadline: BigInt(block.timestamp) + 300n,
      blockParameter,
    };
    const result = await this.#evaluate({
      localProfit: selected.plan.localNetProfitBaseUnits,
      gasPriceWei,
      gasLimitMultiplierBps: this.#gasLimitMultiplierBps,
      reviewedGasLimit,
      minimumNetProfitBaseUnits,
      estimateExecution: ({ minimumProfit }) =>
        this.#estimate({ ...common, minimumProfit }),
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
        reason: "no-supported-profitable-morpho-route",
      });
    }
    requireSelection(spec, selected);
    const blockParameter = quantity(block.number);
    const prepared = await this.#preparation({
      spec,
      selected,
      blockParameter,
      forceFresh: true,
    });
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
      executionCall: morphoV3ExecutionCall({
        prepared,
        amount: executionAmount(selected),
        minimumProfit,
        deadline: BigInt(block.timestamp) + 300n,
        gasLimit,
      }),
    });
  }

  async #preparation({ spec, selected, blockParameter, forceFresh }) {
    const key = `${spec.id}:${selected.route.id}:${selected.funding.id}`;
    const existing = this.#preparations.get(key);
    if (existing) {
      if (!forceFresh) return existing;
      const prepared = await existing;
      if (prepared?.mode === "deployed") return prepared;
    }
    const executorArtifact = this.#executorArtifactForCandidate({
      spec,
      selected,
    });
    if (!executorArtifact?.abi || !executorArtifact?.bytecode) {
      throw new Error(`no executor artifact for ${spec.id}/${selected.route.id}`);
    }
    const task = this.#prepare({
      rpcClient: this.#rpcClient,
      executorArtifact,
      configuration: this.#configurationForCandidate({ spec, selected }),
      spec,
      selected,
      blockParameter,
    });
    if (!forceFresh) this.#preparations.set(key, task);
    try {
      const prepared = await task;
      if (forceFresh && prepared?.mode === "deployed") {
        this.#preparations.set(key, Promise.resolve(prepared));
      }
      return prepared;
    } catch (error) {
      if (this.#preparations.get(key) === task) this.#preparations.delete(key);
      throw error;
    }
  }
}
