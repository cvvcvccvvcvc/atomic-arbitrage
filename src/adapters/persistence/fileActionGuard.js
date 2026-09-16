import { randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const TRANSACTION_HASH = /^0x[0-9a-f]{64}$/iu;

export class ActionBlockedError extends Error {}
export class ActionBusyError extends Error {}

function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function transactionHash(value) {
  if (typeof value !== "string" || !TRANSACTION_HASH.test(value)) {
    throw new TypeError("operationId must be a 32-byte transaction hash");
  }
  return value.toLowerCase();
}

function jsonObject(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  const visit = (item, location) => {
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item))
    ) {
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((entry, index) => visit(entry, `${location}[${index}]`));
      return;
    }
    if (
      typeof item === "object" &&
      (Object.getPrototypeOf(item) === Object.prototype ||
        Object.getPrototypeOf(item) === null)
    ) {
      for (const [key, entry] of Object.entries(item)) {
        visit(entry, `${location}.${key}`);
      }
      return;
    }
    throw new TypeError(`${location} must contain only JSON values`);
  };
  visit(value, label);
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch (error) {
    throw new TypeError(`${label} must be JSON-serializable`, { cause: error });
  }
  if (encoded === undefined) {
    throw new TypeError(`${label} must be JSON-serializable`);
  }
  return JSON.parse(encoded);
}

function validateRecord(value, statePath) {
  try {
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.version !== 1 ||
      typeof value.kind !== "string" ||
      value.kind.length === 0 ||
      typeof value.createdAt !== "string" ||
      value.createdAt.length === 0 ||
      typeof value.updatedAt !== "string" ||
      value.updatedAt.length === 0 ||
      typeof value.phase !== "string" ||
      value.phase.length === 0 ||
      value.details === null ||
      typeof value.details !== "object" ||
      Array.isArray(value.details)
    ) {
      throw new Error("invalid schema");
    }
    transactionHash(value.operationId);
    if (
      value.lastObservation !== null &&
      (typeof value.lastObservation !== "object" ||
        Array.isArray(value.lastObservation))
    ) {
      throw new Error("invalid last observation");
    }
  } catch (error) {
    throw new ActionBlockedError(`invalid action state: ${statePath}`, {
      cause: error,
    });
  }
  return Object.freeze(value);
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * One durable transaction boundary for a single runtime.
 *
 * The transaction hash is persisted before submission. An unknown response,
 * crash, or restart therefore leaves the next runtime blocked until that exact
 * hash is reconciled. The lease directory is deliberately fail-closed: it is
 * never declared stale from age or PID heuristics.
 */
export class FileActionGuard {
  #statePath;
  #leasePath;
  #directory;
  #now;
  #held = false;

  constructor({ statePath, now = () => new Date() }) {
    if (typeof statePath !== "string" || !path.isAbsolute(statePath)) {
      throw new TypeError("statePath must be an absolute path");
    }
    if (typeof now !== "function") throw new TypeError("now must be a function");
    this.#statePath = statePath;
    this.#leasePath = `${statePath}.lock`;
    this.#directory = path.dirname(statePath);
    this.#now = now;
  }

  get statePath() {
    return this.#statePath;
  }

