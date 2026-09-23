import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, unlink } from "node:fs/promises";
import path from "node:path";

const HASH = /^0x[0-9a-f]{64}$/u;

function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function nonNegativeBigInt(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a non-negative integer`, {
      cause: error,
    });
  }
  if (parsed < 0n) throw new TypeError(`${label} must be non-negative`);
  return parsed;
}

function validatedOutcome(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.version !== 1 ||
    typeof value.operationId !== "string" ||
    !HASH.test(value.operationId)
  ) {
    throw new TypeError("execution outcome must have a version-1 transaction identity");
  }
  if (value.kind !== "evm-transaction-outcome") {
    throw new TypeError("execution outcome kind must be evm-transaction-outcome");
  }
  nonEmptyString(value.marketId, "execution outcome marketId");
  nonNegativeBigInt(value.chainId, "execution outcome chainId");
  nonNegativeBigInt(value.nonce, "execution outcome nonce");
  nonNegativeBigInt(value.blockNumber, "execution outcome blockNumber");
  if (!["succeeded", "reverted", "cancelled"].includes(value.status)) {
    throw new TypeError("execution outcome status is invalid");
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) {
    throw new TypeError("execution outcome must be JSON-serializable");
  }
  return { value: JSON.parse(encoded), encoded };
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Stores one immutable, idempotent finalized outcome per submitted identity. */
export class FileExecutionOutcomeStore {
  #directory;
  #consecutiveFailureCache = null;

  constructor({ directory }) {
    if (typeof directory !== "string" || !path.isAbsolute(directory)) {
      throw new TypeError("outcome directory must be an absolute path");
    }
    this.#directory = directory;
  }

  async recordOutcome(outcome) {
    const { value, encoded } = validatedOutcome(outcome);
    await mkdir(this.#directory, { recursive: true, mode: 0o700 });
    const destination = path.join(this.#directory, `${value.operationId}.json`);
    try {
      const existing = await readFile(destination, "utf8");
      if (existing.trim() !== encoded) {
        throw new Error(`conflicting execution outcome: ${destination}`);
      }
      this.#consecutiveFailureCache = null;
      return Object.freeze(value);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }

    const temporary = path.join(
      this.#directory,
      `.${value.operationId}.${process.pid}.${randomUUID()}.tmp`,
    );
    let handle = null;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(`${encoded}\n`, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, destination);
      await syncDirectory(this.#directory);
      this.#consecutiveFailureCache = null;
      return Object.freeze(value);
    } catch (error) {
      if (handle !== null) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  /** Derives the durable per-market circuit state from immutable outcomes. */
  async readConsecutiveFailures(marketId) {
    nonEmptyString(marketId, "marketId");
    if (this.#consecutiveFailureCache === null) {
      this.#consecutiveFailureCache = await this.#loadConsecutiveFailures();
    }
    return this.#consecutiveFailureCache.get(marketId) ?? 0;
  }

  /** Re-reads durable outcomes for the final authorization under the queue lease. */
  async readConsecutiveFailuresSnapshot() {
    this.#consecutiveFailureCache = await this.#loadConsecutiveFailures();
    return new Map(this.#consecutiveFailureCache);
  }

  async readOutcomes() {
    return Object.freeze(await this.#loadOutcomes());
  }

  async #loadOutcomes() {
    let entries;
    try {
      entries = await readdir(this.#directory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }
    const files = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          /^0x[0-9a-f]{64}\.json$/u.test(entry.name),
      )
      .map(({ name }) => name);
    const outcomes = await Promise.all(
      files.map(async (name) => {
        let value;
        try {
          value = JSON.parse(
            await readFile(path.join(this.#directory, name), "utf8"),
          );
        } catch (error) {
          throw new Error(`invalid execution outcome file: ${name}`, {
            cause: error,
          });
        }
        return validatedOutcome(value).value;
      }),
    );
    outcomes.sort((left, right) => {
      const blockDifference =
        nonNegativeBigInt(left.blockNumber, "outcome blockNumber") -
        nonNegativeBigInt(right.blockNumber, "outcome blockNumber");
      if (blockDifference !== 0n) return blockDifference < 0n ? -1 : 1;
      const nonceDifference =
        nonNegativeBigInt(left.nonce, "outcome nonce") -
        nonNegativeBigInt(right.nonce, "outcome nonce");
      if (nonceDifference !== 0n) return nonceDifference < 0n ? -1 : 1;
      return left.operationId.localeCompare(right.operationId);
    });
    return outcomes;
  }

  async #loadConsecutiveFailures() {
    const outcomes = await this.#loadOutcomes();
    const failures = new Map();
    for (const outcome of outcomes) {
      const current = failures.get(outcome.marketId) ?? 0;
      if (outcome.status === "succeeded") {
        failures.set(outcome.marketId, 0);
      } else if (outcome.status === "reverted") {
        failures.set(outcome.marketId, current + 1);
      }
    }
    return failures;
  }
}
