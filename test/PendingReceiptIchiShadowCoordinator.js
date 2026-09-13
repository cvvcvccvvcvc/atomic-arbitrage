import { expect } from "chai";

import { PendingReceiptIchiShadowCoordinator } from "../src/app/services/pendingReceiptIchiShadowCoordinator.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;

function signal(transaction = 2001, overrides = {}) {
  return {
    kind: "relevant-log",
    connectionEpoch: 1,
    receivedAtMs: 10,
    payload: { transactionHash: hash(transaction), blockHash: hash(1021) },
    ...overrides,
  };
}

function context({ blockNumber = 102, transaction = 2001, index = 2 } = {}) {
  return {
    available: true,
    block: {
      number: blockNumber,
      hash: hash(blockNumber * 10 + index),
      parentHash: hash(blockNumber - 1),
      timestamp: 1_000 + blockNumber,
      transactionCount: index + 1,
      transactionHashes: Array.from({ length: index + 1 }, (_, offset) =>
        offset === index ? hash(transaction) : hash(transaction - index + offset),
      ),
    },
    transaction: {
      transactionHash: hash(transaction),
      blockNumber,
      blockHash: hash(blockNumber * 10 + index),
      transactionIndex: index,
      logs: [{ address: "0x1", blockNumber: `0x${blockNumber.toString(16)}` }],
    },
    rpcLatencyMs: 25,
  };
}

function canonicalMarket() {
  let status = { ready: true, blockNumber: 100, blockHash: hash(100) };
  const syncs = [];
  const reloads = [];
  const projections = [];
  return {
    syncs,
    reloads,
    projections,
    status: () => status,
    async bootstrap(target) {
      reloads.push(target);
      status = { ready: true, blockNumber: target.number, blockHash: target.hash };
    },
    async syncTo(target) {
      syncs.push(target);
      status = { ready: true, blockNumber: target.number, blockHash: target.hash };
    },
    async commitBlock({ block: committedBlock, logs }) {
      projections.push({ committed: true, block: committedBlock, logs });
      status = {
        ready: true,
        blockNumber: committedBlock.number,
        blockHash: committedBlock.hash,
      };
    },
    projectBlock(input) {
      projections.push(input);
      return { generation: input.block.number, logCount: input.logs.length };
    },
  };
}

