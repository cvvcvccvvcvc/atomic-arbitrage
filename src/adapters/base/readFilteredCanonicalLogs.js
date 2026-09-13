function quantity(value, label) {
  const parsed = typeof value === "number" ? value : Number(BigInt(value));
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${label} is not a safe non-negative integer`);
  }
  return parsed;
}

function logKey(log) {
  return `${String(log.blockHash).toLowerCase()}:${String(
    log.transactionHash,
  ).toLowerCase()}:${quantity(log.logIndex ?? log.index, "log index")}`;
}

/** Reads and merges a small set of address/topic filters at one sealed block. */
export async function readFilteredCanonicalLogs({
  rpcClient,
  blockNumber,
  filters,
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  const number = quantity(blockNumber, "blockNumber");
  if (!Array.isArray(filters) || filters.length === 0) {
    throw new TypeError("filters must be a non-empty array");
  }
  const blockTag = `0x${number.toString(16)}`;
  const results = await Promise.all(
    filters.map((filter) =>
      rpcClient.request("eth_getLogs", [
        { ...filter, fromBlock: blockTag, toBlock: blockTag },
      ]),
    ),
  );
  const unique = new Map();
  for (const logs of results) {
    if (!Array.isArray(logs)) throw new Error("eth_getLogs returned a non-array");
    for (const log of logs) {
      if (
        !log ||
        !Array.isArray(log.topics) ||
        quantity(log.blockNumber, "log block number") !== number ||
        log.removed === true
      ) {
        throw new Error("canonical log has the wrong block identity");
      }
      unique.set(
        logKey(log),
        Object.freeze({ ...log, topics: Object.freeze([...log.topics]) }),
      );
    }
  }
  return Object.freeze(
    [...unique.values()].sort(
      (left, right) =>
        quantity(left.transactionIndex, "transaction index") -
          quantity(right.transactionIndex, "transaction index") ||
        quantity(left.logIndex ?? left.index, "log index") -
          quantity(right.logIndex ?? right.index, "log index"),
    ),
  );
}
