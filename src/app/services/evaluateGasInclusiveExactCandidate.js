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
  minimumNetProfitBaseUnits = 1n,
  estimateReviewedExecution = false,
  estimateExecution,
  simulateExecution,
  priceNativeCost,
}) {
  requireBigInt("localProfit", localProfit, { positive: true });
  requireBigInt("gasPriceWei", gasPriceWei, { positive: true });
  requireBigInt("minimumNetProfitBaseUnits", minimumNetProfitBaseUnits, { positive: true });
  requireBigInt("gasLimitMultiplierBps", gasLimitMultiplierBps, {
    positive: true,
  });
  if (gasLimitMultiplierBps < 10_000n) {
    throw new RangeError("gasLimitMultiplierBps must be at least 10000");
  }
  if (reviewedGasLimit !== null) {
    requireBigInt("reviewedGasLimit", reviewedGasLimit, { positive: true });
  }
  if (typeof estimateReviewedExecution !== "boolean") {
    throw new TypeError("estimateReviewedExecution must be a boolean");
  }
  if (
    (reviewedGasLimit === null || estimateReviewedExecution) &&
    typeof estimateExecution !== "function"
  ) {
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
  if (gasLimit === null || estimateReviewedExecution) {
    estimate = await estimateExecution({
      minimumProfit: 1n,
      ...(gasLimit === null ? {} : { gasLimit }),
    });
    if (estimate?.executable !== true) {
      return Object.freeze({
        executable: false,
        gasProfitable: false,
        reason: "gas-estimation-reverted",
        estimate,
        gasLimitSource: gasLimit === null ? "estimated" : "reviewed-cap",
      });
    }
    requireBigInt("estimated execution gas", estimate.executionGas, {
      positive: true,
    });
    if (gasLimit === null) {
      gasLimit = divideRoundingUp(
        estimate.executionGas * gasLimitMultiplierBps,
        10_000n,
      );
    } else if (estimate.executionGas > gasLimit) {
      return Object.freeze({
        executable: false,
        gasProfitable: false,
        reason: "reviewed-gas-cap-exceeded",
        estimate,
        gasLimitSource: "reviewed-cap",
        gasLimit,
      });
    }
  }
  const gasLimitSource = reviewedGasLimit === null ? "estimated" : "reviewed-cap";
  const maximumNativeGasCost = gasLimit * gasPriceWei;
  const estimatedAdditionalNativeCostWei = estimate?.additionalNativeCostWei ?? 0n;
  requireBigInt("estimated additionalNativeCostWei", estimatedAdditionalNativeCostWei);
  const priced = await priceNativeCost({
    nativeCostWei: maximumNativeGasCost + estimatedAdditionalNativeCostWei,
    gasLimit,
    gasPriceWei,
    estimate,
  });
  const pricedAdditionalNativeCostWei =
    typeof priced === "bigint" ? 0n : priced?.additionalNativeCostWei;
  requireBigInt("priced additionalNativeCostWei", pricedAdditionalNativeCostWei);
  const maximumGasCostDepositToken =
    typeof priced === "bigint" ? priced : priced?.depositTokenCost;
  requireBigInt(
    "maximumGasCostDepositToken",
    maximumGasCostDepositToken,
    { positive: true },
  );
  const additionalNativeCostWei =
    estimatedAdditionalNativeCostWei + pricedAdditionalNativeCostWei;
  const maximumTotalNativeCost =
    maximumNativeGasCost + additionalNativeCostWei;
  const unsignedTransactionSizeUpperBound =
    typeof priced === "bigint"
      ? estimate?.feeUpperBounds?.unsignedTransactionSizeUpperBound ?? null
      : priced?.unsignedTransactionSizeUpperBound ?? null;
  if (unsignedTransactionSizeUpperBound !== null) {
    requireBigInt("unsignedTransactionSizeUpperBound", unsignedTransactionSizeUpperBound, {
      positive: true,
    });
  }
  const transactionMinimumProfit = maximumGasCostDepositToken + minimumNetProfitBaseUnits;
  if (localProfit < transactionMinimumProfit) {
    return Object.freeze({
      executable: true,
      gasProfitable: false,
      reason: "local-profit-does-not-cover-gas",
      estimate,
      gasLimitSource,
      gasLimit,
      maximumNativeGasCost,
      additionalNativeCostWei,
      maximumTotalNativeCost,
      unsignedTransactionSizeUpperBound,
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
      reason: exact.gasLimitExhausted === true
        ? "exact-gas-limit-exceeded"
        : "exact-execution-reverted",
      estimate,
      exact,
      gasLimitSource,
      gasLimit,
      maximumNativeGasCost,
      additionalNativeCostWei,
      maximumTotalNativeCost,
      unsignedTransactionSizeUpperBound,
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
    additionalNativeCostWei,
    maximumTotalNativeCost,
    unsignedTransactionSizeUpperBound,
    maximumGasCostDepositToken,
    transactionMinimumProfit,
    exactNetAfterMaximumGas: exact.profit - maximumGasCostDepositToken,
  });
}
