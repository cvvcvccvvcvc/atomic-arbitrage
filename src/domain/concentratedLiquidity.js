const Q96 = 1n << 96n;
const Q128 = 1n << 128n;
const UINT256_MASK = (1n << 256n) - 1n;
const MAX_TICK = 887272;
const MIN_TICK = -MAX_TICK;
const MIN_SQRT_RATIO = 4295128739n;
const MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342n;
const FEE_DENOMINATOR = 1_000_000n;

// Integer formulations follow Uniswap V3 core TickMath, SqrtPriceMath and
// SwapMath. Fork tests below compare every public result with deployed pools.

export class IncompleteTickSnapshot extends Error {
  constructor(wordPosition) {
    super(`tick bitmap word ${wordPosition} is not loaded`);
    this.name = "IncompleteTickSnapshot";
    this.wordPosition = wordPosition;
  }
}

function divideRoundingUp(numerator, denominator) {
  const quotient = numerator / denominator;
  return quotient + (numerator % denominator === 0n ? 0n : 1n);
}

function multiplyDivideRoundingUp(a, b, denominator) {
  return divideRoundingUp(a * b, denominator);
}

function bitPosition(value) {
  return ((value % 256) + 256) % 256;
}

function mostSignificantBit(value) {
  return value.toString(2).length - 1;
}

function leastSignificantBit(value) {
  let bit = 0;
  let remaining = value;
  while ((remaining & 1n) === 0n) {
    remaining >>= 1n;
    bit += 1;
  }
  return bit;
}

