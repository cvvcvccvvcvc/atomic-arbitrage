import { expect } from "chai";

import { FlashblockSequenceTracker } from "../src/domain/flashblockSequence.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;
const transaction = (value) => hash(10_000 + value);

function accumulated(number, blockHash, parentHash, transactions) {
  return {
    number: `0x${number.toString(16)}`,
    hash: blockHash,
    parentHash,
    timestamp: "0x3e8",
    transactions,
  };
}

function raw({ payloadId, index, number = 100, blockHash, parentHash, transactions }) {
  return {
    payload_id: payloadId,
    index,
    ...(index === 0
      ? {
          base: {
            block_number: `0x${number.toString(16)}`,
            parent_hash: parentHash,
            timestamp: "0x3e8",
          },
        }
      : {}),
    diff: { block_hash: blockHash, transactions },
    metadata: { ignored_unstable_field: true },
  };
}

describe("Flashblock sequence tracker", function () {
  it("tracks accumulated provider blocks and their transaction prefix", function () {
    const tracker = new FlashblockSequenceTracker();
    const first = tracker.accept(accumulated(100, hash(1001), hash(99), [transaction(1)]));
    const second = tracker.accept(
      accumulated(100, hash(1002), hash(99), [transaction(1), transaction(2)]),
    );
    const next = tracker.accept(
      accumulated(101, hash(1011), hash(1002), [transaction(3)]),
    );

    expect(first.gap).to.equal(null);
    expect(first.flashblock).to.include({
      providerShape: "accumulated-block",
      transactionCount: 1,
      transactionsAdded: 1,
    });
    expect(second.gap).to.equal(null);
    expect(second.flashblock).to.include({ transactionCount: 2, transactionsAdded: 1 });
    expect(next.gap).to.equal(null);
    expect(next.flashblock.requiresCanonicalParentSync).to.equal(true);
    expect(next.flashblock.identity).to.include({ number: 101, parentHash: hash(1002) });
  });

  it("accepts a new accumulated height and requires canonical parent sync", function () {
    const tracker = new FlashblockSequenceTracker();
    tracker.accept(accumulated(100, hash(1001), hash(99), [transaction(1)]));

    const next = tracker.accept(
      accumulated(101, hash(1011), hash(777), [transaction(2)]),
    );

    expect(next.gap).to.equal(null);
    expect(next.flashblock.requiresCanonicalParentSync).to.equal(true);
    expect(next.flashblock.identity.parentHash).to.equal(hash(777));
  });

  it("marks a changed accumulated prefix and restarts from the complete payload", function () {
    const tracker = new FlashblockSequenceTracker();
    tracker.accept(accumulated(100, hash(1001), hash(99), [transaction(1)]));

    const result = tracker.accept(
      accumulated(100, hash(1003), hash(99), [transaction(9), transaction(2)]),
    );

    expect(result.gap.reason).to.equal("accumulated transaction prefix changed");
    expect(result.flashblock.transactionCount).to.equal(2);
  });

  it("requires sequential raw diff indexes and ignores metadata", function () {
    const tracker = new FlashblockSequenceTracker();
    const first = tracker.accept(
      raw({
        payloadId: "payload-1",
        index: 0,
        blockHash: hash(1001),
        parentHash: hash(99),
        transactions: ["0xraw1"],
      }),
    );
    const second = tracker.accept(
      raw({
        payloadId: "payload-1",
        index: 1,
        blockHash: hash(1002),
        parentHash: hash(99),
        transactions: ["0xraw2", "0xraw3"],
      }),
    );
    const missed = tracker.accept(
      raw({
        payloadId: "payload-1",
        index: 3,
        blockHash: hash(1003),
        parentHash: hash(99),
        transactions: [],
      }),
    );

    expect(first.flashblock).to.include({ index: 0, transactionCount: 1 });
    expect(second.flashblock).to.include({ index: 1, transactionCount: 3 });
    expect(missed.gap.reason).to.equal("raw flashblock index is not sequential");
    expect(missed.flashblock).to.equal(null);
  });

  it("rejects an unanchored raw diff after startup", function () {
    const tracker = new FlashblockSequenceTracker();

    const result = tracker.accept(
      raw({
        payloadId: "payload-1",
        index: 2,
        blockHash: hash(1002),
        parentHash: hash(99),
        transactions: [],
      }),
    );

    expect(result.gap.reason).to.equal("raw stream started without index 0");
    expect(result.flashblock).to.equal(null);
  });

  it("rejects missing quantities instead of coercing them to zero", function () {
    const tracker = new FlashblockSequenceTracker();
    const payload = accumulated(100, hash(1001), hash(99), []);
    payload.number = null;

    expect(() => tracker.accept(payload)).to.throw(
      "flashblock number is not an integer quantity",
    );
  });
});
