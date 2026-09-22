import { GyroECLPMath } from "@balancer-labs/balancer-maths";

const ONE = 10n ** 18n;
const MAX_IN_RATIO = 300_000_000_000_000_000n;

function mulDown(a, b) {
  return (a * b) / ONE;
}

function mulUp(a, b) {
  const product = a * b;
  return product === 0n ? 0n : (product - 1n) / ONE + 1n;
}

function divDown(a, b) {
  if (b === 0n) throw new RangeError("division by zero");
  return (a * ONE) / b;
}

function decimalScale(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new TypeError("Gyro token decimals must be an integer from 0 to 18");
  }
  return 10n ** BigInt(18 - decimals);
}

function normalizedBalance(rawBalance, decimals, rate) {
  return mulDown(rawBalance * decimalScale(decimals), rate);
}

/** Adds immutable derived values used by every quote from one Gyro ECLP snapshot. */
export function prepareBalancerGyroEclpSnapshot(snapshot) {
  if (snapshot.model !== "balancer-gyro-eclp") {
    throw new Error(`pool ${snapshot.poolAddress} is not a Gyro ECLP pool`);
  }
  const scaledBalance0 = normalizedBalance(
    snapshot.balance0,
    snapshot.token0.decimals,
    snapshot.tokenRate0,
  );
  const scaledBalance1 = normalizedBalance(
    snapshot.balance1,
    snapshot.token1.decimals,
    snapshot.tokenRate1,
  );
  const [invariant, invariantError] = GyroECLPMath.calculateInvariantWithError(
    [scaledBalance0, scaledBalance1],
    snapshot.eclpParams,
    snapshot.derivedEclpParams,
  );
  return Object.freeze({
    ...snapshot,
    scaledBalance0,
    scaledBalance1,
    invariant,
    invariantError,
  });
}

/** Exact Balancer V2 Gyro ECLP GIVEN_IN quote with live token rates. */
export function quoteBalancerGyroEclpExactInput(
  snapshot,
  tokenInAddress,
  amountIn,
) {
  if (snapshot.model !== "balancer-gyro-eclp") {
    throw new Error(`pool ${snapshot.poolAddress} is not a Gyro ECLP pool`);
  }
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  const input = tokenInAddress.toLowerCase();
  const zeroForOne = input === snapshot.token0.address.toLowerCase();
  if (!zeroForOne && input !== snapshot.token1.address.toLowerCase()) {
    throw new Error(
      `token ${tokenInAddress} is not in pool ${snapshot.poolAddress}`,
    );
  }
  const fee = BigInt(snapshot.swapFeePercentage);
  if (fee < 0n || fee >= ONE) throw new RangeError(`invalid swap fee ${fee}`);
  if (
    typeof snapshot.invariant !== "bigint" ||
    typeof snapshot.invariantError !== "bigint"
  ) {
    throw new Error("Gyro ECLP snapshot has not been prepared");
  }

  const feeAmount = mulUp(amountIn, fee);
  const amountInAfterFee = amountIn - feeAmount;
  const inputToken = zeroForOne ? snapshot.token0 : snapshot.token1;
  const outputToken = zeroForOne ? snapshot.token1 : snapshot.token0;
  const inputRate = zeroForOne ? snapshot.tokenRate0 : snapshot.tokenRate1;
  const outputRate = zeroForOne ? snapshot.tokenRate1 : snapshot.tokenRate0;
  const scaledAmountIn = normalizedBalance(
    amountInAfterFee,
    inputToken.decimals,
    inputRate,
  );
  const scaledInputBalance = zeroForOne
    ? snapshot.scaledBalance0
    : snapshot.scaledBalance1;
  if (scaledAmountIn > mulDown(scaledInputBalance, MAX_IN_RATIO)) {
    throw new RangeError("Gyro ECLP swap exceeds the 30% maximum input ratio");
  }
  const scaledAmountOut = GyroECLPMath.calcOutGivenIn(
    [snapshot.scaledBalance0, snapshot.scaledBalance1],
    scaledAmountIn,
    zeroForOne,
    snapshot.eclpParams,
    snapshot.derivedEclpParams,
    {
      x: snapshot.invariant + 2n * snapshot.invariantError,
      y: snapshot.invariant,
    },
  );
  // Invariant rounding can make a dust quote non-positive. Balancer rejects
  // such a swap; keep the local amount conservative and mark it unexecutable.
  const normalizedAmountOut =
    scaledAmountOut > 0n ? divDown(scaledAmountOut, outputRate) : 0n;
  const amountOut = normalizedAmountOut / decimalScale(outputToken.decimals);

  return Object.freeze({
    amountOut,
    executable: amountOut > 0n,
    feeAmount,
    amountInAfterFee,
    balance0After: zeroForOne
      ? snapshot.balance0 + amountIn
      : snapshot.balance0 - amountOut,
    balance1After: zeroForOne
      ? snapshot.balance1 - amountOut
      : snapshot.balance1 + amountIn,
  });
}
