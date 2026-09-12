import fs from "node:fs/promises";
import path from "node:path";

import { parseUnits } from "ethers";

import { ReconnectingFlashblocksSource } from "../src/adapters/base/reconnectingFlashblocksSource.js";
import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";
import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import { evaluatePendingMorphoCandidates } from "../src/app/services/evaluatePendingMorphoCandidates.js";
import { LatestOnlyAsyncRunner } from "../src/app/services/latestOnlyAsyncRunner.js";

const ADDRESSES = Object.freeze({
  vault: "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6",
  hydrex: "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29",
  pancake: "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38",
  aerodrome: "0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd",
  sourcePlugin: "0xf5cbff5c671379836c431ee0941feb42b1d0e0dd",
  sourcePluginBeacon: "0x106937fc03212a762be17d529893a32e47ba13a1",
  weth: "0x4200000000000000000000000000000000000006",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
});
const FILTERED_LOG_ADDRESSES = [
  ADDRESSES.vault,
  ADDRESSES.hydrex,
  ADDRESSES.pancake,
  ADDRESSES.aerodrome,
];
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

function configuredWebSocketUrl() {
  if (process.env.BASE_PRECONF_WSS_URL) return process.env.BASE_PRECONF_WSS_URL;
  if (!process.env.BASE_RPC_URL) {
    throw new Error("BASE_PRECONF_WSS_URL or BASE_RPC_URL is required");
  }
  const url = new URL(process.env.BASE_RPC_URL);
  url.protocol = "wss:";
  return url.toString();
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

const durationSeconds = integer(
  "SHADOW_DURATION_SECONDS",
  process.env.SHADOW_DURATION_SECONDS,
  60,
  { minimum: 1 },
);
const includeFullTransactions = process.env.SHADOW_FULL_TRANSACTIONS === "1";
const periodicBlocks = integer(
  "SHADOW_PERIODIC_BLOCKS",
  process.env.SHADOW_PERIODIC_BLOCKS,
  10,
);
const outputFile = process.env.SHADOW_OUTPUT_FILE;
if (outputFile) {
  await fs.mkdir(path.dirname(path.resolve(outputFile)), { recursive: true });
  await (await fs.open(outputFile, "wx")).close();
}
const executorArtifact = JSON.parse(await fs.readFile(ARTIFACT_URL, "utf8"));
const rpcClient = new HttpJsonRpcClient({
  url:
    process.env.BASE_PRECONF_RPC_URL ??
    process.env.BASE_RPC_URL ??
    "https://mainnet-preconf.base.org",
  timeoutMs: integer(
    "SHADOW_RPC_TIMEOUT_MS",
    process.env.SHADOW_RPC_TIMEOUT_MS,
    30_000,
    { minimum: 1 },
  ),
});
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
  periodicBlocks,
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
  signalMode: includeFullTransactions
    ? "full-transactions"
    : "filtered-pending-logs",
  sendsTransactions: false,
};
const recentTransactions = new Map();
let latestBlockNumber = null;
let canonicalTransitions = 0;
let uniqueRelevantTransactions = 0;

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

const runner = new LatestOnlyAsyncRunner({
  async worker(trigger) {
    const evaluationStartedAtMs = performance.now();
    const result = await evaluatePendingMorphoCandidates({
      rpcClient,
      executorArtifact,
      candidates,
      rpcClass: "configured-preconfirmation-http",
      gasMultiplierBps,
      transactionGasOverhead,
    });
    summary.probeCount += 1;
    if (result.candidateMarketFingerprintsMatch) {
      summary.comparableProbeCount += 1;
    }
    if (result.stateChangedDuringProbe) summary.stateChangedProbeCount += 1;
    summary.positiveCandidateCount += result.results.filter(
      (candidate) =>
        candidate.executable && candidate.estimatedNetSurplusBaseUnits > 0n,
    ).length;
    await writeSample({
      trigger,
      signalToEvaluationStartMs: Number(
        (evaluationStartedAtMs - trigger.receivedAtMs).toFixed(3),
      ),
      ...result,
    });
  },
  async onError(error, trigger) {
    const failure = {
      observedAt: new Date().toISOString(),
      trigger,
      error: error.message,
    };
    summary.errorCount += 1;
    summary.lastErrors.push(failure);
    if (summary.lastErrors.length > 20) summary.lastErrors.shift();
    await writeSample(failure);
  },
});

const source = new ReconnectingFlashblocksSource({
  url: configuredWebSocketUrl(),
  addresses: includeFullTransactions
    ? Object.values(ADDRESSES)
    : FILTERED_LOG_ADDRESSES,
  includeFullTransactions,
  ...(includeFullTransactions
    ? {
        isRelevantTransactionLog: createIchiMarketLogMatcher({
          vaultAddress: ADDRESSES.vault,
          sourcePoolAddress: ADDRESSES.hydrex,
          sourcePluginAddress: ADDRESSES.sourcePlugin,
          sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
          tokenAddresses: [ADDRESSES.weth, ADDRESSES.usdc],
          exitPoolAddresses: [ADDRESSES.pancake, ADDRESSES.aerodrome],
        }),
      }
    : {}),
});
await source.start({
  onEvent(event) {
    if (event.kind === "gap") {
      summary.gapCount += 1;
      summary.lastGapReason = event.reason;
      return;
    }
    if (
      event.kind === "relevant-log" ||
      event.kind === "relevant-transaction"
    ) {
      const transactionHash = event.payload?.transactionHash;
      const blockNumber = event.payload?.blockNumber ?? null;
      if (isDuplicateTransaction(blockNumber, transactionHash)) {
        summary.duplicateLogCount += 1;
        return;
      }
      summary.triggerCount += 1;
      runner.trigger({
        kind:
          event.kind === "relevant-transaction"
            ? "market-transaction"
            : "market-log",
        receivedAtMs: event.receivedAtMs,
        blockNumber,
        transactionHash: transactionHash ?? null,
      });
      return;
    }
    if (event.kind === "transaction-observed") return;
    const blockNumber = event.flashblock.identity.number;
    if (blockNumber === latestBlockNumber) return;
    latestBlockNumber = blockNumber;
    canonicalTransitions += 1;
    if (periodicBlocks > 0 && canonicalTransitions % periodicBlocks === 0) {
      summary.triggerCount += 1;
      runner.trigger({
        kind: "periodic-block",
        receivedAtMs: event.receivedAtMs,
        blockNumber,
      });
    }
  },
  onDisconnect(error) {
    summary.disconnectReason = error.message;
  },
  onConnection(connection) {
    summary.connectionCount += 1;
    summary.connectionEpoch = connection.epoch;
  },
});
summary.triggerCount += 1;
runner.trigger({
  kind: "initial",
  receivedAtMs: performance.now(),
  blockNumber: latestBlockNumber,
});

await new Promise((resolve) => setTimeout(resolve, durationSeconds * 1_000));
source.stop();
await runner.close();
summary.finishedAt = new Date().toISOString();
summary.runner = runner.status();
summary.uniqueRelevantTransactions = uniqueRelevantTransactions;
summary.canonicalTransitions = canonicalTransitions;
summary.outputFileConfigured = Boolean(outputFile);
console.log(json(summary));