export function sqrtRatioAtTick(tick) {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) {
    throw new RangeError(`tick ${tick} is outside the V3 range`);
  }
  const absoluteTick = Math.abs(tick);
  let ratio =
    (absoluteTick & 1) !== 0 ? 0xfffcb933bd6fad37aa2d162d1a594001n : Q128;
  const factors = [
    [0x2, 0xfff97272373d413259a46990580e213an],
    [0x4, 0xfff2e50f5f656932ef12357cf3c7fdccn],
    [0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
    [0x10, 0xffcb9843d60f6159c9db58835c926644n],
    [0x20, 0xff973b41fa98c081472e6896dfb254c0n],
    [0x40, 0xff2ea16466c96a3843ec78b326b52861n],
    [0x80, 0xfe5dee046a99a2a811c461f1969c3053n],
    [0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
    [0x200, 0xf987a7253ac413176f2b074cf7815e54n],
    [0x400, 0xf3392b0822b70005940c7a398e4b70f3n],
    [0x800, 0xe7159475a2c29b7443b29c7fa6e889d9n],
    [0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825n],
    [0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5n],
    [0x4000, 0x70d869a156d2a1b890bb3df62baf32f7n],
    [0x8000, 0x31be135f97d08fd981231505542fcfa6n],
    [0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
    [0x20000, 0x5d6af8dedb81196699c329225ee604n],
    [0x40000, 0x2216e584f5fa1ea926041bedfe98n],
    [0x80000, 0x48a170391f7dc42444e8fa2n],
  ];
  for (const [mask, factor] of factors) {
    if ((absoluteTick & mask) !== 0) ratio = (ratio * factor) >> 128n;
  }
  if (tick > 0) ratio = UINT256_MASK / ratio;
  return (ratio >> 32n) + (ratio % (1n << 32n) === 0n ? 0n : 1n);
}

function tickAtSqrtRatio(sqrtPriceX96) {
  if (sqrtPriceX96 < MIN_SQRT_RATIO || sqrtPriceX96 >= MAX_SQRT_RATIO) {
    throw new RangeError("sqrt price is outside the V3 range");
  }
  let low = MIN_TICK;
  let high = MAX_TICK;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (sqrtRatioAtTick(middle) <= sqrtPriceX96) low = middle;
    else high = middle - 1;
  }
  return low;
}

function amount0Delta(sqrtA, sqrtB, liquidity, roundUp) {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  if (sqrtA <= 0n) throw new RangeError("sqrt price must be positive");
  const numerator1 = liquidity << 96n;
  const numerator2 = sqrtB - sqrtA;
  return roundUp
    ? divideRoundingUp(
        multiplyDivideRoundingUp(numerator1, numerator2, sqrtB),
        sqrtA,
      )
    : (numerator1 * numerator2) / sqrtB / sqrtA;
}

function amount1Delta(sqrtA, sqrtB, liquidity, roundUp) {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  const product = liquidity * (sqrtB - sqrtA);
  return roundUp ? divideRoundingUp(product, Q96) : product / Q96;
}

/**
 * Token amounts represented by concentrated liquidity at one pool price.
 * This matches Algebra/Uniswap LiquidityAmounts and rounds both outputs down.
 */
export function amountsForConcentratedLiquidity(
  sqrtPriceX96,
  sqrtLowerX96,
  sqrtUpperX96,
  liquidity,
) {
  if (typeof liquidity !== "bigint" || liquidity < 0n) {
    throw new TypeError("liquidity must be a non-negative bigint");
  }
  if (liquidity === 0n) {
    return { amount0: 0n, amount1: 0n };
  }
  if (sqrtLowerX96 > sqrtUpperX96) {
    [sqrtLowerX96, sqrtUpperX96] = [sqrtUpperX96, sqrtLowerX96];
  }
  if (sqrtLowerX96 <= 0n || sqrtLowerX96 === sqrtUpperX96) {
    throw new RangeError(
      "liquidity price range must be positive and non-empty",
    );
  }
  if (sqrtPriceX96 <= sqrtLowerX96) {
    return {
      amount0: amount0Delta(sqrtLowerX96, sqrtUpperX96, liquidity, false),
      amount1: 0n,
    };
  }
  if (sqrtPriceX96 < sqrtUpperX96) {
    return {
      amount0: amount0Delta(sqrtPriceX96, sqrtUpperX96, liquidity, false),
      amount1: amount1Delta(sqrtLowerX96, sqrtPriceX96, liquidity, false),
    };
  }
  return {
    amount0: 0n,
    amount1: amount1Delta(sqrtLowerX96, sqrtUpperX96, liquidity, false),
  };
}

function nextSqrtFromAmount0RoundingUp(sqrtPrice, liquidity, amount, add) {
  if (amount === 0n) return sqrtPrice;
  const numerator1 = liquidity << 96n;
  if (add) {
    const fullProduct = amount * sqrtPrice;
    if (fullProduct <= UINT256_MASK) {
      const denominator = numerator1 + fullProduct;
      if (denominator <= UINT256_MASK && denominator >= numerator1) {
        return multiplyDivideRoundingUp(numerator1, sqrtPrice, denominator);
      }
    }
    return divideRoundingUp(numerator1, numerator1 / sqrtPrice + amount);
  }
  const product = amount * sqrtPrice;
  if (product > UINT256_MASK || numerator1 <= product) {
    throw new RangeError("amount0 removes more liquidity than is available");
  }
  return multiplyDivideRoundingUp(numerator1, sqrtPrice, numerator1 - product);
}

function nextSqrtFromAmount1RoundingDown(sqrtPrice, liquidity, amount, add) {
  const quotient = add
    ? (amount << 96n) / liquidity
    : divideRoundingUp(amount << 96n, liquidity);
  if (!add && sqrtPrice <= quotient) {
    throw new RangeError("amount1 removes more liquidity than is available");
  }
  return add ? sqrtPrice + quotient : sqrtPrice - quotient;
}

function nextSqrtFromInput(sqrtPrice, liquidity, amountIn, zeroForOne) {
  if (sqrtPrice <= 0n || liquidity <= 0n) {
    throw new RangeError("sqrt price and liquidity must be positive");
  }
  return zeroForOne
    ? nextSqrtFromAmount0RoundingUp(sqrtPrice, liquidity, amountIn, true)
    : nextSqrtFromAmount1RoundingDown(sqrtPrice, liquidity, amountIn, true);
}

function computeSwapStep(
  sqrtCurrent,
  sqrtTarget,
  liquidity,
  amountRemaining,
  feePips,
) {
  const zeroForOne = sqrtCurrent >= sqrtTarget;
  const amountRemainingLessFee =
    (amountRemaining * (FEE_DENOMINATOR - feePips)) / FEE_DENOMINATOR;
  let amountIn = zeroForOne
    ? amount0Delta(sqrtTarget, sqrtCurrent, liquidity, true)
    : amount1Delta(sqrtCurrent, sqrtTarget, liquidity, true);
  const sqrtNext =
    amountRemainingLessFee >= amountIn
      ? sqrtTarget
      : nextSqrtFromInput(
          sqrtCurrent,
          liquidity,
          amountRemainingLessFee,
          zeroForOne,
        );
  const reachedTarget = sqrtNext === sqrtTarget;
  if (!reachedTarget) {
    amountIn = zeroForOne
      ? amount0Delta(sqrtNext, sqrtCurrent, liquidity, true)
      : amount1Delta(sqrtCurrent, sqrtNext, liquidity, true);
  }
  const amountOut = zeroForOne
    ? amount1Delta(sqrtNext, sqrtCurrent, liquidity, false)
    : amount0Delta(sqrtCurrent, sqrtNext, liquidity, false);
  const feeAmount = reachedTarget
    ? multiplyDivideRoundingUp(amountIn, feePips, FEE_DENOMINATOR - feePips)
    : amountRemaining - amountIn;
  return { sqrtNext, amountIn, amountOut, feeAmount };
}

class BoundedTickDataProvider {
  constructor(snapshot) {
    this.tickSpacing = snapshot.bitmapTickSpacing ?? snapshot.tickSpacing;
    this.bitmaps = snapshot.bitmaps;
    this.ticks = snapshot.ticks;
    this.initializedTicksCrossed = 0;
  }

  getTick(index) {
    const tick = this.ticks.get(index);
    if (!tick) throw new Error(`initialized tick ${index} is missing`);
    this.initializedTicksCrossed += 1;
    return tick;
  }

  nextInitializedTickWithinOneWord(tick, lte) {
    const compressed = Math.floor(tick / this.tickSpacing);
    if (lte) {
      const wordPosition = compressed >> 8;
      const position = bitPosition(compressed);
      const bitmap = this.#bitmap(wordPosition);
      const mask = (1n << BigInt(position + 1)) - 1n;
      const masked = bitmap & mask;
      const initialized = masked !== 0n;
      const nextCompressed = initialized
        ? compressed - (position - mostSignificantBit(masked))
        : compressed - position;
      return [nextCompressed * this.tickSpacing, initialized];
    }

    const compressedAfter = compressed + 1;
    const wordPosition = compressedAfter >> 8;
    const position = bitPosition(compressedAfter);
    const bitmap = this.#bitmap(wordPosition);
    const mask = UINT256_MASK ^ ((1n << BigInt(position)) - 1n);
    const masked = bitmap & mask;
    const initialized = masked !== 0n;
    const nextCompressed = initialized
      ? compressedAfter + (leastSignificantBit(masked) - position)
      : compressedAfter + (255 - position);
    return [nextCompressed * this.tickSpacing, initialized];
  }

  #bitmap(wordPosition) {
    if (!this.bitmaps.has(wordPosition)) {
      throw new IncompleteTickSnapshot(wordPosition);
    }
    return this.bitmaps.get(wordPosition);
  }
}

