import { once } from "node:events";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";

import { Contract, FetchRequest, JsonRpcProvider, id, zeroPadValue } from "ethers";

import { CanonicalLogsWebSocketSource } from "../src/adapters/evm/canonicalLogsWebSocketSource.js";
import { ReconnectingWebSocketSource } from "../src/adapters/evm/reconnectingWebSocketSource.js";
import { CanonicalBlockAssembler } from "../src/app/services/canonicalBlockAssembler.js";
import { ConcentratedLiquidityReplicaSet } from "../src/app/services/concentratedLiquidityReplicaSet.js";
import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";
import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";
import { planLocalIchiPancakeCandidate } from "../src/app/services/planLocalIchiPancakeCandidate.js";
import { BSC_WBNB_BTCB_MARKET } from "../src/config/markets/bscWbnbBtcb.js";

const AAVE_POOL_ABI = ["function FLASHLOAN_PREMIUM_TOTAL() view returns(uint128)"];
const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");

function positiveInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function bigintSetting(name, raw, fallback) {
  if (raw === undefined) return fallback;
  try {
    const value = BigInt(raw);
    if (value <= 0n) throw new Error();
    return value;
  } catch {
    throw new TypeError(`${name} must be a positive integer`);
  }
}

function requiredUrl(name, scheme) {
  const value = process.env[name];
  if (typeof value !== "string" || !value.startsWith(scheme)) {
    throw new Error(`${name} must be configured with ${scheme}`);
  }
  return value;
}

