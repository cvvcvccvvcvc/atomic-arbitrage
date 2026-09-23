import { once } from "node:events";
import { createWriteStream, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createGzip } from "node:zlib";

import { FetchRequest, getAddress, Interface, JsonRpcProvider } from "ethers";

import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";
import { CanonicalLogsWebSocketSource } from "../src/adapters/evm/canonicalLogsWebSocketSource.js";
import { CanonicalLogsHttpPollingSource } from "../src/adapters/evm/canonicalLogsHttpPollingSource.js";
import { ReconnectingWebSocketSource } from "../src/adapters/evm/reconnectingWebSocketSource.js";
import { bootstrapCanonicalMarketBatch } from "../src/app/services/bootstrapCanonicalMarketBatch.js";
import { CanonicalBlockAssembler } from "../src/app/services/canonicalBlockAssembler.js";
import { executeOpportunityBatch } from "../src/app/services/executionOpportunityOrchestrator.js";
import { exactAuditProfileBinding } from "../src/app/services/exactAuditProfile.js";
import { createExitPoolReplicaSet } from "../src/app/services/createExitPoolReplicaSet.js";
import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";
import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";
import { LatestOnlyAsyncRunner } from "../src/app/services/latestOnlyAsyncRunner.js";
import {
  planLocalIchiEntrySwapCandidate,
  planLocalIchiExitCandidate,
  planLocalIchiParallelExitCandidate,
} from "../src/app/services/planLocalIchiPancakeCandidate.js";
import { canonicalShadowMarket } from "../src/config/markets/index.js";
import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";
import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadBalancerWeightedSnapshot } from "../src/adapters/evm/loadBalancerWeightedSnapshot.js";
import { loadBalancerGyroEclpSnapshot } from "../src/adapters/evm/loadBalancerGyroEclpSnapshot.js";
import {
  constantProductFeeReader,
  requireValidFeePips,
} from "../src/adapters/evm/constantProductFeeReader.js";
import { loadCanonicalGapBackfill } from "../src/adapters/evm/loadCanonicalGapBackfill.js";
import { createSharedSnapshotLoader } from "../src/app/services/sharedSnapshotLoader.js";
import { MinimumQuoteCapacityExceeded } from "../src/domain/minimumQuoteCapacityExceeded.js";
import { FlarePoolFlashCandidateAuditor } from "../src/app/services/flarePoolFlashCandidateAuditor.js";
import { BaseMorphoCandidateAuditor } from "../src/app/services/baseMorphoCandidateAuditor.js";
import { BscPoolFlashCandidateAuditor } from "../src/app/services/bscPoolFlashCandidateAuditor.js";
import { SonicPoolFlashCandidateAuditor } from "../src/app/services/sonicPoolFlashCandidateAuditor.js";
import { CitreaPoolFlashCandidateAuditor } from "../src/app/services/citreaPoolFlashCandidateAuditor.js";
import { InkPoolFlashCandidateAuditor } from "../src/app/services/inkPoolFlashCandidateAuditor.js";
import { CanonicalMorphoV3CandidateAuditor } from "../src/app/services/canonicalMorphoV3CandidateAuditor.js";
import {
  priceOpStackExecutionGas,
  supportsOpStackExecutionGasPricing,
} from "../src/adapters/evm/priceOpStackExecutionGas.js";
import {
  priceDirectWrappedNativeExecutionGas,
  priceReviewedWrappedNativeExecutionGas,
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../src/adapters/evm/priceDirectWrappedNativeExecutionGas.js";
import {
  morphoV3ExecutorArtifactName,
  morphoV3ExecutorConfiguration,
  supportsMorphoV3Candidate,
} from "../src/config/morphoV3ExecutorBindings.js";
import { canonicalMarketLogFilters } from "../src/adapters/evm/canonicalMarketLogFilters.js";
import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  createManifestDeployedExecutorPreparer,
  parseExecutorDeploymentManifest,
} from "../src/adapters/evm/manifestDeployedExecutor.js";
import {
  isRetryableCanonicalReadError,
  sendWithRpcFallback,
} from "../src/adapters/evm/sendWithRpcFallback.js";
import {
  configuredExplicitRpcUrls,
  configuredRpcUrls,
} from "../src/config/configuredRpcUrls.js";
import { rpcEndpointRetryPlan } from "../src/config/rpcEndpointRetryPlan.js";
import {
  readFlashFundingCapacities,
  resolveFlashFundingCandidates,
} from "../src/adapters/evm/readFlashFundingCapacities.js";
import { isIchiDepositTemporarilyBlocked } from "../src/domain/ichiImmediateExit.js";

const V3_POOL_FEE_INTERFACE = new Interface([
  "function fee() view returns(uint24)",
]);
const BALANCER_GYRO_INTERFACE = new Interface([
  "function getTokenRates() view returns(uint256 rate0,uint256 rate1)",
]);
const DEFAULT_QUOTE_ORIGIN = "0x1000000000000000000000000000000000000001";

function positiveInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative integer`);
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
  const configured = spec.exitPools ?? (spec.exitPool ? [spec.exitPool] : []);
  const pools = [...configured, ...(spec.auxiliaryPools ?? [])];
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new Error(`market ${spec.id} must define at least one exit pool`);
  }
  return [
    ...new Map(pools.map((pool) => [pool.poolAddress.toLowerCase(), pool])).values(),
  ];
}

function exitRoutes(spec, pools) {
  const depositTokenIndex = spec.vaultSpec.expectedDepositTokenIndex ?? 1;
  const tokens = [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address];
  const pairedToken = tokens[1 - depositTokenIndex];
  const depositToken = tokens[depositTokenIndex];
  const exitPoolSpecs =
    spec.exitPools ?? (spec.exitPool ? [spec.exitPool] : []);
  const configured =
    spec.exitRoutes ??
    spec.routes ??
    exitPoolSpecs.map((pool) => ({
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
        throw new Error(
          `market ${spec.id} has duplicate exit route ${route.id}`,
        );
      }
      routeIds.add(route.id);
      if (
        !Array.isArray(route.poolIds) ||
        route.poolIds.length === 0 ||
        route.poolIds.some((poolId) => !poolIds.has(poolId))
      ) {
        throw new Error(
          `market ${spec.id} route ${route.id} references unknown pools`,
        );
      }
      if (
        !Array.isArray(route.tokenPath) ||
        route.tokenPath.length !== route.poolIds.length + 1
      ) {
        throw new Error(
          `market ${spec.id} route ${route.id} has an invalid token path`,
        );
      }
      const directPool =
        route.poolIds.length === 1
          ? pools.find(({ id }) => id === route.poolIds[0])
          : null;
      return Object.freeze({
        ...route,
        poolIds: Object.freeze([...route.poolIds]),
        tokenPath: Object.freeze([...route.tokenPath]),
        boundToLoadedLiquidity: directPool?.boundToLoadedLiquidity === true,
      });
    }),
  );
}

function parallelExits(spec, routes) {
  const configured = spec.parallelExits ?? [];
  if (!Array.isArray(configured)) {
    throw new Error(`market ${spec.id} parallelExits must be an array`);
  }
  const routesById = new Map(routes.map((route) => [route.id, route]));
  return Object.freeze(
    configured.map((split) => {
      const primary = routesById.get(split.primaryRouteId);
      const secondary = routesById.get(split.secondaryRouteId);
      if (
        !split?.id ||
        !primary ||
        !secondary ||
        primary.poolIds.length !== 1 ||
        secondary.poolIds.length !== 1 ||
        primary.tokenPath[0] !== secondary.tokenPath[0] ||
        primary.tokenPath.at(-1) !== secondary.tokenPath.at(-1)
      ) {
        throw new Error(`market ${spec.id} has an invalid parallel exit`);
      }
      return Object.freeze({
        id: split.id,
        kind: "parallel-split",
        primaryPoolId: primary.poolIds[0],
        secondaryPoolId: secondary.poolIds[0],
        poolIds: Object.freeze([primary.poolIds[0], secondary.poolIds[0]]),
        tokenPath: primary.tokenPath,
        boundToLoadedLiquidity:
          primary.boundToLoadedLiquidity === true &&
          secondary.boundToLoadedLiquidity === true,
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

function exactAuditObservation(audit) {
  if (!audit) return null;
  return {
    auditable: audit.auditable ?? true,
    executable: audit.executable,
    gasProfitable: audit.gasProfitable,
    reason: audit.reason,
    reused: audit.reused,
    gasPriceWei: audit.gasPriceWei ?? null,
    estimatedExecutionGas: audit.estimate?.executionGas ?? null,
    gasLimit: audit.gasLimit ?? null,
    gasLimitSource: audit.gasLimitSource ?? null,
    maximumNativeGasCost: audit.maximumNativeGasCost ?? null,
    additionalNativeCostWei: audit.additionalNativeCostWei ?? null,
    maximumTotalNativeCost: audit.maximumTotalNativeCost ?? null,
    maximumGasCostDepositToken: audit.maximumGasCostDepositToken ?? null,
    transactionMinimumProfit: audit.transactionMinimumProfit ?? null,
    exactProfitBaseUnits: audit.exact?.profit ?? null,
    exactNetAfterMaximumGas: audit.exactNetAfterMaximumGas ?? null,
    exactBlockNumber: audit.exactBlockNumber ?? null,
    exactBlockHash: audit.exactBlockHash ?? null,
    configuredRouteId: audit.configuredRouteId ?? null,
    executorMode: audit.executorMode ?? null,
    executorAddress: audit.executorAddress ?? null,
    runtimeHash: audit.runtimeHash ?? null,
    preparationLatencyMs: audit.preparationLatencyMs ?? null,
    estimateRpcLatencyMs: audit.estimate?.rpcLatencyMs ?? null,
    exactRpcLatencyMs: audit.exact?.rpcLatencyMs ?? null,
    estimateRevert: audit.estimate?.revert ?? null,
    exactRevert: audit.exact?.revert ?? null,
  };
}

const streamWriteTails = new WeakMap();

function writeLine(stream, value) {
  const previous = streamWriteTails.get(stream) ?? Promise.resolve();
  const next = previous.then(async () => {
    if (!stream.write(`${json(value)}\n`)) await once(stream, "drain");
  });
  streamWriteTails.set(
    stream,
    next.catch(() => {}),
  );
  return next;
}

async function closeStream(stream, completionStream = stream) {
  await streamWriteTails.get(stream);
  stream.end();
  await once(completionStream, "finish");
}

function fixedCost(spec, marketCount) {
  if (process.env.SHADOW_FIXED_COST_BASE_UNITS !== undefined) {
    if (marketCount !== 1) {
      throw new Error(
        "SHADOW_FIXED_COST_BASE_UNITS requires exactly one market",
      );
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
      throw new Error(
        `market ${spec.id} native gas cost is not token1-denominated`,
      );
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
  fundingCandidates,
  configuredFixedCost,
  sharedPoolSnapshotLoaders,
  quoteOrigin,
) {
  const pools = exitPools(spec).map((pool) =>
    Object.freeze({ ...pool, ...(quoteOrigin ? { quoteOrigin } : {}) }),
  );
  const routes = exitRoutes(spec, pools);
  const splits = parallelExits(spec, routes);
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
    tokenAddresses: [
      spec.vaultSpec.token0Address,
      spec.vaultSpec.token1Address,
    ],
    exitPoolAddresses: pools.flatMap((pool) =>
      [pool.poolAddress, pool.vaultAddress].filter(Boolean),
    ),
  });
  return {
    spec,
    pools,
    routes,
    splits,
    market,
    matchesLog,
    fundingCandidates,
    fixedCost: configuredFixedCost,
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
      routeCapacitySkips: 0,
      activeRouteErrors: 0,
      lastRouteError: null,
      fundingCapacityBaseUnits: null,
      fundingCapacityLimited: false,
      fundingCapacitySkips: 0,
      selectedFundingId: null,
      selectedFundingFeeBps: null,
      vaultDepositLimitBaseUnits: null,
      vaultDepositLimitSkips: 0,
      vaultDepositGuardSkips: 0,
      exactAudits: 0,
      exactAuditReuses: 0,
      exactGasProfitable: 0,
      exactAuditFailures: 0,
      lastExactAuditError: null,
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
const canonicalTransport =
  process.env.SHADOW_CANONICAL_TRANSPORT ??
  ((specs[0].providerEnvironment?.wss ?? []).length > 0 ? "wss" : "http-poll");
if (canonicalTransport !== "wss" && canonicalTransport !== "http-poll") {
  throw new Error("SHADOW_CANONICAL_TRANSPORT must be wss or http-poll");
}
const multicallAddresses = specs.map(
  ({ vaultSpec }) => vaultSpec.multicallAddress,
);
if (!multicallAddresses.every((value) => Object.is(value, multicallAddresses[0]))) {
  throw new Error("all markets must use the same Multicall3 transport");
}
const multicallAddress = multicallAddresses[0];
const exactAuditProfile = process.env.SHADOW_EXACT_AUDIT_PROFILE;
let exactCandidateAuditor = null;
let exactRpcClient = null;
let executorDeploymentManifest = null;
let executionOpportunityHandler = null;
let executionRunner = null;
let executionProjectionRunner = null;
const exactRpc = {
  enabled: false,
  total: 0,
  failed: 0,
  fallbackSuccesses: 0,
  lastEndpointIndex: null,
  configuredEndpoints: 0,
  byMethod: {},
};
if (exactAuditProfile !== undefined) {
  const profileBinding = exactAuditProfileBinding(exactAuditProfile, chainId);
  const isFlare = exactAuditProfile === "flare-pool-flash";
  const isBase = exactAuditProfile === "base-morpho-pancake";
  const isBsc = exactAuditProfile === "bsc-aave-pancake";
  const isSonic = exactAuditProfile === "sonic-silo-shadow";
  const isCitrea = exactAuditProfile === "citrea-algebra-path";
  const isInk = exactAuditProfile === "ink-pool-flash";
  const isCanonicalMorphoV3 = exactAuditProfile === "canonical-morpho-v3";
  const exactRpcUrls = configuredExplicitRpcUrls({
    primaryName: "SHADOW_EXACT_RPC_URL",
    fallbackName: "SHADOW_EXACT_RPC_FALLBACK_URLS",
    scheme: "http",
  });
  if (isBase && (specs.length !== 1 || specs[0].id !== "base-usdc-weth")) {
    throw new Error("base-morpho-pancake exact audit requires only base-usdc-weth");
  }
  const artifactNames = profileBinding.artifactNames;
  const artifactName = artifactNames[0];
  const artifacts = new Map(
    artifactNames.map((name) => [
      name,
      JSON.parse(
        readFileSync(
          new URL(
            `../artifacts/contracts/${name}.sol/${name}.json`,
            import.meta.url,
          ),
        ),
      ),
    ]),
  );
  const artifact = artifacts.get(artifactNames[0]);
  const artifactNameForCandidate = profileBinding.selectsArtifactForCandidate
    ? morphoV3ExecutorArtifactName
    : null;
  const exactTimeoutMs = positiveInteger(
      "SHADOW_EXACT_RPC_TIMEOUT_MS",
      process.env.SHADOW_EXACT_RPC_TIMEOUT_MS,
      15_000,
    );
  const exactHttpClients = exactRpcUrls.map(
    (url) => new HttpJsonRpcClient({ url, timeoutMs: exactTimeoutMs }),
  );
  const exactAttemptPlan = rpcEndpointRetryPlan(exactRpcUrls);
  exactRpcClient = {
    async request(method, params, options) {
      return sendWithRpcFallback({
        method,
        params,
        attemptPlan: exactAttemptPlan,
        senders: exactHttpClients.map(
          (client) => (rpcMethod, rpcParams) =>
            client.request(rpcMethod, rpcParams, options),
        ),
        onAttempt({ endpointIndex, failed }) {
          exactRpc.total += 1;
          exactRpc.byMethod[method] = (exactRpc.byMethod[method] ?? 0) + 1;
          exactRpc.lastEndpointIndex = endpointIndex;
          if (failed) exactRpc.failed += 1;
          else if (endpointIndex !== 0) exactRpc.fallbackSuccesses += 1;
        },
      });
    },
  };
  exactRpc.enabled = true;
  exactRpc.configuredEndpoints = exactRpcUrls.length;
  const commonExactOptions = {
    rpcClient: exactRpcClient,
    executorArtifact: artifact,
    ...(artifactNameForCandidate === null
      ? {}
      : {
          executorArtifactForCandidate: (input) =>
            artifacts.get(artifactNameForCandidate(input)),
        }),
    gasLimitMultiplierBps: positiveBigInt(
      "SHADOW_EXACT_GAS_LIMIT_MULTIPLIER_BPS",
      process.env.SHADOW_EXACT_GAS_LIMIT_MULTIPLIER_BPS,
      12_000n,
    ),
    refreshBlocks: positiveInteger(
      "SHADOW_EXACT_REFRESH_BLOCKS",
      process.env.SHADOW_EXACT_REFRESH_BLOCKS,
      60,
    ),
  };
  const manifestFile = process.env.SHADOW_EXECUTOR_MANIFEST_FILE;
  if (manifestFile !== undefined) {
    const manifest = parseExecutorDeploymentManifest(
      JSON.parse(readFileSync(path.resolve(manifestFile), "utf8")),
      chainId,
    );
    executorDeploymentManifest = manifest;
    commonExactOptions.prepare = createManifestDeployedExecutorPreparer({
      manifest,
      ...(artifactNameForCandidate === null
        ? { artifactName }
        : { artifactNameForCandidate }),
    });
  }
  const priceMultiplierBps = positiveBigInt(
    "SHADOW_EXACT_PRICE_MULTIPLIER_BPS",
    process.env.SHADOW_EXACT_PRICE_MULTIPLIER_BPS,
    10_100n,
  );
  const wrappedNativeAddress =
    chainId === 1
      ? "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
      : "0x5555555555555555555555555555555555555555";
  exactCandidateAuditor = isFlare
    ? new FlarePoolFlashCandidateAuditor(commonExactOptions)
    : isBsc
      ? new BscPoolFlashCandidateAuditor({
          ...commonExactOptions,
          priceMultiplierBps,
        })
      : isSonic
        ? new SonicPoolFlashCandidateAuditor({
            ...commonExactOptions,
            priceMultiplierBps,
          })
        : isCitrea
          ? new CitreaPoolFlashCandidateAuditor({
              ...commonExactOptions,
              priceMultiplierBps,
            })
        : isInk
          ? new InkPoolFlashCandidateAuditor({
              ...commonExactOptions,
              priceMultiplierBps,
            })
        : isCanonicalMorphoV3
          ? new CanonicalMorphoV3CandidateAuditor({
              ...commonExactOptions,
              configurationForCandidate: morphoV3ExecutorConfiguration,
              isCandidateSupported: (input) =>
                supportsMorphoV3Candidate(input) &&
                (chainId === 8453
                  ? supportsOpStackExecutionGasPricing(input)
                  : supportsDirectWrappedNativeGasPricing({
                        ...input,
                        wrappedNativeAddress,
                      }) ||
                    supportsReviewedWrappedNativeGasPricing({
                      spec: input.spec,
                      wrappedNativeAddress,
                    })),
              priceNativeCost: (input) =>
                chainId === 8453
                  ? priceOpStackExecutionGas({ ...input, priceMultiplierBps })
                  : supportsDirectWrappedNativeGasPricing({
                        spec: input.spec,
                        selected: input.selected,
                        wrappedNativeAddress,
                      })
                    ? priceDirectWrappedNativeExecutionGas({
                        ...input,
                        wrappedNativeAddress,
                        priceMultiplierBps,
                      })
                    : priceReviewedWrappedNativeExecutionGas({
                        ...input,
                        wrappedNativeAddress,
                        priceMultiplierBps,
                      }),
            })
          : new BaseMorphoCandidateAuditor({
              ...commonExactOptions,
              priceMultiplierBps,
            });
}
const canonicalLogFilters = canonicalMarketLogFilters(specs);
const durationSeconds = nonNegativeInteger(
  "SHADOW_DURATION_SECONDS",
  process.env.SHADOW_DURATION_SECONDS,
  3_600,
);
if (
  process.env.SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS !== undefined &&
  specs.length !== 1
) {
  throw new Error(
    "SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS requires exactly one market",
  );
}
const rpcUrls = configuredRpcUrls({ specs, kind: "rpc", scheme: "http" });
const wssUrls =
  canonicalTransport === "wss"
    ? configuredRpcUrls({ specs, kind: "wss", scheme: "wss://" })
    : Object.freeze([]);
const rpcRetryPlan = rpcEndpointRetryPlan(rpcUrls);
const wssRetryPlan =
  canonicalTransport === "wss" ? rpcEndpointRetryPlan(wssUrls) : [];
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
const observationFile = createWriteStream(
  path.join(
    outputDirectory,
    compressObservations ? "shadow.jsonl.gz" : "shadow.jsonl",
  ),
  {
    flags: "a",
  },
);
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
    batchMaxCount: positiveInteger(
      "SHADOW_RPC_BATCH_MAX_COUNT",
      process.env.SHADOW_RPC_BATCH_MAX_COUNT,
      1,
    ),
    batchStallTime: 10,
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
    expectedPoolCodeHash,
    expectedPoolImplementationAddress,
    expectedPoolImplementationCodeHash,
  }) =>
    [
      getAddress(poolAddress).toLowerCase(),
      protocol,
      String(blockTag),
      origin ? getAddress(origin).toLowerCase() : "",
      String(wordRadius),
      multicallAddress ?? "",
      String(expectedPoolCodeHash ?? "").toLowerCase(),
      String(expectedPoolImplementationAddress ?? "").toLowerCase(),
      String(expectedPoolImplementationCodeHash ?? "").toLowerCase(),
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
const sharedBalancerWeightedSnapshotLoader = createSharedSnapshotLoader({
  loadSnapshot: loadBalancerWeightedSnapshot,
  maximumConcurrency: positiveInteger(
    "SHADOW_BOOTSTRAP_POOL_CONCURRENCY",
    process.env.SHADOW_BOOTSTRAP_POOL_CONCURRENCY,
    2,
  ),
  cacheKey: ({ poolAddress, blockTag }) =>
    `${getAddress(poolAddress).toLowerCase()}:${String(blockTag)}`,
});
const sharedBalancerGyroEclpSnapshotLoader = createSharedSnapshotLoader({
  loadSnapshot: loadBalancerGyroEclpSnapshot,
  maximumConcurrency: positiveInteger(
    "SHADOW_BOOTSTRAP_POOL_CONCURRENCY",
    process.env.SHADOW_BOOTSTRAP_POOL_CONCURRENCY,
    2,
  ),
  cacheKey: ({ poolAddress, blockTag }) =>
    `${getAddress(poolAddress).toLowerCase()}:${String(blockTag)}`,
});
const sharedPoolSnapshotLoaders = Object.freeze({
  loadConcentratedLiquiditySnapshot: sharedConcentratedLiquiditySnapshotLoader,
  loadConstantProductSnapshot: sharedConstantProductSnapshotLoader,
  loadBalancerWeightedSnapshot: sharedBalancerWeightedSnapshotLoader,
  loadBalancerGyroEclpSnapshot: sharedBalancerGyroEclpSnapshotLoader,
});
const rpc = {
  total: 0,
  failed: 0,
  fallbackSuccesses: 0,
  lastEndpointIndex: null,
  configuredEndpoints: rpcUrls.length,
  httpPayloads: 0,
  httpBatchItems: 0,
  maximumHttpBatchItems: 0,
  byMethod: {},
};
await Promise.all(
  rpcProviders.map((rpcProvider) =>
    rpcProvider.on("debug", (event) => {
      if (event.action !== "sendRpcPayload") return;
      const count = Array.isArray(event.payload) ? event.payload.length : 1;
      rpc.httpPayloads += 1;
      rpc.httpBatchItems += count;
      rpc.maximumHttpBatchItems = Math.max(rpc.maximumHttpBatchItems, count);
    }),
  ),
);
const rpcSenders = rpcProviders.map((rpcProvider) =>
  rpcProvider.send.bind(rpcProvider),
);
provider.send = (method, params) =>
  sendWithRpcFallback({
    method,
    params,
    attemptPlan: rpcRetryPlan,
    senders: rpcSenders,
    shouldRetry: (error) => isRetryableCanonicalReadError(method, error),
    onAttempt({ endpointIndex, failed }) {
      rpc.total += 1;
      rpc.byMethod[method] = (rpc.byMethod[method] ?? 0) + 1;
      rpc.lastEndpointIndex = endpointIndex;
      if (failed) rpc.failed += 1;
      else if (endpointIndex !== 0) rpc.fallbackSuccesses += 1;
    },
  });
const executionRpcClient = Object.freeze({
  request: (method, params) => provider.send(method, params),
});

const fundingCandidatesByMarket = await resolveFlashFundingCandidates({
  provider,
  specs,
});
const markets = specs.map((spec) =>
  marketRuntime(
    spec,
    provider,
    fundingCandidatesByMarket.get(spec.id),
    fixedCost(spec, specs.length),
    sharedPoolSnapshotLoaders,
    quoteOrigin,
  ),
);
const maximumDepositOverride = process.env.SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS;
const maximumPrincipalOverride =
  process.env.SHADOW_MAXIMUM_PRINCIPAL_BASE_UNITS;
const dynamicFeeRefreshBlocks = positiveInteger(
  "SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS",
  process.env.SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS,
  1,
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
const balancerRateRefreshBlocks = positiveInteger(
  "SHADOW_BALANCER_RATE_REFRESH_BLOCKS",
  process.env.SHADOW_BALANCER_RATE_REFRESH_BLOCKS,
  60,
);
const maximumBackfillBlocks = positiveInteger(
  "SHADOW_MAXIMUM_BACKFILL_BLOCKS",
  process.env.SHADOW_MAXIMUM_BACKFILL_BLOCKS,
  16,
);
const bootstrapMaximumAttempts = positiveInteger(
  "SHADOW_BOOTSTRAP_MAXIMUM_ATTEMPTS",
  process.env.SHADOW_BOOTSTRAP_MAXIMUM_ATTEMPTS,
  3,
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
      throw new Error(
        `unsupported fee mode ${pool.feeMode} for pool ${pool.id}`,
      );
    }
    const key = pool.poolAddress.toLowerCase();
    const existing = dynamicPools.get(key);
    if (
      existing &&
      (existing.pool.protocol !== pool.protocol ||
        existing.pool.feeMode !== pool.feeMode)
    ) {
      throw new Error(
        `dynamic pool ${pool.poolAddress} has conflicting descriptors`,
      );
    }
    if (!existing)
      dynamicPools.set(key, { pool, feeReader, lastReadBlock: null });
  }
}
let fundingCapacities = new Map();
let fundingCapacityLastReadBlock = null;
let dynamicFeeReadCache = null;
let balancerRateReadCache = null;
const balancerGyroPools = new Map();
for (const runtime of markets) {
  for (const pool of runtime.pools.filter(
    ({ model }) => model === "balancer-gyro-eclp",
  )) {
    const key = pool.poolAddress.toLowerCase();
    if (!balancerGyroPools.has(key)) {
      balancerGyroPools.set(key, { pool, lastReadBlock: null });
    }
  }
}

let assembler = new CanonicalBlockAssembler();
let generation = 0;
let accepting = true;
let work = Promise.resolve();
let lastExecutionProjectionIdentity = null;
const executionProjectionErrors = new Map();
let stopResolve;
const stop = new Promise((resolve) => {
  stopResolve = resolve;
});
const stats = {
  startedAt: new Date().toISOString(),
  sendsTransactions: false,
  compressedObservations: compressObservations,
  chainId,
  canonicalTransport,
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
  executionCandidates: 0,
  executionProjections: 0,
  executionProjectionFailures: 0,
  executionAttempts: 0,
  executionPrepared: 0,
  executionSubmissions: 0,
  executionReconciliations: 0,
  lastExecutionResult: null,
  dynamicFeeBatches: 0,
  dynamicFeePoolReads: 0,
  fundingCapacityBatches: 0,
  fundingCapacityTokenReads: 0,
  balancerRateBatches: 0,
  balancerRatePoolReads: 0,
  providerLateCanonicalLogs: 0,
  maximumProviderLateCanonicalLogMs: 0,
  bootstrapAttempts: 0,
  bootstrapRetries: 0,
};

function statusSnapshot(kind) {
  return {
    observedAt: new Date().toISOString(),
    kind,
    ...stats,
    markets: markets.map(({ stats: marketStats }) => ({ ...marketStats })),
    rpc: { ...rpc, byMethod: { ...rpc.byMethod } },
    exactRpc: { ...exactRpc, byMethod: { ...exactRpc.byMethod } },
    executionRunner: executionRunner?.status() ?? null,
    executionProjectionRunner: executionProjectionRunner?.status() ?? null,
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
  return work;
}

async function evaluate(
  runtime,
  block,
  logCount,
  {
    marketView: projectedMarketView = null,
    recordObservation = true,
    signalMode = "sealed-canonical",
  } = {},
) {
  const startedAtMs = performance.now();
  const entrySwap = runtime.spec.strategy?.kind === "entry-swap";
  if (runtime.spec.strategy !== undefined && !entrySwap) {
    throw new Error(`unsupported strategy ${runtime.spec.strategy?.kind}`);
  }
  const minimumFunding = entrySwap
    ? runtime.spec.sizing.minimumPrincipal
    : runtime.spec.sizing.minimumDeposit;
  const configuredMaximumFunding = positiveBigInt(
    entrySwap
      ? "SHADOW_MAXIMUM_PRINCIPAL_BASE_UNITS"
      : "SHADOW_MAXIMUM_DEPOSIT_BASE_UNITS",
    entrySwap ? maximumPrincipalOverride : maximumDepositOverride,
    entrySwap
      ? runtime.spec.sizing.maximumPrincipal
      : runtime.spec.sizing.maximumDeposit,
  );
  positiveBigInt(
    entrySwap ? "market minimum principal" : "market minimum deposit",
    undefined,
    minimumFunding,
  );
  const fundingOptions = runtime.fundingCandidates.map((candidate) => {
    const maximumAmount = fundingCapacities.get(candidate.capacityKey);
    if (maximumAmount === undefined) {
      throw new Error(
        `missing funding capacity for ${runtime.spec.id}/${candidate.id}`,
      );
    }
    return Object.freeze({ ...candidate, maximumAmount });
  });
  const usableFunding = fundingOptions.filter(
    ({ maximumAmount }, index, values) =>
      maximumAmount >= minimumFunding &&
      !values.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          other.feeBps <= values[index].feeBps &&
          other.maximumAmount >= maximumAmount &&
          (other.feeBps < values[index].feeBps ||
            other.maximumAmount > maximumAmount),
      ),
  );
  const maximumFundingCapacity = fundingOptions.reduce(
    (maximum, { maximumAmount }) =>
      maximumAmount > maximum ? maximumAmount : maximum,
    0n,
  );
  runtime.stats.fundingCapacityBaseUnits = maximumFundingCapacity;
  runtime.stats.fundingCapacityLimited =
    maximumFundingCapacity < configuredMaximumFunding;
  if (usableFunding.length === 0) {
    if (recordObservation) {
      runtime.stats.observations += 1;
      runtime.stats.fundingCapacitySkips += 1;
      await writeLine(observations, {
      observedAt: new Date().toISOString(),
      sendsTransactions: stats.sendsTransactions,
      marketId: runtime.spec.id,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      marketLogCount: logCount,
      fundingCapacityBaseUnits: maximumFundingCapacity,
      configuredMaximumDepositBaseUnits: entrySwap
        ? null
        : configuredMaximumFunding,
      configuredMaximumPrincipalBaseUnits: entrySwap
        ? configuredMaximumFunding
        : null,
      fundingCapacityLimited: true,
      fundingCandidates: fundingOptions.map(
        ({ id, protocol, feeBps, maximumAmount }) => ({
          id,
          protocol,
          feeBps,
          maximumAmount,
        }),
      ),
      locallyProfitable: false,
      skippedReason: "funding-capacity-below-minimum",
      evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
      routeCandidates: [],
      routeErrors: [],
      });
    }
    return;
  }
  const marketView = projectedMarketView ?? runtime.market.readView();
  const depositTokenIndex =
    runtime.spec.vaultSpec.expectedDepositTokenIndex ?? 1;
  const vaultDepositLimit =
    depositTokenIndex === 0
      ? marketView.vaultSnapshot.deposit0Max
      : marketView.vaultSnapshot.deposit1Max;
  if (typeof vaultDepositLimit !== "bigint" || vaultDepositLimit < 0n) {
    throw new Error(`invalid Vault deposit limit for ${runtime.spec.id}`);
  }
  runtime.stats.vaultDepositLimitBaseUnits = vaultDepositLimit;
  if (
    vaultDepositLimit <=
    (entrySwap ? 1n : runtime.spec.sizing.minimumDeposit)
  ) {
    if (recordObservation) {
      runtime.stats.observations += 1;
      runtime.stats.vaultDepositLimitSkips += 1;
      await writeLine(observations, {
      observedAt: new Date().toISOString(),
      sendsTransactions: stats.sendsTransactions,
      marketId: runtime.spec.id,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      marketLogCount: logCount,
      fundingCapacityBaseUnits: maximumFundingCapacity,
      configuredMaximumDepositBaseUnits: entrySwap
        ? null
        : configuredMaximumFunding,
      configuredMaximumPrincipalBaseUnits: entrySwap
        ? configuredMaximumFunding
        : null,
      fundingCapacityLimited:
        maximumFundingCapacity < configuredMaximumFunding,
      vaultDepositLimitBaseUnits: vaultDepositLimit,
      locallyProfitable: false,
      skippedReason: "vault-deposit-limit-below-minimum",
      evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
      routeCandidates: [],
      routeErrors: [],
      });
    }
    return;
  }
  if (isIchiDepositTemporarilyBlocked(marketView.vaultSnapshot)) {
    if (recordObservation) {
      runtime.stats.observations += 1;
      runtime.stats.vaultDepositGuardSkips += 1;
      await writeLine(observations, {
      observedAt: new Date().toISOString(),
      sendsTransactions: stats.sendsTransactions,
      marketId: runtime.spec.id,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      marketLogCount: logCount,
      fundingCapacityBaseUnits: maximumFundingCapacity,
      configuredMaximumDepositBaseUnits: entrySwap
        ? null
        : configuredMaximumFunding,
      configuredMaximumPrincipalBaseUnits: entrySwap
        ? configuredMaximumFunding
        : null,
      fundingCapacityLimited:
        maximumFundingCapacity < configuredMaximumFunding,
      vaultDepositLimitBaseUnits: vaultDepositLimit,
      locallyProfitable: false,
      skippedReason: "ichi-deposit-temporarily-blocked",
      evaluationLatencyMs: Number((performance.now() - startedAtMs).toFixed(3)),
      routeCandidates: [],
      routeErrors: [],
      });
    }
    return;
  }
  const combinations = [...runtime.routes, ...runtime.splits].flatMap((route) =>
    usableFunding.map((funding) => ({ route, funding })),
  );
  const routeResults = await Promise.allSettled(
    combinations.map(async ({ route, funding }) => {
      const maximumFunding =
        funding.maximumAmount < configuredMaximumFunding
          ? funding.maximumAmount
          : configuredMaximumFunding;
      const capacityClassifier = (error) => {
        if (error?.name === "IncompleteTickSnapshot") {
          return route.boundToLoadedLiquidity === true &&
            route.poolIds.length === 1
            ? error.maximumAmountIn
            : true;
        }
        return /maximum input ratio|asset bounds exceeded|returned invalid output|strictly below deposit[01]Max/iu.test(
          String(error?.message ?? ""),
        )
          ? true
          : null;
      };
      if (entrySwap) {
        if (route.kind === "parallel-split") {
          throw new Error("entry-swap does not support parallel routes");
        }
        const plan = await planLocalIchiEntrySwapCandidate({
          marketView,
          depositTokenIndex,
          minimumPrincipal: runtime.spec.sizing.minimumPrincipal,
          maximumPrincipal: maximumFunding,
          principalResolution: runtime.spec.sizing.principalResolution,
          minimumNetProfit: 1n,
          fixedCostPrincipal: runtime.fixedCost,
          proportionalCostBps: funding.feeBps,
          poolId: route.id,
          quoteCapacityFromError: capacityClassifier,
        });
        return { poolId: route.id, route, funding, plan };
      }
      const common = {
        marketView,
        depositTokenIndex,
        minimumDeposit: runtime.spec.sizing.minimumDeposit,
        maximumDeposit: maximumFunding,
        depositResolution: runtime.spec.sizing.depositResolution,
        minimumNetProfit: 1n,
        fixedCostDepositToken: runtime.fixedCost,
        proportionalCostBps: funding.feeBps,
        quoteCapacityFromError: capacityClassifier,
      };
      const plan =
        route.kind === "parallel-split"
          ? await planLocalIchiParallelExitCandidate({
              ...common,
              splitId: route.id,
              primaryPoolId: route.primaryPoolId,
              secondaryPoolId: route.secondaryPoolId,
            })
          : await planLocalIchiExitCandidate({
              ...common,
              poolId: route.id,
            });
      return { poolId: route.id, route, funding, plan };
    }),
  );
  const routePlans = [];
  const routeErrors = [];
  for (let index = 0; index < routeResults.length; index += 1) {
    const { route, funding } = combinations[index];
    const errorKey = `${route.id}:${funding.id}`;
    const result = routeResults[index];
    const capacityLimited =
      result.status === "rejected" &&
      result.reason instanceof MinimumQuoteCapacityExceeded;
    if (
      (result.status === "fulfilled" || capacityLimited) &&
      runtime.routeErrors.delete(errorKey)
    ) {
      await writeLine(errors, {
        observedAt: new Date().toISOString(),
        kind: "route-quote-recovered",
        marketId: runtime.spec.id,
        poolId: route.id,
        fundingId: funding.id,
        blockNumber: block.number,
      });
    }
    if (result.status === "fulfilled") {
      if (
        route.kind === "parallel-split" &&
        result.value.plan.splitAccepted !== true
      ) {
        continue;
      }
      routePlans.push(result.value);
      continue;
    }
    const message = safeErrorMessage(result.reason);
    routeErrors.push({
      poolId: route.id,
      fundingId: funding.id,
      error: message,
      capacityLimited,
    });
    if (capacityLimited) continue;
    runtime.stats.routeQuoteFailures += 1;
    runtime.stats.lastRouteError = message;
    if (runtime.routeErrors.get(errorKey) !== message) {
      runtime.routeErrors.set(errorKey, message);
      await writeLine(errors, {
        observedAt: new Date().toISOString(),
        kind: "route-quote-failed",
        marketId: runtime.spec.id,
        poolId: route.id,
        fundingId: funding.id,
        blockNumber: block.number,
        error: message,
      });
    }
  }
  runtime.stats.activeRouteErrors = runtime.routeErrors.size;
  if (routePlans.length === 0) {
    if (
      routeErrors.length === combinations.length &&
      routeErrors.every(({ capacityLimited }) => capacityLimited)
    ) {
      if (recordObservation) {
        runtime.stats.observations += 1;
        runtime.stats.routeCapacitySkips += 1;
        await writeLine(observations, {
        observedAt: new Date().toISOString(),
        sendsTransactions: stats.sendsTransactions,
        marketId: runtime.spec.id,
        blockNumber: block.number,
        blockHash: block.hash,
        blockTimestamp: block.timestamp,
        marketLogCount: logCount,
        fundingCapacityBaseUnits: maximumFundingCapacity,
        configuredMaximumDepositBaseUnits: entrySwap
          ? null
          : configuredMaximumFunding,
        configuredMaximumPrincipalBaseUnits: entrySwap
          ? configuredMaximumFunding
          : null,
        fundingCapacityLimited:
          maximumFundingCapacity < configuredMaximumFunding,
        vaultDepositLimitBaseUnits: vaultDepositLimit,
        locallyProfitable: false,
        skippedReason: "route-quote-capacity-below-minimum",
        evaluationLatencyMs: Number(
          (performance.now() - startedAtMs).toFixed(3),
        ),
        routeCandidates: [],
        routeErrors,
        });
      }
      return null;
    }
    throw new Error(`all exit routes failed for market ${runtime.spec.id}`);
  }
  routePlans.sort((left, right) => {
    const difference =
      right.plan.localNetProfitBaseUnits - left.plan.localNetProfitBaseUnits;
    if (difference === 0n) {
      return `${left.poolId}:${left.funding.id}`.localeCompare(
        `${right.poolId}:${right.funding.id}`,
      );
    }
    return difference > 0n ? 1 : -1;
  });
  const selected = routePlans[0];
  runtime.stats.selectedFundingId = selected.funding.id;
  runtime.stats.selectedFundingFeeBps = selected.funding.feeBps;
  if (recordObservation) {
    runtime.stats.observations += 1;
    if (selected.plan.locallyProfitable) runtime.stats.profitable += 1;
  }
  let exactAudit = null;
  const executionPipelineOwnsPreflight = executionOpportunityHandler !== null;
  if (
    exactCandidateAuditor &&
    selected.plan.locallyProfitable &&
    !executionPipelineOwnsPreflight
  ) {
    try {
      exactAudit = await exactCandidateAuditor.audit({
        spec: runtime.spec,
        block,
        marketView,
        selected,
        routePlans,
      });
      if (exactAudit.reused) runtime.stats.exactAuditReuses += 1;
      else if (exactAudit.auditable !== false) runtime.stats.exactAudits += 1;
      if (exactAudit.gasProfitable) runtime.stats.exactGasProfitable += 1;
      runtime.stats.lastExactAuditError = null;
    } catch (error) {
      const message = safeErrorMessage(error);
      runtime.stats.exactAuditFailures += 1;
      runtime.stats.lastExactAuditError = message;
      exactAudit = Object.freeze({
        auditable: true,
        executable: false,
        gasProfitable: false,
        reason: "exact-audit-failed",
        reused: false,
        error: message,
      });
      await writeLine(errors, {
        observedAt: new Date().toISOString(),
        kind: "exact-audit-failed",
        marketId: runtime.spec.id,
        blockNumber: block.number,
        error: message,
      });
    }
  }
  if (recordObservation) await writeLine(observations, {
    observedAt: new Date().toISOString(),
    sendsTransactions: stats.sendsTransactions,
    marketId: runtime.spec.id,
    blockNumber: block.number,
    blockHash: block.hash,
    blockTimestamp: block.timestamp,
    marketLogCount: logCount,
    fundingId: selected.funding.id,
    fundingProtocol: selected.funding.protocol,
    fundingFeeBps: selected.funding.feeBps,
    fundingCapacityBaseUnits: selected.funding.maximumAmount,
    configuredMaximumDepositBaseUnits: entrySwap
      ? null
      : configuredMaximumFunding,
    configuredMaximumPrincipalBaseUnits: entrySwap
      ? configuredMaximumFunding
      : null,
    fundingCapacityLimited:
      selected.funding.maximumAmount < configuredMaximumFunding,
    strategyKind: selected.plan.strategyKind ?? "direct-deposit",
    exitPoolId: selected.poolId,
    exitFeePips: selected.plan.marketFingerprint.exitFeePips,
    exitRoutePoolIds: selected.route.poolIds,
    exitRouteFeePips: selected.plan.marketFingerprint.exitRouteFeePips,
    candidateDepositBaseUnits: selected.plan.candidate.amount,
    candidateDeposit: selected.plan.candidate.display,
    candidatePrincipalBaseUnits: selected.plan.principal?.amount ?? null,
    candidatePrincipal: selected.plan.principal?.display ?? null,
    depositTokenIndex: selected.plan.depositTokenIndex,
    pairedTokenSoldBaseUnits: selected.plan.pairedTokenSoldBaseUnits ?? null,
    swapOutputBaseUnits: selected.plan.swapOutputBaseUnits ?? null,
    entrySwapInputBaseUnits: selected.plan.entrySwapInputBaseUnits ?? null,
    entrySwapOutputBaseUnits: selected.plan.entrySwapOutputBaseUnits ?? null,
    returnedPrincipalBaseUnits:
      selected.plan.returnedPrincipalBaseUnits ?? null,
    residualDepositSoldBaseUnits:
      selected.plan.residualDepositSoldBaseUnits ?? null,
    residualSwapOutputBaseUnits:
      selected.plan.residualSwapOutputBaseUnits ?? null,
    primarySharePpm: selected.plan.primarySharePpm ?? null,
    splitImprovementBaseUnits:
      selected.plan.splitImprovementBaseUnits ?? null,
    grossProfitBaseUnits: selected.plan.localGrossProfitBaseUnits,
    estimatedCostBaseUnits: selected.plan.localEstimatedCostBaseUnits,
    estimatedNetProfitBaseUnits: selected.plan.localNetProfitBaseUnits,
    locallyProfitable: selected.plan.locallyProfitable,
    exactAudit: exactAuditObservation(exactAudit),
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
    routeCandidates: routePlans.map(({ poolId, route, funding, plan }) => ({
      poolId,
      fundingId: funding.id,
      fundingProtocol: funding.protocol,
      fundingFeeBps: funding.feeBps,
      fundingCapacityBaseUnits: funding.maximumAmount,
      exitFeePips: plan.marketFingerprint.exitFeePips,
      exitRoutePoolIds: route.poolIds,
      exitRouteFeePips: plan.marketFingerprint.exitRouteFeePips,
      candidateDepositBaseUnits: plan.candidate.amount,
      candidatePrincipalBaseUnits: plan.principal?.amount ?? null,
      grossProfitBaseUnits: plan.localGrossProfitBaseUnits,
      estimatedNetProfitBaseUnits: plan.localNetProfitBaseUnits,
      locallyProfitable: plan.locallyProfitable,
      effectiveMaximumDepositBaseUnits: plan.effectiveMaximumDepositBaseUnits,
      effectiveMaximumPrincipalBaseUnits:
        plan.effectiveMaximumPrincipalBaseUnits ?? null,
      quoteCapacityLimited: plan.quoteCapacityLimited,
      quoteCapacityFailures: plan.quoteCapacityFailures,
      primarySharePpm: plan.primarySharePpm ?? null,
      splitImprovementBaseUnits: plan.splitImprovementBaseUnits ?? null,
    })),
    routeErrors,
  });
  if (!selected.plan.locallyProfitable) return null;
  if (!executionPipelineOwnsPreflight && exactAudit?.gasProfitable !== true) {
    return null;
  }
  return Object.freeze({
    marketId: runtime.spec.id,
    signalMode,
    spec: runtime.spec,
    marketView,
    selected,
    routePlans,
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
  if (
    dynamicFeeReadCache?.blockNumber === block.number &&
    dynamicFeeReadCache.blockHash === block.hash
  ) {
    return dynamicFeeReadCache.values;
  }
  const logAddresses = new Set(
    logs.map(({ address }) => address.toLowerCase()),
  );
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
    multicallAddress,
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
  dynamicFeeReadCache = Object.freeze({
    blockNumber: block.number,
    blockHash: block.hash,
    values: result,
  });
  return result;
}

async function refreshFundingCapacities(blockNumber, force = false) {
  const distance =
    fundingCapacityLastReadBlock === null
      ? fundingCapacityRefreshBlocks
      : blockNumber - fundingCapacityLastReadBlock;
  if (!force && distance < fundingCapacityRefreshBlocks) return;
  fundingCapacities = await readFlashFundingCapacities({
    provider,
    candidatesByMarket: fundingCandidatesByMarket,
    blockTag: blockNumber,
    from: quoteOrigin,
    multicallAddress,
  });
  fundingCapacityLastReadBlock = blockNumber;
  stats.fundingCapacityBatches += 1;
  stats.fundingCapacityTokenReads += fundingCapacities.size;
}

async function readBalancerTokenRates(block, logs, force = false) {
  if (balancerGyroPools.size === 0) return new Map();
  if (
    !force &&
    balancerRateReadCache?.blockNumber === block.number &&
    balancerRateReadCache.blockHash === block.hash
  ) {
    return balancerRateReadCache.values;
  }
  const logAddresses = new Set(
    logs.map(({ address }) => address.toLowerCase()),
  );
  const logPoolIds = new Set(
    logs.map(({ topics }) => topics?.[1]?.toLowerCase()).filter(Boolean),
  );
  const due = [...balancerGyroPools.values()].filter(
    ({ pool, lastReadBlock }) => {
      const distance =
        lastReadBlock === null
          ? balancerRateRefreshBlocks
          : block.number - lastReadBlock;
      return (
        force ||
        distance >= balancerRateRefreshBlocks ||
        logAddresses.has(pool.poolAddress.toLowerCase()) ||
        logPoolIds.has(pool.poolId.toLowerCase())
      );
    },
  );
  if (due.length === 0) return new Map();
  const values = await readMulticall3({
    provider,
    blockTag: block.number,
    from: quoteOrigin,
    multicallAddress,
    requests: due.map(({ pool }) => ({
      target: pool.poolAddress,
      interface: BALANCER_GYRO_INTERFACE,
      functionName: "getTokenRates",
      args: Object.freeze([]),
    })),
  });
  const result = new Map();
  due.forEach((state, index) => {
    state.lastReadBlock = block.number;
    result.set(
      state.pool.id,
      Object.freeze([BigInt(values[index][0]), BigInt(values[index][1])]),
    );
  });
  stats.balancerRateBatches += 1;
  stats.balancerRatePoolReads += due.length;
  balancerRateReadCache = Object.freeze({
    blockNumber: block.number,
    blockHash: block.hash,
    values: result,
  });
  return result;
}

function offerExecutionOpportunities(opportunities, label) {
  if (executionOpportunityHandler === null) return;
  stats.executionCandidates += opportunities.filter(Boolean).length;
  if (!executionRunner?.trigger(opportunities)) {
    throw new Error(`execution runner rejected ${label}`);
  }
}

async function applyExecutionProjection(projection, eventGeneration) {
  if (
    executionOpportunityHandler === null ||
    eventGeneration !== generation
  ) {
    stats.staleWork += 1;
    return;
  }
  let feesByAddress;
  let balancerTokenRatesByPool;
  try {
    [feesByAddress, balancerTokenRatesByPool] = await Promise.all([
      readDynamicFees(projection.block, projection.logs),
      readBalancerTokenRates(projection.block, projection.logs),
      refreshFundingCapacities(projection.block.number),
    ]);
  } catch (error) {
    stats.executionProjectionFailures += 1;
    await writeLine(errors, {
      observedAt: new Date().toISOString(),
      kind: "execution-projection-failed",
      blockNumber: projection.block.number,
      error: safeErrorMessage(error),
    });
    return;
  }
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  const opportunities = await Promise.all(
    markets.map(async (runtime) => {
      const marketLogs = projection.logs.filter(runtime.matchesLog);
      try {
        const marketView = runtime.market.projectBlock({
          block: projection.block,
          logs: marketLogs,
          feePipsByPool: refreshedFeesFor(runtime, feesByAddress),
          balancerTokenRatesByPool,
        });
        if (executionProjectionErrors.delete(runtime.spec.id)) {
          await writeLine(errors, {
            observedAt: new Date().toISOString(),
            kind: "execution-projection-recovered",
            marketId: runtime.spec.id,
            blockNumber: projection.block.number,
          });
        }
        return evaluate(runtime, projection.block, marketLogs.length, {
          marketView,
          recordObservation: false,
          signalMode: "current-canonical-head",
        });
      } catch (error) {
        const message = safeErrorMessage(error);
        stats.executionProjectionFailures += 1;
        if (executionProjectionErrors.get(runtime.spec.id) !== message) {
          executionProjectionErrors.set(runtime.spec.id, message);
          await writeLine(errors, {
            observedAt: new Date().toISOString(),
            kind: "execution-projection-skipped",
            marketId: runtime.spec.id,
            blockNumber: projection.block.number,
            error: message,
          });
        }
        return null;
      }
    }),
  );
  if (eventGeneration !== generation) {
    stats.staleWork += 1;
    return;
  }
  stats.executionProjections += 1;
  offerExecutionOpportunities(opportunities, "current canonical projection");
}

function scheduleExecutionProjection() {
  if (executionProjectionRunner === null) return;
  const projection = assembler.currentProjection();
  if (projection === null) return;
  const identity = `${projection.block.hash}:${projection.logs.length}`;
  if (identity === lastExecutionProjectionIdentity) return;
  lastExecutionProjectionIdentity = identity;
  if (!executionProjectionRunner.trigger({ projection, generation })) {
    throw new Error("execution projection runner is closed");
  }
}

async function applyMarketBlock(
  runtime,
  event,
  eventGeneration,
  feesByAddress,
  balancerTokenRatesByPool,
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
      balancerTokenRatesByPool,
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
  if (executionOpportunityHandler !== null) return null;
  return evaluate(runtime, event.block, marketLogs.length);
}

async function applyBlock(event, eventGeneration) {
  const [feesByAddress, balancerTokenRatesByPool] = await Promise.all([
    readDynamicFees(event.block, event.logs),
    readBalancerTokenRates(event.block, event.logs),
    refreshFundingCapacities(event.block.number),
  ]);
  const results = await Promise.allSettled(
    markets.map((runtime) =>
      applyMarketBlock(
        runtime,
        event,
        eventGeneration,
        feesByAddress,
        balancerTokenRatesByPool,
      ),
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
  const { block } = await bootstrapCanonicalMarketBatch({
    resolveBlock: (tag) => provider.getBlock(tag),
    markets: markets.map(({ spec, market }) => ({ id: spec.id, market })),
    refreshSharedState: (blockNumber) =>
      refreshFundingCapacities(blockNumber, true),
    blockTag,
    maximumAttempts: bootstrapMaximumAttempts,
    retryDelayMs: nonNegativeInteger(
      "SHADOW_BOOTSTRAP_RETRY_DELAY_MS",
      process.env.SHADOW_BOOTSTRAP_RETRY_DELAY_MS,
      1_000,
    ),
    onAttempt({ attempt }) {
      stats.bootstrapAttempts += 1;
      if (attempt > 1) stats.bootstrapRetries += 1;
    },
  });
  for (const state of dynamicPools.values()) state.lastReadBlock = block.number;
  for (const state of balancerGyroPools.values())
    state.lastReadBlock = block.number;
  return block;
}

function scheduleFullRecovery(reason, countGap = true) {
  if (!accepting) return;
  if (countGap) stats.gaps += 1;
  stats.lastGapReason = reason;
  generation += 1;
  lastExecutionProjectionIdentity = null;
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
    scheduleExecutionProjection();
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
    scheduleExecutionProjection();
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
  label: `chain ${chainId} canonical ${canonicalTransport}`,
  sourceFactory: ({ failedAttempts = 0 } = {}) => {
    if (canonicalTransport === "http-poll") {
      return new CanonicalLogsHttpPollingSource({
        provider,
        logFilters: canonicalLogFilters,
        pollIntervalMs: positiveInteger(
          "SHADOW_HTTP_POLL_INTERVAL_MS",
          process.env.SHADOW_HTTP_POLL_INTERVAL_MS,
          1_000,
        ),
        maximumCatchUpBlocks: maximumBackfillBlocks,
      });
    }
    const endpoint =
      wssRetryPlan[Math.min(failedAttempts, wssRetryPlan.length - 1)];
    return new CanonicalLogsWebSocketSource({
      url: endpoint.url,
      logFilters: canonicalLogFilters,
      headEmissionDelayMs: nonNegativeInteger(
        "SHADOW_CANONICAL_HEAD_DELAY_MS",
        process.env.SHADOW_CANONICAL_HEAD_DELAY_MS,
        0,
      ),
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
    Math.max(
      8,
      (canonicalTransport === "wss" ? wssRetryPlan : rpcRetryPlan).length - 1,
    ),
  ),
});

export async function runCanonicalIchiShadow({
  executionHandlerFactory = null,
} = {}) {
  if (
    executionHandlerFactory !== null &&
    typeof executionHandlerFactory !== "function"
  ) {
    throw new TypeError("executionHandlerFactory must be a function or null");
  }
  if (executionHandlerFactory !== null) {
    if (dynamicPools.size > 0 && dynamicFeeRefreshBlocks !== 1) {
      throw new Error(
        "execution handoff requires SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS=1 for dynamic-fee exits",
      );
    }
    if (
      exactCandidateAuditor === null ||
      exactRpcClient === null ||
      executorDeploymentManifest === null
    ) {
      throw new Error(
        "execution handoff requires a deployed-executor manifest and exact-audit profile",
      );
    }
    executionOpportunityHandler = await executionHandlerFactory(
      Object.freeze({
        chainId,
        specs: Object.freeze([...specs]),
        exactCandidateAuditor,
        executorDeploymentManifest,
        executionRpcClient,
      }),
    );
    if (
      !executionOpportunityHandler ||
      typeof executionOpportunityHandler.executeBatch !== "function" ||
      typeof executionOpportunityHandler.reconcilePending !== "function" ||
      typeof executionOpportunityHandler.sendsTransactions !== "boolean"
    ) {
      throw new TypeError("executionHandlerFactory must return an execution handler");
    }
    stats.sendsTransactions = executionOpportunityHandler.sendsTransactions;
    executionRunner = new LatestOnlyAsyncRunner({
      async worker(opportunities) {
        if (executionOpportunityHandler === null) return;
        const executionResults = await executeOpportunityBatch({
          handler: executionOpportunityHandler,
          opportunities,
        });
        stats.executionAttempts += executionResults.filter(
          ({ marketId }) => marketId !== null,
        ).length;
        for (const { marketId, result } of executionResults) {
          if (result.kind === "prepared") stats.executionPrepared += 1;
          if (result.kind === "submitted") stats.executionSubmissions += 1;
          if (result.kind === "reconciliation") {
            stats.executionReconciliations += 1;
          }
          stats.lastExecutionResult = Object.freeze({
            marketId,
            kind: result.kind,
            reason: result.reason ?? null,
          });
        }
      },
      async onError(error) {
        executionOpportunityHandler = null;
        await writeLine(errors, {
          observedAt: new Date().toISOString(),
          kind: "execution-failed",
          error: safeErrorMessage(error),
        });
        fail(error);
      },
    });
    executionProjectionRunner = new LatestOnlyAsyncRunner({
      worker: ({ projection, generation: eventGeneration }) =>
        enqueue(() =>
          applyExecutionProjection(projection, eventGeneration),
        ),
      async onError(error) {
        await writeLine(errors, {
          observedAt: new Date().toISOString(),
          kind: "execution-projection-runner-failed",
          error: safeErrorMessage(error),
        });
        fail(error);
      },
    });
  }

  await source.start({
    onEvent(event) {
      if (!accepting) return;
      if (Number.isInteger(event.wireBytes)) stats.wireBytes += event.wireBytes;
      if (event.stream === "canonical-head") {
        stats.signalEvents.canonicalHead += 1;
      }
      if (event.stream === "canonical-log") {
        stats.signalEvents.canonicalLog += 1;
      }
      if (Number.isFinite(event.lateAfterChildHeadMs)) {
        stats.providerLateCanonicalLogs += 1;
        stats.maximumProviderLateCanonicalLogMs = Math.max(
          stats.maximumProviderLateCanonicalLogMs,
          event.lateAfterChildHeadMs,
        );
      }
      if (event.kind === "gap") {
        dispatch([{ kind: "gap", reason: event.reason }]);
        return;
      }
      dispatch(assembler.acceptEvent(event));
      scheduleExecutionProjection();
    },
    onConnection(connection) {
      stats.connections += 1;
      stats.connectionEpoch = connection.epoch;
      stats.connectionEndpointIndex =
        canonicalTransport === "http-poll"
          ? rpc.lastEndpointIndex
          : wssRetryPlan[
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
  scheduleExecutionProjection();
  stats.bootstrapLatencyMs = Number(
    (performance.now() - bootstrapStartedAtMs).toFixed(3),
  );
  stats.initialBlock = initial.number;

  const statusTimer = setInterval(() => {
    enqueue(() => writeLine(statuses, statusSnapshot("periodic")));
  }, 60_000);

  const timeout =
    durationSeconds === 0
      ? null
      : setTimeout(
          () => stopResolve({ kind: "finished" }),
          durationSeconds * 1_000,
        );
  const onSignal = (signal) => stopResolve({ kind: "stopped", signal });
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const outcome = await stop;
  accepting = false;
  if (timeout !== null) clearTimeout(timeout);
  clearInterval(statusTimer);
  source.stop();
  if (executionProjectionRunner !== null) {
    await executionProjectionRunner.close({ drainLatest: false });
  }
  await work;
  if (executionRunner !== null) {
    await executionRunner.close({ drainLatest: false });
  }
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
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (import.meta.url === invokedPath) await runCanonicalIchiShadow();
