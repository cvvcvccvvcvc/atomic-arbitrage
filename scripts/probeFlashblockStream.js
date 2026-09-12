import { ReconnectingFlashblocksSource } from "../src/adapters/base/reconnectingFlashblocksSource.js";
import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";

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

function positiveInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function websocketUrl() {
  if (process.env.BASE_PRECONF_WSS_URL) return process.env.BASE_PRECONF_WSS_URL;
  if (!process.env.BASE_RPC_URL) {
    throw new Error("BASE_PRECONF_WSS_URL or BASE_RPC_URL is required");
  }
  const url = new URL(process.env.BASE_RPC_URL);
  url.protocol = "wss:";
  return url.toString();
}

function distribution(values) {
  if (values.length === 0) return { count: 0 };
  const ordered = [...values].sort((left, right) => left - right);
  const percentile = (p) => ordered[Math.floor((ordered.length - 1) * p)];
  return {
    count: values.length,
    minMs: Number(ordered[0].toFixed(3)),
    p50Ms: Number(percentile(0.5).toFixed(3)),
    p95Ms: Number(percentile(0.95).toFixed(3)),
    maxMs: Number(ordered.at(-1).toFixed(3)),
  };
}

const durationSeconds = positiveInteger(
  "SHADOW_STREAM_SECONDS",
  process.env.SHADOW_STREAM_SECONDS,
  15,
);
const includeFullTransactions = process.env.SHADOW_FULL_TRANSACTIONS === "1";
const startedAtMs = performance.now();
const flashblockTimes = [];
const flashblockNumbers = new Set();
const relevantLogs = Object.fromEntries(
  Object.keys(ADDRESSES).map((name) => [name, 0]),
);
const addressNames = new Map(
  Object.entries(ADDRESSES).map(([name, address]) => [address.toLowerCase(), name]),
);
const topicCounts = new Map();
const providerShapes = new Map();
let disconnected = null;
let gapCount = 0;
let lastGapReason = null;
let observedTransactionCount = 0;

const source = new ReconnectingFlashblocksSource({
  url: websocketUrl(),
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
    if (event.kind === "flashblock") {
      flashblockTimes.push(event.receivedAtMs);
      flashblockNumbers.add(event.flashblock.identity.number);
      const shape = event.flashblock.providerShape;
      providerShapes.set(shape, (providerShapes.get(shape) ?? 0) + 1);
      return;
    }
    if (event.kind === "relevant-transaction") {
      for (const log of event.payload.logs) {
        const name = addressNames.get(log.address.toLowerCase());
        if (name) relevantLogs[name] += 1;
        const topic = log.topics[0];
        if (typeof topic === "string") {
          topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
        }
      }
      return;
    }
    if (event.kind === "transaction-observed") {
      observedTransactionCount += 1;
      return;
    }
    if (event.kind === "gap") {
      gapCount += 1;
      lastGapReason = event.reason;
      return;
    }
    const name = addressNames.get(event.payload?.address?.toLowerCase());
    if (name) relevantLogs[name] += 1;
    const topic = event.payload?.topics?.[0];
    if (typeof topic === "string") {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  },
  onDisconnect(error) {
    disconnected = error.message;
  },
});

await new Promise((resolve) => setTimeout(resolve, durationSeconds * 1_000));
source.stop();
const intervals = flashblockTimes
  .slice(1)
  .map((time, index) => time - flashblockTimes[index]);

console.log(
  JSON.stringify(
    {
      observedAt: new Date().toISOString(),
      durationSeconds,
      rpcClass: process.env.BASE_PRECONF_WSS_URL
        ? "configured-preconfirmation-wss"
        : "derived-configured-wss",
      connectionStayedOpen: disconnected === null,
      signalMode: includeFullTransactions
        ? "full-transactions"
        : "filtered-pending-logs",
      disconnectReason: disconnected,
      flashblocks: flashblockTimes.length,
      canonicalBlockNumbersSeen: flashblockNumbers.size,
      providerShapes: Object.fromEntries(providerShapes),
      gapCount,
      lastGapReason,
      flashblockIntervals: distribution(intervals),
      relevantLogs,
      relevantLogCount: Object.values(relevantLogs).reduce(
        (sum, count) => sum + count,
        0,
      ),
      observedTransactionCount,
      topicCounts: Object.fromEntries(topicCounts),
      elapsedMs: Number((performance.now() - startedAtMs).toFixed(3)),
      sendsTransactions: false,
    },
    null,
    2,
  ),
);
