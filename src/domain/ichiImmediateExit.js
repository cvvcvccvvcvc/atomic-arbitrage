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
 * Models an immediate token1-only ICHI deposit followed by withdrawal.
 *
 * ICHI synchronizes position fees before pricing the deposit. A normal view
 * snapshot can lag that fee sync; callers must treat this quote as candidate
 * selection only and keep a complete transaction simulation as the final gate.
 */
export function quoteIchiToken1ImmediateExit(snapshot, deposit1) {
  requireUint("deposit1", deposit1);
  if (deposit1 === 0n) throw new RangeError("deposit1 must be positive");
  for (const name of [
    "deposit1Max",
    "totalSupply",
    "total0",
    "total1",
    "free0",
    "free1",
    "sqrtPriceX96",
  ]) {
    requireUint(name, snapshot[name]);
  }
  if (deposit1 >= snapshot.deposit1Max) {
    throw new RangeError("deposit1 must be strictly below deposit1Max");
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
  const priceForPool = [spotPrice, twapPrice, auxTwapPrice].reduce(
    (maximum, price) => (price > maximum ? price : maximum),
  );
  const pool0PricedInToken1 =
    (snapshot.total0 * priceForPool) / PRECISION;
  const poolValueToken1 = pool0PricedInToken1 + snapshot.total1;
  if (poolValueToken1 === 0n) {
    throw new RangeError("ICHI Vault has zero token1-denominated value");
  }

  const shares =
    (deposit1 * snapshot.totalSupply) / poolValueToken1;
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
  const unused0 = (snapshot.free0 * shares) / supplyAfterDeposit;
  const unused1 =
    ((snapshot.free1 + deposit1) * shares) / supplyAfterDeposit;

  return {
    shares,
    amount0: base.amount0 + limit.amount0 + unused0,
    amount1: base.amount1 + limit.amount1 + unused1,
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
