const ONE_18 = 10n ** 18n;
const ONE_20 = 10n ** 20n;
const ONE_36 = 10n ** 36n;
const MAX_NATURAL_EXPONENT = 130n * ONE_18;
const MIN_NATURAL_EXPONENT = -41n * ONE_18;
const LN_36_LOWER_BOUND = 9n * 10n ** 17n;
const LN_36_UPPER_BOUND = 11n * 10n ** 17n;
const MAX_POW_RELATIVE_ERROR = 10_000n;
const MAX_IN_RATIO = 3n * 10n ** 17n;

const EXP_TERMS = Object.freeze([
  [3_200_000_000_000_000_000_000n, 7_896_296_018_268_069_516_100_000_000_000_000n],
  [1_600_000_000_000_000_000_000n, 888_611_052_050_787_263_676_000_000n],
  [800_000_000_000_000_000_000n, 298_095_798_704_172_827_474_000n],
  [400_000_000_000_000_000_000n, 5_459_815_003_314_423_907_810n],
  [200_000_000_000_000_000_000n, 738_905_609_893_065_022_723n],
  [100_000_000_000_000_000_000n, 271_828_182_845_904_523_536n],
  [50_000_000_000_000_000_000n, 164_872_127_070_012_814_685n],
  [25_000_000_000_000_000_000n, 128_402_541_668_774_148_407n],
]);

const LOG_TERMS = Object.freeze([
  ...EXP_TERMS,
  [12_500_000_000_000_000_000n, 113_314_845_306_682_631_683n],
  [6_250_000_000_000_000_000n, 106_449_445_891_785_942_956n],
]);

function mulDown(a, b) {
  return (a * b) / ONE_18;
}

function mulUp(a, b) {
  const product = a * b;
  return product === 0n ? 0n : (product - 1n) / ONE_18 + 1n;
}

function divDown(a, b) {
  if (b === 0n) throw new RangeError("division by zero");
  return (a * ONE_18) / b;
}

function divUp(a, b) {
  if (b === 0n) throw new RangeError("division by zero");
  const numerator = a * ONE_18;
  return numerator === 0n ? 0n : (numerator - 1n) / b + 1n;
}

function exp(value) {
  if (value < MIN_NATURAL_EXPONENT || value > MAX_NATURAL_EXPONENT) {
    throw new RangeError("Balancer exponent is outside LogExpMath bounds");
  }
  if (value < 0n) return (ONE_18 * ONE_18) / exp(-value);

  let remainder = value;
  let first = 1n;
  if (remainder >= 128n * ONE_18) {
    remainder -= 128n * ONE_18;
    first = 38877084059945950922200000000000000000000000000000000000n;
  } else if (remainder >= 64n * ONE_18) {
    remainder -= 64n * ONE_18;
    first = 6_235_149_080_811_616_882_910_000_000n;
  }

  remainder *= 100n;
  let product = ONE_20;
  for (const [x, a] of EXP_TERMS) {
    if (remainder >= x) {
      remainder -= x;
      product = (product * a) / ONE_20;
    }
  }

  let term = remainder;
  let sum = ONE_20 + term;
  for (let divisor = 2n; divisor <= 12n; divisor += 1n) {
    term = ((term * remainder) / ONE_20) / divisor;
    sum += term;
  }
  return (((product * sum) / ONE_20) * first) / 100n;
}

function ln36(value) {
  const x = value * ONE_18;
  const z = ((x - ONE_36) * ONE_36) / (x + ONE_36);
  const zSquared = (z * z) / ONE_36;
  let numerator = z;
  let sum = numerator;
  for (let divisor = 3n; divisor <= 15n; divisor += 2n) {
    numerator = (numerator * zSquared) / ONE_36;
    sum += numerator / divisor;
  }
  return sum * 2n;
}

function ln(value) {
  if (value <= 0n) throw new RangeError("Balancer logarithm input must be positive");
  if (value < ONE_18) return -ln((ONE_18 * ONE_18) / value);

  let a = value;
  let sum = 0n;
  const a0 = 38877084059945950922200000000000000000000000000000000000n;
  const a1 = 6_235_149_080_811_616_882_910_000_000n;
  if (a >= a0 * ONE_18) {
    a /= a0;
    sum += 128n * ONE_18;
  }
  if (a >= a1 * ONE_18) {
    a /= a1;
    sum += 64n * ONE_18;
  }

  a *= 100n;
  sum *= 100n;
  for (const [x, exponential] of LOG_TERMS) {
    if (a >= exponential) {
      a = (a * ONE_20) / exponential;
      sum += x;
    }
  }

  const z = ((a - ONE_20) * ONE_20) / (a + ONE_20);
  const zSquared = (z * z) / ONE_20;
  let numerator = z;
  let series = numerator;
  for (let divisor = 3n; divisor <= 11n; divisor += 2n) {
    numerator = (numerator * zSquared) / ONE_20;
    series += numerator / divisor;
  }
  return (sum + 2n * series) / 100n;
}

