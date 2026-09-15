const FEE_DENOMINATOR = 1_000_000n;

/** Exact volatile constant-product quote with EVM-equivalent integer rounding. */
export function quoteConstantProductExactInput(snapshot, tokenInAddress, amountIn) {
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  const normalizedInput = tokenInAddress.toLowerCase();
  const zeroForOne = normalizedInput === snapshot.token0.address.toLowerCase();
  if (!zeroForOne && normalizedInput !== snapshot.token1.address.toLowerCase()) {
    throw new Error(`token ${tokenInAddress} is not in pool ${snapshot.poolAddress}`);
  }
  if (snapshot.stable !== false) {
    throw new Error(`pool ${snapshot.poolAddress} is not a volatile constant-product pool`);
  }
  const feePips = BigInt(snapshot.feePips);
  if (feePips < 0n || feePips >= FEE_DENOMINATOR) {
    throw new RangeError(`invalid fee ${snapshot.feePips}`);
  }
  const reserveIn = zeroForOne ? snapshot.reserve0 : snapshot.reserve1;
  const reserveOut = zeroForOne ? snapshot.reserve1 : snapshot.reserve0;
  if (reserveIn <= 0n || reserveOut <= 0n) {
    throw new RangeError("constant-product reserves must be positive");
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
  const amountOut =
    amountInAfterFee === 0n
      ? 0n
      : (amountInAfterFee * reserveOut) / (reserveIn + amountInAfterFee);
  return {
    amountOut,
    amountInReceived,
    transferFeeAmount,
    amountInAfterFee,
    feeAmount,
    reserve0After: zeroForOne
      ? snapshot.reserve0 + amountInAfterFee
      : snapshot.reserve0 - amountOut,
    reserve1After: zeroForOne
      ? snapshot.reserve1 - amountOut
      : snapshot.reserve1 + amountInAfterFee,
  };
}
