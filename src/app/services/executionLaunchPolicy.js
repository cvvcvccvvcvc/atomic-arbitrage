import { getAddress } from "ethers";

const HASH = /^0x[0-9a-f]{64}$/iu;

/** Networks where native transaction cost includes a fee outside gas × price. */
export function requiresAdditionalNativeFee(chainId) {
  return chainId === 8_453n || chainId === 4_114n || chainId === 57_073n;
}

function nonNegativeBigInt(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a non-negative integer`, { cause: error });
  }
  if (parsed < 0n) throw new TypeError(`${label} must be a non-negative integer`);
  return parsed;
}

function positiveBigInt(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a positive integer`, { cause: error });
  }
  if (parsed <= 0n) throw new TypeError(`${label} must be a positive integer`);
  return parsed;
}

function nullablePositiveBigInt(value, label) {
  return value === null ? null : positiveBigInt(value, label);
}

function positiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
  return value;
}

function state(value, label) {
  if (value !== "paused" && value !== "armed") {
    throw new TypeError(`${label} must be paused or armed`);
  }
  return value;
}

function preflightMode(value, label) {
  if (value !== "required" && value !== "disabled") {
    throw new TypeError(`${label} must be required or disabled`);
  }
  return value;
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

function address(value, label) {
  try {
    return getAddress(value);
  } catch (error) {
    throw new TypeError(`${label} must be an address`, { cause: error });
  }
}

function normalizeMarket(value, index, globalState) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`markets[${index}] must be an object`);
  }
  if (typeof value.marketId !== "string" || value.marketId.length === 0) {
    throw new TypeError(`markets[${index}].marketId is required`);
  }
  const normalizedPreflightMode = preflightMode(
    value.preflightMode ?? "required",
    `markets[${index}].preflightMode`,
  );
  const normalizedState = state(value.state, `markets[${index}].state`);
  const minimumProfitBaseUnits =
    value.minimumProfitBaseUnits === undefined ||
    value.minimumProfitBaseUnits === null
      ? null
      : positiveBigInt(
          value.minimumProfitBaseUnits,
          `markets[${index}].minimumProfitBaseUnits`,
        );
  const minimumNetProfitBaseUnits =
    value.minimumNetProfitBaseUnits === undefined ||
    value.minimumNetProfitBaseUnits === null
      ? null
      : positiveBigInt(
          value.minimumNetProfitBaseUnits,
          `markets[${index}].minimumNetProfitBaseUnits`,
        );
  if (
    globalState === "armed" &&
    normalizedState === "armed" &&
    normalizedPreflightMode === "required" &&
    minimumNetProfitBaseUnits === null
  ) {
    throw new TypeError(
      `markets[${index}].minimumNetProfitBaseUnits is required for armed preflight`,
    );
  }
  if (normalizedPreflightMode === "disabled" && minimumNetProfitBaseUnits !== null) {
    throw new TypeError(
      `markets[${index}].minimumNetProfitBaseUnits is only used in preflight mode`,
    );
  }
  if (normalizedPreflightMode === "disabled" && minimumProfitBaseUnits === null) {
    throw new TypeError(
      `markets[${index}].minimumProfitBaseUnits is required when preflight is disabled`,
    );
  }
  const normalizedChainId = positiveBigInt(value.chainId, `markets[${index}].chainId`);
  const additionalNativeFeeUpperBoundWei =
    value.additionalNativeFeeUpperBoundWei === undefined ||
    value.additionalNativeFeeUpperBoundWei === null
      ? null
      : nonNegativeBigInt(
          value.additionalNativeFeeUpperBoundWei,
          `markets[${index}].additionalNativeFeeUpperBoundWei`,
        );
  if (
    normalizedPreflightMode === "disabled" &&
    requiresAdditionalNativeFee(normalizedChainId) &&
    (additionalNativeFeeUpperBoundWei === null ||
      additionalNativeFeeUpperBoundWei === 0n)
  ) {
    throw new TypeError(
      `markets[${index}].additionalNativeFeeUpperBoundWei is required for direct execution on this chain`,
    );
  }
  if (
    normalizedPreflightMode === "required" &&
    additionalNativeFeeUpperBoundWei !== null
  ) {
    throw new TypeError(
      `markets[${index}].additionalNativeFeeUpperBoundWei is only used in direct mode`,
    );
  }
  const maximumGasLimit = nullablePositiveBigInt(
    value.maximumGasLimit,
    `markets[${index}].maximumGasLimit`,
  );
  const maximumFeePerGasWei = nullablePositiveBigInt(
    value.maximumFeePerGasWei,
    `markets[${index}].maximumFeePerGasWei`,
  );
  if (
    globalState === "armed" &&
    normalizedState === "armed" &&
    (maximumGasLimit === null || maximumFeePerGasWei === null)
  ) {
    throw new TypeError(`markets[${index}] requires calibrated gas and fee caps when armed`);
  }
  return Object.freeze({
    marketId: value.marketId,
    state: normalizedState,
    chainId: normalizedChainId,
    executorAddress: address(
      value.executorAddress,
      `markets[${index}].executorAddress`,
    ),
    runtimeHash: hash(value.runtimeHash, `markets[${index}].runtimeHash`),
    maximumGasLimit,
    maximumFeePerGasWei,
    preflightMode: normalizedPreflightMode,
    minimumProfitBaseUnits,
    minimumNetProfitBaseUnits,
    additionalNativeFeeUpperBoundWei,
    maximumConsecutiveFailures: positiveSafeInteger(
      value.maximumConsecutiveFailures,
      `markets[${index}].maximumConsecutiveFailures`,
    ),
    requiredConfirmations: positiveSafeInteger(
      value.requiredConfirmations,
      `markets[${index}].requiredConfirmations`,
    ),
    maximumReplacementScanBlocks: positiveSafeInteger(
      value.maximumReplacementScanBlocks,
      `markets[${index}].maximumReplacementScanBlocks`,
    ),
  });
}

