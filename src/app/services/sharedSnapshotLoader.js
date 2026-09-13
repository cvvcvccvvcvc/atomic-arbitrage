function positiveInteger(name, value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

/** Shares identical snapshot reads and bounds concurrent provider work. */
export function createSharedSnapshotLoader({
  loadSnapshot,
  cacheKey,
  maximumConcurrency = 3,
  maximumEntries = 128,
}) {
  if (typeof loadSnapshot !== "function") {
    throw new TypeError("loadSnapshot must be a function");
  }
  if (typeof cacheKey !== "function") {
    throw new TypeError("cacheKey must be a function");
  }
  positiveInteger("maximumConcurrency", maximumConcurrency);
  positiveInteger("maximumEntries", maximumEntries);

  const entries = new Map();
  const waiters = [];
  let active = 0;

  async function withSlot(operation) {
    if (active >= maximumConcurrency) {
      await new Promise((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await operation();
    } finally {
      active -= 1;
      waiters.shift()?.();
    }
  }

  function trimSettled() {
    if (entries.size <= maximumEntries) return;
    for (const [key, entry] of entries) {
      if (!entry.settled) continue;
      entries.delete(key);
      if (entries.size <= maximumEntries) return;
    }
  }

  return function sharedSnapshotLoad(options) {
    const key = String(cacheKey(options));
    const existing = entries.get(key);
    if (existing) return existing.promise;

    const entry = { settled: false, promise: null };
    entry.promise = withSlot(() => loadSnapshot(options))
      .then((snapshot) => {
        entry.settled = true;
        trimSettled();
        return snapshot;
      })
      .catch((error) => {
        entries.delete(key);
        throw error;
      });
    entries.set(key, entry);
    return entry.promise;
  };
}
