const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^(?:0x[0-9a-fA-F]+|[0-9]+)$/;

function positiveInteger(name, value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
}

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

function normalizeFilters(filters) {
  if (!Array.isArray(filters) || filters.length === 0) {
    throw new TypeError("pendingLogFilters must be a non-empty array");
  }
  return Object.freeze(
    filters.map((filter) => {
      if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
        throw new TypeError("every pending log filter must be an object");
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

function compactLog(log) {
  if (!log || typeof log !== "object" || !Array.isArray(log.topics)) {
    throw new Error("pendingLogs returned an invalid log");
  }
  hash(log.transactionHash, "pending log transaction hash");
  hash(log.blockHash, "pending log block hash");
  quantity(log.blockNumber, "pending log block number");
  quantity(log.transactionIndex, "pending log transaction index");
  quantity(log.logIndex ?? log.index, "pending log index");
  return Object.freeze({ ...log, topics: Object.freeze([...log.topics]) });
}

function compactHead(head) {
  if (!head || typeof head !== "object") {
    throw new Error("newHeads returned an invalid block header");
  }
  return Object.freeze({
    number: quantity(head.number, "canonical head number"),
    hash: hash(head.hash, "canonical head hash"),
    parentHash: hash(head.parentHash, "canonical head parent hash"),
    timestamp: quantity(head.timestamp, "canonical head timestamp"),
  });
}

/**
 * Streams only canonical heads and address/topic-filtered preconfirmed logs.
 * Slow receipt loading and market work must remain outside the socket callback.
 */
export class RelevantPendingLogsWebSocketSource {
  #url;
  #headsUrl;
  #pendingLogFilters;
  #connectionTimeoutMs;
  #webSocketFactory;
  #now;
  #sockets = new Set();
  #started = false;
  #stopped = false;
  #subscriptions = new Map();

  constructor({
    url,
    headsUrl = url,
    pendingLogFilters,
    connectionTimeoutMs = 10_000,
    webSocketFactory = (endpoint) => new WebSocket(endpoint),
    now = () => performance.now(),
  }) {
    if (typeof url !== "string" || !url.startsWith("wss://")) {
      throw new TypeError("pending log url must be a wss:// endpoint");
    }
    if (typeof headsUrl !== "string" || !headsUrl.startsWith("wss://")) {
      throw new TypeError("canonical heads url must be a wss:// endpoint");
    }
    positiveInteger("connectionTimeoutMs", connectionTimeoutMs);
    if (typeof webSocketFactory !== "function") {
      throw new TypeError("webSocketFactory must be a function");
    }
    if (typeof now !== "function") throw new TypeError("now must be a function");
    this.#url = url;
    this.#headsUrl = headsUrl;
    this.#pendingLogFilters = normalizeFilters(pendingLogFilters);
    this.#connectionTimeoutMs = connectionTimeoutMs;
    this.#webSocketFactory = webSocketFactory;
    this.#now = now;
  }

  start({ onEvent, onDisconnect = () => undefined }) {
    if (this.#started) throw new Error("pending log source already started");
    if (typeof onEvent !== "function") throw new TypeError("onEvent must be a function");
    if (typeof onDisconnect !== "function") {
      throw new TypeError("onDisconnect must be a function");
    }
    this.#started = true;
    this.#stopped = false;
    const logsSocket = this.#webSocketFactory(this.#url);
    const headsSocket =
      this.#headsUrl === this.#url
        ? logsSocket
        : this.#webSocketFactory(this.#headsUrl);
    this.#sockets = new Set([logsSocket, headsSocket]);
    this.#subscriptions = new Map(
      [...this.#sockets].map((socket) => [socket, new Map()]),
    );

    return new Promise((resolve, reject) => {
      let ready = false;
      let disconnected = false;
      let startupSettled = false;
      const expectedAcknowledgements = this.#pendingLogFilters.length + 1;
      const acknowledgements = new Set();
      const timeout = setTimeout(() => {
        failStartup(new Error("pending log subscriptions timed out"));
      }, this.#connectionTimeoutMs);

      const closeSockets = () => {
        for (const socket of this.#sockets) {
          try {
            socket.close();
          } catch {
            // Preserve the source error.
          }
        }
      };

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
        closeSockets();
      };
      const acknowledge = (socket, id, subscriptionId) => {
        if (typeof subscriptionId !== "string" || subscriptionId.length === 0) {
          failStartup(new Error("pending log source returned an invalid subscription id"));
          return;
        }
        const kind = id === 1 ? "canonical-head" : "relevant-log";
        this.#subscriptions.get(socket)?.set(subscriptionId, kind);
        acknowledgements.add(id);
        if (acknowledgements.size === expectedAcknowledgements && !ready) {
          ready = true;
          startupSettled = true;
          clearTimeout(timeout);
          resolve(Object.freeze({ subscriptionCount: expectedAcknowledgements }));
        }
      };

      const configureSocket = (socket, { heads, logs }) => {
        socket.addEventListener("open", () => {
          if (heads) {
            socket.send(
              JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "eth_subscribe",
                params: ["newHeads"],
              }),
            );
          }
          if (logs) {
            this.#pendingLogFilters.forEach((filter, index) => {
              socket.send(
                JSON.stringify({
                  jsonrpc: "2.0",
                  id: index + 2,
                  method: "eth_subscribe",
                  params: ["pendingLogs", filter],
                }),
              );
            });
          }
        });
        socket.addEventListener("message", (event) => {
          const rawMessage = String(event.data);
          const wireBytes = Buffer.byteLength(rawMessage);
          let message;
          try {
            message = JSON.parse(rawMessage);
          } catch {
            failStartup(new Error("pending log source returned invalid JSON"));
            return;
          }
          if (
            Number.isInteger(message.id) &&
            message.id >= 1 &&
            message.id <= expectedAcknowledgements
          ) {
            if (message.error) {
              failStartup(
                new Error(
                  `pending log subscription failed: ${message.error.message ?? "unknown error"}`,
                ),
              );
              return;
            }
            acknowledge(socket, message.id, message.result);
            return;
          }
          if (message.method !== "eth_subscription") return;
          const kind = this.#subscriptions
            .get(socket)
            ?.get(message.params?.subscription);
          if (!kind) return;
          try {
            const receivedAtMs = this.#now();
            if (kind === "canonical-head") {
              onEvent(
                Object.freeze({
                  kind,
                  receivedAtMs,
                  wireBytes,
                  stream: "canonical-head",
                  head: compactHead(message.params.result),
                }),
              );
            } else {
              onEvent(
                Object.freeze({
                  kind,
                  receivedAtMs,
                  wireBytes,
                  stream: "pending-log",
                  payload: compactLog(message.params.result),
                }),
              );
            }
          } catch (error) {
            disconnect(error);
            closeSockets();
          }
        });
        socket.addEventListener("error", () => {
          if (this.#stopped) return;
          const error = new Error("pending log WebSocket failed");
          if (!ready) failStartup(error);
          else {
            disconnect(error);
            closeSockets();
          }
        });
        socket.addEventListener("close", () => {
          if (this.#stopped) return;
          if (!ready) {
            failStartup(new Error("pending log WebSocket closed before ready"));
          } else {
            disconnect(new Error("pending log WebSocket closed"));
            closeSockets();
          }
        });
      };
      configureSocket(headsSocket, {
        heads: true,
        logs: headsSocket === logsSocket,
      });
      if (logsSocket !== headsSocket) {
        configureSocket(logsSocket, { heads: false, logs: true });
      }
    });
  }

  stop() {
    this.#stopped = true;
    this.#subscriptions.clear();
    for (const socket of this.#sockets) socket.close();
    this.#sockets.clear();
  }
}
