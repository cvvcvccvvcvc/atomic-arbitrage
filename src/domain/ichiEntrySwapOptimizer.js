import { quoteIchiImmediateExit } from "./ichiImmediateExit.js";
import { MinimumQuoteCapacityExceeded } from "./minimumQuoteCapacityExceeded.js";

const BPS_DENOMINATOR = 10_000n;

function positive(name, value) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive bigint`);
  }
}

function nonNegative(name, value) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${name} must be a non-negative bigint`);
  }
}

function ceilDivide(value, divisor) {
  return (value + divisor - 1n) / divisor;
}

function amountOut(result, label) {
  const value = typeof result === "bigint" ? result : result?.amountOut;
  nonNegative(label, value);
  return value;
}

/**
 * Quotes one atomic paired-principal cycle on an isolated mutable pool view.
 * The entry and residual exit intentionally share the same session so a pool
 * reused in both directions observes the first swap's price movement.
 */
export async function quoteIchiEntrySwapCycle({
  vaultSnapshot,
  depositTokenIndex = vaultSnapshot?.depositTokenIndex ?? 1,
  principalAmount,
  routeId,
  createQuoteSession,
}) {
  positive("principalAmount", principalAmount);
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError("depositTokenIndex must be 0 or 1");
  }
  if (typeof routeId !== "string" || routeId.length === 0) {
    throw new TypeError("routeId is required");
  }
  if (typeof createQuoteSession !== "function") {
    throw new TypeError("createQuoteSession must be a function");
  }
  const depositToken =
    depositTokenIndex === 0 ? vaultSnapshot.token0 : vaultSnapshot.token1;
  const principalToken =
    depositTokenIndex === 0 ? vaultSnapshot.token1 : vaultSnapshot.token0;
  const session = createQuoteSession();
  if (!session || typeof session.quoteExactInput !== "function") {
    throw new TypeError("quote session must implement quoteExactInput");
  }
  const entryQuote = await session.quoteExactInput(
    routeId,
    principalToken,
    principalAmount,
  );
  const depositAmount = amountOut(entryQuote, "entry swap output");
  if (depositAmount === 0n) throw new RangeError("entry swap returns zero deposit token");
  const vaultExit = quoteIchiImmediateExit(
    vaultSnapshot,
    depositAmount,
    depositTokenIndex,
  );
  const returnedDepositAmount =
    depositTokenIndex === 0 ? vaultExit.amount0 : vaultExit.amount1;
  const returnedPrincipalAmount =
    depositTokenIndex === 0 ? vaultExit.amount1 : vaultExit.amount0;
  const residualExitQuote =
    returnedDepositAmount === 0n
      ? Object.freeze({ amountOut: 0n })
      : await session.quoteExactInput(
          routeId,
          depositToken,
          returnedDepositAmount,
        );
  const residualPrincipalAmount = amountOut(
    residualExitQuote,
    "residual exit output",
  );
  const finalPrincipalAmount =
    returnedPrincipalAmount + residualPrincipalAmount;
  return Object.freeze({
    depositTokenIndex,
    principalToken,
    depositToken,
    principalAmount,
    entryQuote,
    depositAmount,
    vaultExit,
    returnedDepositAmount,
    returnedPrincipalAmount,
    residualExitQuote,
    residualPrincipalAmount,
    finalPrincipalAmount,
    grossProfit: finalPrincipalAmount - principalAmount,
  });
}

