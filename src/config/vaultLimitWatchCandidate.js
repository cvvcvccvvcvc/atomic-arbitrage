export function vaultLimitWatchCandidate({
  id,
  direction,
  vaultAddress,
  depositTokenIndex,
  sourceFeeBps,
  lastKnownTvlUsd,
  routeStatus,
}) {
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError(`invalid deposit token index for ${id}`);
  }
  if (!Number.isFinite(lastKnownTvlUsd) || lastKnownTvlUsd < 0) {
    throw new TypeError(`invalid last-known TVL for ${id}`);
  }
  return Object.freeze({
    id,
    direction,
    vaultAddress,
    depositTokenIndex,
    sourceFeeBps,
    lastKnownTvlUsd,
    routeStatus,
    validationStatus: "discovered",
    automaticActivation: false,
  });
}

