function requireHeader(block, label) {
  if (
    !Number.isInteger(Number(block?.number)) ||
    typeof block?.hash !== "string" ||
    block.hash.length === 0
  ) {
    throw new Error(`cannot resolve ${label}`);
  }
  return Object.freeze({ number: Number(block.number), hash: block.hash });
}

function sameBlock(status, block) {
  return (
    status?.blockNumber === block.number &&
    typeof status?.blockHash === "string" &&
    status.blockHash.toLowerCase() === block.hash.toLowerCase()
  );
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function isCoherenceFailure(error) {
  return /block identity|different block|block changed|reorg|raw (?:source observations|oracle history) do not reproduce Vault TWAP ticks/i.test(
    errorMessage(error),
  );
}

function isTransientStateFailure(error) {
  return /cannot resolve block|no available upstreams|upstream lower height|block not found/i.test(
    errorMessage(error),
  );
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Pins one header across a market batch and retries only a changed-chain view. */
export async function bootstrapCanonicalMarketBatch({
  resolveBlock,
  markets,
  refreshSharedState = async () => undefined,
  blockTag = "latest",
  maximumAttempts = 3,
  retryDelayMs = 0,
  onAttempt = () => undefined,
}) {
  if (typeof resolveBlock !== "function") {
    throw new TypeError("resolveBlock must be a function");
  }
  if (!Array.isArray(markets) || markets.length === 0) {
    throw new TypeError("markets must be a non-empty array");
  }
  if (!Number.isInteger(maximumAttempts) || maximumAttempts < 1) {
    throw new TypeError("maximumAttempts must be a positive integer");
  }
  if (!Number.isInteger(retryDelayMs) || retryDelayMs < 0) {
    throw new TypeError("retryDelayMs must be a non-negative integer");
  }

  let lastError;
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const block = requireHeader(
      await resolveBlock(blockTag),
      `bootstrap block ${blockTag}`,
    );
    onAttempt({ attempt, block });
    const results = await Promise.allSettled([
      ...markets.map(({ market }) => market.bootstrap(block)),
      refreshSharedState(block.number),
    ]);
    const failures = results
      .map((result, index) => ({ result, index }))
      .filter(({ result }) => result.status === "rejected");
    if (failures.length > 0) {
      lastError = new Error(
        failures
          .map(({ result, index }) =>
            index < markets.length
              ? `${markets[index].id}: ${errorMessage(result.reason)}`
              : `shared state: ${errorMessage(result.reason)}`,
          )
          .join("; "),
      );
    } else {
      const mismatches = markets.filter(
        ({ market }) => !sameBlock(market.status(), block),
      );
      if (mismatches.length === 0) {
        return Object.freeze({ block, attempts: attempt });
      }
      lastError = new Error(
        `markets bootstrapped at a different block: ${mismatches
          .map(({ id }) => id)
          .join(", ")}`,
      );
    }

    if (
      (!isCoherenceFailure(lastError) && !isTransientStateFailure(lastError)) ||
      attempt === maximumAttempts
    ) {
      throw new Error(
        `failed to bootstrap canonical market batch: ${lastError.message}`,
        { cause: lastError },
      );
    }
    if (retryDelayMs > 0) await wait(retryDelayMs * attempt);
  }
  throw lastError;
}
