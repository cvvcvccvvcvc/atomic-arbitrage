const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^(?:0x[0-9a-fA-F]+|[0-9]+)$/;

function quantity(value, label) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "bigint"
        ? Number(value)
        : typeof value === "string" && QUANTITY.test(value)
          ? Number(BigInt(value))
          : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${label} is not an integer quantity`);
  }
  return parsed;
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

export function normalizeCanonicalLogFilters(filters) {
  if (!Array.isArray(filters) || filters.length === 0) {
    throw new TypeError("logFilters must be a non-empty array");
  }
  return Object.freeze(
    filters.map((filter) => {
      if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
        throw new TypeError("every canonical log filter must be an object");
      }
      return Object.freeze({
        ...filter,
        ...(Array.isArray(filter.address)
          ? { address: Object.freeze([...filter.address]) }
          : {}),
        ...(Array.isArray(filter.topics)
          ? {
              topics: Object.freeze(
                filter.topics.map((topic) =>
                  Array.isArray(topic) ? Object.freeze([...topic]) : topic,
                ),
              ),
            }
          : {}),
      });
    }),
  );
}

export function compactCanonicalHead(head) {
  if (!head || typeof head !== "object") {
    throw new Error("canonical provider returned an invalid block header");
  }
  return Object.freeze({
    number: quantity(head.number, "canonical head number"),
    hash: hash(head.hash, "canonical head hash"),
    parentHash: hash(head.parentHash, "canonical head parent hash"),
    timestamp: quantity(head.timestamp, "canonical head timestamp"),
  });
}

export function compactCanonicalLog(log) {
  if (!log || typeof log !== "object" || !Array.isArray(log.topics)) {
    throw new Error("canonical provider returned an invalid log");
  }
  return Object.freeze({
    ...log,
    address: String(log.address),
    topics: Object.freeze([...log.topics]),
    blockNumber: quantity(log.blockNumber, "canonical log block number"),
    blockHash: hash(log.blockHash, "canonical log block hash"),
    transactionHash: hash(log.transactionHash, "canonical log transaction hash"),
    transactionIndex: quantity(
      log.transactionIndex,
      "canonical log transaction index",
    ),
    logIndex: quantity(log.logIndex ?? log.index, "canonical log index"),
  });
}
