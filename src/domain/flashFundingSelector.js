const BPS_DENOMINATOR = 10_000n;

function checkedAddress(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new TypeError(`${label} must be an EVM address`);
  }
  return value.toLowerCase();
}

function checkedAmount(value, label) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${label} must be a non-negative bigint`);
  }
  return value;
}

function feeFor(amount, feeBps) {
  return (amount * BigInt(feeBps) + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
}

/**
 * Chooses one reviewed lender for an exact principal amount.
 *
 * Capacity is live input. Configuration describes identity and fee policy, but
 * never turns a stale discovery balance into executable liquidity.
 */
export function selectFlashFunding({ assetAddress, amount, candidates }) {
  const asset = checkedAddress(assetAddress, "funding asset");
  checkedAmount(amount, "funding amount");
  if (amount === 0n) throw new RangeError("funding amount must be positive");
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new TypeError("funding candidates must be a non-empty array");
  }

  const eligible = candidates.flatMap((candidate, index) => {
    if (!candidate || typeof candidate.id !== "string" || candidate.id.length === 0) {
      throw new TypeError("every funding candidate must have a non-empty id");
    }
    if (checkedAddress(candidate.assetAddress, `candidate ${candidate.id} asset`) !== asset) {
      return [];
    }
    if (!Number.isInteger(candidate.feeBps) || candidate.feeBps < 0) {
      throw new TypeError(`candidate ${candidate.id} feeBps must be a non-negative integer`);
    }
    const maximumAmount = checkedAmount(
      candidate.maximumAmount,
      `candidate ${candidate.id} maximumAmount`,
    );
    if (maximumAmount < amount) return [];
    return [{
      ...candidate,
      assetAddress: asset,
      maximumAmount,
      feeAmount: feeFor(amount, candidate.feeBps),
      configurationOrder: index,
    }];
  });
  if (eligible.length === 0) return null;
  eligible.sort((left, right) => {
    if (left.feeAmount !== right.feeAmount) {
      return left.feeAmount < right.feeAmount ? -1 : 1;
    }
    if (left.feeBps !== right.feeBps) return left.feeBps - right.feeBps;
    return left.configurationOrder - right.configurationOrder;
  });
  const selected = eligible[0];
  return Object.freeze({
    id: selected.id,
    protocol: selected.protocol,
    lenderAddress: selected.lenderAddress,
    assetAddress: selected.assetAddress,
    amount,
    maximumAmount: selected.maximumAmount,
    feeBps: selected.feeBps,
    feeAmount: selected.feeAmount,
  });
}

