const Q128 = 1n << 128n;
const UINT256_MODULO = 1n << 256n;
const FEE_PRECISION = 10n ** 18n;

function requireUint(name, value, maximum = null) {
  if (
    typeof value !== "bigint" ||
    value < 0n ||
    (maximum !== null && value >= maximum)
  ) {
    throw new TypeError(`${name} must be a non-negative bigint`);
  }
}

function subtractUint256(left, right) {
  requireUint("uint256 left operand", left, UINT256_MODULO);
  requireUint("uint256 right operand", right, UINT256_MODULO);
  return (left - right + UINT256_MODULO) % UINT256_MODULO;
}

function tickState(ticks, tick) {
  const state = ticks.get(tick);
  if (!state) throw new Error(`missing Algebra fee-growth tick ${tick}`);
  return state;
}

/** Matches Algebra Integral TickManagement.getInnerFeeGrowth modulo uint256. */
export function algebraInnerFeeGrowth({
  currentTick,
  lowerTick,
  upperTick,
  totalFeeGrowth0Token,
  totalFeeGrowth1Token,
  ticks,
}) {
  if (!Number.isInteger(currentTick)) {
    throw new TypeError("currentTick must be an integer");
  }
  if (!Number.isInteger(lowerTick) || !Number.isInteger(upperTick)) {
    throw new TypeError("position ticks must be integers");
  }
  if (lowerTick >= upperTick) throw new RangeError("position ticks are not ordered");
  if (!(ticks instanceof Map)) throw new TypeError("ticks must be a Map");
  requireUint("totalFeeGrowth0Token", totalFeeGrowth0Token, UINT256_MODULO);
  requireUint("totalFeeGrowth1Token", totalFeeGrowth1Token, UINT256_MODULO);
  const lower = tickState(ticks, lowerTick);
  const upper = tickState(ticks, upperTick);
  for (const [name, value] of [
    ["lower outerFeeGrowth0Token", lower.outerFeeGrowth0Token],
    ["lower outerFeeGrowth1Token", lower.outerFeeGrowth1Token],
    ["upper outerFeeGrowth0Token", upper.outerFeeGrowth0Token],
    ["upper outerFeeGrowth1Token", upper.outerFeeGrowth1Token],
  ]) {
    requireUint(name, value, UINT256_MODULO);
  }

  let inside0;
  let inside1;
  if (currentTick < upperTick) {
    if (currentTick >= lowerTick) {
      inside0 = subtractUint256(totalFeeGrowth0Token, lower.outerFeeGrowth0Token);
      inside1 = subtractUint256(totalFeeGrowth1Token, lower.outerFeeGrowth1Token);
    } else {
      inside0 = lower.outerFeeGrowth0Token;
      inside1 = lower.outerFeeGrowth1Token;
    }
    inside0 = subtractUint256(inside0, upper.outerFeeGrowth0Token);
    inside1 = subtractUint256(inside1, upper.outerFeeGrowth1Token);
  } else {
    inside0 = subtractUint256(
      upper.outerFeeGrowth0Token,
      lower.outerFeeGrowth0Token,
    );
    inside1 = subtractUint256(
      upper.outerFeeGrowth1Token,
      lower.outerFeeGrowth1Token,
    );
  }
  return Object.freeze({ feeGrowth0Token: inside0, feeGrowth1Token: inside1 });
}

function retainedFee(gross, ammFee, baseFee, hasAmmFeeRecipient) {
  const ammCut = hasAmmFeeRecipient ? (gross * ammFee) / FEE_PRECISION : 0n;
  const baseCut = (gross * baseFee) / FEE_PRECISION;
  return gross - ammCut - baseCut;
}

/**
 * Computes the fees that remain in an ICHI Vault after its next `_cleanPositions`.
 * NFT-manager owed fees and fee growth since the last poke are both included.
 */
export function calculateAlgebraNftFeeAccrual({
  currentTick,
  totalFeeGrowth0Token,
  totalFeeGrowth1Token,
  ticks,
  positions,
  ammFee,
  baseFee,
  hasAmmFeeRecipient,
}) {
  if (!Array.isArray(positions) || positions.length === 0) {
    throw new TypeError("positions must be a non-empty array");
  }
  requireUint("ammFee", ammFee);
  requireUint("baseFee", baseFee);
  if (ammFee > FEE_PRECISION || baseFee > FEE_PRECISION) {
    throw new RangeError("ICHI fee fractions exceed precision");
  }
  if (ammFee + baseFee > FEE_PRECISION) {
    throw new RangeError("combined ICHI fee fractions exceed precision");
  }
  if (typeof hasAmmFeeRecipient !== "boolean") {
    throw new TypeError("hasAmmFeeRecipient must be a boolean");
  }

  let grossFee0 = 0n;
  let grossFee1 = 0n;
  const positionFees = positions.map((position, index) => {
    for (const [name, value] of [
      [`positions[${index}].liquidity`, position.liquidity],
      [
        `positions[${index}].feeGrowthInside0LastX128`,
        position.feeGrowthInside0LastX128,
      ],
      [
        `positions[${index}].feeGrowthInside1LastX128`,
        position.feeGrowthInside1LastX128,
      ],
      [`positions[${index}].tokensOwed0`, position.tokensOwed0],
      [`positions[${index}].tokensOwed1`, position.tokensOwed1],
    ]) {
      requireUint(name, value, name.includes("feeGrowth") ? UINT256_MODULO : null);
    }
    const current = algebraInnerFeeGrowth({
      currentTick,
      lowerTick: position.tickLower,
      upperTick: position.tickUpper,
      totalFeeGrowth0Token,
      totalFeeGrowth1Token,
      ticks,
    });
    const pending0 =
      (subtractUint256(
        current.feeGrowth0Token,
        position.feeGrowthInside0LastX128,
      ) *
        position.liquidity) /
      Q128;
    const pending1 =
      (subtractUint256(
        current.feeGrowth1Token,
        position.feeGrowthInside1LastX128,
      ) *
        position.liquidity) /
      Q128;
    const fee0 = position.tokensOwed0 + pending0;
    const fee1 = position.tokensOwed1 + pending1;
    grossFee0 += fee0;
    grossFee1 += fee1;
    return Object.freeze({
      id: position.id,
      pending0,
      pending1,
      grossFee0: fee0,
      grossFee1: fee1,
    });
  });

  return Object.freeze({
    grossFee0,
    grossFee1,
    retainedFee0: retainedFee(grossFee0, ammFee, baseFee, hasAmmFeeRecipient),
    retainedFee1: retainedFee(grossFee1, ammFee, baseFee, hasAmmFeeRecipient),
    positionFees: Object.freeze(positionFees),
  });
}
