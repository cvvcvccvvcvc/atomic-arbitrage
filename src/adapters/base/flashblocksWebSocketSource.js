import { getAddress } from "ethers";

import { FlashblockSequenceTracker } from "../../domain/flashblockSequence.js";

const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^(?:0x[0-9a-fA-F]+|[0-9]+)$/;

function requirePositiveInteger(name, value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
}

function normalizeAddresses(addresses) {
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new TypeError("addresses must be a non-empty array");
  }
  return addresses.map(getAddress);
}

function compactLog(log) {
  if (!log || typeof log !== "object" || !Array.isArray(log.topics)) {
    throw new Error("Flashblocks transaction contains an invalid log");
  }
  return Object.freeze({
    ...log,
    topics: Object.freeze([...log.topics]),
  });
}

function quantityKey(value, label) {
  if (typeof value !== "string" || !QUANTITY.test(value)) {
    throw new Error(`${label} is not an integer quantity`);
  }
  return BigInt(value).toString();
}

function transactionHash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function compactTransactionObservation(transaction) {
  if (!transaction || typeof transaction !== "object") {
    throw new Error("Flashblocks returned an invalid full transaction");
  }
  const blockNumberKey = quantityKey(
    transaction.blockNumber,
    "Flashblocks transaction block number",
  );
  const transactionIndexKey = quantityKey(
    transaction.transactionIndex,
    "Flashblocks transaction index",
  );
  if (
    BigInt(blockNumberKey) > BigInt(Number.MAX_SAFE_INTEGER) ||
    BigInt(transactionIndexKey) > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error("Flashblocks transaction identity exceeds the safe integer range");
  }
  return Object.freeze({
    transactionHash: transactionHash(
      transaction.hash,
      "Flashblocks transaction hash",
    ),
    blockNumber: Number(blockNumberKey),
    transactionIndex: Number(transactionIndexKey),
  });
}

function compactRelevantTransaction(transaction, isRelevantLog, observation) {
  if (!transaction || typeof transaction !== "object") {
    throw new Error("Flashblocks returned an invalid full transaction");
  }
  if (!Array.isArray(transaction.logs)) {
    throw new Error("Flashblocks full transaction has no logs array");
  }
  if (transaction.status !== "0x1") return null;
  const logs = transaction.logs.filter(isRelevantLog).map(compactLog);
  if (logs.length === 0) return null;
  const expectedTransactionHash = observation.transactionHash;
  const expectedBlockNumber = String(observation.blockNumber);
  const expectedTransactionIndex = String(observation.transactionIndex);
  const blockHashes = new Set(
    logs.map((log) => transactionHash(log.blockHash, "relevant log block hash")),
  );
  if (blockHashes.size !== 1) {
    throw new Error("relevant transaction logs do not share one block hash");
  }
  const expectedBlockHash = [...blockHashes][0];
  if (
    typeof transaction.blockHash === "string" &&
    transactionHash(transaction.blockHash, "Flashblocks transaction block hash") !==
      expectedBlockHash
  ) {
    throw new Error("transaction and relevant logs have different block hashes");
  }
  for (const log of logs) {
    if (log.removed === true) throw new Error("relevant transaction log was removed");
    if (
      transactionHash(log.transactionHash, "relevant log transaction hash") !==
        expectedTransactionHash ||
      quantityKey(log.blockNumber, "relevant log block number") !==
        expectedBlockNumber ||
      quantityKey(log.transactionIndex, "relevant log transaction index") !==
        expectedTransactionIndex
    ) {
      throw new Error("relevant log does not belong to its full transaction");
    }
  }
  return Object.freeze({
    transactionHash: expectedTransactionHash,
    blockNumber: transaction.blockNumber,
    blockHash: expectedBlockHash,
    blockTimestamp: transaction.blockTimestamp ?? logs[0].blockTimestamp ?? null,
    transactionIndex: transaction.transactionIndex,
    logs: Object.freeze(logs),
  });
}

/**
 * A narrow read-only Base Flashblocks source. The callback must only enqueue
 * work; RPC simulation and other slow processing belong outside the socket
 * message handler.
 */
export class FlashblocksWebSocketSource {
  #url;
  #addresses;
  #connectionTimeoutMs;
  #webSocketFactory;
  #now;
  #includeFullTransactions;
  #isRelevantTransactionLog;
  #socket = null;
  #started = false;
  #stopped = false;
  #subscriptions = new Map();
  #sequence = new FlashblockSequenceTracker();

