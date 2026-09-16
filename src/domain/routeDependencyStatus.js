export function routeDependencyStatus({
  candidate,
  isPoolInitialized,
  isPoolPaused,
  isPoolInRecoveryMode,
}) {
  for (const [name, value] of Object.entries({
    isPoolInitialized,
    isPoolPaused,
    isPoolInRecoveryMode,
  })) {
    if (typeof value !== "boolean") throw new TypeError(`${name} must be boolean`);
  }
  const blockingReasons = [];
  if (!isPoolInitialized) blockingReasons.push("not-initialized");
  if (isPoolPaused) blockingReasons.push("paused");
  if (isPoolInRecoveryMode) blockingReasons.push("recovery-mode");
  return Object.freeze({
    ...candidate,
    isPoolInitialized,
    isPoolPaused,
    isPoolInRecoveryMode,
    blockingReasons: Object.freeze(blockingReasons),
    status: blockingReasons.length === 0 ? "open-review-required" : "blocked",
  });
}
