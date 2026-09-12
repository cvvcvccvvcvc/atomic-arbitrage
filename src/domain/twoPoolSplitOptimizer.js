function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(`${name} must be a ${positive ? "positive" : "non-negative"} bigint`);
  }
}

/**
 * Finds the best two-pool split on a configurable input grid. Concentrated
 * liquidity exact-input output is concave while fee and state stay fixed, so
 * the sign of the next grid step supports a logarithmic search.
 */
export async function optimizeTwoPoolSplit({
  totalInput,
  quoteA,
  quoteB,
  inputResolution,
  minimumSplitImprovement = 0n,
}) {
  requireBigInt("totalInput", totalInput, { positive: true });
  requireBigInt("inputResolution", inputResolution, { positive: true });
  requireBigInt("minimumSplitImprovement", minimumSplitImprovement);
  if (typeof quoteA !== "function" || typeof quoteB !== "function") {
    throw new TypeError("quoteA and quoteB must be functions");
  }

  const cache = new Map();
  let quoteCalls = 0;
  const evaluate = async (amountA) => {
    const boundedA = amountA < 0n ? 0n : amountA > totalInput ? totalInput : amountA;
    const key = boundedA.toString();
    if (cache.has(key)) return cache.get(key);
    const amountB = totalInput - boundedA;
    const [outputA, outputB] = await Promise.all([
      boundedA === 0n ? 0n : quoteA(boundedA),
      amountB === 0n ? 0n : quoteB(amountB),
    ]);
    quoteCalls += Number(boundedA !== 0n) + Number(amountB !== 0n);
    const result = {
      amountA: boundedA,
      amountB,
      outputA,
      outputB,
      totalOutput: outputA + outputB,
    };
    cache.set(key, result);
    return result;
  };

  const [allB, allA] = await Promise.all([evaluate(0n), evaluate(totalInput)]);
  const baseline = allA.totalOutput >= allB.totalOutput ? allA : allB;
  const maximumGridIndex = totalInput / inputResolution;

  let adjacentToBaseline = null;
  if (baseline === allA && maximumGridIndex > 0n) {
    const adjacentIndex =
      totalInput % inputResolution === 0n
        ? maximumGridIndex - 1n
        : maximumGridIndex;
    if (adjacentIndex >= 0n) {
      adjacentToBaseline = await evaluate(adjacentIndex * inputResolution);
    }
  } else if (baseline === allB && inputResolution < totalInput) {
    adjacentToBaseline = await evaluate(inputResolution);
  }
  if (
    adjacentToBaseline === null ||
    adjacentToBaseline.totalOutput <= baseline.totalOutput
  ) {
    return {
      baseline,
      optimum: baseline,
      selected: baseline,
      improvement: 0n,
      splitAccepted: false,
      quoteCalls,
      inputResolution,
    };
  }

  let low = 0n;
  let high = maximumGridIndex;

  while (low < high) {
    const middle = (low + high) >> 1n;
    const currentAmount = middle * inputResolution;
    const nextAmount = (middle + 1n) * inputResolution;
    const [current, next] = await Promise.all([
      evaluate(currentAmount),
      evaluate(nextAmount),
    ]);
    if (next.totalOutput > current.totalOutput) low = middle + 1n;
    else high = middle;
  }

  const candidates = [allA, allB];
  for (let offset = -3n; offset <= 3n; offset += 1n) {
    const index = low + offset;
    if (index >= 0n && index <= maximumGridIndex) {
      candidates.push(await evaluate(index * inputResolution));
    }
  }
  let optimum = baseline;
  for (const candidate of candidates) {
    if (candidate.totalOutput > optimum.totalOutput) optimum = candidate;
  }

  const isSplit = optimum.amountA > 0n && optimum.amountB > 0n;
  const improvement = optimum.totalOutput - baseline.totalOutput;
  const selected =
    isSplit && improvement >= minimumSplitImprovement ? optimum : baseline;

  return {
    baseline,
    optimum,
    selected,
    improvement,
    splitAccepted: selected === optimum && isSplit,
    quoteCalls,
    inputResolution,
  };
}