  constructor({
    url,
    addresses,
    connectionTimeoutMs = 10_000,
    webSocketFactory = (endpoint) => new WebSocket(endpoint),
    now = () => performance.now(),
    includeFullTransactions = false,
    isRelevantTransactionLog,
  }) {
    if (typeof url !== "string" || !url.startsWith("wss://")) {
      throw new TypeError("Flashblocks url must be a wss:// endpoint");
    }
    requirePositiveInteger("connectionTimeoutMs", connectionTimeoutMs);
    if (typeof webSocketFactory !== "function") {
      throw new TypeError("webSocketFactory must be a function");
    }
    if (typeof now !== "function") throw new TypeError("now must be a function");
    if (typeof includeFullTransactions !== "boolean") {
      throw new TypeError("includeFullTransactions must be a boolean");
    }
    if (
      includeFullTransactions &&
      isRelevantTransactionLog !== undefined &&
      typeof isRelevantTransactionLog !== "function"
    ) {
      throw new TypeError("isRelevantTransactionLog must be a function");
    }
    this.#url = url;
    this.#addresses = normalizeAddresses(addresses);
    this.#connectionTimeoutMs = connectionTimeoutMs;
    this.#webSocketFactory = webSocketFactory;
    this.#now = now;
    this.#includeFullTransactions = includeFullTransactions;
    const addressSet = new Set(this.#addresses.map((address) => address.toLowerCase()));
    this.#isRelevantTransactionLog =
      isRelevantTransactionLog ??
      ((log) =>
        typeof log?.address === "string" &&
        addressSet.has(log.address.toLowerCase()));
  }

  async start({ onEvent, onDisconnect = () => undefined }) {
    if (this.#started) throw new Error("Flashblocks source already started");
    if (typeof onEvent !== "function") {
      throw new TypeError("onEvent must be a function");
    }
    if (typeof onDisconnect !== "function") {
      throw new TypeError("onDisconnect must be a function");
    }
    this.#started = true;
    this.#stopped = false;
    this.#sequence.reset();
    const socket = this.#webSocketFactory(this.#url);
    this.#socket = socket;

    return new Promise((resolve, reject) => {
      let ready = false;
      let disconnected = false;
      let startupSettled = false;
      const acknowledgements = new Set();
      const timeout = setTimeout(() => {
        failStartup(new Error("Flashblocks subscription timed out"));
      }, this.#connectionTimeoutMs);

      const disconnect = (error) => {
        if (disconnected || this.#stopped) return;
        disconnected = true;
        this.#stopped = true;
        this.#subscriptions.clear();
        onDisconnect(error);
      };
      const failStartup = (error) => {
        if (ready) {
          disconnect(error);
          return;
        }
        if (startupSettled) return;
        startupSettled = true;
        clearTimeout(timeout);
        this.#stopped = true;
        reject(error);
        try {
          socket.close();
        } catch {
          // The startup error remains the useful failure.
        }
      };
      const acknowledge = (id, subscriptionId) => {
        if (typeof subscriptionId !== "string" || subscriptionId.length === 0) {
          failStartup(new Error("Flashblocks returned an invalid subscription id"));
          return;
        }
        const kind =
          id === 1
            ? "flashblock"
            : id === 2
              ? this.#includeFullTransactions
                ? "full-transaction"
                : "relevant-log"
              : null;
        if (!kind) return;
        this.#subscriptions.set(subscriptionId, kind);
        acknowledgements.add(id);
        if (acknowledgements.size === 2 && !ready) {
          ready = true;
          startupSettled = true;
          clearTimeout(timeout);
          resolve(Object.freeze({ subscriptionCount: 2 }));
        }
      };

      socket.addEventListener("open", () => {
        socket.send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_subscribe",
            params: ["newFlashblocks"],
          }),
        );
        socket.send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "eth_subscribe",
            params: this.#includeFullTransactions
              ? ["newFlashblockTransactions", true]
              : ["pendingLogs", { address: this.#addresses }],
          }),
        );
      });
      socket.addEventListener("message", (event) => {
        let message;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          failStartup(new Error("Flashblocks returned invalid JSON"));
          return;
        }
        if (message.id === 1 || message.id === 2) {
          if (message.error) {
            failStartup(
              new Error(
                `Flashblocks subscription failed: ${message.error.message ?? "unknown error"}`,
              ),
            );
            return;
          }
          acknowledge(message.id, message.result);
          return;
        }
        if (message.method !== "eth_subscription") return;
        const kind = this.#subscriptions.get(message.params?.subscription);
        if (!kind) return;
        try {
          const receivedAtMs = this.#now();
          if (kind === "flashblock") {
            const normalized = this.#sequence.accept(message.params.result);
            if (normalized.gap) {
              onEvent(
                Object.freeze({
                  kind: "gap",
                  receivedAtMs,
                  ...normalized.gap,
                }),
              );
            }
            if (!normalized.flashblock) return;
            onEvent(
              Object.freeze({
                kind,
                receivedAtMs,
                payload: message.params.result,
                flashblock: normalized.flashblock,
              }),
            );
            return;
          }
          if (kind === "full-transaction") {
            const observation = compactTransactionObservation(message.params.result);
            const transaction = compactRelevantTransaction(
              message.params.result,
              this.#isRelevantTransactionLog,
              observation,
            );
            if (transaction) {
              onEvent(
                Object.freeze({
                  kind: "relevant-transaction",
                  receivedAtMs,
                  payload: transaction,
                }),
              );
            }
            onEvent(
              Object.freeze({
                kind: "transaction-observed",
                receivedAtMs,
                payload: observation,
              }),
            );
            return;
          }
          onEvent(
            Object.freeze({
              kind,
              receivedAtMs,
              payload: message.params.result,
            }),
          );
        } catch (error) {
          disconnect(error);
          socket.close();
        }
      });
      socket.addEventListener("error", () => {
        const error = new Error("Flashblocks WebSocket failed");
        if (!ready) failStartup(error);
        else {
          disconnect(error);
          socket.close();
        }
      });
      socket.addEventListener("close", () => {
        if (!ready) {
          failStartup(new Error("Flashblocks WebSocket closed before ready"));
        } else {
          disconnect(new Error("Flashblocks WebSocket closed"));
        }
      });
    });
  }

  stop() {
    this.#stopped = true;
    this.#subscriptions.clear();
    const socket = this.#socket;
    this.#socket = null;
    if (socket) socket.close();
  }
}
