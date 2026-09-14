const HASH = /^0x[0-9a-fA-F]{64}$/;

function integer(value, label) {
  const parsed = typeof value === "number" ? value : Number(BigInt(value));
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${label} is not a safe non-negative integer`);
  }
  return parsed;
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function header(value, expectedNumber, label) {
  const number = integer(value?.number, `${label} number`);
  if (number !== expectedNumber) {
    throw new Error(`${label} has the wrong block number`);
  }
  return Object.freeze({
    number,
    hash: hash(value?.hash, `${label} hash`),
    parentHash: hash(value?.parentHash, `${label} parent hash`),
    timestamp: integer(value?.timestamp, `${label} timestamp`),
  });
}

function logIdentity(log) {
  return `${String(log.transactionHash).toLowerCase()}:${integer(
    log.logIndex ?? log.index,
    "log index",
  )}`;
}

function normalizeLogs(results, block) {
  const unique = new Map();
  for (const logs of results) {
    if (!Array.isArray(logs)) throw new Error("eth_getLogs returned a non-array");
    for (const log of logs) {
      if (
        !log ||
        !Array.isArray(log.topics) ||
        integer(log.blockNumber, "log block number") !== block.number ||
        hash(log.blockHash, "log block hash") !== block.hash ||
        log.removed === true
      ) {
        throw new Error(`canonical log does not belong to block ${block.number}`);
      }
      const normalized = Object.freeze({
        ...log,
        blockNumber: block.number,
        blockHash: block.hash,
        transactionHash: hash(log.transactionHash, "log transaction hash"),
        transactionIndex: integer(log.transactionIndex, "log transaction index"),
        logIndex: integer(log.logIndex ?? log.index, "log index"),
        topics: Object.freeze([...log.topics]),
      });
      unique.set(logIdentity(normalized), normalized);
    }
  }
  return Object.freeze(
    [...unique.values()].sort(
      (left, right) =>
        left.transactionIndex - right.transactionIndex ||
        left.logIndex - right.logIndex,
    ),
  );
}

/** Loads a bounded missing canonical range, including every configured log filter. */
export async function loadCanonicalGapBackfill({
  provider,
  filters,
  previousIdentity,
  nextIdentity,
  maximumBlocks = 16,
}) {
  if (
    !provider ||
    typeof provider.getBlock !== "function" ||
    typeof provider.getLogs !== "function"
  ) {
    throw new TypeError("provider must implement getBlock and getLogs");
  }
  if (!Array.isArray(filters) || filters.length === 0) {
    throw new TypeError("filters must be a non-empty array");
  }
  if (!Number.isInteger(maximumBlocks) || maximumBlocks < 1) {
    throw new TypeError("maximumBlocks must be a positive integer");
  }
  const previous = Object.freeze({
    number: integer(previousIdentity?.number, "previous block number"),
    hash: hash(previousIdentity?.hash, "previous block hash"),
  });
  const nextNumber = integer(nextIdentity?.number, "next block number");
  const count = nextNumber - previous.number - 1;
  if (count < 1) throw new Error("canonical backfill range is empty");
  if (count > maximumBlocks) {
    throw new Error(
      `canonical backfill requires ${count} blocks, above the ${maximumBlocks} block limit`,
    );
  }

  const numbers = Array.from({ length: count }, (_, index) => previous.number + index + 1);
  const loaded = [];
  for (const number of numbers) {
    const [rawBlock, logResults] = await Promise.all([
      provider.getBlock(number),
      Promise.all(
        filters.map((filter) =>
          provider.getLogs({ ...filter, fromBlock: number, toBlock: number }),
        ),
      ),
    ]);
    const block = header(rawBlock, number, `canonical backfill block ${number}`);
    loaded.push(
      Object.freeze({ block, logs: normalizeLogs(logResults, block) }),
    );
  }

  let parentHash = previous.hash;
  for (const item of loaded) {
    if (item.block.parentHash !== parentHash) {
      throw new Error(`canonical backfill chain changed at block ${item.block.number}`);
    }
    parentHash = item.block.hash;
  }
  const next = header(nextIdentity, nextNumber, "next canonical head");
  if (next.parentHash !== parentHash) {
    throw new Error("canonical backfill does not connect to the buffered head");
  }
  return Object.freeze(loaded);
}