/**
 * Exact-input V3 quote with EVM-equivalent integer rounding. Pancake V3 and
 * Aerodrome Slipstream share this swap math; their adapters supply fee/state.
 */
export async function quoteConcentratedLiquidityExactInput(
  snapshot,
  tokenInAddress,
  amountIn,
) {
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  const normalizedInput = tokenInAddress.toLowerCase();
  const zeroForOne = normalizedInput === snapshot.token0.address.toLowerCase();
  if (
    !zeroForOne &&
    normalizedInput !== snapshot.token1.address.toLowerCase()
  ) {
    throw new Error(
      `token ${tokenInAddress} is not in pool ${snapshot.poolAddress}`,
    );
  }
  if (amountIn === 0n) {
    return {
      amountOut: 0n,
      sqrtPriceX96After: snapshot.sqrtPriceX96,
      liquidityAfter: snapshot.liquidity,
      tickAfter: snapshot.tick,
      initializedTicksCrossed: 0,
    };
  }
  const feePips = BigInt(snapshot.feePips);
  if (feePips < 0n || feePips >= FEE_DENOMINATOR) {
    throw new RangeError(`invalid fee ${snapshot.feePips}`);
  }

  const ticks = new BoundedTickDataProvider(snapshot);
  let amountRemaining = amountIn;
  let amountOut = 0n;
  let sqrtPrice = snapshot.sqrtPriceX96;
  let liquidity = snapshot.liquidity;
  let tick = snapshot.tick;
  const sqrtLimit = zeroForOne ? MIN_SQRT_RATIO + 1n : MAX_SQRT_RATIO - 1n;

  while (amountRemaining !== 0n && sqrtPrice !== sqrtLimit) {
    const sqrtStart = sqrtPrice;
    let tickNext;
    let initialized;
    try {
      [tickNext, initialized] = ticks.nextInitializedTickWithinOneWord(
        tick,
        zeroForOne,
      );
    } catch (error) {
      if (error instanceof IncompleteTickSnapshot) {
        error.maximumAmountIn = amountIn - amountRemaining;
      }
      throw error;
    }
    tickNext = Math.max(MIN_TICK, Math.min(MAX_TICK, tickNext));
    const sqrtAtNextTick = sqrtRatioAtTick(tickNext);
    const sqrtTarget = zeroForOne
      ? sqrtAtNextTick < sqrtLimit
        ? sqrtLimit
        : sqrtAtNextTick
      : sqrtAtNextTick > sqrtLimit
        ? sqrtLimit
        : sqrtAtNextTick;
    const step = computeSwapStep(
      sqrtPrice,
      sqrtTarget,
      liquidity,
      amountRemaining,
      feePips,
    );
    sqrtPrice = step.sqrtNext;
    amountRemaining -= step.amountIn + step.feeAmount;
    amountOut += step.amountOut;

    if (sqrtPrice === sqrtAtNextTick) {
      if (initialized) {
        let liquidityNet = ticks.getTick(tickNext).liquidityNet;
        if (zeroForOne) liquidityNet = -liquidityNet;
        liquidity += liquidityNet;
        if (liquidity < 0n) throw new Error("active liquidity became negative");
      }
      tick = zeroForOne ? tickNext - 1 : tickNext;
    } else if (sqrtPrice !== sqrtStart) {
      tick = tickAtSqrtRatio(sqrtPrice);
    }
  }

  return {
    amountOut,
    sqrtPriceX96After: sqrtPrice,
    liquidityAfter: liquidity,
    tickAfter: tick,
    initializedTicksCrossed: ticks.initializedTicksCrossed,
  };
}
