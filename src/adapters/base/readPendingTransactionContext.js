const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^(?:0x[0-9a-fA-F]+|[0-9]+)$/;

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function quantity(value, label) {
  if (typeof value !== "string" || !QUANTITY.test(value)) {
    throw new Error(`${label} is not an integer quantity`);
  }
  const parsed = BigInt(value);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label} is outside the safe integer range`);
  }
  return Number(parsed);
}

function requireRpc(rpcClient) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
}

function unavailable(reason, rpcLatencyMs) {
  return Object.freeze({ available: false, reason, rpcLatencyMs });
}

function isZeroHash(value) {
  return /^0x0{64}$/i.test(value);
}

function sameLog(left, right) {
  return (
    hash(left.transactionHash, "signal transaction hash") ===
      hash(right.transactionHash, "receipt transaction hash") &&
    quantity(left.logIndex ?? left.index, "signal log index") ===
      quantity(right.logIndex ?? right.index, "receipt log index") &&
    String(left.address).toLowerCase() === String(right.address).toLowerCase() &&
    String(left.data).toLowerCase() === String(right.data).toLowerCase() &&
    Array.isArray(left.topics) &&
    Array.isArray(right.topics) &&
    left.topics.length === right.topics.length &&
    left.topics.every(
      (topic, index) =>
        String(topic).toLowerCase() === String(right.topics[index]).toLowerCase(),
    )
  );
}

function pendingPrefix(pendingBlock, { blockNumber, transactionHash, transactionIndex }) {
  if (!pendingBlock || !Array.isArray(pendingBlock.transactions)) {
    throw new Error("pending block response is incomplete");
  }
  const pendingBlockNumber = quantity(pendingBlock.number, "pending block number");
  if (pendingBlockNumber > blockNumber) {
    return Object.freeze({
      available: false,
      retryable: false,
      reason: "pending block advanced before receipt hydration completed",
    });
  }
  if (pendingBlockNumber < blockNumber) {
    return Object.freeze({
      available: false,
      retryable: true,
      reason: "pending block has not reached the receipt block",
    });
  }
  if (transactionIndex >= pendingBlock.transactions.length) {
    return Object.freeze({
      available: false,
      retryable: true,
      reason: "pending block does not contain the receipt transaction index",
    });
  }
  const prefix = pendingBlock.transactions.slice(0, transactionIndex + 1).map(
    (transaction, index) =>
      hash(
        typeof transaction === "string" ? transaction : transaction?.hash,
        `pending block transaction ${index}`,
      ),
  );
  if (prefix.at(-1) !== transactionHash) {
    return Object.freeze({
      available: false,
      retryable: true,
      reason: "pending block transaction prefix does not contain the receipt",
    });
  }
  return Object.freeze({ available: true, prefix: Object.freeze(prefix) });
}

/** Reads one complete preconfirmed receipt and the pending header that contains it. */
export async function readPendingTransactionContext({
  rpcClient,
  receiptRpcClient = rpcClient,
  blockRpcClient = rpcClient,
  signalLog,
  isRelevantLog,
  signal,
  now = () => performance.now(),
}) {
  requireRpc(receiptRpcClient);
  requireRpc(blockRpcClient);
  if (typeof isRelevantLog !== "function") {
    throw new TypeError("isRelevantLog must be a function");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");
  const transactionHash = hash(
    signalLog?.transactionHash,
    "pending signal transaction hash",
  );
  const startedAtMs = now();
  const [receipt, initialPendingBlock] = await Promise.all([
    receiptRpcClient.request("eth_getTransactionReceipt", [transactionHash], {
      signal,
    }),
    blockRpcClient.request("eth_getBlockByNumber", ["pending", false], {
      signal,
    }),
  ]);
  if (receipt === null) {
    return unavailable(
      "preconfirmed transaction receipt is unavailable",
      now() - startedAtMs,
    );
  }
  if (typeof receipt !== "object" || !Array.isArray(receipt.logs)) {
    throw new Error("preconfirmed transaction receipt is malformed");
  }
  if (receipt.status !== "0x1") {
    throw new Error("pending log belongs to an unsuccessful transaction");
  }
  if (hash(receipt.transactionHash, "receipt transaction hash") !== transactionHash) {
    throw new Error("receipt transaction hash does not match the pending signal");
  }
  const signalBlockHash = hash(signalLog.blockHash, "pending signal block hash");
  const receiptBlockHash = hash(receipt.blockHash, "receipt block hash");
  if (
    !isZeroHash(signalBlockHash) &&
    !isZeroHash(receiptBlockHash) &&
    signalBlockHash !== receiptBlockHash
  ) {
    throw new Error("receipt block hash does not match the pending signal");
  }
  const blockNumber = quantity(receipt.blockNumber, "receipt block number");
  const signalBlockNumber = quantity(signalLog.blockNumber, "signal block number");
  const transactionIndex = quantity(
    receipt.transactionIndex,
    "receipt transaction index",
  );
  if (
    blockNumber !== signalBlockNumber ||
    transactionIndex !==
      quantity(signalLog.transactionIndex, "signal transaction index")
  ) {
    throw new Error("receipt identity does not match the pending signal");
  }
  let pendingBlock = initialPendingBlock;
  let prefixResult = pendingPrefix(pendingBlock, {
    blockNumber,
    transactionHash,
    transactionIndex,
  });
  if (!prefixResult.available && prefixResult.retryable) {
    pendingBlock = await blockRpcClient.request(
      "eth_getBlockByNumber",
      ["pending", false],
      { signal },
    );
    prefixResult = pendingPrefix(pendingBlock, {
      blockNumber,
      transactionHash,
      transactionIndex,
    });
  }
  if (!prefixResult.available) {
    return unavailable(prefixResult.reason, now() - startedAtMs);
  }
  const prefix = prefixResult.prefix;
  if (!receipt.logs.some((log) => sameLog(signalLog, log))) {
    throw new Error("preconfirmed receipt does not contain the signal log");
  }
  const relevantLogs = receipt.logs
    .filter(isRelevantLog)
    .map((log) => Object.freeze({ ...log, topics: Object.freeze([...log.topics]) }));
  if (relevantLogs.length === 0) {
    throw new Error("preconfirmed receipt contains no relevant market logs");
  }
  for (const log of relevantLogs) {
    if (
      hash(log.transactionHash, "relevant receipt transaction hash") !==
        transactionHash ||
      quantity(log.blockNumber, "relevant receipt block number") !== blockNumber ||
      quantity(log.transactionIndex, "relevant receipt transaction index") !==
        transactionIndex ||
      hash(log.blockHash, "relevant receipt block hash") !== receiptBlockHash ||
      log.removed === true
    ) {
      throw new Error("relevant receipt log has a conflicting pending identity");
    }
  }
  relevantLogs.sort(
    (left, right) =>
      quantity(left.logIndex ?? left.index, "receipt log index") -
      quantity(right.logIndex ?? right.index, "receipt log index"),
  );
  return Object.freeze({
    available: true,
    block: Object.freeze({
      number: blockNumber,
      hash: signalBlockHash,
      parentHash: hash(pendingBlock.parentHash, "pending block parent hash"),
      timestamp: quantity(pendingBlock.timestamp, "pending block timestamp"),
      transactionCount: transactionIndex + 1,
      transactionHashes: Object.freeze(prefix),
    }),
    transaction: Object.freeze({
      transactionHash,
      blockNumber,
      blockHash: signalBlockHash,
      transactionIndex,
      logs: Object.freeze(relevantLogs),
    }),
    rpcLatencyMs: now() - startedAtMs,
  });
}
