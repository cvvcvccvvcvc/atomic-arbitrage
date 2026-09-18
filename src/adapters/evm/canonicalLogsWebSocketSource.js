import {
  compactCanonicalHead,
  compactCanonicalLog,
  normalizeCanonicalLogFilters,
} from "./canonicalRpcEvents.js";

/** Streams canonical heads and narrowly filtered canonical logs over one WSS. */
export class CanonicalLogsWebSocketSource {
  #url;
  #logFilters;
  #connectionTimeoutMs;
  #maximumHeadSilenceMs;
  #headEmissionDelayMs;
  #webSocketFactory;
  #now;
  #setTimer;
  #clearTimer;
  #socket = null;
  #headSilenceTimer = null;
  #pendingHeadTimers = new Map();
  #started = false;
  #stopped = false;
  #subscriptions = new Map();

  constructor({
    url,
    logFilters,
    connectionTimeoutMs = 10_000,
    maximumHeadSilenceMs = 15_000,
    headEmissionDelayMs = 0,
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
    if (!Number.isInteger(headEmissionDelayMs) || headEmissionDelayMs < 0) {
      throw new TypeError("headEmissionDelayMs must be a non-negative integer");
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
    this.#logFilters = normalizeCanonicalLogFilters(logFilters);
    this.#connectionTimeoutMs = connectionTimeoutMs;
    this.#maximumHeadSilenceMs = maximumHeadSilenceMs;
    this.#headEmissionDelayMs = headEmissionDelayMs;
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
        this.#clearPendingHeadTimers();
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
        this.#clearPendingHeadTimers();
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
          const receivedAtMs = this.#now();
          const head =
            kind === "canonical-head"
              ? compactCanonicalHead(message.params.result)
              : null;
          const payload =
            kind === "canonical-log"
              ? compactCanonicalLog(message.params.result)
              : null;
          let lateAfterChildHeadMs = null;
          if (payload !== null) {
            for (const pending of this.#pendingHeadTimers.values()) {
              if (pending.number === payload.blockNumber + 1) {
                lateAfterChildHeadMs = Math.max(
                  0,
                  receivedAtMs - pending.receivedAtMs,
                );
                break;
              }
            }
          }
          const normalized = Object.freeze({
            kind,
            receivedAtMs,
            wireBytes,
            stream: kind,
            ...(kind === "canonical-head"
              ? { head }
              : {
                  payload,
                  ...(lateAfterChildHeadMs === null
                    ? {}
                    : { lateAfterChildHeadMs }),
                }),
          });
          if (kind === "canonical-head") {
            this.#armHeadSilenceTimer(() =>
              fail(new Error("canonical head stream became idle")),
            );
          }
          if (kind === "canonical-head" && this.#headEmissionDelayMs > 0) {
            let timer = null;
            timer = this.#setTimer(() => {
              if (timer !== null) this.#pendingHeadTimers.delete(timer);
              if (this.#stopped) return;
              try {
                onEvent(normalized);
              } catch (error) {
                disconnect(error);
                close();
              }
            }, this.#headEmissionDelayMs);
            this.#pendingHeadTimers.set(timer, {
              number: head.number,
              receivedAtMs,
            });
          } else {
            onEvent(normalized);
          }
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
    this.#clearPendingHeadTimers();
    this.#subscriptions.clear();
    this.#socket?.close();
    this.#socket = null;
  }

  #clearHeadSilenceTimer() {
    if (this.#headSilenceTimer === null) return;
    this.#clearTimer(this.#headSilenceTimer);
    this.#headSilenceTimer = null;
  }

  #clearPendingHeadTimers() {
    for (const timer of this.#pendingHeadTimers.keys()) this.#clearTimer(timer);
    this.#pendingHeadTimers.clear();
  }

  #armHeadSilenceTimer(onTimeout) {
    this.#clearHeadSilenceTimer();
    this.#headSilenceTimer = this.#setTimer(() => {
      this.#headSilenceTimer = null;
      onTimeout();
    }, this.#maximumHeadSilenceMs);
  }
}
