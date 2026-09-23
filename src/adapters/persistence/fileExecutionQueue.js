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
const ADDRESS = /^0x[0-9a-f]{40}$/iu;

export class ExecutionQueueBlockedError extends Error {}
export class ExecutionQueueBusyError extends Error {}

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
  return JSON.parse(JSON.stringify(value));
}

function queueIdentity(details) {
  let chainId;
  let nonce;
  try {
    chainId = BigInt(details?.chainId);
    nonce = BigInt(details?.nonce);
  } catch (error) {
    throw new TypeError("transaction details must contain integer chainId and nonce", {
      cause: error,
    });
  }
  if (chainId <= 0n || nonce < 0n) {
    throw new TypeError("transaction details contain an invalid chainId or nonce");
  }
  if (typeof details?.sender !== "string" || !ADDRESS.test(details.sender)) {
    throw new TypeError("transaction details must contain an EVM sender");
  }
  return Object.freeze({
    chainId,
    nonce,
    sender: details.sender.toLowerCase(),
  });
}

function validateRecord(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.version !== 1 ||
    value.kind !== "evm-transaction" ||
    typeof value.createdAt !== "string" ||
    value.createdAt.length === 0 ||
    typeof value.updatedAt !== "string" ||
    value.updatedAt.length === 0 ||
    typeof value.phase !== "string" ||
    value.phase.length === 0 ||
    value.details === null ||
    typeof value.details !== "object" ||
    Array.isArray(value.details) ||
    (value.lastObservation !== null &&
      (typeof value.lastObservation !== "object" ||
        Array.isArray(value.lastObservation)))
  ) {
    throw new Error("invalid transaction record schema");
  }
  const operationId = transactionHash(value.operationId);
  queueIdentity(value.details);
  return Object.freeze({ ...value, operationId });
}

function validateQueue(value, statePath) {
  try {
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.version !== 1 ||
      value.kind !== "evm-transaction-queue" ||
      !Array.isArray(value.entries) ||
      value.entries.length === 0
    ) {
      throw new Error("invalid queue schema");
    }
    const entries = value.entries.map(validateRecord);
    const hashes = new Set();
    const first = queueIdentity(entries[0].details);
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const identity = queueIdentity(entry.details);
      if (hashes.has(entry.operationId)) throw new Error("duplicate operation id");
      hashes.add(entry.operationId);
      if (identity.chainId !== first.chainId || identity.sender !== first.sender) {
        throw new Error("queue mixes chains or senders");
      }
      if (identity.nonce !== first.nonce + BigInt(index)) {
        throw new Error("queue nonces are not contiguous");
      }
    }
    return Object.freeze(entries);
  } catch (error) {
    throw new ExecutionQueueBlockedError(`invalid execution queue: ${statePath}`, {
      cause: error,
    });
  }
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
 * One durable, ordered nonce boundary for a single chain sender.
 *
 * Trading appends each signed identity immediately before its send, after the
 * preceding nonce is acknowledged. Deployment may persist a complete signed
 * batch first. Any unknown result blocks the queue for ordered reconciliation.
 */
