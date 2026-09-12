import { expect } from "chai";

import { PendingIchiMarketProjection } from "../src/app/services/pendingIchiMarketProjection.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;
const address = (value) => `0x${value.toString(16).padStart(40, "0")}`;

function flashblock(number, partial, transactionCount, options = {}) {
  return {
    kind: "flashblock",
    connectionEpoch: options.connectionEpoch ?? 1,
    flashblock: {
      identity: {
        number,
        hash: hash(partial),
        parentHash: hash(number - 1),
        timestamp: number * 2,
      },
      transactionCount,
      requiresCanonicalParentSync:
        options.requiresCanonicalParentSync ?? false,
    },
  };
}

function observation(blockNumber, transactionIndex, transaction = transactionIndex) {
  return {
    kind: "transaction-observed",
    connectionEpoch: 1,
    payload: {
      transactionHash: hash(transaction),
      blockNumber,
      transactionIndex,
    },
  };
}

function relevantTransaction(
  blockNumber,
  blockHash,
  transactionIndex,
  transaction = transactionIndex,
) {
  return {
    kind: "relevant-transaction",
    connectionEpoch: 1,
    payload: {
      transactionHash: hash(transaction),
      blockNumber,
      blockHash: hash(blockHash),
      transactionIndex,
      logs: [
        {
          address: address(10),
          topics: [hash(90)],
          data: "0x01",
          blockNumber,
          blockHash: hash(blockHash),
          transactionHash: hash(transaction),
          transactionIndex,
          logIndex: transactionIndex + 10,
          removed: false,
        },
      ],
    },
  };
}

function harness() {
  let canonical = { number: 100, hash: hash(100) };
  const calls = [];
  const marketReplica = {
    status() {
      return { ready: true, blockNumber: canonical.number, blockHash: canonical.hash };
    },
    projectBlock({ block, logs }) {
      if (
        block.number !== canonical.number + 1 ||
        block.parentHash !== canonical.hash
      ) {
        throw new Error("pending block does not extend canonical state");
      }
      const view = Object.freeze({
        blockNumber: block.number,
        blockHash: block.hash,
        transactionHashes: Object.freeze(logs.map((log) => log.transactionHash)),
      });
      calls.push({ block, logs, view });
      return view;
    },
  };
  return {
    projection: new PendingIchiMarketProjection({ marketReplica }),
    calls,
    setCanonical(number) {
      canonical = { number, hash: hash(number) };
    },
  };
}

describe("pending ICHI market projection", function () {
  it("waits for a post-subscription block boundary and every transaction", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(101, 1011, 1));
    state.projection.acceptEvent(observation(101, 0, 1000));
    expect(state.projection.status()).to.include({
      ready: false,
      awaitingBoundary: true,
    });

    state.setCanonical(101);
    state.projection.acceptEvent(
      flashblock(102, 1021, 2, { requiresCanonicalParentSync: true }),
    );
    state.projection.acceptEvent(observation(102, 0, 2000));
    state.projection.acceptEvent(relevantTransaction(102, 1021, 1, 2001));
    expect(state.projection.status()).to.include({
      ready: false,
      observedTransactionCount: 1,
      relevantTransactionCount: 1,
    });

    state.projection.acceptEvent(observation(102, 1, 2001));
    expect(state.projection.status()).to.include({
      ready: true,
      blockNumber: 102,
      transactionCount: 2,
      observedTransactionCount: 2,
      relevantLogCount: 1,
    });
    expect(state.projection.readView().transactionHashes).to.deep.equal([
      hash(2001),
    ]);
  });

  it("buffers a transaction that arrives before its flashblock", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(100, 1001, 0));
    state.setCanonical(100);
    state.projection.acceptEvent(relevantTransaction(101, 1011, 0, 3000));
    state.projection.acceptEvent(observation(101, 0, 3000));
    state.projection.acceptEvent(
      flashblock(101, 1011, 1, { requiresCanonicalParentSync: true }),
    );

    expect(state.projection.status().ready).to.equal(true);
    expect(state.projection.readView().transactionHashes).to.deep.equal([
      hash(3000),
    ]);
  });

  it("reprojects accumulated relevant transactions at a later partial hash", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(100, 1001, 0));
    state.projection.acceptEvent(
      flashblock(101, 1011, 1, { requiresCanonicalParentSync: true }),
    );
    state.projection.acceptEvent(relevantTransaction(101, 1011, 0, 4000));
    state.projection.acceptEvent(observation(101, 0, 4000));
    expect(state.projection.status().ready).to.equal(true);

    state.projection.acceptEvent(relevantTransaction(101, 1012, 1, 4001));
    state.projection.acceptEvent(observation(101, 1, 4001));
    state.projection.acceptEvent(flashblock(101, 1012, 2));

    expect(state.projection.readView()).to.include({
      blockNumber: 101,
      blockHash: hash(1012),
    });
    expect(state.projection.readView().transactionHashes).to.deep.equal([
      hash(4000),
      hash(4001),
    ]);
  });

  it("can retry after the canonical parent catches up", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(101, 1011, 0));
    state.projection.acceptEvent(
      flashblock(102, 1021, 0, { requiresCanonicalParentSync: true }),
    );
    expect(state.projection.status()).to.include({
      ready: false,
      awaitingBoundary: false,
    });
    expect(state.projection.status().reason).to.include("does not extend canonical state");

    state.setCanonical(101);
    state.projection.refresh();
    expect(state.projection.status().ready).to.equal(true);
  });

  it("fails closed on gaps, epoch changes, and transaction conflicts", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(100, 1001, 0));
    state.projection.acceptEvent(
      flashblock(101, 1011, 1, { requiresCanonicalParentSync: true }),
    );
    state.projection.acceptEvent(observation(101, 0, 5000));
    expect(state.projection.status().ready).to.equal(true);

    state.projection.acceptEvent({
      kind: "gap",
      connectionEpoch: 1,
      reason: "socket lost",
    });
    expect(state.projection.status()).to.include({
      ready: false,
      awaitingBoundary: true,
      blockNumber: null,
    });

    state.projection.acceptEvent({
      ...flashblock(101, 1012, 0),
      connectionEpoch: 2,
    });
    state.projection.acceptEvent({
      ...observation(101, 0, 6000),
      connectionEpoch: 2,
    });
    state.projection.acceptEvent({
      ...observation(101, 0, 6001),
      connectionEpoch: 2,
    });
    expect(state.projection.status()).to.include({
      ready: false,
      awaitingBoundary: true,
      connectionEpoch: 2,
    });
    expect(state.projection.status().reason).to.equal(
      "conflicting transaction identity at one pending index",
    );
  });

  it("rejects an observation outside the advertised transaction prefix", function () {
    const state = harness();
    state.projection.acceptEvent(flashblock(100, 1001, 0));
    const boundary = flashblock(101, 1011, 1, {
      requiresCanonicalParentSync: true,
    });
    boundary.flashblock.transactionHashes = [hash(7000)];
    state.projection.acceptEvent(boundary);
    state.projection.acceptEvent(observation(101, 0, 7001));

    expect(state.projection.status()).to.include({
      ready: false,
      awaitingBoundary: true,
    });
    expect(state.projection.status().reason).to.equal(
      "observed transaction does not match the flashblock prefix",
    );
  });
});