function pow(base, exponent) {
  if (exponent === 0n) return ONE_18;
  if (base === 0n) return 0n;
  let logTimesExponent;
  if (base > LN_36_LOWER_BOUND && base < LN_36_UPPER_BOUND) {
    const log = ln36(base);
    logTimesExponent =
      ((log / ONE_18) * exponent + ((log % ONE_18) * exponent) / ONE_18) /
      ONE_18;
  } else {
    logTimesExponent = (ln(base) * exponent) / ONE_18;
  }
  return exp(logTimesExponent);
}

function powUp(base, exponent) {
  if (exponent === ONE_18) return base;
  if (exponent === 2n * ONE_18) return mulUp(base, base);
  if (exponent === 4n * ONE_18) {
    const square = mulUp(base, base);
    return mulUp(square, square);
  }
  const raw = pow(base, exponent);
  return raw + mulUp(raw, MAX_POW_RELATIVE_ERROR) + 1n;
}

function requireSnapshotValue(value, label) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${label} must be a positive bigint`);
  }
  return value;
}

/** Exact Balancer V2 weighted-pool GIVEN_IN quote with contract-equivalent rounding. */
export function quoteBalancerWeightedExactInput(snapshot, tokenInAddress, amountIn) {
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  if (snapshot.model !== "balancer-weighted") {
    throw new Error(`pool ${snapshot.poolAddress} is not a Balancer weighted pool`);
  }
  const input = tokenInAddress.toLowerCase();
  const zeroForOne = input === snapshot.token0.address.toLowerCase();
  if (!zeroForOne && input !== snapshot.token1.address.toLowerCase()) {
    throw new Error(`token ${tokenInAddress} is not in pool ${snapshot.poolAddress}`);
  }

  const balanceInRaw = requireSnapshotValue(
    zeroForOne ? snapshot.balance0 : snapshot.balance1,
    "input balance",
  );
  const balanceOutRaw = requireSnapshotValue(
    zeroForOne ? snapshot.balance1 : snapshot.balance0,
    "output balance",
  );
  const scalingIn = requireSnapshotValue(
    zeroForOne ? snapshot.scalingFactor0 : snapshot.scalingFactor1,
    "input scaling factor",
  );
  const scalingOut = requireSnapshotValue(
    zeroForOne ? snapshot.scalingFactor1 : snapshot.scalingFactor0,
    "output scaling factor",
  );
  const weightIn = requireSnapshotValue(
    zeroForOne ? snapshot.normalizedWeight0 : snapshot.normalizedWeight1,
    "input weight",
  );
  const weightOut = requireSnapshotValue(
    zeroForOne ? snapshot.normalizedWeight1 : snapshot.normalizedWeight0,
    "output weight",
  );
  const fee = BigInt(snapshot.swapFeePercentage);
  if (fee < 0n || fee >= ONE_18) throw new RangeError(`invalid swap fee ${fee}`);

  const feeAmount = mulUp(amountIn, fee);
  const amountInAfterFee = amountIn - feeAmount;
  const balanceIn = mulDown(balanceInRaw, scalingIn);
  const balanceOut = mulDown(balanceOutRaw, scalingOut);
  const scaledAmountIn = mulDown(amountInAfterFee, scalingIn);
  if (scaledAmountIn > mulDown(balanceIn, MAX_IN_RATIO)) {
    throw new RangeError("Balancer weighted swap exceeds the 30% maximum input ratio");
  }
  const base = divUp(balanceIn, balanceIn + scaledAmountIn);
  const exponent = divDown(weightIn, weightOut);
  const power = powUp(base, exponent);
  const complement = power < ONE_18 ? ONE_18 - power : 0n;
  const scaledAmountOut = mulDown(balanceOut, complement);
  const amountOut = divDown(scaledAmountOut, scalingOut);

  return Object.freeze({
    amountOut,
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
