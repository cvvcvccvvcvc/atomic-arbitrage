import { once } from "node:events";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { createGzip } from "node:zlib";

import {
  Contract,
  FetchRequest,
  getAddress,
  Interface,
  JsonRpcProvider,
} from "ethers";

import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";
import { CanonicalLogsWebSocketSource } from "../src/adapters/evm/canonicalLogsWebSocketSource.js";
import { ReconnectingWebSocketSource } from "../src/adapters/evm/reconnectingWebSocketSource.js";
import { CanonicalBlockAssembler } from "../src/app/services/canonicalBlockAssembler.js";
import { createExitPoolReplicaSet } from "../src/app/services/createExitPoolReplicaSet.js";
import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";
import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";
import { planLocalIchiExitCandidate } from "../src/app/services/planLocalIchiPancakeCandidate.js";
import { canonicalShadowMarket } from "../src/config/markets/index.js";
import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";
import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import {
  constantProductFeeReader,
  requireValidFeePips,
} from "../src/adapters/evm/constantProductFeeReader.js";
import { loadCanonicalGapBackfill } from "../src/adapters/evm/loadCanonicalGapBackfill.js";
import { createSharedSnapshotLoader } from "../src/app/services/sharedSnapshotLoader.js";
import { canonicalMarketLogFilters } from "../src/adapters/evm/canonicalMarketLogFilters.js";
import { sendWithRpcFallback } from "../src/adapters/evm/sendWithRpcFallback.js";
import { configuredRpcUrls } from "../src/config/configuredRpcUrls.js";
import { rpcEndpointRetryPlan } from "../src/config/rpcEndpointRetryPlan.js";
import {
  morphoPrincipal,
  readMorphoPrincipalCapacities,
} from "../src/adapters/evm/readMorphoPrincipalCapacities.js";

const AAVE_POOL_ABI = ["function FLASHLOAN_PREMIUM_TOTAL() view returns(uint128)"];
const V3_POOL_FEE_INTERFACE = new Interface(["function fee() view returns(uint24)"]);
const DEFAULT_QUOTE_ORIGIN = "0x1000000000000000000000000000000000000001";

function positiveInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function positiveBigInt(name, raw, fallback) {
  const value = raw === undefined ? fallback : BigInt(raw);
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeBigInt(name, raw, fallback) {
  const value = raw === undefined ? fallback : BigInt(raw);
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function marketIds(raw) {
  const values = String(raw ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (values.length === 0) {
    throw new Error("SHADOW_MARKET_IDS must contain at least one market id");
  }
  if (new Set(values).size !== values.length) {
    throw new Error("SHADOW_MARKET_IDS must not contain duplicate market ids");
  }
  return values;
}

function exitPools(spec) {
  const pools = spec.exitPools ?? (spec.exitPool ? [spec.exitPool] : []);
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new Error(`market ${spec.id} must define at least one exit pool`);
  }
  return pools;
}

function exitRoutes(spec, pools) {
  const depositTokenIndex = spec.vaultSpec.expectedDepositTokenIndex ?? 1;
  const tokens = [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address];
  const pairedToken = tokens[1 - depositTokenIndex];
  const depositToken = tokens[depositTokenIndex];
  const configured =
    spec.exitRoutes ??
    pools.map((pool) => ({
      id: pool.id,
      poolIds: [pool.id],
      tokenPath: [pairedToken, depositToken],
    }));
  if (!Array.isArray(configured) || configured.length === 0) {
    throw new Error(`market ${spec.id} must define at least one exit route`);
  }
  const poolIds = new Set(pools.map(({ id }) => id));
  const routeIds = new Set();
  return Object.freeze(
    configured.map((route) => {
      if (!route || typeof route.id !== "string" || route.id.length === 0) {
        throw new Error(`market ${spec.id} has an invalid exit route id`);
      }
      if (routeIds.has(route.id)) {
        throw new Error(`market ${spec.id} has duplicate exit route ${route.id}`);
      }
      routeIds.add(route.id);
      if (
        !Array.isArray(route.poolIds) ||
        route.poolIds.length === 0 ||
        route.poolIds.some((poolId) => !poolIds.has(poolId))
      ) {
        throw new Error(`market ${spec.id} route ${route.id} references unknown pools`);
      }
      if (
        !Array.isArray(route.tokenPath) ||
        route.tokenPath.length !== route.poolIds.length + 1
      ) {
        throw new Error(`market ${spec.id} route ${route.id} has an invalid token path`);
      }
      const directPool =
        route.poolIds.length === 1
          ? pools.find(({ id }) => id === route.poolIds[0])
          : null;
      return Object.freeze({
        ...route,
        poolIds: Object.freeze([...route.poolIds]),
        tokenPath: Object.freeze([...route.tokenPath]),
        boundToLoadedLiquidity:
          directPool?.boundToLoadedLiquidity === true,
      });
    }),
  );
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

const streamWriteTails = new WeakMap();

function writeLine(stream, value) {
  const previous = streamWriteTails.get(stream) ?? Promise.resolve();
  const next = previous.then(async () => {
    if (!stream.write(`${json(value)}\n`)) await once(stream, "drain");
  });
  streamWriteTails.set(stream, next.catch(() => {}));
  return next;
}

async function closeStream(stream, completionStream = stream) {
  await streamWriteTails.get(stream);
  stream.end();
  await once(completionStream, "finish");
}

async function fundingCostBps(spec, provider) {
  if (spec.funding.protocol === "morpho") {
    if (spec.funding.expectedPremiumBps !== 0) {
      throw new Error(`market ${spec.id} configures a non-zero Morpho premium`);
    }
    return 0;
  }
  if (spec.funding.protocol !== "aave-v3") {
    throw new Error(`unsupported funding protocol ${spec.funding.protocol}`);
  }
  const pool = new Contract(spec.funding.poolAddress, AAVE_POOL_ABI, provider);
  const observed = Number(await pool.FLASHLOAN_PREMIUM_TOTAL());
  if (observed !== spec.funding.expectedPremiumBps) {
    throw new Error(
      `Aave flash premium changed for ${spec.id}: expected ${spec.funding.expectedPremiumBps}, received ${observed}`,
    );
  }
  return observed;
}

function fixedCost(spec, marketCount) {
  if (process.env.SHADOW_FIXED_COST_BASE_UNITS !== undefined) {
    if (marketCount !== 1) {
      throw new Error("SHADOW_FIXED_COST_BASE_UNITS requires exactly one market");
    }
    return nonNegativeBigInt(
      "SHADOW_FIXED_COST_BASE_UNITS",
      process.env.SHADOW_FIXED_COST_BASE_UNITS,
    );
  }
  if (spec.conservativeCost?.kind === "fixed-deposit-token") {
    return nonNegativeBigInt(
      `market ${spec.id} conservative fixed cost`,
      undefined,
      spec.conservativeCost.amount,
    );
  }
  if (spec.conservativeCost?.kind === "native-gas") {
    if ((spec.vaultSpec.expectedDepositTokenIndex ?? 1) !== 1) {
      throw new Error(`market ${spec.id} native gas cost is not token1-denominated`);
    }
    const gasUnits = positiveBigInt(
      "SHADOW_GAS_UNITS",
      process.env.SHADOW_GAS_UNITS,
      spec.conservativeGas?.units,
    );
    const gasPriceWei = positiveBigInt(
      "SHADOW_GAS_PRICE_WEI",
      process.env.SHADOW_GAS_PRICE_WEI,
      spec.conservativeGas?.gasPriceWei,
    );
    return gasUnits * gasPriceWei;
  }
  if (spec.conservativeCost === undefined) return 0n;
  throw new Error(`market ${spec.id} has no supported conservative cost model`);
}

function marketRuntime(
  spec,
  provider,
  premiumBps,
  configuredFixedCost,
  sharedPoolSnapshotLoaders,
  quoteOrigin,
) {
  const pools = exitPools(spec).map((pool) =>
    Object.freeze({ ...pool, ...(quoteOrigin ? { quoteOrigin } : {}) }),
  );
  const routes = exitRoutes(spec, pools);
  const vaultReplica = new IchiVaultReplica({
    provider,
    vaultSpec: Object.freeze({
      ...spec.vaultSpec,
      ...(quoteOrigin ? { quoteOrigin } : {}),
    }),
  });
  const exitPoolsReplica = createExitPoolReplicaSet({
    provider,
    pools,
    ...sharedPoolSnapshotLoaders,
  });
  const market = new IchiExitMarketReplicaSet({
    provider,
    vaultReplica,
    exitPoolsReplica,
    exitRoutes: routes,
    depositTokenIndex: spec.vaultSpec.expectedDepositTokenIndex ?? 1,
  });
  const matchesLog = createIchiMarketLogMatcher({
    vaultAddress: spec.vaultSpec.vaultAddress,
    sourcePoolAddress: spec.vaultSpec.sourcePoolAddress,
    sourcePluginAddress: spec.vaultSpec.sourcePluginAddress,
    sourcePluginBeaconAddress: spec.vaultSpec.sourcePluginBeaconAddress,
    feeAccrualFactoryAddress:
      spec.vaultSpec.feeAccrualModel?.vaultFactoryAddress,
    tokenAddresses: [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address],
    exitPoolAddresses: pools.map((pool) => pool.poolAddress),
  });
  return {
    spec,
    pools,
    routes,
    market,
    matchesLog,
    premiumBps,
    fixedCost: configuredFixedCost,
    fundingPrincipal: morphoPrincipal(spec),
    routeErrors: new Map(),
    stats: {
      marketId: spec.id,
      market: spec.name,
      blocks: 0,
      observations: 0,
      profitable: 0,
      marketLogBlocks: 0,
      marketLogs: 0,
      reloads: 0,
      lastBlock: null,
      lastError: null,
      routeQuoteFailures: 0,
      activeRouteErrors: 0,
      lastRouteError: null,
      fundingCapacityBaseUnits: null,
      fundingCapacityLimited: false,
      fundingCapacitySkips: 0,
      vaultDepositLimitBaseUnits: null,
      vaultDepositLimitSkips: 0,
    },
  };
}

const specs = marketIds(
  process.env.SHADOW_MARKET_IDS ?? process.env.SHADOW_MARKET_ID,
).map(canonicalShadowMarket);
const chainIds = new Set(specs.map((spec) => spec.chainId));
if (chainIds.size !== 1) {
  throw new Error("one canonical shadow process can only monitor one chain");
}
const chainId = specs[0].chainId;
const canonicalLogFilters = canonicalMarketLogFilters(specs);
const durationSeconds = positiveInteger(
  "SHADOW_DURATION_SECONDS",
  process.env.SHADOW_DURATION_SECONDS,
  3_600,
);
if (
  process.env.SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS !== undefined &&
  specs.length !== 1
) {
  throw new Error("SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS requires exactly one market");
}
const rpcUrls = configuredRpcUrls({ specs, kind: "rpc", scheme: "http" });
const wssUrls = configuredRpcUrls({ specs, kind: "wss", scheme: "wss://" });
const rpcRetryPlan = rpcEndpointRetryPlan(rpcUrls);
const wssRetryPlan = rpcEndpointRetryPlan(wssUrls);
const outputDirectory = path.resolve(
  process.env.SHADOW_OUTPUT_DIRECTORY ??
    `runs/${specs.map(({ id }) => id).join("+")}`,
);
mkdirSync(outputDirectory, { recursive: true });
const compressObservationsRaw = process.env.SHADOW_COMPRESS_OBSERVATIONS ?? "0";
if (compressObservationsRaw !== "0" && compressObservationsRaw !== "1") {
  throw new TypeError("SHADOW_COMPRESS_OBSERVATIONS must be 0 or 1");
}
const compressObservations = compressObservationsRaw === "1";
const observationFile = createWriteStream(path.join(
  outputDirectory,
  compressObservations ? "shadow.jsonl.gz" : "shadow.jsonl",
), {
  flags: "a",
});
const observations = compressObservations ? createGzip() : observationFile;
if (compressObservations) observations.pipe(observationFile);
const statuses = createWriteStream(path.join(outputDirectory, "status.jsonl"), {
  flags: "a",
});
const errors = createWriteStream(path.join(outputDirectory, "errors.jsonl"), {
  flags: "a",
});

const rpcTimeoutMs = positiveInteger(
  "SHADOW_RPC_TIMEOUT_MS",
  process.env.SHADOW_RPC_TIMEOUT_MS,
  30_000,
);
const rpcProviders = rpcUrls.map((url) => {
  const request = new FetchRequest(url);
  request.timeout = rpcTimeoutMs;
  return new JsonRpcProvider(request, chainId, {
    staticNetwork: true,
    batchMaxCount: 1,
  });
});
const provider = rpcProviders[0];
const quoteOrigin = getAddress(
  process.env.SHADOW_QUOTE_ORIGIN ?? DEFAULT_QUOTE_ORIGIN,
);
const sharedConcentratedLiquiditySnapshotLoader = createSharedSnapshotLoader({
  loadSnapshot: loadConcentratedLiquiditySnapshot,
  maximumConcurrency: positiveInteger(
    "SHADOW_BOOTSTRAP_POOL_CONCURRENCY",
    process.env.SHADOW_BOOTSTRAP_POOL_CONCURRENCY,
    2,
  ),
  cacheKey: ({
    poolAddress,
    protocol,
    blockTag,
    quoteOrigin: origin,
    wordRadius,
    multicallAddress,
  }) =>
    [
      getAddress(poolAddress).toLowerCase(),
      protocol,
      String(blockTag),
      origin ? getAddress(origin).toLowerCase() : "",
      String(wordRadius),
      multicallAddress ?? "",
    ].join(":"),
});
const sharedConstantProductSnapshotLoader = createSharedSnapshotLoader({
  loadSnapshot: loadConstantProductSnapshot,
  maximumConcurrency: positiveInteger(
    "SHADOW_BOOTSTRAP_POOL_CONCURRENCY",
    process.env.SHADOW_BOOTSTRAP_POOL_CONCURRENCY,
    2,
  ),
  cacheKey: ({
    poolAddress,
    protocol,
    blockTag,
    quoteOrigin: origin,
    expectedPoolCodeHash,
    expectedStable,
    feeMode,
    feeSourceAddress,
    expectedFeeSourceCodeHash,
    poolStyle,
    fixedFeePips,
    expectedFactoryAddress,
    inputTransferFee,
    multicallAddress,
  }) =>
    [
      getAddress(poolAddress).toLowerCase(),
      protocol,
      String(blockTag),
      origin ? getAddress(origin).toLowerCase() : "",
      String(expectedPoolCodeHash).toLowerCase(),
      String(expectedStable),
      String(feeMode),
      String(feeSourceAddress ?? "").toLowerCase(),
      String(expectedFeeSourceCodeHash ?? "").toLowerCase(),
      String(poolStyle ?? "solidly"),
      String(fixedFeePips ?? ""),
      String(expectedFactoryAddress ?? "").toLowerCase(),
      String(inputTransferFee?.mode ?? ""),
      String(inputTransferFee?.tokenAddress ?? "").toLowerCase(),
      multicallAddress ?? "",
    ].join(":"),
});
const sharedPoolSnapshotLoaders = Object.freeze({
  loadConcentratedLiquiditySnapshot: sharedConcentratedLiquiditySnapshotLoader,
  loadConstantProductSnapshot: sharedConstantProductSnapshotLoader,
});
const rpc = {
  total: 0,
  failed: 0,
  fallbackSuccesses: 0,
  lastEndpointIndex: null,
  configuredEndpoints: rpcUrls.length,
  byMethod: {},
};
const rpcSenders = rpcProviders.map((rpcProvider) =>
  rpcProvider.send.bind(rpcProvider),
);
provider.send = (method, params) =>
  sendWithRpcFallback({
    method,
    params,
    attemptPlan: rpcRetryPlan,
    senders: rpcSenders,
    onAttempt({ endpointIndex, failed }) {
      rpc.total += 1;
      rpc.byMethod[method] = (rpc.byMethod[method] ?? 0) + 1;
      rpc.lastEndpointIndex = endpointIndex;
      if (failed) rpc.failed += 1;
      else if (endpointIndex !== 0) rpc.fallbackSuccesses += 1;
    },
  });

const premiums = await Promise.all(
  specs.map((spec) => fundingCostBps(spec, provider)),
);
const markets = specs.map((spec, index) =>
  marketRuntime(
    spec,
    provider,
    premiums[index],
    fixedCost(spec, specs.length),
    sharedPoolSnapshotLoaders,
    quoteOrigin,
  ),
);
const maximumDepositOverride = process.env.SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS;
const dynamicFeeRefreshBlocks = positiveInteger(
  "SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS",
  process.env.SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS,
  60,
);
const dynamicFeeEventRefreshBlocks = positiveInteger(
  "SHADOW_DYNAMIC_FEE_EVENT_REFRESH_BLOCKS",
  process.env.SHADOW_DYNAMIC_FEE_EVENT_REFRESH_BLOCKS,
  1,
);
const fundingCapacityRefreshBlocks = positiveInteger(
  "SHADOW_FUNDING_CAPACITY_REFRESH_BLOCKS",
  process.env.SHADOW_FUNDING_CAPACITY_REFRESH_BLOCKS,
  60,
);
const maximumBackfillBlocks = positiveInteger(
  "SHADOW_MAXIMUM_BACKFILL_BLOCKS",
  process.env.SHADOW_MAXIMUM_BACKFILL_BLOCKS,
  16,
);
const dynamicPools = new Map();
for (const runtime of markets) {
  for (const pool of runtime.pools.filter(({ feeMode }) => feeMode)) {
    if (pool.feeMode === "fixed") continue;
    let feeReader;
    if (pool.feeMode === "dynamic") {
      feeReader = {
        target: pool.poolAddress,
        interface: V3_POOL_FEE_INTERFACE,
        functionName: "fee",
        args: Object.freeze([]),
        refreshOnPoolLog: true,
      };
    } else if (pool.model === "volatile-constant-product") {
      const reader = constantProductFeeReader(pool);
      feeReader = {
        ...reader,
        refreshOnPoolLog: false,
      };
    } else {
      throw new Error(`unsupported fee mode ${pool.feeMode} for pool ${pool.id}`);
    }
    const key = pool.poolAddress.toLowerCase();
    const existing = dynamicPools.get(key);
    if (
      existing &&
      (existing.pool.protocol !== pool.protocol ||
        existing.pool.feeMode !== pool.feeMode)
    ) {
      throw new Error(`dynamic pool ${pool.poolAddress} has conflicting descriptors`);
    }
    if (!existing) dynamicPools.set(key, { pool, feeReader, lastReadBlock: null });
  }
}
let fundingCapacities = new Map();
let fundingCapacityLastReadBlock = null;

let assembler = new CanonicalBlockAssembler();
let generation = 0;
let accepting = true;
let work = Promise.resolve();
let stopResolve;
const stop = new Promise((resolve) => {
  stopResolve = resolve;
});
const stats = {
  startedAt: new Date().toISOString(),
  sendsTransactions: false,
  compressedObservations: compressObservations,
  chainId,
  marketIds: specs.map(({ id }) => id),
  blocks: 0,
  gaps: 0,
  lastGapReason: null,
  errors: 0,
  staleWork: 0,
  connectionEpoch: 0,
  connections: 0,
  connectionEndpointIndex: null,
  configuredWssEndpoints: wssUrls.length,
  wireBytes: 0,
  signalEvents: {
    canonicalHead: 0,
    canonicalLog: 0,
  },
  lastBlock: null,
  lastError: null,
  backfills: 0,
  backfilledBlocks: 0,
  backfillFailures: 0,
  dynamicFeeBatches: 0,
  dynamicFeePoolReads: 0,
  fundingCapacityBatches: 0,
  fundingCapacityTokenReads: 0,
};

function statusSnapshot(kind) {
  return {
    observedAt: new Date().toISOString(),
    kind,
    ...stats,
    markets: markets.map(({ stats: marketStats }) => ({ ...marketStats })),
    rpc: { ...rpc, byMethod: { ...rpc.byMethod } },
    assembler: assembler.status(),
  };
}

function fail(error) {
  stats.errors += 1;
  stats.lastError = safeErrorMessage(error);
  stopResolve({ kind: "failed", error });
}

function enqueue(operation) {
  work = work.then(operation).catch(async (error) => {
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "fatal",
      error: safeErrorMessage(error),
    });
    fail(error);
  });
}

async function evaluate(runtime, block, logCount) {
  const startedAtMs = performance.now();
  const configuredMaximumDeposit = positiveBigInt(
    "SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS",
    maximumDepositOverride,
    runtime.spec.sizing.maximumDeposit,
  );
  const fundingCapacity = runtime.fundingPrincipal
    ? fundingCapacities.get(runtime.fundingPrincipal.key)
    : null;
  if (runtime.fundingPrincipal && fundingCapacity === undefined) {
    throw new Error(`missing Morpho principal capacity for ${runtime.spec.id}`);
  }
  const maximumDeposit =
    fundingCapacity !== null && fundingCapacity < configuredMaximumDeposit
      ? fundingCapacity
      : configuredMaximumDeposit;
  runtime.stats.fundingCapacityBaseUnits = fundingCapacity;
  runtime.stats.fundingCapacityLimited = maximumDeposit < configuredMaximumDeposit;
  if (maximumDeposit < runtime.spec.sizing.minimumDeposit) {
    runtime.stats.observations += 1;
    runtime.stats.fundingCapacitySkips += 1;
    await writeLine(observations, {
      observedAt: new Date().toISOString(),
      sendsTransactions: false,
      marketId: runtime.spec.id,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      marketLogCount: logCount,
      fundingCapacityBaseUnits: fundingCapacity,
      configuredMaximumDepositBaseUnits: configuredMaximumDeposit,
      fundingCapacityLimited: true,
      locallyProfitable: false,
      skippedReason: "funding-capacity-below-minimum",
      evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
      routeCandidates: [],
      routeErrors: [],
    });
    return;
  }
  const marketView = runtime.market.readView();
  const depositTokenIndex = runtime.spec.vaultSpec.expectedDepositTokenIndex ?? 1;
  const vaultDepositLimit =
    depositTokenIndex === 0
      ? marketView.vaultSnapshot.deposit0Max
      : marketView.vaultSnapshot.deposit1Max;
  if (typeof vaultDepositLimit !== "bigint" || vaultDepositLimit < 0n) {
    throw new Error(`invalid Vault deposit limit for ${runtime.spec.id}`);
  }
  runtime.stats.vaultDepositLimitBaseUnits = vaultDepositLimit;
  if (vaultDepositLimit <= runtime.spec.sizing.minimumDeposit) {
    runtime.stats.observations += 1;
    runtime.stats.vaultDepositLimitSkips += 1;
    await writeLine(observations, {
      observedAt: new Date().toISOString(),
      sendsTransactions: false,
      marketId: runtime.spec.id,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      marketLogCount: logCount,
      fundingCapacityBaseUnits: fundingCapacity,
      configuredMaximumDepositBaseUnits: configuredMaximumDeposit,
      fundingCapacityLimited: maximumDeposit < configuredMaximumDeposit,
      vaultDepositLimitBaseUnits: vaultDepositLimit,
      locallyProfitable: false,
      skippedReason: "vault-deposit-limit-below-minimum",
      evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
      routeCandidates: [],
      routeErrors: [],
    });
    return;
  }
  const routeResults = await Promise.allSettled(
    runtime.routes.map(async (route) => ({
      poolId: route.id,
      route,
      plan: await planLocalIchiExitCandidate({
        marketView,
        depositTokenIndex,
        minimumDeposit: runtime.spec.sizing.minimumDeposit,
        maximumDeposit,
        depositResolution: runtime.spec.sizing.depositResolution,
        minimumNetProfit: 1n,
        fixedCostDepositToken: runtime.fixedCost,
        proportionalCostBps: runtime.premiumBps,
        poolId: route.id,
        quoteCapacityFromError:
          route.boundToLoadedLiquidity === true
            ? (error) =>
                error?.name === "IncompleteTickSnapshot"
                  ? error.maximumAmountIn
                  : null
            : null,
      }),
    })),
  );
  const routePlans = [];
  const routeErrors = [];
  for (let index = 0; index < routeResults.length; index += 1) {
    const route = runtime.routes[index];
    const result = routeResults[index];
    if (result.status === "fulfilled") {
      routePlans.push(result.value);
      if (runtime.routeErrors.delete(route.id)) {
        await writeLine(errors, {
          observedAt: new Date().toISOString(),
          kind: "route-quote-recovered",
          marketId: runtime.spec.id,
          poolId: route.id,
          blockNumber: block.number,
        });
      }
      continue;
    }
    const message = safeErrorMessage(result.reason);
    runtime.stats.routeQuoteFailures += 1;
    runtime.stats.lastRouteError = message;
    routeErrors.push({ poolId: route.id, error: message });
    if (runtime.routeErrors.get(route.id) !== message) {
      runtime.routeErrors.set(route.id, message);
      await writeLine(errors, {
        observedAt: new Date().toISOString(),
        kind: "route-quote-failed",
        marketId: runtime.spec.id,
        poolId: route.id,
        blockNumber: block.number,
        error: message,
      });
    }
  }
  runtime.stats.activeRouteErrors = runtime.routeErrors.size;
  if (routePlans.length === 0) {
    throw new Error(`all exit routes failed for market ${runtime.spec.id}`);
  }
  routePlans.sort((left, right) => {
    const difference =
      right.plan.localNetProfitBaseUnits - left.plan.localNetProfitBaseUnits;
    if (difference === 0n) return left.poolId.localeCompare(right.poolId);
    return difference > 0n ? 1 : -1;
  });
  const selected = routePlans[0];
  runtime.stats.observations += 1;
  if (selected.plan.locallyProfitable) runtime.stats.profitable += 1;
  await writeLine(observations, {
    observedAt: new Date().toISOString(),
    sendsTransactions: false,
    marketId: runtime.spec.id,
    blockNumber: block.number,
    blockHash: block.hash,
    blockTimestamp: block.timestamp,
    marketLogCount: logCount,
    fundingCapacityBaseUnits: fundingCapacity,
    configuredMaximumDepositBaseUnits: configuredMaximumDeposit,
    fundingCapacityLimited: maximumDeposit < configuredMaximumDeposit,
    exitPoolId: selected.poolId,
    exitFeePips: selected.plan.marketFingerprint.exitFeePips,
    exitRoutePoolIds: selected.route.poolIds,
    exitRouteFeePips: selected.plan.marketFingerprint.exitRouteFeePips,
    candidateDepositBaseUnits: selected.plan.candidate.amount,
    candidateDeposit: selected.plan.candidate.display,
    depositTokenIndex: selected.plan.depositTokenIndex,
    pairedTokenSoldBaseUnits: selected.plan.pairedTokenSoldBaseUnits,
    swapOutputBaseUnits: selected.plan.swapOutputBaseUnits,
    grossProfitBaseUnits: selected.plan.localGrossProfitBaseUnits,
    estimatedCostBaseUnits: selected.plan.localEstimatedCostBaseUnits,
    estimatedNetProfitBaseUnits: selected.plan.localNetProfitBaseUnits,
    locallyProfitable: selected.plan.locallyProfitable,
    quoteCalls: routePlans.reduce((sum, { plan }) => sum + plan.quoteCalls, 0),
    quoteCapacityLimited: selected.plan.quoteCapacityLimited,
    quoteCapacityFailures: routePlans.reduce(
      (sum, { plan }) => sum + plan.quoteCapacityFailures,
      0,
    ),
    plannerLatencyMs: routePlans.reduce(
      (sum, { plan }) => sum + plan.plannerLatencyMs,
      0,
    ),
    evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
    routeCandidates: routePlans.map(({ poolId, route, plan }) => ({
      poolId,
      exitFeePips: plan.marketFingerprint.exitFeePips,
      exitRoutePoolIds: route.poolIds,
      exitRouteFeePips: plan.marketFingerprint.exitRouteFeePips,
      candidateDepositBaseUnits: plan.candidate.amount,
      grossProfitBaseUnits: plan.localGrossProfitBaseUnits,
      estimatedNetProfitBaseUnits: plan.localNetProfitBaseUnits,
      locallyProfitable: plan.locallyProfitable,
      effectiveMaximumDepositBaseUnits:
        plan.effectiveMaximumDepositBaseUnits,
      quoteCapacityLimited: plan.quoteCapacityLimited,
      quoteCapacityFailures: plan.quoteCapacityFailures,
    })),
    routeErrors,
  });
}

function refreshedFeesFor(runtime, feesByAddress) {
  const result = new Map();
  for (const pool of runtime.pools) {
    const fee = feesByAddress.get(pool.poolAddress.toLowerCase());
    if (fee !== undefined) result.set(pool.id, fee);
  }
  return result.size === 0 ? null : result;
}

async function readDynamicFees(block, logs) {
  if (dynamicPools.size === 0) return new Map();
  const logAddresses = new Set(logs.map(({ address }) => address.toLowerCase()));
  const due = [...dynamicPools.entries()].filter(([address, state]) => {
    const distance =
      state.lastReadBlock === null
        ? dynamicFeeRefreshBlocks
        : block.number - state.lastReadBlock;
    return (
      distance >= dynamicFeeRefreshBlocks ||
      (state.feeReader.refreshOnPoolLog &&
        logAddresses.has(address) &&
        distance >= dynamicFeeEventRefreshBlocks)
    );
  });
  if (due.length === 0) return new Map();
  const reads = await readMulticall3({
    provider,
    blockTag: block.number,
    from: quoteOrigin,
    requests: due.map(([, { pool, feeReader }]) => ({
      target: feeReader.target,
      interface: feeReader.interface,
      functionName: feeReader.functionName,
      args: feeReader.args,
    })),
  });
  const result = new Map();
  for (let index = 0; index < due.length; index += 1) {
    const [address, state] = due[index];
    const fee = requireValidFeePips(
      state.feeReader.normalize
        ? state.feeReader.normalize(reads[index][0])
        : Number(reads[index][0]),
      `dynamic pool ${state.pool.id}`,
    );
    state.lastReadBlock = block.number;
    result.set(address, fee);
  }
  stats.dynamicFeeBatches += 1;
  stats.dynamicFeePoolReads += due.length;
  return result;
}

async function refreshFundingCapacities(blockNumber, force = false) {
  if (!markets.some(({ fundingPrincipal }) => fundingPrincipal)) return;
  const distance =
    fundingCapacityLastReadBlock === null
      ? fundingCapacityRefreshBlocks
      : blockNumber - fundingCapacityLastReadBlock;
  if (!force && distance < fundingCapacityRefreshBlocks) return;
  fundingCapacities = await readMorphoPrincipalCapacities({
    provider,
    specs,
    blockTag: blockNumber,
    from: quoteOrigin,
  });
  fundingCapacityLastReadBlock = blockNumber;
  stats.fundingCapacityBatches += 1;
  stats.fundingCapacityTokenReads += fundingCapacities.size;
}

async function applyMarketBlock(
  runtime,
  event,
  eventGeneration,
  feesByAddress,
) {
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  const marketLogs = event.logs.filter(runtime.matchesLog);
  try {
    await runtime.market.commitBlock({
      block: event.block,
      logs: marketLogs,
      feePipsByPool: refreshedFeesFor(runtime, feesByAddress),
    });
  } catch (error) {
    const message = safeErrorMessage(error);
    runtime.stats.reloads += 1;
    runtime.stats.lastError = message;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "canonical-reload",
      marketId: runtime.spec.id,
      blockNumber: event.block.number,
      reason: message,
    });
    await runtime.market.bootstrap(event.block.number);
  }
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  runtime.stats.blocks += 1;
  runtime.stats.lastBlock = event.block.number;
  runtime.stats.marketLogs += marketLogs.length;
  if (marketLogs.length > 0) runtime.stats.marketLogBlocks += 1;
  await evaluate(runtime, event.block, marketLogs.length);
}

