import { LatestOnlyAsyncRunner } from "./latestOnlyAsyncRunner.js";

function requireMethod(value, method, label) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
  return value;
}

/**
 * Keeps canonical synchronization off the socket callback and publishes only
 * the latest complete pending market view to the shadow evaluator.
 */
export class PendingIchiShadowCoordinator {
  #projection;
  #canonicalMarket;
  #onView;
  #onError;
  #canonicalRunner;
  #evaluationRunner;
  #lastMarker = null;
  #latestReceivedAtMs = null;

  constructor({ projection, canonicalMarket, onView, onError = () => undefined }) {
    this.#projection = requireMethod(projection, "acceptEvent", "projection");
    requireMethod(projection, "refresh", "projection");
    requireMethod(projection, "status", "projection");
    requireMethod(projection, "readView", "projection");
    this.#canonicalMarket = requireMethod(
      canonicalMarket,
      "syncTo",
      "canonicalMarket",
    );
    if (typeof onView !== "function") throw new TypeError("onView must be a function");
    if (typeof onError !== "function") {
      throw new TypeError("onError must be a function");
    }
    this.#onView = onView;
    this.#onError = onError;
    this.#evaluationRunner = new LatestOnlyAsyncRunner({
      worker: (candidate) => this.#onView(candidate),
      onError: (error, candidate) =>
        this.#onError(error, { phase: "evaluation", candidate }),
    });
    this.#canonicalRunner = new LatestOnlyAsyncRunner({
      worker: async (target) => {
        await this.#canonicalMarket.syncTo({
          number: target.number,
          hash: target.hash,
        });
        this.#projection.refresh();
        this.#scheduleView(this.#latestReceivedAtMs ?? target.receivedAtMs);
      },
      onError: (error, target) =>
        this.#onError(error, { phase: "canonical-sync", target }),
    });
  }

  acceptEvent(event) {
    this.#latestReceivedAtMs = event.receivedAtMs ?? this.#latestReceivedAtMs;
    const status = this.#projection.acceptEvent(event);
    if (
      event.kind === "flashblock" &&
      event.flashblock?.requiresCanonicalParentSync === true
    ) {
      const identity = event.flashblock.identity;
      this.#canonicalRunner.trigger({
        number: Number(identity.number) - 1,
        hash: identity.parentHash,
        receivedAtMs: event.receivedAtMs,
      });
    }
    this.#scheduleView(event.receivedAtMs ?? this.#latestReceivedAtMs);
    return status;
  }

  status() {
    return Object.freeze({
      projection: this.#projection.status(),
      canonicalRunner: this.#canonicalRunner.status(),
      evaluationRunner: this.#evaluationRunner.status(),
      lastMarker: this.#lastMarker,
    });
  }

  async close() {
    await this.#canonicalRunner.close();
    await this.#evaluationRunner.close();
  }

  #scheduleView(receivedAtMs) {
    const status = this.#projection.status();
    if (!status.ready) return false;
    const marker = `${status.blockNumber}:${status.marketRevision}`;
    if (marker === this.#lastMarker) return false;
    this.#lastMarker = marker;
    return this.#evaluationRunner.trigger(
      Object.freeze({
        kind: "local-pending-view",
        receivedAtMs,
        projectionStatus: status,
        marketView: this.#projection.readView(),
      }),
    );
  }
}