export class FileExecutionQueue {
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
    if (this.#held) {
      throw new ExecutionQueueBusyError("execution queue lease is already held");
    }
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
        throw new ExecutionQueueBusyError(
          `another process owns the execution queue: ${this.#leasePath}`,
          { cause: error },
        );
      }
      await rm(this.#leasePath, { recursive: true, force: true }).catch(() => {});
      throw new ExecutionQueueBlockedError(
        `cannot acquire execution queue: ${this.#leasePath}`,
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
      throw new ExecutionQueueBlockedError(
        `cannot release execution queue: ${this.#leasePath}`,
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

  async entries() {
    let encoded;
    try {
      encoded = await readFile(this.#statePath, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") return Object.freeze([]);
      throw new ExecutionQueueBlockedError(
        `cannot read execution queue: ${this.#statePath}`,
        { cause: error },
      );
    }
    try {
      return validateQueue(JSON.parse(encoded), this.#statePath);
    } catch (error) {
      if (error instanceof ExecutionQueueBlockedError) throw error;
      throw new ExecutionQueueBlockedError(
        `invalid execution queue: ${this.#statePath}`,
        { cause: error },
      );
    }
  }

  async pending() {
    return (await this.entries())[0] ?? null;
  }

  async ensureClear() {
    this.#requireLease();
    const head = await this.pending();
    if (head !== null) {
      throw new ExecutionQueueBlockedError(
        `unresolved ${head.kind} ${head.operationId}; reconcile the queue first`,
      );
    }
  }

  async append({ operationId, details }) {
    this.#requireLease();
    const normalizedOperationId = transactionHash(operationId);
    const normalizedDetails = jsonObject(details, "details");
    const identity = queueIdentity(normalizedDetails);
    const entries = [...(await this.entries())];
    if (entries.some((entry) => entry.operationId === normalizedOperationId)) {
      throw new ExecutionQueueBlockedError(
        `duplicate queued transaction ${normalizedOperationId}`,
      );
    }
    if (entries.length > 0) {
      const first = queueIdentity(entries[0].details);
      const lastEntry = entries.at(-1);
      const last = queueIdentity(lastEntry.details);
      if (lastEntry.phase !== "submitted") {
        throw new ExecutionQueueBlockedError(
          `previous transaction ${lastEntry.operationId} was not acknowledged`,
        );
      }
      if (identity.chainId !== first.chainId || identity.sender !== first.sender) {
        throw new ExecutionQueueBlockedError(
          "queued transaction must use the existing chain and sender",
        );
      }
      if (identity.nonce !== last.nonce + 1n) {
        throw new ExecutionQueueBlockedError(
          `queued nonce ${identity.nonce} must follow ${last.nonce}`,
        );
      }
    }
    const timestamp = this.#timestamp();
    const record = Object.freeze({
      version: 1,
      kind: "evm-transaction",
      operationId: normalizedOperationId,
      phase: "signed",
      createdAt: timestamp,
      updatedAt: timestamp,
      details: normalizedDetails,
      lastObservation: null,
    });
    entries.push(record);
    await this.#write(entries);
    return record;
  }

  async appendBatch(entries) {
    this.#requireLease();
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new TypeError("entries must be a non-empty array");
    }
    if ((await this.entries()).length !== 0) {
      throw new ExecutionQueueBlockedError(
        "cannot append a transaction batch to a non-empty queue",
      );
    }
    const timestamp = this.#timestamp();
    const hashes = new Set();
    const records = entries.map(({ operationId, details }, index) => {
      const normalizedOperationId = transactionHash(operationId);
      const normalizedDetails = jsonObject(details, `entries[${index}].details`);
      if (hashes.has(normalizedOperationId)) {
        throw new ExecutionQueueBlockedError(
          `duplicate queued transaction ${normalizedOperationId}`,
        );
      }
      hashes.add(normalizedOperationId);
      return Object.freeze({
        version: 1,
        kind: "evm-transaction",
        operationId: normalizedOperationId,
        phase: "signed",
        createdAt: timestamp,
        updatedAt: timestamp,
        details: normalizedDetails,
        lastObservation: null,
      });
    });
    const first = queueIdentity(records[0].details);
    for (let index = 0; index < records.length; index += 1) {
      const identity = queueIdentity(records[index].details);
      if (identity.chainId !== first.chainId || identity.sender !== first.sender) {
        throw new ExecutionQueueBlockedError(
          "queued transaction batch must use one chain and sender",
        );
      }
      if (identity.nonce !== first.nonce + BigInt(index)) {
        throw new ExecutionQueueBlockedError(
          "queued transaction batch nonces must be contiguous",
        );
      }
    }
    await this.#write(records);
    return Object.freeze(records);
  }

  async observe({ operationId, phase, details = {} }) {
    this.#requireLease();
    const expected = transactionHash(operationId);
    const entries = [...(await this.entries())];
    const index = entries.findIndex((entry) => entry.operationId === expected);
    if (index < 0) {
      throw new ExecutionQueueBlockedError(
        "execution queue identity changed; refusing to update durable state",
      );
    }
    const updated = Object.freeze({
      ...entries[index],
      phase: nonEmptyString(phase, "phase"),
      updatedAt: this.#timestamp(),
      lastObservation: jsonObject(details, "observation details"),
    });
    entries[index] = updated;
    await this.#write(entries);
    return updated;
  }

  async complete({ operationId }) {
    this.#requireLease();
    const expected = transactionHash(operationId);
    const entries = [...(await this.entries())];
    if (entries.length === 0 || entries[0].operationId !== expected) {
      throw new ExecutionQueueBlockedError(
        "only the execution queue head may be completed",
      );
    }
    entries.shift();
    if (entries.length === 0) {
      try {
        await unlink(this.#statePath);
        await syncDirectory(this.#directory);
      } catch (error) {
        throw new ExecutionQueueBlockedError(
          `cannot clear execution queue: ${this.#statePath}`,
          { cause: error },
        );
      }
      return;
    }
    await this.#write(entries);
  }

  #requireLease() {
    if (!this.#held) {
      throw new ExecutionQueueBlockedError("execution queue lease is required");
    }
  }

  #timestamp() {
    const value = this.#now();
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw new TypeError("now must return a valid Date");
    }
    return value.toISOString();
  }

  async #write(entries) {
    const temporary = path.join(
      this.#directory,
      `.${path.basename(this.#statePath)}.${process.pid}.${randomUUID()}.tmp`,
    );
    let handle = null;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(
        `${JSON.stringify({
          version: 1,
          kind: "evm-transaction-queue",
          entries,
        })}\n`,
        "utf8",
      );
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, this.#statePath);
      await syncDirectory(this.#directory);
    } catch (error) {
      if (handle !== null) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw new ExecutionQueueBlockedError(
        `cannot persist execution queue: ${this.#statePath}`,
        { cause: error },
      );
    }
  }
}
