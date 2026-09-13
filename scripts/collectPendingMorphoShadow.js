import fs from "node:fs/promises";
import path from "node:path";

import {
  FetchRequest,
  id,
  JsonRpcProvider,
  parseUnits,
  zeroPadValue,
} from "ethers";

import { ReconnectingFlashblocksSource } from "../src/adapters/base/reconnectingFlashblocksSource.js";
import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";
import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import { readFilteredCanonicalLogs } from "../src/adapters/base/readFilteredCanonicalLogs.js";
import { readPendingTransactionContext } from "../src/adapters/base/readPendingTransactionContext.js";
import { RelevantPendingLogsWebSocketSource } from "../src/adapters/base/relevantPendingLogsWebSocketSource.js";
import { ConcentratedLiquidityReplicaSet } from "../src/app/services/concentratedLiquidityReplicaSet.js";
import { evaluatePendingMorphoCandidates } from "../src/app/services/evaluatePendingMorphoCandidates.js";
import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";
import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";
import { PendingIchiMarketProjection } from "../src/app/services/pendingIchiMarketProjection.js";
import { PendingIchiShadowCoordinator } from "../src/app/services/pendingIchiShadowCoordinator.js";
import { PendingReceiptIchiShadowCoordinator } from "../src/app/services/pendingReceiptIchiShadowCoordinator.js";
import { planLocalIchiPancakeCandidate } from "../src/app/services/planLocalIchiPancakeCandidate.js";

const ADDRESSES = Object.freeze({
  vault: "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6",
  hydrex: "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29",
  pancake: "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38",
  sourcePlugin: "0xf5cbff5c671379836c431ee0941feb42b1d0e0dd",
  sourcePluginBeacon: "0x106937fc03212a762be17d529893a32e47ba13a1",
  sourcePluginImplementation: "0xaf11628e68e8bd45375560e549ab8411fa034d4f",
  weth: "0x4200000000000000000000000000000000000006",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
});
const SIMULATION_OPERATOR = "0x1000000000000000000000000000000000000001";
const FILTERED_LOG_ADDRESSES = [
  ADDRESSES.vault,
  ADDRESSES.hydrex,
  ADDRESSES.pancake,
  ADDRESSES.sourcePlugin,
  ADDRESSES.sourcePluginBeacon,
];
const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");
const VAULT_TOPIC = zeroPadValue(ADDRESSES.vault, 32);
const PENDING_LOG_FILTERS = Object.freeze([
  Object.freeze({ address: FILTERED_LOG_ADDRESSES }),
  Object.freeze({
    address: [ADDRESSES.weth, ADDRESSES.usdc],
    topics: [TRANSFER_TOPIC, VAULT_TOPIC],
  }),
  Object.freeze({
    address: [ADDRESSES.weth, ADDRESSES.usdc],
    topics: [TRANSFER_TOPIC, null, VAULT_TOPIC],
  }),
]);
const ARTIFACT_URL = new URL(
  "../artifacts/contracts/AtomicIchiPancakeMorphoExecutor.sol/AtomicIchiPancakeMorphoExecutor.json",
  import.meta.url,
);

function integer(name, raw, fallback, { minimum = 0 } = {}) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < minimum) {
    throw new Error(`${name} must be an integer >= ${minimum}`);
  }
  return value;
}

function deposits(raw = "2000,3000,5000") {
  const values = raw.split(",").map((value) => value.trim()).filter(Boolean);
  if (values.length === 0 || values.length > 8) {
    throw new Error("SHADOW_DEPOSIT_USDC must contain between 1 and 8 values");
  }
  return values.map((value) => ({ display: value, amount: parseUnits(value, 6) }));
}

function usdcAmount(name, raw, fallback, { allowZero = false } = {}) {
  let value;
  try {
    value = parseUnits(raw ?? fallback, 6);
  } catch {
    throw new Error(`${name} must be a USDC decimal amount`);
  }
  if (value < 0n || (!allowZero && value === 0n)) {
    throw new Error(`${name} must be ${allowZero ? "non-negative" : "positive"}`);
  }
  return value;
}

