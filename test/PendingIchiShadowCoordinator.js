import { expect } from "chai";

import { PendingIchiShadowCoordinator } from "../src/app/services/pendingIchiShadowCoordinator.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("pending ICHI shadow coordinator", function () {
  it("syncs the canonical parent outside event handling before publishing a view", async function () {
    const sync = deferred();
    const targets = [];
    const views = [];
    let complete = false;
    let ready = false;
    const projection = {
      acceptEvent(event) {
        if (event.kind === "transaction-observed") complete = true;
        return this.status();
      },
      refresh() {
        ready = complete;
        return this.status();
      },
      status() {
        return {
          ready,
          blockNumber: 101,
          blockHash: "0xpending",
          transactionCount: 1,
          marketRevision: 0,
        };
      },
      readView() {
        return Object.freeze({ generation: 101 });
      },
    };
    const coordinator = new PendingIchiShadowCoordinator({
      projection,
      canonicalMarket: {
        async syncTo(target) {
          targets.push(target);
          await sync.promise;
        },
      },
      async onView(candidate) {
        views.push(candidate);
      },
    });

    coordinator.acceptEvent({
      kind: "flashblock",
      receivedAtMs: 10,
      flashblock: {
        requiresCanonicalParentSync: true,
        identity: { number: 101, parentHash: "0xparent" },
      },
    });
    coordinator.acceptEvent({ kind: "transaction-observed", receivedAtMs: 12 });
    expect(views).to.deep.equal([]);

    sync.resolve();
    await coordinator.close();
    expect(targets).to.deep.equal([{ number: 100, hash: "0xparent" }]);
    expect(views).to.have.length(1);
    expect(views[0]).to.deep.include({
      receivedAtMs: 12,
      projectionStatus: {
        ready: true,
        blockNumber: 101,
        blockHash: "0xpending",
          transactionCount: 1,
          marketRevision: 0,
      },
      marketView: { generation: 101 },
    });
  });

  it("deduplicates partial headers until the market changes", async function () {
    const views = [];
    let transactionCount = 2;
    let marketRevision = 0;
    const projection = {
      acceptEvent() {
        return this.status();
      },
      refresh() {
        return this.status();
      },
      status() {
        return {
          ready: true,
          blockNumber: 101,
          blockHash: "0xpending",
          transactionCount,
          marketRevision,
        };
      },
      readView() {
        return { generation: 101 };
      },
    };
    const coordinator = new PendingIchiShadowCoordinator({
      projection,
      canonicalMarket: { async syncTo() {} },
      onView: async (candidate) => views.push(candidate),
    });

    coordinator.acceptEvent({ kind: "transaction-observed", receivedAtMs: 1 });
    transactionCount = 3;
    coordinator.acceptEvent({ kind: "transaction-observed", receivedAtMs: 2 });
    marketRevision = 1;
    coordinator.acceptEvent({ kind: "relevant-transaction", receivedAtMs: 3 });
    await coordinator.close();

    expect(views).to.have.length(2);
    expect(coordinator.status().lastMarker).to.equal("101:1");
  });
});