describe("pending receipt ICHI shadow coordinator", function () {
  it("projects complete relevant receipts while skipping the connection's partial block", async function () {
    const market = canonicalMarket();
    const views = [];
    const contexts = [context({ blockNumber: 101 }), context({ blockNumber: 102 })];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      onView: async (view) => views.push(view),
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(signal(2002));
    await coordinator.close();

    expect(market.syncs).to.deep.equal([{ number: 101, hash: hash(101) }]);
    expect(market.projections).to.have.length(1);
    expect(views).to.have.length(1);
    expect(views[0]).to.deep.include({
      kind: "local-pending-view",
      marketView: { generation: 102, logCount: 1 },
    });
    expect(views[0].projectionStatus).to.include({
      coverage: "filtered-receipts",
      blockNumber: 102,
      marketRevision: 1,
      hydratedTransactionCount: 2,
      staleSignalCount: 1,
    });
  });

  it("deduplicates multiple pending logs from one transaction before RPC hydration", async function () {
    const market = canonicalMarket();
    let reads = 0;
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => {
        reads += 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
        return context({ blockNumber: 102 });
      },
      onView: async () => undefined,
    });

    coordinator.acceptEvent(signal());
    coordinator.acceptEvent(signal());
    await coordinator.close();

    expect(reads).to.equal(1);
    expect(coordinator.status().duplicateSignalCount).to.equal(1);
  });

  it("waits for a new canonical boundary after a stream gap", async function () {
    const market = canonicalMarket();
    let reads = 0;
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => {
        reads += 1;
        return context({ blockNumber: 103 });
      },
      onView: async () => undefined,
    });
    coordinator.acceptEvent({ kind: "gap", connectionEpoch: 1, reason: "lost" });
    coordinator.acceptEvent(signal(2001, { connectionEpoch: 2 }));
    coordinator.acceptEvent({
      kind: "canonical-head",
      connectionEpoch: 2,
      head: { number: 102, hash: hash(102), parentHash: hash(101), timestamp: 1_102 },
    });
    coordinator.acceptEvent(signal(2002, { connectionEpoch: 2 }));
    await coordinator.close();

    expect(reads).to.equal(2);
    expect(coordinator.status().staleSignalCount).to.equal(2);
    expect(market.syncs).to.deep.equal([{ number: 102, hash: hash(102) }]);
  });

  it("adds a delayed lower-index receipt without rolling the pending header back", async function () {
    const market = canonicalMarket();
    const views = [];
    const contexts = [
      context({ blockNumber: 102, transaction: 2002, index: 3 }),
      context({ blockNumber: 102, transaction: 2001, index: 2 }),
    ];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      onView: async (view) => views.push(view),
    });

    coordinator.acceptEvent(signal(2002, { payload: { transactionHash: hash(2002), blockHash: hash(1023) } }));
    coordinator.acceptEvent(signal(2001));
    await coordinator.close();

    expect(views).to.have.length(2);
    expect(views[1].marketView).to.deep.equal({ generation: 102, logCount: 2 });
    expect(coordinator.status().staleSignalCount).to.equal(0);
  });

  it("fails closed when the pending transaction prefix changes", async function () {
    const market = canonicalMarket();
    const errors = [];
    const first = context({ blockNumber: 102, transaction: 2001, index: 2 });
    const second = context({ blockNumber: 102, transaction: 2002, index: 3 });
    second.block.transactionHashes[0] = hash(9999);
    const contexts = [first, second];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      onView: async () => undefined,
      onError: async (error) => errors.push(error.message),
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(signal(2002, { payload: { transactionHash: hash(2002), blockHash: hash(1023) } }));
    await coordinator.close();

    expect(errors).to.deep.equal([
      "pending receipt block identity changed unexpectedly",
    ]);
    expect(coordinator.status().ready).to.equal(false);
  });

  it("starts independent receipt reads without waiting for the projection queue", async function () {
    const market = canonicalMarket();
    const starts = [];
    const releases = [];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: (payload) => {
        starts.push(payload.transactionHash);
        return new Promise((resolve) => releases.push(resolve));
      },
      onView: async () => undefined,
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(signal(2002, { payload: { transactionHash: hash(2002), blockHash: hash(1023) } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(starts).to.deep.equal([hash(2001), hash(2002)]);

    releases[0](context({ transaction: 2001, index: 2 }));
    releases[1](context({ transaction: 2002, index: 3 }));
    await coordinator.close();
  });

  it("bounds concurrent receipt reads without blocking event acceptance", async function () {
    const market = canonicalMarket();
    const starts = [];
    const releases = [];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      maximumConcurrentHydrations: 1,
      readContext: (payload) => {
        starts.push(payload.transactionHash);
        return new Promise((resolve) => releases.push(resolve));
      },
      onView: async () => undefined,
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(
      signal(2002, { payload: { transactionHash: hash(2002), blockHash: hash(1023) } }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(starts).to.deep.equal([hash(2001)]);
    releases[0](context({ transaction: 2001, index: 2 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(starts).to.deep.equal([hash(2001), hash(2002)]);
    releases[1](context({ transaction: 2002, index: 3 }));
    await coordinator.close();
  });

  it("aborts active hydration and cancels queued work on close", async function () {
    const market = canonicalMarket();
    const errors = [];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      maximumConcurrentHydrations: 1,
      readContext: (_payload, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
      onView: async () => undefined,
      onError: async (error) => errors.push(error.message),
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(
      signal(2002, { payload: { transactionHash: hash(2002), blockHash: hash(1023) } }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await coordinator.close({ cancelPending: true });

    expect(errors).to.deep.equal([]);
    expect(coordinator.status()).to.include({
      activeHydrations: 0,
      queuedHydrations: 0,
    });
  });

  it("counts an expired pending context without reporting a projection error", async function () {
    const market = canonicalMarket();
    const errors = [];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => ({
        available: false,
        reason: "pending block advanced before receipt hydration completed",
        rpcLatencyMs: 50,
      }),
      onView: async () => undefined,
      onError: async (error) => errors.push(error.message),
    });

    coordinator.acceptEvent(signal());
    await coordinator.close();

    expect(errors).to.deep.equal([]);
    expect(coordinator.status()).to.include({
      staleHydrationCount: 1,
      lastStaleHydrationReason:
        "pending block advanced before receipt hydration completed",
    });
  });

  it("reconciles one startup boundary then commits observed heads locally", async function () {
    const market = canonicalMarket();
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readCanonicalLogs: async () => [],
      readContext: async () => context({ blockNumber: 102 }),
      onView: async () => undefined,
    });

    coordinator.acceptEvent({
      kind: "canonical-head",
      connectionEpoch: 1,
      head: { number: 101, hash: hash(101), parentHash: hash(100), timestamp: 1_101 },
    });
    coordinator.acceptEvent(signal());
    coordinator.acceptEvent({
      kind: "canonical-head",
      connectionEpoch: 1,
      head: { number: 102, hash: hash(102), parentHash: hash(101), timestamp: 1_102 },
    });
    await coordinator.close();

    expect(market.syncs).to.deep.equal([]);
    expect(market.projections.some(({ committed }) => committed === true)).to.equal(true);
    expect(coordinator.status()).to.include({
      canonicalCommitCount: 2,
      canonicalSyncCount: 0,
      canonicalFallbackSyncCount: 0,
      canonicalReconciliationCount: 1,
    });
  });

  it("reads one canonical header when the next pending block beats newHeads", async function () {
    const market = canonicalMarket();
    const contexts = [
      context({ blockNumber: 102, transaction: 2001 }),
      context({ blockNumber: 103, transaction: 3001 }),
    ];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      readCanonicalHead: async (blockHash) => ({
        number: 102,
        hash: blockHash,
        parentHash: hash(101),
        timestamp: 1_102,
      }),
      readCanonicalLogs: async () => [],
      onView: async () => undefined,
    });

    coordinator.acceptEvent({
      kind: "canonical-head",
      connectionEpoch: 1,
      head: { number: 101, hash: hash(101), parentHash: hash(100), timestamp: 1_101 },
    });
    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(
      signal(3001, { payload: { transactionHash: hash(3001), blockHash: hash(1032) } }),
    );
    await coordinator.close();

    expect(market.syncs).to.deep.equal([]);
    expect(coordinator.status()).to.include({
      canonicalEarlyCommitCount: 1,
      canonicalSyncCount: 0,
      canonicalFallbackSyncCount: 0,
      canonicalReconciliationCount: 1,
    });
  });

  it("fully reloads the canonical replicas after a local evaluation invariant fails", async function () {
    const market = canonicalMarket();
    const errors = [];
    const evaluatedTransactions = [];
    let releaseFirstEvaluation;
    const firstEvaluationStarted = new Promise((resolve) => {
      releaseFirstEvaluation = resolve;
    });
    let failFirstEvaluation;
    const firstEvaluationReleased = new Promise((resolve) => {
      failFirstEvaluation = resolve;
    });
    const contexts = [
      context({ blockNumber: 101, transaction: 2001 }),
      context({ blockNumber: 102, transaction: 2002 }),
      context({ blockNumber: 102, transaction: 2003, index: 3 }),
      context({ blockNumber: 103, transaction: 3001 }),
    ];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      onView: async (view) => {
        evaluatedTransactions.push(view.transactionHash);
        if (evaluatedTransactions.length === 1) {
          releaseFirstEvaluation();
          await firstEvaluationReleased;
          throw new Error("active liquidity became negative");
        }
      },
      onError: async (error) => errors.push(error.message),
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(
      signal(2002, {
        payload: { transactionHash: hash(2002), blockHash: hash(1022) },
      }),
    );
    await firstEvaluationStarted;
    coordinator.acceptEvent(
      signal(2003, {
        payload: { transactionHash: hash(2003), blockHash: hash(1023) },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    failFirstEvaluation();
    await new Promise((resolve) => setTimeout(resolve, 0));
    coordinator.acceptEvent({
      kind: "canonical-head",
      connectionEpoch: 1,
      head: { number: 102, hash: hash(102), parentHash: hash(101), timestamp: 1_102 },
    });
    coordinator.acceptEvent(
      signal(3001, {
        payload: { transactionHash: hash(3001), blockHash: hash(1032) },
      }),
    );
    await coordinator.close();

    expect(errors).to.deep.equal(["active liquidity became negative"]);
    expect(evaluatedTransactions).to.deep.equal([hash(2002), hash(3001)]);
    expect(market.reloads).to.deep.equal([{ number: 102, hash: hash(102) }]);
    expect(coordinator.status()).to.include({
      canonicalReloadCount: 1,
      canonicalSyncCount: 2,
    });
  });

  it("fully reloads before the next projection after a pending invariant fails", async function () {
    const market = canonicalMarket();
    const projectBlock = market.projectBlock;
    let failProjection = true;
    market.projectBlock = (input) => {
      if (failProjection) {
        failProjection = false;
        throw new Error("negative liquidityGross at tick -198173");
      }
      return projectBlock(input);
    };
    const errors = [];
    const views = [];
    const contexts = [
      context({ blockNumber: 101, transaction: 2001 }),
      context({ blockNumber: 102, transaction: 2002 }),
      context({ blockNumber: 103, transaction: 3001 }),
    ];
    const coordinator = new PendingReceiptIchiShadowCoordinator({
      canonicalMarket: market,
      readContext: async () => contexts.shift(),
      onView: async (view) => views.push(view),
      onError: async (error) => errors.push(error.message),
    });

    coordinator.acceptEvent(signal(2001));
    coordinator.acceptEvent(
      signal(2002, {
        payload: { transactionHash: hash(2002), blockHash: hash(1022) },
      }),
    );
    coordinator.acceptEvent(
      signal(3001, {
        payload: { transactionHash: hash(3001), blockHash: hash(1032) },
      }),
    );
    await coordinator.close();

    expect(errors).to.deep.equal(["negative liquidityGross at tick -198173"]);
    expect(market.reloads).to.deep.equal([{ number: 102, hash: hash(102) }]);
    expect(views).to.have.length(1);
    expect(views[0]).to.include({ transactionHash: hash(3001) });
    expect(coordinator.status()).to.include({
      canonicalReloadCount: 1,
      canonicalSyncCount: 2,
    });
  });
});
