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

/** Converts buffered transaction gas to quote-token base units using the
 * executable route's own base/quote output as the ETH price observation. */
export function estimateGasCostInQuoteToken({
  executionGas,
  transactionGasOverhead,
  gasPriceWei,
  gasMultiplierBps,
  baseAmountWei,
  quoteAmount,
  additionalFeeWei = 0n,
}) {
  requireBigInt("executionGas", executionGas, { positive: true });
  requireBigInt("transactionGasOverhead", transactionGasOverhead);
  requireBigInt("gasPriceWei", gasPriceWei, { positive: true });
  requireBigInt("gasMultiplierBps", gasMultiplierBps, { positive: true });
  requireBigInt("baseAmountWei", baseAmountWei, { positive: true });
  requireBigInt("quoteAmount", quoteAmount, { positive: true });
  requireBigInt("additionalFeeWei", additionalFeeWei);

  const rawGasWei = (executionGas + transactionGasOverhead) * gasPriceWei;
  const bufferedGasWei = divideRoundingUp(rawGasWei * gasMultiplierBps, 10_000n);
  const totalFeeWei = bufferedGasWei + additionalFeeWei;
  const quoteTokenCost = divideRoundingUp(
    totalFeeWei * quoteAmount,
    baseAmountWei,
  );
  return { rawGasWei, bufferedGasWei, additionalFeeWei, totalFeeWei, quoteTokenCost };
}
