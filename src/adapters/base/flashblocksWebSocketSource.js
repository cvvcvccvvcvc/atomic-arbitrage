import { getAddress } from "ethers";

import { FlashblockSequenceTracker } from "../../domain/flashblockSequence.js";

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
  }) {
    if (typeof url !== "string" || !url.startsWith("wss://")) {
      throw new TypeError("Flashblocks url must be a wss:// endpoint");
    }
    requirePositiveInteger("connectionTimeoutMs", connectionTimeoutMs);
    if (typeof webSocketFactory !== "function") {
      throw new TypeError("webSocketFactory must be a function");
    }
    if (typeof now !== "function") throw new TypeError("now must be a function");
    this.#url = url;
    this.#addresses = normalizeAddresses(addresses);
    this.#connectionTimeoutMs = connectionTimeoutMs;
    this.#webSocketFactory = webSocketFactory;
    this.#now = now;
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
        const kind = id === 1 ? "flashblock" : id === 2 ? "relevant-log" : null;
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
            params: ["pendingLogs", { address: this.#addresses }],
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