function distribution(values) {
  if (values.length === 0) return { count: 0 };
  const ordered = [...values].sort((left, right) => left - right);
  const percentile = (value) =>
    ordered[Math.floor((ordered.length - 1) * value)];
  return {
    count: ordered.length,
    minMs: Number(ordered[0].toFixed(3)),
    p50Ms: Number(percentile(0.5).toFixed(3)),
    p95Ms: Number(percentile(0.95).toFixed(3)),
    maxMs: Number(ordered.at(-1).toFixed(3)),
  };
}

function countedRpcClient(options) {
  const inner = new HttpJsonRpcClient(options);
  const counts = { total: 0, failed: 0, byMethod: {} };
  return Object.freeze({
    client: Object.freeze({
      async request(method, params, options) {
        counts.total += 1;
        counts.byMethod[method] = (counts.byMethod[method] ?? 0) + 1;
        try {
          return await inner.request(method, params, options);
        } catch (error) {
          counts.failed += 1;
          throw error;
        }
      },
    }),
    snapshot: () => Object.freeze({
      total: counts.total,
      failed: counts.failed,
      byMethod: Object.freeze({ ...counts.byMethod }),
    }),
  });
}

function configuredWebSocketUrl() {
  if (process.env.BASE_SIGNAL_WSS_URL) return process.env.BASE_SIGNAL_WSS_URL;
  if (process.env.BASE_PRECONF_WSS_URL) return process.env.BASE_PRECONF_WSS_URL;
  if (!process.env.BASE_RPC_URL) {
    throw new Error("BASE_PRECONF_WSS_URL or BASE_RPC_URL is required");
  }
  const url = new URL(process.env.BASE_RPC_URL);
  url.protocol = "wss:";
  return url.toString();
}

