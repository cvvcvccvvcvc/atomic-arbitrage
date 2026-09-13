import { LatestOnlyAsyncRunner } from "./latestOnlyAsyncRunner.js";

function requireMethod(value, method, label) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
  return value;
}

function sameHash(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function transactionHash(event) {
  const value = event?.payload?.transactionHash;
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("pending log has no transaction hash");
  }
  return value.toLowerCase();
}

function signalKey(event) {
  const blockHash = event?.payload?.blockHash;
  if (typeof blockHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(blockHash)) {
    throw new Error("pending log has no block hash");
  }
  return `${blockHash.toLowerCase()}:${transactionHash(event)}`;
}

function isTransactionPrefix(prefix, transactions) {
  return (
    prefix.length <= transactions.length &&
    prefix.every((hash, index) => sameHash(hash, transactions[index]))
  );
}

function latencyDistribution(values) {
  if (values.length === 0) return Object.freeze({ count: 0 });
  const ordered = [...values].sort((left, right) => left - right);
  const percentile = (fraction) =>
    ordered[Math.floor((ordered.length - 1) * fraction)];
  return Object.freeze({
    count: ordered.length,
    minMs: ordered[0],
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: ordered.at(-1),
  });
}

/**
 * Builds a relevant-only pending market from complete receipts. This preserves
 * transaction atomicity without consuming the global Base transaction stream.
 */
export class PendingReceiptIchiShadowCoordinator {
  #canonicalMarket;
  #readContext;
  #readCanonicalHead;
  #readCanonicalLogs;
  #onView;
  #onError;
  #queue = Promise.resolve();
  #evaluationRunner;
  #connectionEpoch = null;
  #skipThroughBlockNumber;
  #awaitingReconnectHead = false;
  #block = null;
  #transactions = new Map();
  #scheduled = new Set();
  #completedSignals = new Set();
  #reason = "waiting for the first complete pending block";
  #marketRevision = 0;
  #hydratedTransactionCount = 0;
  #staleHydrationCount = 0;
  #lastStaleHydrationReason = null;
  #duplicateSignalCount = 0;
  #staleSignalCount = 0;
  #hydrationLatencies = [];
  #canonicalSyncLatencies = [];
  #requiresCanonicalSync = true;
  #requiresCanonicalReload = false;
  #canonicalCommitCount = 0;
  #canonicalSyncCount = 0;
  #canonicalReloadCount = 0;
  #canonicalFallbackSyncCount = 0;
  #canonicalEarlyCommitCount = 0;
  #canonicalReconciliationCount = 0;
  #evaluationGeneration = 0;
  #canonicalAuditBlocks;
  #headsSinceCanonicalAudit = 0;
  #maximumConcurrentHydrations;
  #activeHydrations = 0;
  #waitingHydrations = [];
  #hydrationControllers = new Set();
  #accepting = true;
  #closing = false;

