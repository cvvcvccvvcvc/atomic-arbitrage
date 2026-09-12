const EMPTY = Symbol("empty");

/** Runs one asynchronous evaluation at a time and retains only the newest
 * pending trigger. Old pending states can never form an execution backlog. */
export class LatestOnlyAsyncRunner {
  #worker;
  #onError;
  #pending = EMPTY;
  #running = false;
  #closed = false;
  #idleWaiters = [];
  #stats = {
    accepted: 0,
    started: 0,
    completed: 0,
    failed: 0,
    replaced: 0,
  };

  constructor({ worker, onError = () => undefined }) {
    if (typeof worker !== "function") {
      throw new TypeError("worker must be a function");
    }
    if (typeof onError !== "function") {
      throw new TypeError("onError must be a function");
    }
    this.#worker = worker;
    this.#onError = onError;
  }

  trigger(value) {
    if (this.#closed) return false;
    this.#stats.accepted += 1;
    if (this.#running) {
      if (this.#pending !== EMPTY) this.#stats.replaced += 1;
      this.#pending = value;
      return true;
    }
    this.#running = true;
    void this.#drain(value);
    return true;
  }

  status() {
    return Object.freeze({
      ...this.#stats,
      running: this.#running,
      pending: this.#pending !== EMPTY,
      closed: this.#closed,
    });
  }

  waitForIdle() {
    if (!this.#running) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  async close({ drainLatest = true } = {}) {
    this.#closed = true;
    if (!drainLatest) this.#pending = EMPTY;
    await this.waitForIdle();
  }

  async #drain(first) {
    let current = first;
    while (current !== EMPTY) {
      this.#stats.started += 1;
      try {
        await this.#worker(current);
        this.#stats.completed += 1;
      } catch (error) {
        this.#stats.failed += 1;
        try {
          await this.#onError(error, current);
        } catch {
          // A telemetry failure must not leave the runner permanently busy.
        }
      }
      current = this.#pending;
      this.#pending = EMPTY;
    }
    this.#running = false;
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}
