const ONE = 10n ** 18n;
const FEE_DENOMINATOR = 1_000_000n;

function scale(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new TypeError("token decimals must be a non-negative integer");
  }
  return 10n ** BigInt(decimals);
}

function invariantTerm(x, y) {
  const a = (x * y) / ONE;
  const b = (x * x) / ONE + (y * y) / ONE;
  return (a * b) / ONE;
}

function curve(x0, y) {
  return (
    (x0 * (((y * y) / ONE) * y / ONE)) / ONE +
    ((((x0 * x0) / ONE) * x0 / ONE) * y) / ONE
  );
}

function derivative(x0, y) {
  return (
    (3n * x0 * ((y * y) / ONE)) / ONE +
    (((x0 * x0) / ONE) * x0) / ONE
  );
}

function solveY(x0, invariant, initialY) {
  let y = initialY;
  for (let iteration = 0; iteration < 255; iteration += 1) {
    const previous = y;
    const value = curve(x0, y);
    const slope = derivative(x0, y);
    if (slope === 0n) throw new RangeError("stable-pool derivative is zero");
    y =
      value < invariant
        ? y + ((invariant - value) * ONE) / slope
        : y - ((value - invariant) * ONE) / slope;
    const delta = y > previous ? y - previous : previous - y;
    if (delta <= 1n) return y;
  }
  return y;
}

/** Exact Solidly x^3y + y^3x quote with contract-equivalent integer floors. */
export function quoteSolidlyStableExactInput(snapshot, tokenInAddress, amountIn) {
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  if (snapshot.stable !== true) {
    throw new Error(`pool ${snapshot.poolAddress} is not a Solidly stable pool`);
  }
  const normalizedInput = tokenInAddress.toLowerCase();
  const zeroForOne = normalizedInput === snapshot.token0.address.toLowerCase();
  if (!zeroForOne && normalizedInput !== snapshot.token1.address.toLowerCase()) {
    throw new Error(`token ${tokenInAddress} is not in pool ${snapshot.poolAddress}`);
  }
  const feePips = BigInt(snapshot.feePips);
  if (feePips < 0n || feePips >= FEE_DENOMINATOR) {
    throw new RangeError(`invalid fee ${snapshot.feePips}`);
  }
  if (snapshot.reserve0 <= 0n || snapshot.reserve1 <= 0n) {
    throw new RangeError("stable-pool reserves must be positive");
  }

  const transferFeePips = BigInt(
    normalizedInput === snapshot.inputTransferFeeToken?.toLowerCase()
      ? snapshot.inputTransferFeePips ?? 0
      : 0,
  );
  if (transferFeePips < 0n || transferFeePips >= FEE_DENOMINATOR) {
    throw new RangeError(`invalid input transfer fee ${transferFeePips}`);
  }
  const transferFeeAmount = (amountIn * transferFeePips) / FEE_DENOMINATOR;
  const amountInReceived = amountIn - transferFeeAmount;
  const feeAmount = (amountInReceived * feePips) / FEE_DENOMINATOR;
  const amountInAfterFee = amountInReceived - feeAmount;
  const scale0 = scale(snapshot.token0.decimals);
  const scale1 = scale(snapshot.token1.decimals);
  const reserve0 = (snapshot.reserve0 * ONE) / scale0;
  const reserve1 = (snapshot.reserve1 * ONE) / scale1;
  const invariant = invariantTerm(reserve0, reserve1);
  const reserveIn = zeroForOne ? reserve0 : reserve1;
  const reserveOut = zeroForOne ? reserve1 : reserve0;
  const inputScale = zeroForOne ? scale0 : scale1;
  const outputScale = zeroForOne ? scale1 : scale0;
  const normalizedAmountIn = (amountInAfterFee * ONE) / inputScale;
  const normalizedAmountOut =
    reserveOut - solveY(reserveIn + normalizedAmountIn, invariant, reserveOut);
  const amountOut = (normalizedAmountOut * outputScale) / ONE;
  return Object.freeze({
    amountOut,
    amountInReceived,
    transferFeeAmount,
    amountInAfterFee,
    feeAmount,
    reserve0After: zeroForOne
      ? snapshot.reserve0 + amountInReceived
      : snapshot.reserve0 - amountOut,
    reserve1After: zeroForOne
      ? snapshot.reserve1 - amountOut
      : snapshot.reserve1 + amountInReceived,
  });
}
