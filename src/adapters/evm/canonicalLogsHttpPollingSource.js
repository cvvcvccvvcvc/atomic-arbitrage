import {
  compactCanonicalHead,
  compactCanonicalLog,
  normalizeCanonicalLogFilters,
} from "./canonicalRpcEvents.js";

function positiveInteger(name, value) {
  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError(`${name} must be a positive integer`);
  }
}

/** Polls complete canonical blocks when a chain has no usable log/head WSS. */
export class CanonicalLogsHttpPollingSource {
  #provider;
  #logFilters;
  #pollIntervalMs;
  #maximumCatchUpBlocks;
  #now;
  #setTimer;
  #clearTimer;
  #timer = null;
  #lastHead = null;
  #started = false;
  #stopped = false;
  #disconnected = false;
  #onEvent = null;
  #onDisconnect = null;

  constructor({
    provider,
    logFilters,
    pollIntervalMs = 1_000,
    maximumCatchUpBlocks = 32,
    now = () => performance.now(),
    setTimer = (callback, milliseconds) => setTimeout(callback, milliseconds),
    clearTimer = (timer) => clearTimeout(timer),
  }) {
    if (
      !provider ||
      typeof provider.getBlock !== "function" ||
      typeof provider.getLogs !== "function"
    ) {
      throw new TypeError("provider must implement getBlock and getLogs");
    }
    positiveInteger("pollIntervalMs", pollIntervalMs);
    positiveInteger("maximumCatchUpBlocks", maximumCatchUpBlocks);
    if (typeof now !== "function") throw new TypeError("now must be a function");
    if (typeof setTimer !== "function") {
      throw new TypeError("setTimer must be a function");
    }
    if (typeof clearTimer !== "function") {
      throw new TypeError("clearTimer must be a function");
    }
    this.#provider = provider;
    this.#logFilters = normalizeCanonicalLogFilters(logFilters);
    this.#pollIntervalMs = pollIntervalMs;
    this.#maximumCatchUpBlocks = maximumCatchUpBlocks;
    this.#now = now;
    this.#setTimer = setTimer;
    this.#clearTimer = clearTimer;
  }

  async start({ onEvent, onDisconnect = () => undefined }) {
    if (this.#started) throw new Error("canonical HTTP source already started");
    if (typeof onEvent !== "function") throw new TypeError("onEvent must be a function");
    if (typeof onDisconnect !== "function") {
      throw new TypeError("onDisconnect must be a function");
    }
    this.#started = true;
    this.#stopped = false;
    this.#onEvent = onEvent;
    this.#onDisconnect = onDisconnect;
    this.#lastHead = compactCanonicalHead(await this.#provider.getBlock("latest"));
    this.#schedule();
    return Object.freeze({
      pollIntervalMs: this.#pollIntervalMs,
      filterCount: this.#logFilters.length,
    });
  }

  stop() {
    this.#stopped = true;
    if (this.#timer !== null) this.#clearTimer(this.#timer);
    this.#timer = null;
  }

  #schedule() {
    if (this.#stopped) return;
    this.#timer = this.#setTimer(async () => {
      this.#timer = null;
      await this.#poll();
    }, this.#pollIntervalMs);
  }

  async #poll() {
    try {
      const latest = compactCanonicalHead(await this.#provider.getBlock("latest"));
      if (latest.number < this.#lastHead.number) {
        throw new Error("canonical HTTP head moved backwards");
      }
      if (latest.number === this.#lastHead.number) {
        if (latest.hash !== this.#lastHead.hash) {
          throw new Error("canonical HTTP head changed at the same height");
        }
        this.#schedule();
        return;
      }
      const count = latest.number - this.#lastHead.number;
      if (count > this.#maximumCatchUpBlocks) {
        throw new Error(
          `canonical HTTP source requires ${count} catch-up blocks, above the ${this.#maximumCatchUpBlocks} block limit`,
        );
      }
      let previous = this.#lastHead;
      for (let number = previous.number + 1; number <= latest.number; number += 1) {
        const block =
          number === latest.number
            ? latest
            : compactCanonicalHead(await this.#provider.getBlock(number));
        if (block.parentHash !== previous.hash) {
          throw new Error(`canonical HTTP parent hash changed at block ${number}`);
        }
        const logGroups = await Promise.all(
          this.#logFilters.map((filter) =>
            this.#provider.getLogs({
              ...filter,
              fromBlock: number,
              toBlock: number,
            }),
          ),
        );
        const receivedAtMs = this.#now();
        const uniqueLogs = new Map();
        for (const rawLog of logGroups.flat()) {
          const log = compactCanonicalLog(rawLog);
          if (
            log.blockNumber !== block.number ||
            log.blockHash !== block.hash ||
            log.removed === true
          ) {
            throw new Error(`canonical HTTP log does not belong to block ${number}`);
          }
          uniqueLogs.set(
            `${log.transactionHash}:${log.logIndex}`,
            log,
          );
        }
        for (const log of uniqueLogs.values()) {
          this.#onEvent(
            Object.freeze({
              kind: "canonical-log",
              receivedAtMs,
              stream: "canonical-log",
              payload: log,
            }),
          );
        }
        this.#onEvent(
          Object.freeze({
            kind: "canonical-head",
            receivedAtMs,
            stream: "canonical-head",
            head: block,
          }),
        );
        previous = block;
      }
      this.#lastHead = previous;
      this.#schedule();
    } catch (error) {
      this.#disconnect(error);
    }
  }

  #disconnect(error) {
    if (this.#stopped || this.#disconnected) return;
    this.#disconnected = true;
    this.stop();
    this.#onDisconnect(error);
  }
}
