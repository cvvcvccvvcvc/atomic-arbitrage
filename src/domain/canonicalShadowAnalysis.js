function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function safeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
  return value;
}

function finiteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative finite number`);
  }
  return value;
}

function unsignedBigInt(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be an unsigned integer`, { cause: error });
  }
  if (parsed < 0n) throw new TypeError(`${label} must be non-negative`);
  return parsed;
}

function increment(index, key) {
  index.set(key, (index.get(key) ?? 0) + 1);
}

function countObject(index) {
  return Object.fromEntries([...index.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  ));
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

class NumberDistribution {
  #values = [];

  add(value, label) {
    this.#values.push(finiteNumber(value, label));
  }

  snapshot() {
    if (this.#values.length === 0) return null;
    const sorted = [...this.#values].sort((left, right) => left - right);
    const sum = sorted.reduce((total, value) => total + value, 0);
    return Object.freeze({
      count: sorted.length,
      minimum: sorted[0],
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      maximum: sorted.at(-1),
      average: sum / sorted.length,
    });
  }
}

function createMarketState({ marketId, source }) {
  return {
    marketId,
    source,
    observations: 0,
    firstBlock: null,
    lastBlock: null,
    firstObservedAt: null,
    lastObservedAt: null,
    locallyProfitableObservations: 0,
    exactAuditObservations: 0,
    freshExactAudits: 0,
    reusedExactAudits: 0,
    exactExecutableObservations: 0,
    gasProfitableObservations: 0,
    skippedReasons: new Map(),
    freshAuditReasons: new Map(),
    estimatedExecutionGas: new NumberDistribution(),
    shadowGasLimit: new NumberDistribution(),
    localPositiveEvaluationLatencyMs: new NumberDistribution(),
    freshPreparationLatencyMs: new NumberDistribution(),
    freshEstimateRpcLatencyMs: new NumberDistribution(),
    freshExactRpcLatencyMs: new NumberDistribution(),
    activeEpisode: null,
    episodes: [],
  };
}

function closeEpisode(state) {
  const episode = state.activeEpisode;
  if (episode === null) return;
  state.episodes.push(Object.freeze({
    startBlock: episode.startBlock,
    endBlock: episode.endBlock,
    blocks: episode.blocks,
    startObservedAt: episode.startObservedAt,
    endObservedAt: episode.endObservedAt,
    firstNetProfitBaseUnits: episode.firstNetProfit.toString(),
    peakNetProfitBaseUnits: episode.peakNetProfit.toString(),
  }));
  state.activeEpisode = null;
}

function addEpisodeObservation(state, observation, audit) {
  if (audit?.gasProfitable !== true) {
    closeEpisode(state);
    return;
  }
  const profit = unsignedBigInt(
    audit.exactNetAfterMaximumGas,
    "exactAudit.exactNetAfterMaximumGas",
  );
  const contiguous =
    state.activeEpisode !== null &&
    observation.blockNumber === state.activeEpisode.endBlock + 1;
  if (!contiguous) {
    closeEpisode(state);
    state.activeEpisode = {
      startBlock: observation.blockNumber,
      endBlock: observation.blockNumber,
      blocks: 1,
      startObservedAt: observation.observedAt,
      endObservedAt: observation.observedAt,
      firstNetProfit: profit,
      peakNetProfit: profit,
    };
    return;
  }
  state.activeEpisode.endBlock = observation.blockNumber;
  state.activeEpisode.blocks += 1;
  state.activeEpisode.endObservedAt = observation.observedAt;
  if (profit > state.activeEpisode.peakNetProfit) {
    state.activeEpisode.peakNetProfit = profit;
  }
}

function optionalDistributionValue(distribution, value, label) {
  if (value !== null && value !== undefined) distribution.add(value, label);
}

function marketSummary(state) {
  closeEpisode(state);
  const firstTotal = state.episodes.reduce(
    (total, episode) => total + BigInt(episode.firstNetProfitBaseUnits),
    0n,
  );
  const peakTotal = state.episodes.reduce(
    (total, episode) => total + BigInt(episode.peakNetProfitBaseUnits),
    0n,
  );
  return Object.freeze({
    marketId: state.marketId,
    source: state.source,
    observations: state.observations,
    firstBlock: state.firstBlock,
    lastBlock: state.lastBlock,
    firstObservedAt: state.firstObservedAt,
    lastObservedAt: state.lastObservedAt,
    locallyProfitableObservations: state.locallyProfitableObservations,
    exactAuditObservations: state.exactAuditObservations,
    freshExactAudits: state.freshExactAudits,
    reusedExactAudits: state.reusedExactAudits,
    exactExecutableObservations: state.exactExecutableObservations,
    gasProfitableObservations: state.gasProfitableObservations,
    skippedReasons: countObject(state.skippedReasons),
    freshAuditReasons: countObject(state.freshAuditReasons),
    freshEstimatedExecutionGas: state.estimatedExecutionGas.snapshot(),
    freshShadowGasLimit: state.shadowGasLimit.snapshot(),
    localPositiveEvaluationLatencyMs:
      state.localPositiveEvaluationLatencyMs.snapshot(),
    freshPreparationLatencyMs: state.freshPreparationLatencyMs.snapshot(),
    freshEstimateRpcLatencyMs: state.freshEstimateRpcLatencyMs.snapshot(),
    freshExactRpcLatencyMs: state.freshExactRpcLatencyMs.snapshot(),
    opportunityEpisodes: Object.freeze({
      count: state.episodes.length,
      firstNetProfitTotalBaseUnits: firstTotal.toString(),
      peakNetProfitTotalBaseUnits: peakTotal.toString(),
      longestBlocks: state.episodes.reduce(
        (maximum, episode) => Math.max(maximum, episode.blocks),
        0,
      ),
      episodes: Object.freeze([...state.episodes]),
    }),
  });
}

/** Streaming accumulator for canonical shadow calibration evidence. */
export class CanonicalShadowAnalysis {
  #markets = new Map();
  #sources = new Set();

  addObservation(observation, { source }) {
    const normalizedSource = nonEmptyString(source, "source");
    if (observation === null || typeof observation !== "object") {
      throw new TypeError("shadow observation must be an object");
    }
    const marketId = nonEmptyString(observation.marketId, "marketId");
    const blockNumber = safeInteger(observation.blockNumber, "blockNumber");
    const observedAt = nonEmptyString(observation.observedAt, "observedAt");
    if (observation.locallyProfitable !== true && observation.locallyProfitable !== false) {
      throw new TypeError("locallyProfitable must be boolean");
    }
    let state = this.#markets.get(marketId);
    if (state === undefined) {
      state = createMarketState({ marketId, source: normalizedSource });
      this.#markets.set(marketId, state);
    } else if (state.source !== normalizedSource) {
      throw new Error(
        `market ${marketId} appears in multiple inputs; analyze overlapping runs separately`,
      );
    }
    if (state.lastBlock !== null && blockNumber <= state.lastBlock) {
      throw new Error(`market ${marketId} block order is not strictly increasing`);
    }
    this.#sources.add(normalizedSource);
    state.observations += 1;
    state.firstBlock ??= blockNumber;
    state.lastBlock = blockNumber;
    state.firstObservedAt ??= observedAt;
    state.lastObservedAt = observedAt;
    if (typeof observation.skippedReason === "string") {
      increment(state.skippedReasons, observation.skippedReason);
    }
    if (observation.locallyProfitable) {
      state.locallyProfitableObservations += 1;
      optionalDistributionValue(
        state.localPositiveEvaluationLatencyMs,
        observation.evaluationLatencyMs,
        "evaluationLatencyMs",
      );
    }
    const audit = observation.exactAudit;
    if (audit !== null && audit !== undefined) {
      if (typeof audit !== "object" || Array.isArray(audit)) {
        throw new TypeError("exactAudit must be an object or null");
      }
      state.exactAuditObservations += 1;
      if (audit.reused === true) state.reusedExactAudits += 1;
      else if (audit.reused === false) state.freshExactAudits += 1;
      else throw new TypeError("exactAudit.reused must be boolean");
      if (audit.executable === true) state.exactExecutableObservations += 1;
      if (audit.gasProfitable === true) state.gasProfitableObservations += 1;
      if (audit.reused === false) {
        increment(state.freshAuditReasons, audit.reason ?? "accepted");
        optionalDistributionValue(
          state.estimatedExecutionGas,
          audit.estimatedExecutionGas === null
            ? null
            : safeInteger(Number(audit.estimatedExecutionGas), "estimatedExecutionGas"),
          "estimatedExecutionGas",
        );
        optionalDistributionValue(
          state.shadowGasLimit,
          audit.gasLimit === null
            ? null
            : safeInteger(Number(audit.gasLimit), "gasLimit"),
          "gasLimit",
        );
        optionalDistributionValue(
          state.freshPreparationLatencyMs,
          audit.preparationLatencyMs,
          "preparationLatencyMs",
        );
        optionalDistributionValue(
          state.freshEstimateRpcLatencyMs,
          audit.estimateRpcLatencyMs,
          "estimateRpcLatencyMs",
        );
        optionalDistributionValue(
          state.freshExactRpcLatencyMs,
          audit.exactRpcLatencyMs,
          "exactRpcLatencyMs",
        );
      }
    }
    addEpisodeObservation(state, { blockNumber, observedAt }, audit);
  }

  summary() {
    const markets = [...this.#markets.values()]
      .sort((left, right) => left.marketId.localeCompare(right.marketId))
      .map(marketSummary);
    return Object.freeze({
      version: 1,
      sources: Object.freeze([...this.#sources].sort()),
      marketCount: markets.length,
      observationCount: markets.reduce(
        (total, market) => total + market.observations,
        0,
      ),
      markets: Object.freeze(markets),
    });
  }
}
