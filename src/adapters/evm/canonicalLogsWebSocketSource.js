const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^(?:0x[0-9a-fA-F]+|[0-9]+)$/;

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

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function normalizeFilters(filters) {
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

function compactLog(log) {
  if (!log || typeof log !== "object" || !Array.isArray(log.topics)) {
    throw new Error("logs subscription returned an invalid log");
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

/** Streams canonical heads and narrowly filtered canonical logs over one WSS. */
export class CanonicalLogsWebSocketSource {
  #url;
  #logFilters;
  #connectionTimeoutMs;
  #maximumHeadSilenceMs;
  #webSocketFactory;
  #now;
  #setTimer;
  #clearTimer;
  #socket = null;
  #headSilenceTimer = null;
  #started = false;
  #stopped = false;
  #subscriptions = new Map();

  constructor({
    url,
    logFilters,
    connectionTimeoutMs = 10_000,
    maximumHeadSilenceMs = 15_000,
    webSocketFactory = (endpoint) => new WebSocket(endpoint),
    now = () => performance.now(),
    setTimer = (callback, milliseconds) => setTimeout(callback, milliseconds),
    clearTimer = (timer) => clearTimeout(timer),
  }) {
    if (typeof url !== "string" || !url.startsWith("wss://")) {
      throw new TypeError("canonical stream url must be a wss:// endpoint");
    }
    if (!Number.isInteger(connectionTimeoutMs) || connectionTimeoutMs <= 0) {
      throw new TypeError("connectionTimeoutMs must be a positive integer");
    }
    if (!Number.isInteger(maximumHeadSilenceMs) || maximumHeadSilenceMs <= 0) {
      throw new TypeError("maximumHeadSilenceMs must be a positive integer");
    }
    if (typeof webSocketFactory !== "function") {
      throw new TypeError("webSocketFactory must be a function");
    }
    if (typeof now !== "function") throw new TypeError("now must be a function");
    if (typeof setTimer !== "function") throw new TypeError("setTimer must be a function");
    if (typeof clearTimer !== "function") {
      throw new TypeError("clearTimer must be a function");
    }
    this.#url = url;
    this.#logFilters = normalizeFilters(logFilters);
    this.#connectionTimeoutMs = connectionTimeoutMs;
    this.#maximumHeadSilenceMs = maximumHeadSilenceMs;
    this.#webSocketFactory = webSocketFactory;
    this.#now = now;
    this.#setTimer = setTimer;
    this.#clearTimer = clearTimer;
  }

  start({ onEvent, onDisconnect = () => undefined }) {
    if (this.#started) throw new Error("canonical log source already started");
    if (typeof onEvent !== "function") throw new TypeError("onEvent must be a function");
    if (typeof onDisconnect !== "function") {
      throw new TypeError("onDisconnect must be a function");
    }
    this.#started = true;
    this.#stopped = false;
    const socket = this.#webSocketFactory(this.#url);
    this.#socket = socket;

    return new Promise((resolve, reject) => {
      let ready = false;
      let settled = false;
      let disconnected = false;
      const expected = this.#logFilters.length + 1;
      const acknowledgements = new Set();
      const timeout = setTimeout(
        () => fail(new Error("canonical log subscriptions timed out")),
        this.#connectionTimeoutMs,
      );
      const close = () => {
        try {
          socket.close();
        } catch {
          // Preserve the source error.
        }
      };
      const disconnect = (error) => {
        if (disconnected || this.#stopped) return;
        disconnected = true;
        this.#stopped = true;
        this.#clearHeadSilenceTimer();
        this.#subscriptions.clear();
        onDisconnect(error);
      };
      const fail = (error) => {
        if (ready) {
          disconnect(error);
          close();
          return;
        }
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.#stopped = true;
        reject(error);
        close();
      };

      socket.addEventListener("open", () => {
        socket.send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_subscribe",
            params: ["newHeads"],
          }),
        );
        this.#logFilters.forEach((filter, index) => {
          socket.send(
            JSON.stringify({
              jsonrpc: "2.0",
              id: index + 2,
              method: "eth_subscribe",
              params: ["logs", filter],
            }),
          );
        });
      });
      socket.addEventListener("message", (event) => {
        const raw = String(event.data);
        const wireBytes = Buffer.byteLength(raw);
        let message;
        try {
          message = JSON.parse(raw);
        } catch {
          fail(new Error("canonical log source returned invalid JSON"));
          return;
        }
        if (Number.isInteger(message.id) && message.id >= 1 && message.id <= expected) {
          if (message.error) {
            fail(
              new Error(
                `canonical subscription failed: ${message.error.message ?? "unknown error"}`,
              ),
            );
            return;
          }
          if (typeof message.result !== "string" || message.result.length === 0) {
            fail(new Error("canonical source returned an invalid subscription id"));
            return;
          }
          this.#subscriptions.set(
            message.result,
            message.id === 1 ? "canonical-head" : "canonical-log",
          );
          acknowledgements.add(message.id);
          if (!ready && acknowledgements.size === expected) {
            ready = true;
            settled = true;
            clearTimeout(timeout);
            this.#armHeadSilenceTimer(() =>
              fail(new Error("canonical head stream became idle")),
            );
            resolve(Object.freeze({ subscriptionCount: expected }));
          }
          return;
        }
        if (message.method !== "eth_subscription") return;
        const kind = this.#subscriptions.get(message.params?.subscription);
        if (!kind) return;
        try {
          const normalized = Object.freeze({
            kind,
            receivedAtMs: this.#now(),
            wireBytes,
            stream: kind,
            ...(kind === "canonical-head"
              ? { head: compactHead(message.params.result) }
              : { payload: compactLog(message.params.result) }),
          });
          if (kind === "canonical-head") {
            this.#armHeadSilenceTimer(() =>
              fail(new Error("canonical head stream became idle")),
            );
          }
          onEvent(normalized);
        } catch (error) {
          disconnect(error);
          close();
        }
      });
      socket.addEventListener("error", () => {
        fail(new Error("canonical log WebSocket failed"));
      });
      socket.addEventListener("close", () => {
        if (this.#stopped) return;
        if (!ready) fail(new Error("canonical log WebSocket closed before ready"));
        else disconnect(new Error("canonical log WebSocket closed"));
      });
    });
  }

  stop() {
    this.#stopped = true;
    this.#clearHeadSilenceTimer();
    this.#subscriptions.clear();
    this.#socket?.close();
    this.#socket = null;
  }

  #clearHeadSilenceTimer() {
    if (this.#headSilenceTimer === null) return;
    this.#clearTimer(this.#headSilenceTimer);
    this.#headSilenceTimer = null;
  }

  #armHeadSilenceTimer(onTimeout) {
    this.#clearHeadSilenceTimer();
    this.#headSilenceTimer = this.#setTimer(() => {
      this.#headSilenceTimer = null;
      onTimeout();
    }, this.#maximumHeadSilenceMs);
  }
}
