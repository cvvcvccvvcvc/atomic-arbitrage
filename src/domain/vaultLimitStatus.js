export function vaultLimitStatus({
  candidate,
  allowToken0,
  allowToken1,
  deposit0Max,
  deposit1Max,
}) {
  if (!candidate || (candidate.depositTokenIndex !== 0 && candidate.depositTokenIndex !== 1)) {
    throw new TypeError("candidate must declare depositTokenIndex 0 or 1");
  }
  if (typeof allowToken0 !== "boolean" || typeof allowToken1 !== "boolean") {
    throw new TypeError("Vault allow flags must be booleans");
  }
  if (typeof deposit0Max !== "bigint" || typeof deposit1Max !== "bigint") {
    throw new TypeError("Vault deposit limits must be bigint");
  }
  if (deposit0Max < 0n || deposit1Max < 0n) {
    throw new RangeError("Vault deposit limits must be non-negative");
  }
  const limits = [deposit0Max, deposit1Max];
  const allows = [allowToken0, allowToken1];
  const index = candidate.depositTokenIndex;
  const depositLimit = limits[index];
  const orientationMatches = allows[index] && !allows[1 - index];
  return Object.freeze({
    ...candidate,
    allowToken0,
    allowToken1,
    deposit0Max: deposit0Max.toString(),
    deposit1Max: deposit1Max.toString(),
    depositLimit: depositLimit.toString(),
    status: !orientationMatches
      ? "configuration-changed"
      : depositLimit > 0n
        ? "open-review-required"
        : "closed",
  });
}

