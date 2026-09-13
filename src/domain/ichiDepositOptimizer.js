import { quoteIchiToken1ImmediateExit } from "./ichiImmediateExit.js";

function requirePositiveBigInt(name, value) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive bigint`);
  }
}

function requireNonNegativeBigInt(name, value) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${name} must be a non-negative bigint`);
  }
}

function ceilDivide(value, divisor) {
  return (value + divisor - 1n) / divisor;
}

/**
 * Selects a token1 deposit on a fixed grid from one coherent Vault/DEX state.
 * The ICHI immediate-exit plus exact-input DEX profit has one peak while
 * positions, ticks and fees remain fixed, so adjacent grid values support a
 * logarithmic search. A final full transaction simulation is still mandatory.
 */
export async function optimizeIchiToken1Deposit({
  vaultSnapshot,
  quoteToken0Exit,
  minimumDeposit,
  maximumDeposit,
  depositResolution,
  fixedCostToken1 = 0n,
  proportionalCostBps = 0,
  minimumNetProfit = 0n,
}) {
  requirePositiveBigInt("minimumDeposit", minimumDeposit);
  requirePositiveBigInt("maximumDeposit", maximumDeposit);
  requirePositiveBigInt("depositResolution", depositResolution);
  requireNonNegativeBigInt("fixedCostToken1", fixedCostToken1);
  requireNonNegativeBigInt("minimumNetProfit", minimumNetProfit);
  if (
    !Number.isInteger(proportionalCostBps) ||
    proportionalCostBps < 0 ||
    proportionalCostBps > 10_000
  ) {
    throw new TypeError("proportionalCostBps must be an integer between 0 and 10000");
  }
  if (typeof quoteToken0Exit !== "function") {
    throw new TypeError("quoteToken0Exit must be a function");
  }
  if (minimumDeposit > maximumDeposit) {
    throw new RangeError("minimumDeposit exceeds maximumDeposit");
  }
  requirePositiveBigInt("vault deposit1Max", vaultSnapshot.deposit1Max);
  const strictMaximum = vaultSnapshot.deposit1Max - 1n;
  const boundedMaximum =
    maximumDeposit < strictMaximum ? maximumDeposit : strictMaximum;
  if (minimumDeposit > boundedMaximum) {
    throw new RangeError("no deposit fits below the strict Vault limit");
  }

  const minimumIndex = ceilDivide(minimumDeposit, depositResolution);
  const maximumIndex = boundedMaximum / depositResolution;
  if (minimumIndex > maximumIndex) {
    throw new RangeError("deposit grid is empty inside the configured bounds");
  }

  const cache = new Map();
  let quoteCalls = 0;
  const evaluateAmount = async (deposit1) => {
    const key = deposit1.toString();
    if (cache.has(key)) return cache.get(key);
    const vaultExit = quoteIchiToken1ImmediateExit(vaultSnapshot, deposit1);
    const exitQuote = await quoteToken0Exit(vaultExit.amount0);
    const exitAmount1 =
      typeof exitQuote === "bigint" ? exitQuote : exitQuote?.amountOut;
    requireNonNegativeBigInt("token0 exit amount", exitAmount1);
    const grossProfit = vaultExit.amount1 + exitAmount1 - deposit1;
    const proportionalCostToken1 = ceilDivide(
      deposit1 * BigInt(proportionalCostBps),
      10_000n,
    );
    const totalCostToken1 = fixedCostToken1 + proportionalCostToken1;
    const netProfit = grossProfit - totalCostToken1;
    const candidate = {
      deposit1,
      vaultExit,
      exitAmount1,
      grossProfit,
      fixedCostToken1,
      proportionalCostToken1,
      totalCostToken1,
      netProfit,
    };
    cache.set(key, candidate);
    quoteCalls += 1;
    return candidate;
  };
  const evaluateIndex = (index) => evaluateAmount(index * depositResolution);

  let low = minimumIndex;
  let high = maximumIndex;
  while (low < high) {
    const middle = (low + high) >> 1n;
    const [current, next] = await Promise.all([
      evaluateIndex(middle),
      evaluateIndex(middle + 1n),
    ]);
    if (next.netProfit > current.netProfit) low = middle + 1n;
    else high = middle;
  }

  const candidateAmounts = new Set([
    minimumDeposit,
    boundedMaximum,
    minimumIndex * depositResolution,
    maximumIndex * depositResolution,
  ]);
  for (let offset = -3n; offset <= 3n; offset += 1n) {
    const index = low + offset;
    if (index >= minimumIndex && index <= maximumIndex) {
      candidateAmounts.add(index * depositResolution);
    }
  }
  let optimum = null;
  for (const deposit1 of candidateAmounts) {
    const candidate = await evaluateAmount(deposit1);
    if (optimum === null || candidate.netProfit > optimum.netProfit) {
      optimum = candidate;
    }
  }

  return {
    optimum,
    selected: optimum.netProfit >= minimumNetProfit ? optimum : null,
    quoteCalls,
    evaluatedCandidates: cache.size,
    depositResolution,
    boundedMaximum,
  };
}