function json(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

async function writeLine(stream, value) {
  if (!stream.write(`${json(value)}\n`)) await once(stream, "drain");
}

async function closeStream(stream) {
  stream.end();
  await once(stream, "finish");
}

const marketSpec = BSC_WBNB_BTCB_MARKET;
const durationSeconds = positiveInteger(
  "SHADOW_DURATION_SECONDS",
  process.env.SHADOW_DURATION_SECONDS,
  3_600,
);
const maximumDeposit = bigintSetting(
  "SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS",
  process.env.SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS,
  marketSpec.sizing.maximumDeposit,
);
const gasUnits = bigintSetting(
  "SHADOW_GAS_UNITS",
  process.env.SHADOW_GAS_UNITS,
  marketSpec.conservativeGas.units,
);
const gasPriceWei = bigintSetting(
  "SHADOW_GAS_PRICE_WEI",
  process.env.SHADOW_GAS_PRICE_WEI,
  marketSpec.conservativeGas.gasPriceWei,
);
const rpcUrl = requiredUrl("BSC_CANONICAL_RPC_URL", "http");
const wssUrl = requiredUrl("BSC_CANONICAL_WSS_URL", "wss://");
const outputDirectory = path.resolve(process.env.SHADOW_OUTPUT_DIRECTORY ?? "runs/bsc");
mkdirSync(outputDirectory, { recursive: true });
const observations = createWriteStream(path.join(outputDirectory, "shadow.jsonl"), {
  flags: "a",
});
const statuses = createWriteStream(path.join(outputDirectory, "status.jsonl"), {
  flags: "a",
});
const errors = createWriteStream(path.join(outputDirectory, "errors.jsonl"), {
  flags: "a",
});

const request = new FetchRequest(rpcUrl);
request.timeout = positiveInteger(
  "SHADOW_RPC_TIMEOUT_MS",
  process.env.SHADOW_RPC_TIMEOUT_MS,
  30_000,
);
const provider = new JsonRpcProvider(request, marketSpec.chainId, {
  staticNetwork: true,
  batchMaxCount: 1,
});
const rpc = { total: 0, failed: 0, byMethod: {} };
const send = provider.send.bind(provider);
provider.send = async (method, params) => {
  rpc.total += 1;
  rpc.byMethod[method] = (rpc.byMethod[method] ?? 0) + 1;
  try {
    return await send(method, params);
  } catch (error) {
    rpc.failed += 1;
    throw error;
  }
};

const aavePool = new Contract(
  marketSpec.funding.poolAddress,
  AAVE_POOL_ABI,
  provider,
);
const observedPremiumBps = Number(await aavePool.FLASHLOAN_PREMIUM_TOTAL());
if (observedPremiumBps !== marketSpec.funding.expectedPremiumBps) {
  throw new Error(
    `Aave flash premium changed: expected ${marketSpec.funding.expectedPremiumBps}, received ${observedPremiumBps}`,
  );
}

const vaultReplica = new IchiVaultReplica({
  provider,
  vaultSpec: marketSpec.vaultSpec,
});
const exitPoolsReplica = new ConcentratedLiquidityReplicaSet({
  provider,
  pools: [marketSpec.exitPool],
});
const market = new IchiExitMarketReplicaSet({
  provider,
  vaultReplica,
  exitPoolsReplica,
});

const vaultTopic = zeroPadValue(marketSpec.vaultSpec.vaultAddress, 32);
const logFilters = [
  {
    address: [
      marketSpec.vaultSpec.vaultAddress,
      marketSpec.vaultSpec.sourcePoolAddress,
      marketSpec.vaultSpec.sourcePluginAddress,
      marketSpec.exitPool.poolAddress,
    ],
  },
  {
    address: [
      marketSpec.vaultSpec.token0Address,
      marketSpec.vaultSpec.token1Address,
    ],
    topics: [TRANSFER_TOPIC, vaultTopic],
  },
  {
    address: [
      marketSpec.vaultSpec.token0Address,
      marketSpec.vaultSpec.token1Address,
    ],
    topics: [TRANSFER_TOPIC, null, vaultTopic],
  },
];

let assembler = new CanonicalBlockAssembler();
let generation = 0;
let accepting = true;
let work = Promise.resolve();
let fatalResolve;
const fatal = new Promise((resolve) => {
  fatalResolve = resolve;
});
const stats = {
  startedAt: new Date().toISOString(),
  sendsTransactions: false,
  chainId: marketSpec.chainId,
  market: marketSpec.name,
  blocks: 0,
  observations: 0,
  profitable: 0,
  marketLogBlocks: 0,
  marketLogs: 0,
  reloads: 0,
  gaps: 0,
  lastGapReason: null,
  errors: 0,
  staleWork: 0,
  connectionEpoch: 0,
  connections: 0,
  wireBytes: 0,
  lastBlock: null,
  lastError: null,
};

function enqueue(operation) {
  work = work.then(operation).catch(async (error) => {
    stats.errors += 1;
    stats.lastError = error.message;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      error: error.message,
    });
    fatalResolve(error);
  });
}

async function evaluate(block, logCount) {
  const startedAtMs = performance.now();
  const plan = await planLocalIchiPancakeCandidate({
    marketView: market.readView(),
    token0Address: marketSpec.vaultSpec.token0Address,
    minimumDeposit: marketSpec.sizing.minimumDeposit,
    maximumDeposit,
    depositResolution: marketSpec.sizing.depositResolution,
    minimumGrossProfit: 0n,
    fixedCostToken1: gasUnits * gasPriceWei,
    proportionalCostBps: observedPremiumBps,
    poolId: marketSpec.exitPool.id,
  });
  stats.observations += 1;
  if (plan.locallyProfitable) stats.profitable += 1;
  await writeLine(observations, {
    observedAt: new Date().toISOString(),
    sendsTransactions: false,
    blockNumber: block.number,
    blockHash: block.hash,
    blockTimestamp: block.timestamp,
    marketLogCount: logCount,
    candidateDepositBaseUnits: plan.candidate.amount,
    candidateDeposit: plan.candidate.display,
    pairedTokenSoldBaseUnits: plan.localWethSoldBaseUnits,
    swapOutputBaseUnits: plan.localSwapOutputBaseUnits,
    grossProfitBaseUnits: plan.localGrossProfitBaseUnits,
    estimatedCostBaseUnits: plan.localEstimatedCostBaseUnits,
    estimatedNetProfitBaseUnits: plan.localNetProfitBaseUnits,
    locallyProfitable: plan.locallyProfitable,
    quoteCalls: plan.quoteCalls,
    plannerLatencyMs: plan.plannerLatencyMs,
    evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
  });
}

