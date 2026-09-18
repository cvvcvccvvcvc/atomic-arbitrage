import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "./concentratedLiquidity.js";

const PRECISION = 10n ** 18n;
const Q128 = 1n << 128n;
const Q192 = 1n << 192n;

function requireUint(name, value) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${name} must be a non-negative bigint`);
  }
}

function addressAsInteger(address) {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new TypeError(`invalid token address ${address}`);
  }
  return BigInt(address);
}

/** Matches ICHI's OracleLibrary.getQuoteAtTick with EVM integer rounding. */
export function quoteAtTick(tick, baseAmount, baseToken, quoteToken) {
  requireUint("baseAmount", baseAmount);
  const sqrtRatioX96 = sqrtRatioAtTick(tick);
  const baseBeforeQuote = addressAsInteger(baseToken) < addressAsInteger(quoteToken);
  if (sqrtRatioX96 <= Q128 - 1n) {
    const ratioX192 = sqrtRatioX96 * sqrtRatioX96;
    return baseBeforeQuote
      ? (ratioX192 * baseAmount) / Q192
      : (Q192 * baseAmount) / ratioX192;
  }
  const ratioX128 = (sqrtRatioX96 * sqrtRatioX96) / (1n << 64n);
  return baseBeforeQuote
    ? (ratioX128 * baseAmount) / Q128
    : (Q128 * baseAmount) / ratioX128;
}

function relativePriceDelta(left, right) {
  if (left === right) return 0n;
  const denominator = left > right ? left : right;
  if (denominator === 0n) {
    throw new RangeError("ICHI oracle price must be positive");
  }
  const difference = left > right ? left - right : right - left;
  return (difference * PRECISION) / denominator;
}

/**
 * Reproduces ICHI's same-block manipulation guard. When spot has moved beyond
 * hysteresis and the source oracle was updated in this block, deposit() rejects
 * even though pricing and route economics are otherwise valid.
 */
export function isIchiDepositTemporarilyBlocked(snapshot) {
  if (
    typeof snapshot?.hysteresis !== "bigint" ||
    !Number.isInteger(snapshot?.sourcePriceTimestamp) ||
    !Number.isInteger(snapshot?.blockTimestamp)
  ) {
    return false;
  }
  requireUint("hysteresis", snapshot.hysteresis);
  if (snapshot.sourcePriceTimestamp !== snapshot.blockTimestamp) return false;
  const spotPrice = quoteAtTick(
    snapshot.spotTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  const twapPrice = quoteAtTick(
    snapshot.twapTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  if (relativePriceDelta(spotPrice, twapPrice) > snapshot.hysteresis) {
    return true;
  }
  if (snapshot.auxTwapPeriod === 0) return false;
  const auxTwapPrice = quoteAtTick(
    snapshot.auxTwapTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  return relativePriceDelta(spotPrice, auxTwapPrice) > snapshot.hysteresis;
}

function positionExit(position, sqrtPriceX96, shares, supplyAfterDeposit) {
  requireUint("position liquidity", position.liquidity);
  const liquidityBurned =
    (position.liquidity * shares) / supplyAfterDeposit;
  const amounts = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    liquidityBurned,
  );
  return { liquidityBurned, ...amounts };
}

/**
 * Models an immediate single-sided ICHI deposit followed by withdrawal.
 *
 * ICHI values both the deposit and the Vault in token1. A token0 deposit is
 * converted with the lowest observed price while the Vault token0 balance is
 * converted with the highest observed price. This matches the contract's
 * conservative minting rule in either allowed direction.
 *
 * ICHI synchronizes position fees before pricing the deposit. A normal view
 * snapshot can lag that fee sync; callers must treat this quote as candidate
 * selection only and refresh accrued fees before applying the market's
 * reviewed preflight or direct execution gate.
 */
export function quoteIchiImmediateExit(
  snapshot,
  depositAmount,
  depositTokenIndex = snapshot.depositTokenIndex ?? 1,
) {
  if (snapshot.feeAccrualDirty === true) {
    throw new Error("ICHI Vault LP fee accrual must be refreshed before quoting");
  }
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError("depositTokenIndex must be 0 or 1");
  }
  if (isIchiDepositTemporarilyBlocked(snapshot)) {
    throw new RangeError(
      "ICHI Vault temporarily blocks deposits after a same-block source price update",
    );
  }
  requireUint("depositAmount", depositAmount);
  if (depositAmount === 0n) {
    throw new RangeError("depositAmount must be positive");
  }
  const depositLimitName = depositTokenIndex === 0 ? "deposit0Max" : "deposit1Max";
  for (const name of [
    depositLimitName,
    "totalSupply",
    "total0",
    "total1",
    "free0",
    "free1",
    "sqrtPriceX96",
  ]) {
    requireUint(name, snapshot[name]);
  }
  if (depositAmount >= snapshot[depositLimitName]) {
    throw new RangeError(
      `depositAmount must be strictly below ${depositLimitName}`,
    );
  }
  if (snapshot.totalSupply === 0n) {
    throw new RangeError("empty ICHI Vault is outside the immediate-exit model");
  }
  if (snapshot.totalSupply < 1_000n) {
    throw new RangeError("Vault supply cannot preserve ICHI minimum shares");
  }

  const spotPrice = quoteAtTick(
    snapshot.spotTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  const twapPrice = quoteAtTick(
    snapshot.twapTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  const auxTwapPrice = quoteAtTick(
    snapshot.auxTwapTick,
    PRECISION,
    snapshot.token0,
    snapshot.token1,
  );
  const observedPrices = [spotPrice, twapPrice, auxTwapPrice];
  const priceForDeposit = observedPrices.reduce(
    (minimum, price) => (price < minimum ? price : minimum),
  );
  const priceForPool = observedPrices.reduce(
    (maximum, price) => (price > maximum ? price : maximum),
  );
  const pool0PricedInToken1 =
    (snapshot.total0 * priceForPool) / PRECISION;
  const poolValueToken1 = pool0PricedInToken1 + snapshot.total1;
  if (poolValueToken1 === 0n) {
    throw new RangeError("ICHI Vault has zero token1-denominated value");
  }

  const deposit0 = depositTokenIndex === 0 ? depositAmount : 0n;
  const deposit1 = depositTokenIndex === 1 ? depositAmount : 0n;
  const deposit0PricedInToken1 =
    (deposit0 * priceForDeposit) / PRECISION;
  const depositValueToken1 = deposit1 + deposit0PricedInToken1;
  const shares =
    (depositValueToken1 * snapshot.totalSupply) / poolValueToken1;
  if (shares === 0n) throw new RangeError("deposit mints zero Vault shares");
  const supplyAfterDeposit = snapshot.totalSupply + shares;
  const base = positionExit(
    snapshot.basePosition,
    snapshot.sqrtPriceX96,
    shares,
    supplyAfterDeposit,
  );
  const limit = positionExit(
    snapshot.limitPosition,
    snapshot.sqrtPriceX96,
    shares,
    supplyAfterDeposit,
  );
  const unused0 =
    ((snapshot.free0 + deposit0) * shares) / supplyAfterDeposit;
  const unused1 =
    ((snapshot.free1 + deposit1) * shares) / supplyAfterDeposit;

  return {
    shares,
    amount0: base.amount0 + limit.amount0 + unused0,
    amount1: base.amount1 + limit.amount1 + unused1,
    depositTokenIndex,
    depositAmount,
    deposit0,
    deposit1,
    priceForDeposit,
    priceForPool,
    spotPrice,
    twapPrice,
    auxTwapPrice,
    poolValueToken1,
    supplyAfterDeposit,
    base,
    limit,
    unused0,
    unused1,
  };
}

export function quoteIchiToken1ImmediateExit(snapshot, deposit1) {
  return quoteIchiImmediateExit(snapshot, deposit1, 1);
}

export function quoteIchiToken0ImmediateExit(snapshot, deposit0) {
  return quoteIchiImmediateExit(snapshot, deposit0, 0);
}