  constructor({
    canonicalMarket,
    readContext,
    readCanonicalHead,
    readCanonicalLogs,
    canonicalAuditBlocks = 30,
    maximumConcurrentHydrations = 2,
    onView,
    onError = () => undefined,
  }) {
    this.#canonicalMarket = requireMethod(
      canonicalMarket,
      "syncTo",
      "canonicalMarket",
    );
    requireMethod(canonicalMarket, "bootstrap", "canonicalMarket");
    requireMethod(canonicalMarket, "status", "canonicalMarket");
    requireMethod(canonicalMarket, "projectBlock", "canonicalMarket");
    requireMethod(canonicalMarket, "commitBlock", "canonicalMarket");
    if (typeof readContext !== "function") {
      throw new TypeError("readContext must be a function");
    }
    if (readCanonicalHead !== undefined && typeof readCanonicalHead !== "function") {
      throw new TypeError("readCanonicalHead must be a function");
    }
    if (readCanonicalLogs !== undefined && typeof readCanonicalLogs !== "function") {
      throw new TypeError("readCanonicalLogs must be a function");
    }
    if (!Number.isInteger(canonicalAuditBlocks) || canonicalAuditBlocks < 0) {
      throw new TypeError("canonicalAuditBlocks must be a non-negative integer");
    }
    if (
      !Number.isInteger(maximumConcurrentHydrations) ||
      maximumConcurrentHydrations < 1
    ) {
      throw new TypeError("maximumConcurrentHydrations must be a positive integer");
    }
    if (typeof onView !== "function") throw new TypeError("onView must be a function");
    if (typeof onError !== "function") throw new TypeError("onError must be a function");
    const canonicalStatus = canonicalMarket.status();
    if (!canonicalStatus.ready || !Number.isInteger(canonicalStatus.blockNumber)) {
      throw new Error("canonicalMarket must be bootstrapped before receipt projection");
    }
    this.#skipThroughBlockNumber = canonicalStatus.blockNumber + 1;
    this.#readContext = readContext;
    this.#readCanonicalHead = readCanonicalHead ?? null;
    this.#readCanonicalLogs =
      readCanonicalLogs ??
      (async () => {
        throw new Error("readCanonicalLogs is required for canonical reconciliation");
      });
    this.#canonicalAuditBlocks = canonicalAuditBlocks;
    this.#maximumConcurrentHydrations = maximumConcurrentHydrations;
    this.#onView = onView;
    this.#onError = onError;
    this.#evaluationRunner = new LatestOnlyAsyncRunner({
      worker: (candidate) =>
        candidate.generation === this.#evaluationGeneration
          ? this.#onView(candidate.view)
          : undefined,
      onError: (error, candidate) => {
        this.#evaluationGeneration += 1;
        this.#requiresCanonicalSync = true;
        this.#requiresCanonicalReload = true;
        this.#reset("local evaluation failed; canonical reload required");
        return this.#onError(error, {
          phase: "evaluation",
          candidate: candidate.view,
        });
      },
    });
  }

  acceptEvent(event) {
    if (!event || typeof event !== "object" || typeof event.kind !== "string") {
      throw new TypeError("pending receipt event must have a kind");
    }
    if (!this.#accepting) return this.status();
    if (event.kind === "gap") {
      this.#connectionEpoch = event.connectionEpoch ?? this.#connectionEpoch;
      this.#awaitingReconnectHead = true;
      this.#requiresCanonicalSync = true;
      this.#reset("waiting for a canonical head after stream gap");
      return this.status();
    }
    if (event.kind === "canonical-head") {
      this.#enqueue(() => this.#acceptCanonicalHead(event));
      return this.status();
    }
    if (event.kind !== "relevant-log") {
      throw new Error(`unsupported pending receipt event ${event.kind}`);
    }
    const key = signalKey(event);
    if (this.#scheduled.has(key) || this.#completedSignals.has(key)) {
      this.#duplicateSignalCount += 1;
      return this.status();
    }
    this.#scheduled.add(key);
    const epoch = event.connectionEpoch ?? this.#connectionEpoch;
    const contextPromise = this.#scheduleHydration(event.payload).then(
      (context) => ({ context }),
      (error) => ({ error }),
    );
    this.#enqueue(async () => {
      try {
        const result = await contextPromise;
        if (this.#closing || result.context?.cancelled === true) return;
        if (result.error) throw result.error;
        await this.#acceptRelevantLog(event, epoch, result.context);
        this.#completedSignals.add(key);
        if (this.#completedSignals.size > 4_096) {
          this.#completedSignals.delete(this.#completedSignals.values().next().value);
        }
      } finally {
        this.#scheduled.delete(key);
      }
    });
    return this.status();
  }

  status() {
    return Object.freeze({
      ready: this.#block !== null && this.#reason === null,
      reason: this.#reason,
      coverage: "filtered-receipts",
      connectionEpoch: this.#connectionEpoch,
      blockNumber: this.#block?.number ?? null,
      blockHash: this.#block?.hash ?? null,
      parentHash: this.#block?.parentHash ?? null,
      timestamp: this.#block?.timestamp ?? null,
      transactionCount: this.#block?.transactionCount ?? null,
      lastTransaction: this.#block?.transactionHashes?.at(-1) ?? null,
      marketRevision: this.#marketRevision,
      relevantTransactionCount: this.#transactions.size,
      relevantLogCount: [...this.#transactions.values()].reduce(
        (total, transaction) => total + transaction.logs.length,
        0,
      ),
      hydratedTransactionCount: this.#hydratedTransactionCount,
      staleHydrationCount: this.#staleHydrationCount,
      lastStaleHydrationReason: this.#lastStaleHydrationReason,
      duplicateSignalCount: this.#duplicateSignalCount,
      staleSignalCount: this.#staleSignalCount,
      hydrationLatency: latencyDistribution(this.#hydrationLatencies),
      canonicalSyncLatency: latencyDistribution(this.#canonicalSyncLatencies),
      canonicalCommitCount: this.#canonicalCommitCount,
      canonicalSyncCount: this.#canonicalSyncCount,
      canonicalReloadCount: this.#canonicalReloadCount,
      canonicalFallbackSyncCount: this.#canonicalFallbackSyncCount,
      canonicalEarlyCommitCount: this.#canonicalEarlyCommitCount,
      canonicalReconciliationCount: this.#canonicalReconciliationCount,
      canonicalAuditBlocks: this.#canonicalAuditBlocks,
      maximumConcurrentHydrations: this.#maximumConcurrentHydrations,
      activeHydrations: this.#activeHydrations,
      queuedHydrations: this.#waitingHydrations.length,
    });
  }

  async close({ cancelPending = false } = {}) {
    this.#accepting = false;
    if (cancelPending) {
      this.#closing = true;
      for (const entry of this.#waitingHydrations) entry.cancel();
      this.#waitingHydrations = [];
      for (const controller of this.#hydrationControllers) controller.abort();
    }
    await this.#queue;
    await this.#evaluationRunner.close();
    this.#closing = true;
  }

  #scheduleHydration(payload) {
    return new Promise((resolve, reject) => {
      if (this.#closing) {
        resolve(Object.freeze({ cancelled: true }));
        return;
      }
      const start = () => {
        const controller = new AbortController();
        this.#hydrationControllers.add(controller);
        this.#activeHydrations += 1;
        Promise.resolve()
          .then(() => this.#readContext(payload, { signal: controller.signal }))
          .then(resolve, reject)
          .finally(() => {
            this.#hydrationControllers.delete(controller);
            this.#activeHydrations -= 1;
            if (!this.#closing) this.#waitingHydrations.shift()?.start();
          });
      };
      if (this.#activeHydrations < this.#maximumConcurrentHydrations) start();
      else {
        this.#waitingHydrations.push({
          start,
          cancel: () => resolve(Object.freeze({ cancelled: true })),
        });
      }
    });
  }

  #enqueue(operation) {
    const task = this.#queue.then(operation, operation);
    this.#queue = task.catch(async (error) => {
      this.#evaluationGeneration += 1;
      this.#requiresCanonicalSync = true;
      this.#requiresCanonicalReload = true;
      this.#reset("pending receipt projection failed; see recorded error");
      await this.#onError(error, { phase: "receipt-projection" });
    });
    return task;
  }

  #reset(reason) {
    this.#block = null;
    this.#transactions.clear();
    this.#reason = reason;
  }

  async #reloadCanonical(target) {
    const startedAtMs = performance.now();
    await this.#canonicalMarket.bootstrap(target);
    this.#canonicalSyncCount += 1;
    this.#canonicalReloadCount += 1;
    this.#headsSinceCanonicalAudit = 0;
    this.#canonicalSyncLatencies.push(performance.now() - startedAtMs);
    if (this.#canonicalSyncLatencies.length > 2_048) {
      this.#canonicalSyncLatencies.shift();
    }
    this.#requiresCanonicalSync = false;
    this.#requiresCanonicalReload = false;
  }

  async #acceptCanonicalHead(event) {
    const head = event.head;
    if (!head || !Number.isInteger(head.number) || typeof head.hash !== "string") {
      throw new Error("canonical-head event has no normalized identity");
    }
    this.#connectionEpoch = event.connectionEpoch ?? this.#connectionEpoch;
    if (this.#awaitingReconnectHead) {
      this.#skipThroughBlockNumber = head.number + 1;
      this.#awaitingReconnectHead = false;
      this.#reason = "waiting for the first complete block after reconnect";
    }
    const status = this.#canonicalMarket.status();
    if (head.number > status.blockNumber) {
      if (this.#requiresCanonicalReload) {
        await this.#reloadCanonical({ number: head.number, hash: head.hash });
        if (this.#block && head.number >= this.#block.number) {
          this.#reset("waiting for a relevant transaction in the next pending block");
        }
        return;
      }
      const canCommit =
        head.number === status.blockNumber + 1 &&
        sameHash(head.parentHash, status.blockHash);
      const auditDue =
        this.#canonicalAuditBlocks > 0 &&
        this.#headsSinceCanonicalAudit + 1 >= this.#canonicalAuditBlocks;
      const shouldReconcile = this.#requiresCanonicalSync || auditDue;
      const syncStartedAtMs = performance.now();
      if (canCommit) {
        const logs = shouldReconcile
          ? await this.#readCanonicalLogs(head.number)
          : this.#block?.number === head.number
            ? [...this.#transactions.values()]
                .sort((left, right) => left.transactionIndex - right.transactionIndex)
                .flatMap((transaction) => transaction.logs)
            : [];
        try {
          await this.#canonicalMarket.commitBlock({ block: head, logs });
          this.#canonicalCommitCount += 1;
          if (shouldReconcile) {
            this.#canonicalReconciliationCount += 1;
            this.#headsSinceCanonicalAudit = 0;
          } else {
            this.#headsSinceCanonicalAudit += 1;
          }
        } catch {
          await this.#canonicalMarket.syncTo({ number: head.number, hash: head.hash });
          this.#canonicalSyncCount += 1;
          this.#canonicalFallbackSyncCount += 1;
        }
      } else {
        await this.#canonicalMarket.syncTo({ number: head.number, hash: head.hash });
        this.#canonicalSyncCount += 1;
        this.#headsSinceCanonicalAudit = 0;
      }
      this.#canonicalSyncLatencies.push(performance.now() - syncStartedAtMs);
      if (this.#canonicalSyncLatencies.length > 2_048) {
        this.#canonicalSyncLatencies.shift();
      }
      this.#requiresCanonicalSync = false;
    }
    if (this.#block && head.number >= this.#block.number) {
      this.#reset("waiting for a relevant transaction in the next pending block");
    }
  }

  async #acceptRelevantLog(event, epoch, context) {
    if (this.#awaitingReconnectHead) {
      this.#staleSignalCount += 1;
      return;
    }
    if (context?.available === false) {
      this.#requiresCanonicalSync = true;
      this.#staleHydrationCount += 1;
      this.#lastStaleHydrationReason = context.reason;
      this.#hydrationLatencies.push(context.rpcLatencyMs);
      if (this.#hydrationLatencies.length > 2_048) this.#hydrationLatencies.shift();
      return;
    }
    if (!context || context.available !== true) {
      throw new Error("pending receipt reader returned an invalid result");
    }
    this.#hydratedTransactionCount += 1;
    this.#hydrationLatencies.push(context.rpcLatencyMs);
    if (this.#hydrationLatencies.length > 2_048) this.#hydrationLatencies.shift();
    if (
      epoch !== null &&
      epoch !== undefined &&
      this.#connectionEpoch !== null &&
      epoch !== this.#connectionEpoch
    ) {
      this.#staleSignalCount += 1;
      return;
    }
    this.#connectionEpoch = epoch ?? this.#connectionEpoch;
    if (context.block.number <= this.#skipThroughBlockNumber) {
      this.#staleSignalCount += 1;
      return;
    }

    const canonicalParent = {
      number: context.block.number - 1,
      hash: context.block.parentHash,
    };
    let canonicalStatus = this.#canonicalMarket.status();
    if (canonicalStatus.blockNumber > canonicalParent.number) {
      this.#staleSignalCount += 1;
      return;
    }
    if (this.#requiresCanonicalReload) {
      await this.#reloadCanonical(canonicalParent);
      canonicalStatus = this.#canonicalMarket.status();
    }
    if (
      this.#readCanonicalHead !== null &&
      canonicalStatus.ready &&
      canonicalStatus.blockNumber + 1 === canonicalParent.number
    ) {
      const head = await this.#readCanonicalHead(canonicalParent.hash);
      if (
        !head ||
        head.number !== canonicalParent.number ||
        !sameHash(head.hash, canonicalParent.hash) ||
        !sameHash(head.parentHash, canonicalStatus.blockHash)
      ) {
        throw new Error("canonical parent header does not extend the market replica");
      }
      const auditDue =
        this.#canonicalAuditBlocks > 0 &&
        this.#headsSinceCanonicalAudit + 1 >= this.#canonicalAuditBlocks;
      const shouldReconcile = this.#requiresCanonicalSync || auditDue;
      const logs = shouldReconcile
        ? await this.#readCanonicalLogs(head.number)
        : this.#block?.number === head.number
          ? [...this.#transactions.values()]
              .sort((left, right) => left.transactionIndex - right.transactionIndex)
              .flatMap((transaction) => transaction.logs)
          : [];
      const syncStartedAtMs = performance.now();
      try {
        await this.#canonicalMarket.commitBlock({ block: head, logs });
        this.#canonicalCommitCount += 1;
        this.#canonicalEarlyCommitCount += 1;
        if (shouldReconcile) {
          this.#canonicalReconciliationCount += 1;
          this.#headsSinceCanonicalAudit = 0;
        } else {
          this.#headsSinceCanonicalAudit += 1;
        }
      } catch {
        await this.#canonicalMarket.syncTo(canonicalParent);
        this.#canonicalSyncCount += 1;
        this.#canonicalFallbackSyncCount += 1;
        this.#headsSinceCanonicalAudit = 0;
      }
      this.#canonicalSyncLatencies.push(performance.now() - syncStartedAtMs);
      if (this.#canonicalSyncLatencies.length > 2_048) {
        this.#canonicalSyncLatencies.shift();
      }
      this.#requiresCanonicalSync = false;
      canonicalStatus = this.#canonicalMarket.status();
    }
    if (
      !canonicalStatus.ready ||
      canonicalStatus.blockNumber !== canonicalParent.number ||
      !sameHash(canonicalStatus.blockHash, canonicalParent.hash)
    ) {
      const syncStartedAtMs = performance.now();
      await this.#canonicalMarket.syncTo(canonicalParent);
      this.#canonicalSyncCount += 1;
      this.#canonicalSyncLatencies.push(performance.now() - syncStartedAtMs);
      if (this.#canonicalSyncLatencies.length > 2_048) {
        this.#canonicalSyncLatencies.shift();
      }
      this.#requiresCanonicalSync = false;
    }

    if (this.#block && context.block.number < this.#block.number) {
      this.#staleSignalCount += 1;
      return;
    }
    if (!this.#block || context.block.number > this.#block.number) {
      this.#transactions.clear();
      this.#block = context.block;
    } else {
      if (
        !sameHash(context.block.parentHash, this.#block.parentHash) ||
        context.block.timestamp !== this.#block.timestamp
      ) {
        throw new Error("pending receipt block identity changed unexpectedly");
      }
      const shorter =
        context.block.transactionCount < this.#block.transactionCount
          ? context.block.transactionHashes
          : this.#block.transactionHashes;
      const longer =
        context.block.transactionCount < this.#block.transactionCount
          ? this.#block.transactionHashes
          : context.block.transactionHashes;
      if (!isTransactionPrefix(shorter, longer)) {
        throw new Error("pending receipt block identity changed unexpectedly");
      }
      if (context.block.transactionCount > this.#block.transactionCount) {
        this.#block = context.block;
      }
    }
    const previous = this.#transactions.get(context.transaction.transactionIndex);
    if (
      previous &&
      previous.transactionHash !== context.transaction.transactionHash
    ) {
      throw new Error("conflicting relevant transaction at one pending index");
    }
    this.#transactions.set(
      context.transaction.transactionIndex,
      context.transaction,
    );
    const logs = [...this.#transactions.values()]
      .filter(
        (transaction) =>
          transaction.transactionIndex < this.#block.transactionCount,
      )
      .sort((left, right) => left.transactionIndex - right.transactionIndex)
      .flatMap((transaction) => transaction.logs);
    const marketView = this.#canonicalMarket.projectBlock({
      block: this.#block,
      logs,
    });
    this.#marketRevision += 1;
    this.#reason = null;
    const view = Object.freeze({
      kind: "local-pending-view",
      receivedAtMs: event.receivedAtMs,
      transactionHash: context.transaction.transactionHash,
      projectionStatus: this.status(),
      marketView,
    });
    this.#evaluationRunner.trigger(
      Object.freeze({ generation: this.#evaluationGeneration, view }),
    );
  }
}