  async acquire() {
    if (this.#held) throw new ActionBusyError("action lease is already held");
    try {
      const parent = await stat(this.#directory);
      if (!parent.isDirectory()) throw new Error("parent is not a directory");
      await mkdir(this.#leasePath, { mode: 0o700 });
      await writeFile(
        path.join(this.#leasePath, "owner.json"),
        `${JSON.stringify({
          version: 1,
          pid: process.pid,
          acquiredAt: this.#timestamp(),
        })}\n`,
        { encoding: "utf8", mode: 0o600, flag: "wx" },
      );
      this.#held = true;
    } catch (error) {
      if (error?.code === "EEXIST") {
        throw new ActionBusyError(
          `another process owns the action lease: ${this.#leasePath}`,
          { cause: error },
        );
      }
      await rm(this.#leasePath, { recursive: true, force: true }).catch(() => {});
      throw new ActionBlockedError(
        `cannot acquire action lease: ${this.#leasePath}`,
        { cause: error },
      );
    }
  }

  async release() {
    if (!this.#held) return;
    try {
      await rm(this.#leasePath, { recursive: true });
      await syncDirectory(this.#directory);
      this.#held = false;
    } catch (error) {
      throw new ActionBlockedError(
        `cannot release action lease: ${this.#leasePath}`,
        { cause: error },
      );
    }
  }

  async withLease(action) {
    if (typeof action !== "function") throw new TypeError("action must be a function");
    await this.acquire();
    try {
      return await action(this);
    } finally {
      await this.release();
    }
  }

  async pending() {
    let encoded;
    try {
      encoded = await readFile(this.#statePath, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw new ActionBlockedError(`cannot read action state: ${this.#statePath}`, {
        cause: error,
      });
    }
    try {
      return validateRecord(JSON.parse(encoded), this.#statePath);
    } catch (error) {
      if (error instanceof ActionBlockedError) throw error;
      throw new ActionBlockedError(`invalid action state: ${this.#statePath}`, {
        cause: error,
      });
    }
  }

  async ensureClear() {
    this.#requireLease();
    const record = await this.pending();
    if (record !== null) {
      throw new ActionBlockedError(
        `unresolved ${record.kind} ${record.operationId}; reconcile before another transaction`,
      );
    }
  }

  async begin({ kind = "evm-transaction", operationId, details }) {
    this.#requireLease();
    await this.ensureClear();
    const normalizedOperationId = transactionHash(operationId);
    const timestamp = this.#timestamp();
    const record = {
      version: 1,
      kind: nonEmptyString(kind, "kind"),
      operationId: normalizedOperationId,
      phase: "signed",
      createdAt: timestamp,
      updatedAt: timestamp,
      details: jsonObject(details, "details"),
      lastObservation: null,
    };
    await this.#write(record);
    return Object.freeze(record);
  }

  async observe({ operationId, phase, details = {} }) {
    this.#requireLease();
    const record = await this.#requireIdentity(operationId);
    const updated = {
      ...record,
      phase: nonEmptyString(phase, "phase"),
      updatedAt: this.#timestamp(),
      lastObservation: jsonObject(details, "observation details"),
    };
    await this.#write(updated);
    return Object.freeze(updated);
  }

  async complete({ operationId }) {
    this.#requireLease();
    await this.#requireIdentity(operationId);
    try {
      await unlink(this.#statePath);
      await syncDirectory(this.#directory);
    } catch (error) {
      throw new ActionBlockedError(
        `cannot clear confirmed action: ${this.#statePath}`,
        { cause: error },
      );
    }
  }

  async #requireIdentity(operationId) {
    const expected = transactionHash(operationId);
    const record = await this.pending();
    if (record === null || record.operationId !== expected) {
      throw new ActionBlockedError(
        "action identity changed; refusing to update durable state",
      );
    }
    return record;
  }

  #requireLease() {
    if (!this.#held) {
      throw new ActionBlockedError("action lease is required");
    }
  }

  #timestamp() {
    const value = this.#now();
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw new TypeError("now must return a valid Date");
    }
    return value.toISOString();
  }

  async #write(record) {
    const temporary = path.join(
      this.#directory,
      `.${path.basename(this.#statePath)}.${process.pid}.${randomUUID()}.tmp`,
    );
    let handle = null;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(`${JSON.stringify(record)}\n`, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, this.#statePath);
      await syncDirectory(this.#directory);
    } catch (error) {
      if (handle !== null) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw new ActionBlockedError(
        `cannot persist action state: ${this.#statePath}`,
        { cause: error },
      );
    }
  }
}