/** Validates one operator-authored, disabled-by-default launch policy. */
export function normalizeExecutionLaunchPolicy(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.version !== 1 ||
    !Array.isArray(value.markets)
  ) {
    throw new TypeError("execution launch policy must be a version-1 object");
  }
  const normalizedGlobalState = state(value.globalState, "globalState");
  const markets = value.markets.map((market, index) =>
    normalizeMarket(market, index, normalizedGlobalState),
  );
  const ids = new Set();
  for (const market of markets) {
    if (ids.has(market.marketId)) {
      throw new Error(`duplicate launch market ${market.marketId}`);
    }
    ids.add(market.marketId);
  }
  return Object.freeze({
    version: 1,
    globalState: normalizedGlobalState,
    markets: Object.freeze(markets),
  });
}

function transactionFee(intent) {
  const transaction = intent?.transaction;
  if (transaction === null || typeof transaction !== "object") {
    throw new TypeError("execution intent transaction is required");
  }
  const value = transaction.maxFeePerGas ?? transaction.gasPrice;
  return positiveBigInt(value, "execution intent fee per gas");
}

/** Performs the final operator policy check without effects. */
export function authorizeExecutionIntent({
  policy,
  intent,
  consecutiveFailures = 0,
}) {
  const normalized = normalizeExecutionLaunchPolicy(policy);
  if (!Number.isSafeInteger(consecutiveFailures) || consecutiveFailures < 0) {
    throw new TypeError("consecutiveFailures must be a non-negative integer");
  }
  if (normalized.globalState !== "armed") {
    return Object.freeze({ authorized: false, reason: "global-paused" });
  }
  if (typeof intent?.marketId !== "string") {
    throw new TypeError("execution intent marketId is required");
  }
  const market = normalized.markets.find(
    ({ marketId }) => marketId === intent.marketId,
  );
  if (!market) {
    return Object.freeze({ authorized: false, reason: "market-not-approved" });
  }
  if (market.state !== "armed") {
    return Object.freeze({ authorized: false, reason: "market-paused" });
  }
  if (BigInt(intent.chainId) !== market.chainId) {
    throw new Error("execution intent chain does not match launch policy");
  }
  if (address(intent.executorAddress, "execution intent executor") !== market.executorAddress) {
    throw new Error("execution intent executor does not match launch policy");
  }
  if (hash(intent.runtimeHash, "execution intent runtime hash") !== market.runtimeHash) {
    throw new Error("execution intent runtime does not match launch policy");
  }
  if (intent.preflightMode !== market.preflightMode) {
    return Object.freeze({ authorized: false, reason: "preflight-mode-changed" });
  }
  if (market.preflightMode === "disabled") {
    const minimumProfit = positiveBigInt(
      intent.transactionMinimumProfit,
      "execution intent minimum profit",
    );
    if (minimumProfit < market.minimumProfitBaseUnits) {
      return Object.freeze({ authorized: false, reason: "minimum-profit-floor" });
    }
    if (intent.additionalNativeCostWei !== (market.additionalNativeFeeUpperBoundWei ?? 0n)) {
      return Object.freeze({ authorized: false, reason: "additional-native-fee-bound" });
    }
  } else {
    if (intent.maximumGasCostDepositToken === null ||
        intent.maximumGasCostDepositToken === undefined) {
      return Object.freeze({ authorized: false, reason: "missing-gas-cost-evidence" });
    }
    const gasCost = positiveBigInt(
      intent.maximumGasCostDepositToken,
      "execution intent maximum token gas cost",
    );
    const minimumProfit = positiveBigInt(
      intent.transactionMinimumProfit,
      "execution intent minimum profit",
    );
    if (minimumProfit < gasCost + market.minimumNetProfitBaseUnits) {
      return Object.freeze({ authorized: false, reason: "minimum-net-profit-floor" });
    }
  }
  const gasLimit = positiveBigInt(intent.gasLimit, "execution intent gas limit");
  if (gasLimit > market.maximumGasLimit) {
    return Object.freeze({ authorized: false, reason: "gas-limit-cap" });
  }
  if (transactionFee(intent) > market.maximumFeePerGasWei) {
    return Object.freeze({ authorized: false, reason: "fee-cap" });
  }
  if (consecutiveFailures >= market.maximumConsecutiveFailures) {
    return Object.freeze({ authorized: false, reason: "failure-circuit-open" });
  }
  return Object.freeze({ authorized: true, reason: null, market });
}
