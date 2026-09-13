import { quoteIchiImmediateExit } from "./ichiImmediateExit.js";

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
 * Selects a single-sided deposit on a fixed grid from one coherent Vault/DEX state.
 * The ICHI immediate-exit plus exact-input DEX profit has one peak while
 * positions, ticks and fees remain fixed, so adjacent grid values support a
 * logarithmic search. A final full transaction simulation is still mandatory.
 */
export async function optimizeIchiDeposit({
  vaultSnapshot,
  depositTokenIndex = vaultSnapshot.depositTokenIndex ?? 1,
  quotePairedTokenExit,
  minimumDeposit,
  maximumDeposit,
  depositResolution,
  fixedCostDepositToken = 0n,
  proportionalCostBps = 0,
  minimumNetProfit = 0n,
}) {
  requirePositiveBigInt("minimumDeposit", minimumDeposit);
  requirePositiveBigInt("maximumDeposit", maximumDeposit);
  requirePositiveBigInt("depositResolution", depositResolution);
  requireNonNegativeBigInt("fixedCostDepositToken", fixedCostDepositToken);
  requireNonNegativeBigInt("minimumNetProfit", minimumNetProfit);
  if (
    !Number.isInteger(proportionalCostBps) ||
    proportionalCostBps < 0 ||
    proportionalCostBps > 10_000
  ) {
    throw new TypeError("proportionalCostBps must be an integer between 0 and 10000");
  }
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError("depositTokenIndex must be 0 or 1");
  }
  if (typeof quotePairedTokenExit !== "function") {
    throw new TypeError("quotePairedTokenExit must be a function");
  }
  if (minimumDeposit > maximumDeposit) {
    throw new RangeError("minimumDeposit exceeds maximumDeposit");
  }
  const depositLimitName = depositTokenIndex === 0 ? "deposit0Max" : "deposit1Max";
  requirePositiveBigInt(`vault ${depositLimitName}`, vaultSnapshot[depositLimitName]);
  const strictMaximum = vaultSnapshot[depositLimitName] - 1n;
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
  const evaluateAmount = async (depositAmount) => {
    const key = depositAmount.toString();
    if (cache.has(key)) return cache.get(key);
    const vaultExit = quoteIchiImmediateExit(
      vaultSnapshot,
      depositAmount,
      depositTokenIndex,
    );
    const pairedAmount =
      depositTokenIndex === 0 ? vaultExit.amount1 : vaultExit.amount0;
    const returnedDepositAmount =
      depositTokenIndex === 0 ? vaultExit.amount0 : vaultExit.amount1;
    const exitQuote = await quotePairedTokenExit(pairedAmount);
    const exitAmount =
      typeof exitQuote === "bigint" ? exitQuote : exitQuote?.amountOut;
    requireNonNegativeBigInt("paired-token exit amount", exitAmount);
    const grossProfit = returnedDepositAmount + exitAmount - depositAmount;
    const proportionalCostDepositToken = ceilDivide(
      depositAmount * BigInt(proportionalCostBps),
      10_000n,
    );
    const totalCostDepositToken =
      fixedCostDepositToken + proportionalCostDepositToken;
    const netProfit = grossProfit - totalCostDepositToken;
    const candidate = {
      depositTokenIndex,
      depositAmount,
      vaultExit,
      pairedAmount,
      returnedDepositAmount,
      exitAmount,
      grossProfit,
      fixedCostDepositToken,
      proportionalCostDepositToken,
      totalCostDepositToken,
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
  for (const depositAmount of candidateAmounts) {
    const candidate = await evaluateAmount(depositAmount);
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

export async function optimizeIchiToken1Deposit(options) {
  const result = await optimizeIchiDeposit({
    ...options,
    depositTokenIndex: 1,
    quotePairedTokenExit: options.quoteToken0Exit,
    fixedCostDepositToken: options.fixedCostToken1,
  });
  const adapt = (candidate) =>
    candidate === null
      ? null
      : Object.freeze({
          ...candidate,
          deposit1: candidate.depositAmount,
          exitAmount1: candidate.exitAmount,
          fixedCostToken1: candidate.fixedCostDepositToken,
          proportionalCostToken1: candidate.proportionalCostDepositToken,
          totalCostToken1: candidate.totalCostDepositToken,
        });
  const optimum = adapt(result.optimum);
  return Object.freeze({
    ...result,
    optimum,
    selected: result.selected === null ? null : optimum,
  });
}