async function applyBlock(event, eventGeneration) {
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  try {
    await market.commitBlock({ block: event.block, logs: event.logs });
  } catch (error) {
    stats.reloads += 1;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "canonical-reload",
      blockNumber: event.block.number,
      reason: error.message,
    });
    await market.bootstrap(event.block.number);
  }
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  stats.blocks += 1;
  stats.lastBlock = event.block.number;
  stats.marketLogs += event.logs.length;
  if (event.logs.length > 0) stats.marketLogBlocks += 1;
  await evaluate(event.block, event.logs.length);
}

function dispatch(events, eventGeneration = generation) {
  if (!accepting || events.length === 0) return;
  const gap = events.find((event) => event.kind === "gap");
  if (gap) {
    generation += 1;
    stats.gaps += 1;
    stats.lastGapReason = gap.reason;
    const recoveryGeneration = generation;
    assembler = new CanonicalBlockAssembler();
    enqueue(async () => {
      if (recoveryGeneration !== generation) return;
      stats.reloads += 1;
      await market.bootstrap("latest");
      const status = market.status();
      dispatch(
        assembler.anchor({ number: status.blockNumber, hash: status.blockHash }),
        recoveryGeneration,
      );
    });
    return;
  }
  for (const event of events) {
    if (event.kind === "canonical-block") {
      enqueue(() => applyBlock(event, eventGeneration));
    }
  }
}

const source = new ReconnectingWebSocketSource({
  label: "BSC canonical stream",
  sourceFactory: () =>
    new CanonicalLogsWebSocketSource({ url: wssUrl, logFilters }),
  maximumReconnectAttempts: positiveInteger(
    "SHADOW_MAXIMUM_RECONNECT_ATTEMPTS",
    process.env.SHADOW_MAXIMUM_RECONNECT_ATTEMPTS,
    8,
  ),
});

await source.start({
  onEvent(event) {
    if (!accepting) return;
    if (Number.isInteger(event.wireBytes)) stats.wireBytes += event.wireBytes;
    if (event.kind === "gap") {
      dispatch([{ kind: "gap", reason: event.reason }]);
      return;
    }
    dispatch(assembler.acceptEvent(event));
  },
  onConnection(connection) {
    stats.connections += 1;
    stats.connectionEpoch = connection.epoch;
  },
  onDisconnect(error) {
    stats.errors += 1;
    stats.lastError = error.message;
    fatalResolve(error);
  },
});

const bootstrapStartedAtMs = performance.now();
await market.bootstrap("latest");
const initial = market.status();
dispatch(assembler.anchor({ number: initial.blockNumber, hash: initial.blockHash }));
stats.bootstrapLatencyMs = Number((performance.now() - bootstrapStartedAtMs).toFixed(3));
stats.initialBlock = initial.blockNumber;

const statusTimer = setInterval(() => {
  enqueue(() =>
    writeLine(statuses, {
      observedAt: new Date().toISOString(),
      kind: "periodic",
      ...stats,
      rpc: { ...rpc, byMethod: { ...rpc.byMethod } },
      assembler: assembler.status(),
    }),
  );
}, 60_000);

const timeout = new Promise((resolve) =>
  setTimeout(() => resolve(null), durationSeconds * 1_000),
);
const fatalError = await Promise.race([timeout, fatal]);
accepting = false;
clearInterval(statusTimer);
source.stop();
await work;
provider.destroy();
stats.finishedAt = new Date().toISOString();
await writeLine(statuses, {
  observedAt: stats.finishedAt,
  kind: fatalError ? "failed" : "finished",
  ...stats,
  rpc: { ...rpc, byMethod: { ...rpc.byMethod } },
  assembler: assembler.status(),
});
await Promise.all([
  closeStream(observations),
  closeStream(statuses),
  closeStream(errors),
]);
console.log(json(stats));
if (fatalError) process.exitCode = 2;
