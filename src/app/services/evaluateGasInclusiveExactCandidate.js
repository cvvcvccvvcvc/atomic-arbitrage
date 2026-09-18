function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

function divideRoundingUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Turns a locally profitable candidate into a gas-inclusive exact
 * result. The exact token call is skipped when the local surplus cannot cover
 * the bounded gas budget. A successful result supplies the minimumProfit that
 * the eventual transaction must use to preserve positive net token economics.
 */
export async function evaluateGasInclusiveExactCandidate({
  localProfit,
  gasPriceWei,
  gasLimitMultiplierBps = 12_000n,
  reviewedGasLimit = null,
  estimateExecution,
  simulateExecution,
  priceNativeCost,
}) {
  requireBigInt("localProfit", localProfit, { positive: true });
  requireBigInt("gasPriceWei", gasPriceWei, { positive: true });
  requireBigInt("gasLimitMultiplierBps", gasLimitMultiplierBps, {
    positive: true,
  });
  if (gasLimitMultiplierBps < 10_000n) {
    throw new RangeError("gasLimitMultiplierBps must be at least 10000");
  }
  if (reviewedGasLimit !== null) {
    requireBigInt("reviewedGasLimit", reviewedGasLimit, { positive: true });
  }
  if (reviewedGasLimit === null && typeof estimateExecution !== "function") {
    throw new TypeError("estimateExecution must be a function");
  }
  if (typeof simulateExecution !== "function") {
    throw new TypeError("simulateExecution must be a function");
  }
  if (typeof priceNativeCost !== "function") {
    throw new TypeError("priceNativeCost must be a function");
  }

  let estimate = null;
  let gasLimit = reviewedGasLimit;
  if (gasLimit === null) {
    estimate = await estimateExecution({ minimumProfit: 1n });
    if (estimate?.executable !== true) {
      return Object.freeze({
        executable: false,
        gasProfitable: false,
        reason: "gas-estimation-reverted",
        estimate,
        gasLimitSource: "estimated",
      });
    }
    requireBigInt("estimated execution gas", estimate.executionGas, {
      positive: true,
    });
    gasLimit = divideRoundingUp(
      estimate.executionGas * gasLimitMultiplierBps,
      10_000n,
    );
  }
  const gasLimitSource = reviewedGasLimit === null ? "estimated" : "reviewed-cap";
  const maximumNativeGasCost = gasLimit * gasPriceWei;
  const maximumGasCostDepositToken = await priceNativeCost({
    nativeCostWei: maximumNativeGasCost,
    gasLimit,
    gasPriceWei,
    estimate,
  });
  requireBigInt(
    "maximumGasCostDepositToken",
    maximumGasCostDepositToken,
    { positive: true },
  );
  const transactionMinimumProfit = maximumGasCostDepositToken + 1n;
  if (localProfit < transactionMinimumProfit) {
    return Object.freeze({
      executable: true,
      gasProfitable: false,
      reason: "local-profit-does-not-cover-gas",
      estimate,
      gasLimitSource,
      gasLimit,
      maximumNativeGasCost,
      maximumGasCostDepositToken,
      transactionMinimumProfit,
      localNetAfterMaximumGas: localProfit - maximumGasCostDepositToken,
    });
  }

  const exact = await simulateExecution({
    minimumProfit: transactionMinimumProfit,
    gasLimit,
  });
  if (exact?.executable !== true) {
    return Object.freeze({
      executable: false,
      gasProfitable: false,
      reason: "exact-execution-reverted",
      estimate,
      exact,
      gasLimitSource,
      gasLimit,
      maximumNativeGasCost,
      maximumGasCostDepositToken,
      transactionMinimumProfit,
    });
  }
  requireBigInt("exact profit", exact.profit, { positive: true });
  if (exact.profit < transactionMinimumProfit) {
    throw new Error("exact execution violated its minimum profit");
  }
  return Object.freeze({
    executable: true,
    gasProfitable: true,
    reason: null,
    estimate,
    exact,
    gasLimitSource,
    gasLimit,
    maximumNativeGasCost,
    maximumGasCostDepositToken,
    transactionMinimumProfit,
    exactNetAfterMaximumGas: exact.profit - maximumGasCostDepositToken,
  });
}
