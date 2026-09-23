import { normalizeExecutionLaunchPolicy } from "./executionLaunchPolicy.js";

const CALIBRATION_FIELDS = Object.freeze([
  "marketId",
  "maximumGasLimit",
  "maximumFeePerGasWei",
  "preflightMode",
  "minimumProfitBaseUnits",
  "minimumNetProfitBaseUnits",
  "additionalNativeFeeUpperBoundWei",
  "maximumConsecutiveFailures",
  "requiredConfirmations",
  "maximumReplacementScanBlocks",
]);

function plainObject(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  return value;
}

function exactFields(value, fields, label) {
  const allowed = new Set(fields);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label} has unknown field ${key}`);
  }
  for (const key of fields) {
    if (!(key in value)) throw new Error(`${label}.${key} is required`);
  }
}

function chainId(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
  return value;
}

function manifestEntries(manifest) {
  plainObject(manifest, "executor manifest");
  if (manifest.version !== 1 || !Array.isArray(manifest.executors)) {
    throw new TypeError("executor manifest must be a version-1 object");
  }
  chainId(manifest.chainId, "executor manifest chainId");
  if (manifest.executors.length === 0) {
    throw new Error("executor manifest must contain at least one market");
  }
  const result = new Map();
  for (const [index, executor] of manifest.executors.entries()) {
    plainObject(executor, `executors[${index}]`);
    if (typeof executor.marketId !== "string" || executor.marketId.length === 0) {
      throw new TypeError(`executors[${index}].marketId is required`);
    }
    if (result.has(executor.marketId)) {
      throw new Error(`duplicate executor market ${executor.marketId}`);
    }
    result.set(executor.marketId, executor);
  }
  return result;
}

function calibrationEntries(calibration, expectedChainId) {
  plainObject(calibration, "launch calibration");
  exactFields(calibration, ["version", "chainId", "markets"], "launch calibration");
  if (calibration.version !== 1 || !Array.isArray(calibration.markets)) {
    throw new TypeError("launch calibration must be a version-1 object");
  }
  if (chainId(calibration.chainId, "launch calibration chainId") !== expectedChainId) {
    throw new Error("launch calibration belongs to another chain");
  }
  const result = new Map();
  for (const [index, market] of calibration.markets.entries()) {
    plainObject(market, `markets[${index}]`);
    exactFields(market, CALIBRATION_FIELDS, `markets[${index}]`);
    if (typeof market.marketId !== "string" || market.marketId.length === 0) {
      throw new TypeError(`markets[${index}].marketId is required`);
    }
    if (result.has(market.marketId)) {
      throw new Error(`duplicate calibrated market ${market.marketId}`);
    }
    result.set(market.marketId, market);
  }
  return result;
}

/**
 * Binds reviewed limits to deployed identities. Output is deliberately paused
 * globally and per market; activation is a separate operator action.
 */
export function prepareExecutionLaunchPolicy({ manifest, calibration }) {
  const executors = manifestEntries(manifest);
  const calibrated = calibrationEntries(calibration, manifest.chainId);
  for (const marketId of calibrated.keys()) {
    if (!executors.has(marketId)) {
      throw new Error(`calibration contains undeployed market ${marketId}`);
    }
  }
  for (const marketId of executors.keys()) {
    if (!calibrated.has(marketId)) {
      throw new Error(`deployment market ${marketId} has no calibration`);
    }
  }
  const raw = {
    version: 1,
    globalState: "paused",
    markets: [...executors.entries()].map(([marketId, executor]) => {
      const limits = calibrated.get(marketId);
      return {
        ...limits,
        marketId,
        state: "paused",
        chainId: String(manifest.chainId),
        executorAddress: executor.executorAddress,
        runtimeHash: executor.runtimeHash,
      };
    }),
  };
  return normalizeExecutionLaunchPolicy(raw);
}

export function jsonExecutionLaunchPolicy(policy) {
  const normalized = normalizeExecutionLaunchPolicy(policy);
  return {
    version: normalized.version,
    globalState: normalized.globalState,
    markets: normalized.markets.map((market) => ({
      ...market,
      chainId: market.chainId.toString(),
      maximumGasLimit: market.maximumGasLimit?.toString() ?? null,
      maximumFeePerGasWei: market.maximumFeePerGasWei?.toString() ?? null,
      minimumProfitBaseUnits:
        market.minimumProfitBaseUnits === null
          ? null
          : market.minimumProfitBaseUnits.toString(),
      minimumNetProfitBaseUnits:
        market.minimumNetProfitBaseUnits === null
          ? null
          : market.minimumNetProfitBaseUnits.toString(),
      additionalNativeFeeUpperBoundWei:
        market.additionalNativeFeeUpperBoundWei === null
          ? null
          : market.additionalNativeFeeUpperBoundWei.toString(),
    })),
  };
}