/** Finds the best principal size on a fixed grid without RPC calls. */
export async function optimizeIchiEntrySwapPrincipal({
  vaultSnapshot,
  depositTokenIndex = vaultSnapshot?.depositTokenIndex ?? 1,
  routeId,
  createQuoteSession,
  minimumPrincipal,
  maximumPrincipal,
  principalResolution,
  fixedCostPrincipal = 0n,
  proportionalCostBps = 0,
  minimumNetProfit = 1n,
  quoteCapacityFromError = null,
  quoteCycle = quoteIchiEntrySwapCycle,
}) {
  positive("minimumPrincipal", minimumPrincipal);
  positive("maximumPrincipal", maximumPrincipal);
  positive("principalResolution", principalResolution);
  nonNegative("fixedCostPrincipal", fixedCostPrincipal);
  nonNegative("minimumNetProfit", minimumNetProfit);
  if (minimumPrincipal > maximumPrincipal) {
    throw new RangeError("minimumPrincipal exceeds maximumPrincipal");
  }
  if (
    !Number.isInteger(proportionalCostBps) ||
    proportionalCostBps < 0 ||
    proportionalCostBps > 10_000
  ) {
    throw new TypeError("proportionalCostBps must be between 0 and 10000");
  }
  if (
    quoteCapacityFromError !== null &&
    typeof quoteCapacityFromError !== "function"
  ) {
    throw new TypeError("quoteCapacityFromError must be a function or null");
  }
  if (typeof quoteCycle !== "function") {
    throw new TypeError("quoteCycle must be a function");
  }

  const cache = new Map();
  let quoteCalls = 0;
  const evaluate = async (principalAmount) => {
    const key = principalAmount.toString();
    if (cache.has(key)) return cache.get(key);
    const cycle = await quoteCycle({
      vaultSnapshot,
      depositTokenIndex,
      routeId,
      createQuoteSession,
      principalAmount,
    });
    const fundingCost = ceilDivide(
      principalAmount * BigInt(proportionalCostBps),
      BPS_DENOMINATOR,
    );
    const totalCostPrincipal = fixedCostPrincipal + fundingCost;
    const candidate = Object.freeze({
      ...cycle,
      fixedCostPrincipal,
      fundingCostPrincipal: fundingCost,
      totalCostPrincipal,
      netProfit: cycle.grossProfit - totalCostPrincipal,
    });
    cache.set(key, candidate);
    quoteCalls += 1;
    return candidate;
  };
  const capacityAttempt = async (amount) => {
    try {
      return { candidate: await evaluate(amount), capacityLimited: false };
    } catch (error) {
      if (quoteCapacityFromError?.(error) == null) throw error;
      return { candidate: null, capacityLimited: true };
    }
  };

  let boundedMaximum = maximumPrincipal;
  let capacityLimited = false;
  const maximumAttempt = await capacityAttempt(maximumPrincipal);
  if (maximumAttempt.candidate === null) {
    capacityLimited = true;
    const minimumAttempt = await capacityAttempt(minimumPrincipal);
    if (minimumAttempt.candidate === null) {
      throw new MinimumQuoteCapacityExceeded(
        "minimum principal exceeds the quote capacity",
      );
    }
    let valid = ceilDivide(minimumPrincipal, principalResolution);
    let invalid = maximumPrincipal / principalResolution + 1n;
    while (valid + 1n < invalid) {
      const middle = (valid + invalid) >> 1n;
      const attempt = await capacityAttempt(middle * principalResolution);
      if (attempt.candidate === null) invalid = middle;
      else valid = middle;
    }
    boundedMaximum = valid * principalResolution;
  }

  const minimumIndex = ceilDivide(minimumPrincipal, principalResolution);
  const maximumIndex = boundedMaximum / principalResolution;
  if (minimumIndex > maximumIndex) {
    throw new RangeError("principal grid is empty inside the quote capacity");
  }
  let low = minimumIndex;
  let high = maximumIndex;
  while (low < high) {
    const middle = (low + high) >> 1n;
    const [current, next] = await Promise.all([
      evaluate(middle * principalResolution),
      evaluate((middle + 1n) * principalResolution),
    ]);
    if (next.netProfit > current.netProfit) low = middle + 1n;
    else high = middle;
  }

  const amounts = new Set([minimumPrincipal, boundedMaximum]);
  for (let offset = -3n; offset <= 3n; offset += 1n) {
    const index = low + offset;
    if (index >= minimumIndex && index <= maximumIndex) {
      amounts.add(index * principalResolution);
    }
  }
  let optimum = null;
  for (const amount of amounts) {
    const candidate = await evaluate(amount);
    if (optimum === null || candidate.netProfit > optimum.netProfit) {
      optimum = candidate;
    }
  }
  return Object.freeze({
    optimum,
    selected: optimum.netProfit >= minimumNetProfit ? optimum : null,
    quoteCalls,
    evaluatedCandidates: cache.size,
    principalResolution,
    boundedMaximum,
    quoteCapacityLimited: capacityLimited,
  });
}
