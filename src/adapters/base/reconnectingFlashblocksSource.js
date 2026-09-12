import { FlashblocksWebSocketSource } from "./flashblocksWebSocketSource.js";

function positiveInteger(name, value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
}

function noop() {}

/**
 * Reconnects the read-only source after transport failures. Every interruption
 * emits one gap before any event from the next connection epoch.
 */
export class ReconnectingFlashblocksSource {
  #sourceFactory;
  #maximumReconnectAttempts;
  #initialReconnectDelayMs;
  #maximumReconnectDelayMs;
  #wait;
  #now;
  #started = false;
  #stopped = false;
  #active = null;
  #epoch = 0;
  #reconnectTask = null;
  #callbacks = null;

  constructor({
    url,
    addresses,
    connectionTimeoutMs,
    webSocketFactory,
    includeFullTransactions,
    isRelevantTransactionLog,
    maximumReconnectAttempts = 8,
    initialReconnectDelayMs = 250,
    maximumReconnectDelayMs = 10_000,
    sourceFactory,
    wait = (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
    now = () => performance.now(),
  }) {
    positiveInteger("maximumReconnectAttempts", maximumReconnectAttempts);
    positiveInteger("initialReconnectDelayMs", initialReconnectDelayMs);
    positiveInteger("maximumReconnectDelayMs", maximumReconnectDelayMs);
    if (maximumReconnectDelayMs < initialReconnectDelayMs) {
      throw new TypeError(
        "maximumReconnectDelayMs must be at least initialReconnectDelayMs",
      );
    }
    if (typeof wait !== "function") throw new TypeError("wait must be a function");
    if (typeof now !== "function") throw new TypeError("now must be a function");
    if (sourceFactory !== undefined && typeof sourceFactory !== "function") {
      throw new TypeError("sourceFactory must be a function");
    }
    this.#sourceFactory =
      sourceFactory ??
      (() =>
        new FlashblocksWebSocketSource({
          url,
          addresses,
          ...(connectionTimeoutMs === undefined ? {} : { connectionTimeoutMs }),
          ...(webSocketFactory === undefined ? {} : { webSocketFactory }),
          ...(includeFullTransactions === undefined
            ? {}
            : { includeFullTransactions }),
          ...(isRelevantTransactionLog === undefined
            ? {}
            : { isRelevantTransactionLog }),
          now,
        }));
    this.#maximumReconnectAttempts = maximumReconnectAttempts;
    this.#initialReconnectDelayMs = initialReconnectDelayMs;
    this.#maximumReconnectDelayMs = maximumReconnectDelayMs;
    this.#wait = wait;
    this.#now = now;
  }

  async start({ onEvent, onDisconnect = noop, onConnection = noop }) {
    if (this.#started) throw new Error("reconnecting Flashblocks source already started");
    if (typeof onEvent !== "function") throw new TypeError("onEvent must be a function");
    if (typeof onDisconnect !== "function") {
      throw new TypeError("onDisconnect must be a function");
    }
    if (typeof onConnection !== "function") {
      throw new TypeError("onConnection must be a function");
    }
    this.#started = true;
    this.#stopped = false;
    this.#callbacks = { onEvent, onDisconnect, onConnection };
    return this.#connectWithRetries(false);
  }

  stop() {
    this.#stopped = true;
    const active = this.#active;
    this.#active = null;
    if (active) active.source.stop();
  }

  async #connectWithRetries(reconnecting) {
    let failures = 0;
    let lastError;
    while (!this.#stopped) {
      const source = this.#sourceFactory();
      const connection = {
        source,
        epoch: this.#epoch + 1,
        ready: false,
        earlyDisconnect: null,
        fatalError: null,
      };
      this.#active = connection;
      try {
        const ready = await source.start({
          onEvent: (event) => this.#forwardEvent(connection, event),
          onDisconnect: (error) => this.#handleDisconnect(connection, error),
        });
        if (connection.earlyDisconnect) throw connection.earlyDisconnect;
        if (this.#stopped) {
          source.stop();
          return null;
        }
        connection.ready = true;
        this.#epoch = connection.epoch;
        this.#callbacks.onConnection(
          Object.freeze({
            epoch: connection.epoch,
            reconnecting,
            failedAttempts: failures,
          }),
        );
        return Object.freeze({ ...ready, connectionEpoch: connection.epoch });
      } catch (error) {
        if (this.#active === connection) this.#active = null;
        source.stop();
        if (this.#stopped) return null;
        lastError = error;
        failures += 1;
        if (failures > this.#maximumReconnectAttempts) break;
        const delay = Math.min(
          this.#maximumReconnectDelayMs,
          this.#initialReconnectDelayMs * 2 ** (failures - 1),
        );
        await this.#wait(delay);
      }
    }
    throw new Error(
      `Flashblocks reconnect limit reached after ${this.#maximumReconnectAttempts} retries: ${lastError?.message ?? "unknown error"}`,
      { cause: lastError },
    );
  }

  #forwardEvent(connection, event) {
    if (this.#stopped || this.#active !== connection) return;
    try {
      this.#callbacks.onEvent(
        Object.freeze({ ...event, connectionEpoch: connection.epoch }),
      );
    } catch (error) {
      connection.fatalError = error;
      throw error;
    }
  }

  #handleDisconnect(connection, error) {
    if (this.#stopped || this.#active !== connection) return;
    if (!connection.ready) {
      connection.earlyDisconnect = error;
      return;
    }
    this.#active = null;
    if (connection.fatalError) {
      this.#stopped = true;
      this.#callbacks.onDisconnect(connection.fatalError);
      return;
    }
    try {
      this.#callbacks.onEvent(
        Object.freeze({
          kind: "gap",
          receivedAtMs: this.#now(),
          connectionEpoch: connection.epoch,
          reason: `Flashblocks connection lost: ${error?.message ?? "unknown error"}`,
          previousIdentity: null,
          nextIdentity: null,
        }),
      );
    } catch (failure) {
      this.#stopped = true;
      this.#callbacks.onDisconnect(failure);
      return;
    }
    this.#reconnectTask = this.#connectWithRetries(true)
      .catch((failure) => {
        if (!this.#stopped) this.#callbacks.onDisconnect(failure);
      })
      .finally(() => {
        this.#reconnectTask = null;
      });
  }
}