async function applyBlock(event, eventGeneration) {
  const [feesByAddress] = await Promise.all([
    readDynamicFees(event.block, event.logs),
    refreshFundingCapacities(event.block.number),
  ]);
  const results = await Promise.allSettled(
    markets.map((runtime) =>
      applyMarketBlock(runtime, event, eventGeneration, feesByAddress),
    ),
  );
  const failures = results
    .map((result, index) => ({ result, marketId: markets[index].spec.id }))
    .filter(({ result }) => result.status === "rejected");
  if (failures.length > 0) {
    throw new Error(
      failures
        .map(
          ({ result, marketId }) =>
            `${marketId}: ${safeErrorMessage(result.reason)}`,
        )
        .join("; "),
    );
  }
  stats.blocks += 1;
  stats.lastBlock = event.block.number;
}

async function bootstrapMarkets(blockTag) {
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve bootstrap block ${blockTag}`);
  await Promise.all([
    ...markets.map(({ market }) => market.bootstrap(block.number)),
    refreshFundingCapacities(block.number, true),
  ]);
  for (const { spec, market } of markets) {
    const status = market.status();
    if (
      status.blockNumber !== block.number ||
      status.blockHash.toLowerCase() !== block.hash.toLowerCase()
    ) {
      throw new Error(`market ${spec.id} bootstrapped at a different block`);
    }
  }
  for (const state of dynamicPools.values()) state.lastReadBlock = block.number;
  return block;
}

function scheduleFullRecovery(reason, countGap = true) {
  if (!accepting) return;
  if (countGap) stats.gaps += 1;
  stats.lastGapReason = reason;
  generation += 1;
  const recoveryGeneration = generation;
  assembler = new CanonicalBlockAssembler();
  enqueue(async () => {
    if (recoveryGeneration !== generation) return;
    for (const runtime of markets) runtime.stats.reloads += 1;
    const block = await bootstrapMarkets("latest");
    dispatch(
      assembler.anchor({ number: block.number, hash: block.hash }),
      recoveryGeneration,
    );
  });
}

async function backfillCanonicalGap(event, eventGeneration) {
  try {
    const loaded = await loadCanonicalGapBackfill({
      provider,
      filters: canonicalLogFilters,
      previousIdentity: event.previousIdentity,
      nextIdentity: event.nextIdentity,
      maximumBlocks: maximumBackfillBlocks,
    });
    if (eventGeneration !== generation) return;
    const pending = assembler.status().pendingBackfill;
    if (pending?.requestId !== event.requestId) return;
    const emitted = [];
    for (const { logs } of loaded) {
      for (const log of logs) {
        emitted.push(
          ...assembler.acceptEvent({ kind: "canonical-log", payload: log }),
        );
      }
    }
    for (const { block } of [...loaded].reverse()) {
      emitted.push(
        ...assembler.acceptEvent({ kind: "canonical-head", head: block }),
      );
    }
    stats.backfills += 1;
    stats.backfilledBlocks += loaded.length;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "canonical-backfill",
      fromBlock: event.fromBlock,
      toBlock: event.toBlock,
      blocks: loaded.length,
    });
    dispatch(emitted, eventGeneration);
  } catch (error) {
    if (eventGeneration !== generation) return;
    stats.backfillFailures += 1;
    const message = `canonical backfill failed: ${safeErrorMessage(error)}`;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "canonical-backfill-failed",
      fromBlock: event.fromBlock,
      toBlock: event.toBlock,
      error: message,
    });
    scheduleFullRecovery(message, false);
  }
}

function dispatch(events, eventGeneration = generation) {
  if (!accepting || events.length === 0) return;
  const gap = events.find((event) => event.kind === "gap");
  if (gap) {
    scheduleFullRecovery(gap.reason);
    return;
  }
  for (const event of events) {
    if (event.kind === "canonical-block") {
      enqueue(() => applyBlock(event, eventGeneration));
    } else if (event.kind === "canonical-backfill") {
      stats.gaps += 1;
      stats.lastGapReason = event.reason;
      enqueue(() => backfillCanonicalGap(event, eventGeneration));
    }
  }
}

const source = new ReconnectingWebSocketSource({
  label: `chain ${chainId} canonical stream`,
  sourceFactory: ({ failedAttempts = 0 } = {}) => {
    const endpoint = wssRetryPlan[Math.min(failedAttempts, wssRetryPlan.length - 1)];
    return new CanonicalLogsWebSocketSource({
      url: endpoint.url,
      logFilters: canonicalLogFilters,
      maximumHeadSilenceMs: positiveInteger(
        "SHADOW_MAXIMUM_HEAD_SILENCE_MS",
        process.env.SHADOW_MAXIMUM_HEAD_SILENCE_MS,
        15_000,
      ),
    });
  },
  maximumReconnectAttempts: positiveInteger(
    "SHADOW_MAXIMUM_RECONNECT_ATTEMPTS",
    process.env.SHADOW_MAXIMUM_RECONNECT_ATTEMPTS,
    wssRetryPlan.length - 1,
  ),
});

await source.start({
  onEvent(event) {
    if (!accepting) return;
    if (Number.isInteger(event.wireBytes)) stats.wireBytes += event.wireBytes;
    if (event.stream === "canonical-head") stats.signalEvents.canonicalHead += 1;
    if (event.stream === "canonical-log") stats.signalEvents.canonicalLog += 1;
    if (event.kind === "gap") {
      dispatch([{ kind: "gap", reason: event.reason }]);
      return;
    }
    dispatch(assembler.acceptEvent(event));
  },
  onConnection(connection) {
    stats.connections += 1;
    stats.connectionEpoch = connection.epoch;
    stats.connectionEndpointIndex =
      wssRetryPlan[
        Math.min(connection.failedAttempts, wssRetryPlan.length - 1)
      ].endpointIndex;
  },
  onDisconnect(error) {
    fail(error);
  },
});

const bootstrapStartedAtMs = performance.now();
const initial = await bootstrapMarkets("latest");
dispatch(assembler.anchor({ number: initial.number, hash: initial.hash }));
stats.bootstrapLatencyMs = Number(
  (performance.now() - bootstrapStartedAtMs).toFixed(3),
);
stats.initialBlock = initial.number;

const statusTimer = setInterval(() => {
  enqueue(() => writeLine(statuses, statusSnapshot("periodic")));
}, 60_000);

const timeout = setTimeout(
  () => stopResolve({ kind: "finished" }),
  durationSeconds * 1_000,
);
const onSignal = (signal) => stopResolve({ kind: "stopped", signal });
process.once("SIGINT", onSignal);
process.once("SIGTERM", onSignal);
const outcome = await stop;
accepting = false;
clearTimeout(timeout);
clearInterval(statusTimer);
source.stop();
await work;
for (const rpcProvider of rpcProviders) rpcProvider.destroy();
stats.finishedAt = new Date().toISOString();
await writeLine(statuses, {
  ...statusSnapshot(outcome.kind),
  signal: outcome.signal ?? null,
});
await Promise.all([
  closeStream(observations, observationFile),
  closeStream(statuses),
  closeStream(errors),
]);
console.log(json(statusSnapshot(outcome.kind)));
if (outcome.kind === "failed") process.exitCode = 2;
