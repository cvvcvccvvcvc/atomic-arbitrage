const HASH = /^0x[0-9a-fA-F]{64}$/;

function quantity(value, label) {
  if (
    !(
      (typeof value === "number" && Number.isInteger(value)) ||
      (typeof value === "string" && /^(?:0x[0-9a-fA-F]+|[0-9]+)$/.test(value))
    )
  ) {
    throw new Error(`${label} is not an integer quantity`);
  }
  const parsed = BigInt(value);
  if (parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label} is outside the safe integer range`);
  }
  return Number(parsed);
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function requireMarketReplica(replica) {
  if (
    !replica ||
    typeof replica.status !== "function" ||
    typeof replica.projectBlock !== "function"
  ) {
    throw new TypeError("marketReplica must implement status and projectBlock");
  }
  return replica;
}

function normalizeEpoch(value) {
  if (value === undefined || value === null) return null;
  const epoch = quantity(value, "connection epoch");
  if (epoch === 0) throw new Error("connection epoch must be positive");
  return epoch;
}

function normalizeFlashblock(event) {
  const flashblock = event?.flashblock;
  const identity = flashblock?.identity;
  if (!identity) throw new Error("flashblock event has no normalized identity");
  const transactionCount = quantity(
    flashblock.transactionCount,
    "flashblock transaction count",
  );
  const transactionHashes = flashblock.transactionHashes;
  if (
    transactionHashes !== null &&
    transactionHashes !== undefined &&
    (!Array.isArray(transactionHashes) ||
      transactionHashes.length !== transactionCount)
  ) {
    throw new Error("flashblock transaction hashes do not match its count");
  }
  return Object.freeze({
    number: quantity(identity.number, "flashblock number"),
    hash: hash(identity.hash, "flashblock hash"),
    parentHash: hash(identity.parentHash, "flashblock parent hash"),
    timestamp: quantity(identity.timestamp, "flashblock timestamp"),
    transactionCount,
    transactionHashes:
      transactionHashes === null || transactionHashes === undefined
        ? null
        : Object.freeze(
            transactionHashes.map((value, index) =>
              hash(value, `flashblock transaction ${index}`),
            ),
          ),
    requiresCanonicalParentSync:
      flashblock.requiresCanonicalParentSync === true,
  });
}

function normalizeObservation(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("transaction observation has no payload");
  }
  return Object.freeze({
    transactionHash: hash(
      payload.transactionHash,
      "observed transaction hash",
    ),
    blockNumber: quantity(
      payload.blockNumber,
      "observed transaction block number",
    ),
    transactionIndex: quantity(
      payload.transactionIndex,
      "observed transaction index",
    ),
  });
}

function normalizeRelevantTransaction(payload) {
  const observation = normalizeObservation(payload);
  if (!Array.isArray(payload.logs) || payload.logs.length === 0) {
    throw new Error("relevant transaction has no logs");
  }
  const blockHash = hash(payload.blockHash, "relevant transaction block hash");
  const seenLogIndexes = new Set();
  const logs = payload.logs.map((log) => {
    if (!log || typeof log !== "object") {
      throw new Error("relevant transaction contains an invalid log");
    }
    const logIndex = quantity(log.logIndex, "relevant log index");
    if (seenLogIndexes.has(logIndex)) {
      throw new Error("relevant transaction contains a duplicate log index");
    }
    seenLogIndexes.add(logIndex);
    if (
      quantity(log.blockNumber, "relevant log block number") !==
        observation.blockNumber ||
      quantity(log.transactionIndex, "relevant log transaction index") !==
        observation.transactionIndex ||
      hash(log.transactionHash, "relevant log transaction hash") !==
        observation.transactionHash ||
      hash(log.blockHash, "relevant log block hash") !== blockHash ||
      log.removed === true
    ) {
      throw new Error("relevant log does not match its pending transaction");
    }
    return Object.freeze({ ...log });
  });
  logs.sort(
    (left, right) =>
      quantity(left.logIndex, "relevant log index") -
      quantity(right.logIndex, "relevant log index"),
  );
  return Object.freeze({
    ...observation,
    blockHash,
    logs: Object.freeze(logs),
  });
}

function sameTransaction(left, right) {
  if (
    left.transactionHash !== right.transactionHash ||
    left.blockHash !== right.blockHash ||
    left.logs.length !== right.logs.length
  ) {
    return false;
  }
  return left.logs.every((log, index) => {
    const other = right.logs[index];
    return (
      log.address?.toLowerCase() === other.address?.toLowerCase() &&
      log.data === other.data &&
      log.logIndex === other.logIndex &&
      JSON.stringify(log.topics) === JSON.stringify(other.topics)
    );
  });
}

/**
 * Builds a temporary current-block market view from complete transaction
 * boundaries. The view is a candidate-search input only: an exact full-state
 * simulation remains mandatory before any transaction can be submitted.
 */
export class PendingIchiMarketProjection {
  #marketReplica;
  #connectionEpoch = null;
  #awaitingBoundary = true;
  #header = null;
  #seenPartialHashes = new Set();
  #observations = new Map();
  #relevantTransactions = new Map();
  #view = null;
  #reason = "waiting for a complete block boundary";

  constructor({ marketReplica }) {
    this.#marketReplica = requireMarketReplica(marketReplica);
  }

  acceptEvent(event) {
    if (!event || typeof event !== "object" || typeof event.kind !== "string") {
      throw new TypeError("pending market event must have a kind");
    }
    const epoch = normalizeEpoch(event.connectionEpoch);
    if (epoch !== null) {
      if (this.#connectionEpoch !== null && epoch !== this.#connectionEpoch) {
        this.#reset("connection epoch changed");
      }
      this.#connectionEpoch = epoch;
    }

    if (event.kind === "gap") {
      this.#reset(`state stream gap: ${event.reason ?? "unknown reason"}`);
    } else if (event.kind === "flashblock") {
      this.#acceptFlashblock(normalizeFlashblock(event));
    } else if (event.kind === "transaction-observed") {
      this.#acceptObservation(normalizeObservation(event.payload));
    } else if (event.kind === "relevant-transaction") {
      this.#acceptRelevantTransaction(
        normalizeRelevantTransaction(event.payload),
      );
    } else {
      throw new Error(`unsupported pending market event ${event.kind}`);
    }
    return this.status();
  }

  refresh() {
    this.#rebuild();
    return this.status();
  }

  status() {
    const observations = this.#header
      ? this.#observations.get(this.#header.number)
      : null;
    const relevant = this.#header
      ? this.#relevantTransactions.get(this.#header.number)
      : null;
    const appliedRelevant =
      relevant === undefined || relevant === null
        ? []
        : [...relevant.values()].filter(
            (transaction) =>
              transaction.transactionIndex < this.#header.transactionCount,
          );
    return Object.freeze({
      ready: this.#view !== null,
      awaitingBoundary: this.#awaitingBoundary,
      reason: this.#view === null ? this.#reason : null,
      connectionEpoch: this.#connectionEpoch,
      blockNumber: this.#header?.number ?? null,
      blockHash: this.#header?.hash ?? null,
      parentHash: this.#header?.parentHash ?? null,
      timestamp: this.#header?.timestamp ?? null,
      transactionCount: this.#header?.transactionCount ?? null,
      lastTransaction: this.#header?.transactionHashes?.at(-1) ?? null,
      observedTransactionCount: observations?.size ?? 0,
      marketRevision: appliedRelevant.length,
      relevantTransactionCount: appliedRelevant.length,
      relevantLogCount: appliedRelevant.reduce(
        (total, transaction) => total + transaction.logs.length,
        0,
      ),
    });
  }

  readView() {
    if (!this.#view) {
      throw new Error(`pending market projection is unavailable: ${this.#reason}`);
    }
    return this.#view;
  }

  #reset(reason) {
    this.#awaitingBoundary = true;
    this.#header = null;
    this.#seenPartialHashes.clear();
    this.#observations.clear();
    this.#relevantTransactions.clear();
    this.#view = null;
    this.#reason = reason;
  }

  #invalidate(reason) {
    this.#reset(reason);
  }

  #acceptFlashblock(header) {
    if (this.#awaitingBoundary) {
      if (!header.requiresCanonicalParentSync) {
        this.#reason = "waiting for a complete block boundary";
        return;
      }
      this.#awaitingBoundary = false;
      this.#startBlock(header);
      return;
    }

    if (!this.#header) {
      this.#invalidate("pending block identity was lost");
      return;
    }
    if (header.number === this.#header.number) {
      if (
        header.parentHash !== this.#header.parentHash ||
        header.timestamp !== this.#header.timestamp ||
        header.transactionCount < this.#header.transactionCount
      ) {
        this.#invalidate("same-height pending block identity changed");
        return;
      }
      this.#header = header;
      this.#seenPartialHashes.add(header.hash);
      this.#rebuild();
      return;
    }
    if (
      header.number !== this.#header.number + 1 ||
      !header.requiresCanonicalParentSync
    ) {
      this.#invalidate("pending block sequence is not contiguous");
      return;
    }
    this.#startBlock(header);
  }

  #startBlock(header) {
    this.#header = header;
    this.#seenPartialHashes = new Set([header.hash]);
    this.#view = null;
    this.#reason = "pending market has not been projected";
    this.#pruneBuffers(header.number);
    this.#rebuild();
  }

  #acceptObservation(observation) {
    const observations = this.#mapFor(
      this.#observations,
      observation.blockNumber,
    );
    const previous = observations.get(observation.transactionIndex);
    if (previous && previous !== observation.transactionHash) {
      this.#invalidate("conflicting transaction identity at one pending index");
      return;
    }
    observations.set(observation.transactionIndex, observation.transactionHash);
    if (
      this.#header?.number === observation.blockNumber &&
      observation.transactionIndex < this.#header.transactionCount
    ) {
      this.#rebuild();
    }
  }

  #acceptRelevantTransaction(transaction) {
    const transactions = this.#mapFor(
      this.#relevantTransactions,
      transaction.blockNumber,
    );
    const previous = transactions.get(transaction.transactionIndex);
    if (previous && !sameTransaction(previous, transaction)) {
      this.#invalidate("conflicting relevant transaction at one pending index");
      return;
    }
    transactions.set(transaction.transactionIndex, transaction);
    if (
      this.#header?.number === transaction.blockNumber &&
      transaction.transactionIndex < this.#header.transactionCount
    ) {
      this.#rebuild();
    }
  }

  #mapFor(collection, blockNumber) {
    let values = collection.get(blockNumber);
    if (!values) {
      values = new Map();
      collection.set(blockNumber, values);
    }
    return values;
  }

  #pruneBuffers(blockNumber) {
    for (const collection of [this.#observations, this.#relevantTransactions]) {
      for (const number of collection.keys()) {
        if (number < blockNumber || number > blockNumber + 1) {
          collection.delete(number);
        }
      }
    }
  }

  #rebuild() {
    this.#view = null;
    if (this.#awaitingBoundary || !this.#header) return;

    const observations = this.#observations.get(this.#header.number) ?? new Map();
    for (let index = 0; index < this.#header.transactionCount; index += 1) {
      if (!observations.has(index)) {
        this.#reason = `waiting for transaction ${index + 1}/${this.#header.transactionCount}`;
        return;
      }
      if (
        this.#header.transactionHashes !== null &&
        observations.get(index) !== this.#header.transactionHashes[index]
      ) {
        this.#invalidate("observed transaction does not match the flashblock prefix");
        return;
      }
    }

    const transactions = this.#relevantTransactions.get(this.#header.number) ?? new Map();
    const relevant = [...transactions.values()]
      .filter((transaction) => transaction.transactionIndex < this.#header.transactionCount)
      .sort((left, right) => left.transactionIndex - right.transactionIndex);
    if (
      relevant.some(
        (transaction) => !this.#seenPartialHashes.has(transaction.blockHash),
      )
    ) {
      this.#reason = "waiting for a matching flashblock identity";
      return;
    }
    for (const transaction of relevant) {
      if (
        observations.get(transaction.transactionIndex) !==
        transaction.transactionHash
      ) {
        this.#reason = "transaction observation does not match relevant logs";
        return;
      }
    }

    try {
      this.#view = this.#marketReplica.projectBlock({
        block: this.#header,
        logs: relevant.flatMap((transaction) => transaction.logs),
      });
      this.#reason = null;
    } catch (error) {
      this.#reason = `market projection failed: ${error.message}`;
    }
  }
}