function configuredCanonicalWebSocketUrl() {
  return process.env.BASE_CANONICAL_WSS_URL ?? configuredWebSocketUrl();
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

function safeErrorMessage(error) {
  return String(error?.message ?? error).replace(
    /\b(?:https?|wss):\/\/[^\s"',}\\)]+/giu,
    "[redacted-rpc-url]",
  );
}

const durationSeconds = integer(
  "SHADOW_DURATION_SECONDS",
  process.env.SHADOW_DURATION_SECONDS,
  60,
  { minimum: 1 },
);
const includeFullTransactions = process.env.SHADOW_FULL_TRANSACTIONS === "1";
const localMinimumDeposit = usdcAmount(
  "SHADOW_LOCAL_MIN_USDC",
  process.env.SHADOW_LOCAL_MIN_USDC,
  "100",
);
const localMaximumDeposit = usdcAmount(
  "SHADOW_LOCAL_MAX_USDC",
  process.env.SHADOW_LOCAL_MAX_USDC,
  "5000",
);
const localDepositResolution = usdcAmount(
  "SHADOW_LOCAL_RESOLUTION_USDC",
  process.env.SHADOW_LOCAL_RESOLUTION_USDC,
  "1",
);
const localMinimumGrossProfit = usdcAmount(
  "SHADOW_LOCAL_MIN_GROSS_USDC",
  process.env.SHADOW_LOCAL_MIN_GROSS_USDC,
  "0",
  { allowZero: true },
);
if (localMaximumDeposit < localMinimumDeposit) {
  throw new Error("SHADOW_LOCAL_MAX_USDC must not be below SHADOW_LOCAL_MIN_USDC");
}
const localNegativeAuditSeconds = integer(
  "SHADOW_NEGATIVE_AUDIT_SECONDS",
  process.env.SHADOW_NEGATIVE_AUDIT_SECONDS,
  300,
);
const canonicalAuditBlocks = integer(
  "SHADOW_CANONICAL_AUDIT_BLOCKS",
  process.env.SHADOW_CANONICAL_AUDIT_BLOCKS,
  30,
);
const maximumConcurrentHydrations = integer(
  "SHADOW_MAX_CONCURRENT_HYDRATIONS",
  process.env.SHADOW_MAX_CONCURRENT_HYDRATIONS,
  2,
  { minimum: 1 },
);
const outputFile = process.env.SHADOW_OUTPUT_FILE;
if (outputFile) {
  await fs.mkdir(path.dirname(path.resolve(outputFile)), { recursive: true });
  await (await fs.open(outputFile, "wx")).close();
}
const executorArtifact = JSON.parse(await fs.readFile(ARTIFACT_URL, "utf8"));
const rpcTimeoutMs = integer(
  "SHADOW_RPC_TIMEOUT_MS",
  process.env.SHADOW_RPC_TIMEOUT_MS,
  30_000,
  { minimum: 1 },
);
const pendingRpcFallback =
  process.env.BASE_PENDING_RPC_URL ??
  process.env.BASE_PRECONF_RPC_URL ??
  process.env.BASE_RPC_URL ??
  "https://mainnet-preconf.base.org";
const pendingReceiptRpc = countedRpcClient({
  url: process.env.BASE_PENDING_RECEIPT_RPC_URL ?? pendingRpcFallback,
  timeoutMs: rpcTimeoutMs,
});
const pendingBlockRpc = countedRpcClient({
  url: process.env.BASE_PENDING_BLOCK_RPC_URL ?? pendingRpcFallback,
  timeoutMs: rpcTimeoutMs,
});
const simulationRpc = countedRpcClient({
  url:
    process.env.BASE_SIMULATION_RPC_URL ??
    process.env.BASE_PRECONF_RPC_URL ??
    process.env.BASE_RPC_URL ??
    "https://mainnet-preconf.base.org",
  timeoutMs: rpcTimeoutMs,
});
const simulationRpcClient = simulationRpc.client;
const candidates = deposits(process.env.SHADOW_DEPOSIT_USDC);
const gasMultiplierBps = BigInt(
  integer(
    "SHADOW_GAS_MULTIPLIER_BPS",
    process.env.SHADOW_GAS_MULTIPLIER_BPS,
    12_500,
    { minimum: 1 },
  ),
);
const transactionGasOverhead = BigInt(
  integer(
    "SHADOW_GAS_OVERHEAD",
    process.env.SHADOW_GAS_OVERHEAD,
    30_000,
  ),
);
const summary = {
  startedAt: new Date().toISOString(),
  durationSeconds,
  triggerCount: 0,
  duplicateLogCount: 0,
  probeCount: 0,
  positiveCandidateCount: 0,
  comparableProbeCount: 0,
  stateChangedProbeCount: 0,
  errorCount: 0,
  lastErrors: [],
  disconnectReason: null,
  gapCount: 0,
  lastGapReason: null,
  connectionCount: 0,
  connectionEpoch: null,
  signalEventCount: 0,
  signalWireBytes: 0,
  signalStreams: {
    canonicalHead: { events: 0, wireBytes: 0 },
    pendingLog: { events: 0, wireBytes: 0 },
  },
  signalMode: includeFullTransactions
    ? "local-full-transactions"
    : "filtered-receipts",
  localMinimumDeposit,
  localMaximumDeposit,
  localDepositResolution,
  localMinimumGrossProfit,
  localNegativeAuditSeconds,
  canonicalAuditBlocks,
  maximumConcurrentHydrations,
  localNegativeAuditCount: 0,
  canonicalBootstrapLatencyMs: null,
  localPlanCount: 0,
  localProfitableCount: 0,
  localSimulationSkippedCount: 0,
  localExactComparableCount: 0,
  localSimulationContextMatchCount: 0,
  localClassificationMatchCount: 0,
  localGrossParityCount: 0,
  localMarketFingerprintMismatchCount: 0,
  sendsTransactions: false,
};
const localPlannerLatencies = [];
const signalToEvaluationStartLatencies = [];
const signalToEvaluationFinishedLatencies = [];
const evaluationLatencies = [];
const exactEvaluationLatencies = [];
const simulationRpcLatencies = [];
const recentTransactions = new Map();
let latestBlockNumber = null;
let canonicalTransitions = 0;
let uniqueRelevantTransactions = 0;
let nextNegativeAuditAtMs = 0;

function isDuplicateTransaction(blockNumber, transactionHash) {
  if (typeof transactionHash !== "string") return false;
  const blockKey = blockNumber ?? "unknown";
  let blockTransactions = recentTransactions.get(blockKey);
  if (!blockTransactions) {
    blockTransactions = new Set();
    recentTransactions.set(blockKey, blockTransactions);
    while (recentTransactions.size > 4) {
      recentTransactions.delete(recentTransactions.keys().next().value);
    }
  }
  if (blockTransactions.has(transactionHash)) return true;
  blockTransactions.add(transactionHash);
  uniqueRelevantTransactions += 1;
  return false;
}

async function writeSample(sample) {
  if (outputFile) await fs.appendFile(outputFile, `${json(sample)}\n`);
}

function recordedTrigger(trigger) {
  return {
    kind: trigger.kind,
    receivedAtMs: trigger.receivedAtMs,
    blockNumber: trigger.blockNumber ?? trigger.projectionStatus?.blockNumber ?? null,
    transactionHash: trigger.transactionHash ?? null,
    projectionStatus: trigger.projectionStatus ?? null,
  };
}

async function recordFailure(error, context) {
  const failure = {
    observedAt: new Date().toISOString(),
    phase: context?.phase ?? "evaluation",
    trigger: context?.candidate
      ? recordedTrigger(context.candidate)
      : recordedTrigger(context ?? {}),
    target: context?.target ?? null,
    error: safeErrorMessage(error),
  };
  summary.errorCount += 1;
  summary.lastErrors.push(failure);
  if (summary.lastErrors.length > 20) summary.lastErrors.shift();
  await writeSample(failure);
}

async function evaluateTrigger(trigger) {
  const evaluationStartedAtMs = performance.now();
  const signalToEvaluationStartMs =
    evaluationStartedAtMs - trigger.receivedAtMs;
  signalToEvaluationStartLatencies.push(signalToEvaluationStartMs);
  let localPlan = null;
  let evaluationCandidates = candidates;
  let expectedPendingState = null;
  let expectedMarketFingerprint = null;
  if (trigger.marketView) {
    localPlan = await planLocalIchiPancakeCandidate({
      marketView: trigger.marketView,
      token0Address: ADDRESSES.weth,
      minimumDeposit: localMinimumDeposit,
      maximumDeposit: localMaximumDeposit,
      depositResolution: localDepositResolution,
      minimumGrossProfit: localMinimumGrossProfit,
    });
    summary.triggerCount += 1;
    summary.localPlanCount += 1;
    localPlannerLatencies.push(localPlan.plannerLatencyMs);
    if (localPlan.locallyProfitable) summary.localProfitableCount += 1;
    const negativeAuditDue =
      !localPlan.locallyProfitable &&
      localNegativeAuditSeconds > 0 &&
      evaluationStartedAtMs >= nextNegativeAuditAtMs;
    const shouldSimulate = localPlan.locallyProfitable || negativeAuditDue;
    if (!shouldSimulate) {
      const evaluationFinishedAtMs = performance.now();
      const evaluationLatencyMs = evaluationFinishedAtMs - evaluationStartedAtMs;
      const signalToEvaluationFinishedMs =
        evaluationFinishedAtMs - trigger.receivedAtMs;
      evaluationLatencies.push(evaluationLatencyMs);
      signalToEvaluationFinishedLatencies.push(signalToEvaluationFinishedMs);
      summary.localSimulationSkippedCount += 1;
      await writeSample({
        observedAt: new Date().toISOString(),
        trigger: recordedTrigger(trigger),
        signalToEvaluationStartMs: Number(signalToEvaluationStartMs.toFixed(3)),
        evaluationLatencyMs: Number(evaluationLatencyMs.toFixed(3)),
        signalToEvaluationFinishedMs: Number(
          signalToEvaluationFinishedMs.toFixed(3),
        ),
        localPlan,
        exactSimulationSkipped: true,
        sendsTransactions: false,
      });
      return;
    }
    if (negativeAuditDue) {
      nextNegativeAuditAtMs =
        evaluationStartedAtMs + localNegativeAuditSeconds * 1_000;
      summary.localNegativeAuditCount += 1;
    }
    evaluationCandidates = [localPlan.candidate];
    expectedPendingState = {
      number: trigger.projectionStatus.blockNumber,
      parentHash: trigger.projectionStatus.parentHash,
      timestamp: trigger.projectionStatus.timestamp,
      transactionCount: trigger.projectionStatus.transactionCount,
      lastTransaction: trigger.projectionStatus.lastTransaction,
    };
    expectedMarketFingerprint = localPlan.marketFingerprint;
  }

  const result = await evaluatePendingMorphoCandidates({
    rpcClient: simulationRpcClient,
    executorArtifact,
    candidates: evaluationCandidates,
    rpcClass: "configured-preconfirmation-http",
    gasMultiplierBps,
    transactionGasOverhead,
    expectedPendingState,
    expectedMarketFingerprint,
    readPendingFingerprint: localPlan === null,
  });
  summary.probeCount += 1;
  for (const candidate of result.results) {
    if (candidate.rpcLatencyMs !== undefined) {
      simulationRpcLatencies.push(candidate.rpcLatencyMs);
    }
  }
  if (result.candidateMarketFingerprintsMatch) {
    summary.comparableProbeCount += 1;
  }
  if (result.stateChangedDuringProbe) summary.stateChangedProbeCount += 1;
  summary.positiveCandidateCount += result.results.filter(
    (candidate) =>
      candidate.executable && candidate.estimatedNetSurplusBaseUnits > 0n,
  ).length;

  let localComparison = null;
  if (localPlan) {
    const exact = result.results[0];
    const marketMatches = result.simulationMarketMatchesExpected === true;
    const contextMetadataMatches =
      result.simulationContextsMatchExpected === true;
    if (marketMatches) summary.localExactComparableCount += 1;
    else summary.localMarketFingerprintMismatchCount += 1;
    if (contextMetadataMatches) {
      summary.localSimulationContextMatchCount += 1;
    }
    const grossDifferenceBaseUnits =
      exact.surplusBaseUnits === undefined
        ? null
        : exact.surplusBaseUnits - localPlan.localGrossProfitBaseUnits;
    const wethDifferenceBaseUnits =
      exact.wethSoldBaseUnits === undefined
        ? null
        : exact.wethSoldBaseUnits - localPlan.localWethSoldBaseUnits;
    const swapDifferenceBaseUnits =
      exact.swapOutputBaseUnits === undefined
        ? null
        : exact.swapOutputBaseUnits - localPlan.localSwapOutputBaseUnits;
    const exactProfitable =
      exact.executable === true &&
      exact.surplusBaseUnits >= localMinimumGrossProfit;
    if (marketMatches && exactProfitable === localPlan.locallyProfitable) {
      summary.localClassificationMatchCount += 1;
    }
    if (
      marketMatches &&
      grossDifferenceBaseUnits === 0n &&
      swapDifferenceBaseUnits === 0n
    ) summary.localGrossParityCount += 1;
    localComparison = {
      marketMatches,
      contextMetadataMatches,
      grossDifferenceBaseUnits,
      wethDifferenceBaseUnits,
      swapDifferenceBaseUnits,
    };
  }
  const evaluationFinishedAtMs = performance.now();
  const evaluationLatencyMs = evaluationFinishedAtMs - evaluationStartedAtMs;
  const signalToEvaluationFinishedMs =
    evaluationFinishedAtMs - trigger.receivedAtMs;
  evaluationLatencies.push(evaluationLatencyMs);
  exactEvaluationLatencies.push(evaluationLatencyMs);
  signalToEvaluationFinishedLatencies.push(signalToEvaluationFinishedMs);
  await writeSample({
    trigger: recordedTrigger(trigger),
    signalToEvaluationStartMs: Number(signalToEvaluationStartMs.toFixed(3)),
    evaluationLatencyMs: Number(evaluationLatencyMs.toFixed(3)),
    signalToEvaluationFinishedMs: Number(
      signalToEvaluationFinishedMs.toFixed(3),
    ),
    localPlan,
    localComparison,
    ...result,
  });
}

let coordinator = null;
const canonicalRpcUrl =
  process.env.BASE_CANONICAL_RPC_URL ?? process.env.BASE_RPC_URL;
if (!canonicalRpcUrl) {
  throw new Error("BASE_CANONICAL_RPC_URL or BASE_RPC_URL is required");
}
const canonicalRequest = new FetchRequest(canonicalRpcUrl);
canonicalRequest.timeout = integer(
  "SHADOW_CANONICAL_RPC_TIMEOUT_MS",
  process.env.SHADOW_CANONICAL_RPC_TIMEOUT_MS,
  30_000,
  { minimum: 1 },
);
const canonicalProvider = new JsonRpcProvider(canonicalRequest, 8453, {
  staticNetwork: true,
  batchMaxCount: 1,
});
const canonicalRpcCounts = { total: 0, failed: 0, byMethod: {} };
const sendCanonicalRpc = canonicalProvider.send.bind(canonicalProvider);
canonicalProvider.send = async (method, params) => {
  canonicalRpcCounts.total += 1;
  canonicalRpcCounts.byMethod[method] =
    (canonicalRpcCounts.byMethod[method] ?? 0) + 1;
  try {
    return await sendCanonicalRpc(method, params);
  } catch (error) {
    canonicalRpcCounts.failed += 1;
    throw error;
  }
};
const vaultReplica = new IchiVaultReplica({
    provider: canonicalProvider,
    vaultSpec: {
      vaultAddress: ADDRESSES.vault,
      sourcePoolAddress: ADDRESSES.hydrex,
      sourcePluginAddress: ADDRESSES.sourcePlugin,
      sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
      expectedSourcePluginImplementationAddress:
        ADDRESSES.sourcePluginImplementation,
      token0Address: ADDRESSES.weth,
      token1Address: ADDRESSES.usdc,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
      quoteOrigin: SIMULATION_OPERATOR,
    },
});
const exitPoolsReplica = new ConcentratedLiquidityReplicaSet({
    provider: canonicalProvider,
    pools: [
      {
        id: "pancake",
        poolAddress: ADDRESSES.pancake,
        protocol: "pancake-v3",
        quoteOrigin: SIMULATION_OPERATOR,
      },
    ],
});
const canonicalMarket = new IchiExitMarketReplicaSet({
  provider: canonicalProvider,
  vaultReplica,
  exitPoolsReplica,
});
const bootstrapStartedAtMs = performance.now();
await canonicalMarket.bootstrap("latest");
summary.canonicalBootstrapLatencyMs = Number(
  (performance.now() - bootstrapStartedAtMs).toFixed(3),
);
const marketLogMatcher = createIchiMarketLogMatcher({
  vaultAddress: ADDRESSES.vault,
  sourcePoolAddress: ADDRESSES.hydrex,
  sourcePluginAddress: ADDRESSES.sourcePlugin,
  sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
  tokenAddresses: [ADDRESSES.weth, ADDRESSES.usdc],
  exitPoolAddresses: [ADDRESSES.pancake],
});
if (includeFullTransactions) {
  const projection = new PendingIchiMarketProjection({
    marketReplica: canonicalMarket,
  });
  coordinator = new PendingIchiShadowCoordinator({
    projection,
    canonicalMarket,
    onView: evaluateTrigger,
    onError: recordFailure,
  });
} else {
  coordinator = new PendingReceiptIchiShadowCoordinator({
    canonicalMarket,
    readCanonicalHead: async (hash) => {
      const block = await canonicalProvider.getBlock(hash);
      if (!block) throw new Error("canonical parent block is unavailable");
      return Object.freeze({
        number: Number(block.number),
        hash: block.hash,
        parentHash: block.parentHash,
        timestamp: Number(block.timestamp),
      });
    },
    readCanonicalLogs: (blockNumber) =>
      readFilteredCanonicalLogs({
        rpcClient: {
          request: (method, params) => canonicalProvider.send(method, params),
        },
        blockNumber,
        filters: PENDING_LOG_FILTERS,
      }),
    canonicalAuditBlocks,
    maximumConcurrentHydrations,
    readContext: (signalLog, { signal }) =>
      readPendingTransactionContext({
        receiptRpcClient: pendingReceiptRpc.client,
        blockRpcClient: pendingBlockRpc.client,
        signalLog,
        isRelevantLog: marketLogMatcher,
        signal,
      }),
    onView: evaluateTrigger,
    onError: recordFailure,
  });
}

const source = includeFullTransactions
  ? new ReconnectingFlashblocksSource({
      url: configuredWebSocketUrl(),
      addresses: [
        ...FILTERED_LOG_ADDRESSES,
        ADDRESSES.weth,
        ADDRESSES.usdc,
      ],
      includeFullTransactions: true,
      isRelevantTransactionLog: marketLogMatcher,
    })
  : new ReconnectingFlashblocksSource({
      sourceFactory: () =>
        new RelevantPendingLogsWebSocketSource({
          url: configuredWebSocketUrl(),
          headsUrl: configuredCanonicalWebSocketUrl(),
          pendingLogFilters: PENDING_LOG_FILTERS,
        }),
    });
await source.start({
  onEvent(event) {
    if (Number.isInteger(event.wireBytes)) {
      summary.signalEventCount += 1;
      summary.signalWireBytes += event.wireBytes;
      const stream =
        event.stream === "canonical-head"
          ? summary.signalStreams.canonicalHead
          : summary.signalStreams.pendingLog;
      stream.events += 1;
      stream.wireBytes += event.wireBytes;
    }
    if (includeFullTransactions) {
      if (event.kind === "gap") {
        summary.gapCount += 1;
        summary.lastGapReason = event.reason;
      } else if (event.kind === "relevant-transaction") {
        if (
          isDuplicateTransaction(
            event.payload?.blockNumber,
            event.payload?.transactionHash,
          )
        ) {
          summary.duplicateLogCount += 1;
        }
      } else if (event.kind === "flashblock") {
        const blockNumber = event.flashblock.identity.number;
        if (blockNumber !== latestBlockNumber) {
          latestBlockNumber = blockNumber;
          canonicalTransitions += 1;
        }
      }
      coordinator.acceptEvent(event);
      return;
    }
    if (event.kind === "gap") {
      summary.gapCount += 1;
      summary.lastGapReason = event.reason;
    }
    if (event.kind === "canonical-head") {
      if (event.head.number !== latestBlockNumber) {
        latestBlockNumber = event.head.number;
        canonicalTransitions += 1;
      }
    }
    coordinator.acceptEvent(event);
  },
  onDisconnect(error) {
    summary.disconnectReason = error.message;
  },
  onConnection(connection) {
    summary.connectionCount += 1;
    summary.connectionEpoch = connection.epoch;
  },
});

await new Promise((resolve) => setTimeout(resolve, durationSeconds * 1_000));
source.stop();
await coordinator.close({ cancelPending: true });
canonicalProvider.destroy();
summary.finishedAt = new Date().toISOString();
summary.runner = coordinator.status();
summary.localPlannerLatency = distribution(localPlannerLatencies);
summary.signalToEvaluationStartLatency = distribution(
  signalToEvaluationStartLatencies,
);
summary.signalToEvaluationFinishedLatency = distribution(
  signalToEvaluationFinishedLatencies,
);
summary.evaluationLatency = distribution(evaluationLatencies);
summary.exactEvaluationLatency = distribution(exactEvaluationLatencies);
summary.simulationRpcLatency = distribution(simulationRpcLatencies);
summary.uniqueRelevantTransactions = uniqueRelevantTransactions;
summary.canonicalTransitions = canonicalTransitions;
summary.rpcRequests = {
  pendingReceipt: pendingReceiptRpc.snapshot(),
  pendingBlock: pendingBlockRpc.snapshot(),
  simulation: simulationRpc.snapshot(),
  canonical: canonicalRpcCounts,
};
summary.outputFileConfigured = Boolean(outputFile);
await writeSample({ kind: "summary", ...summary });
await new Promise((resolve, reject) => {
  process.stdout.write(`${json(summary)}\n`, (error) =>
    error ? reject(error) : resolve(),
  );
});
// Native WebSocket/fetch implementations may retain idle handles after close.
// All artifacts are durable at this point, so the bounded CLI can exit cleanly.
process.exit(0);
