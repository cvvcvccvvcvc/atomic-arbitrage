import { expect } from "chai";

import { CanonicalBlockAssembler } from "../src/app/services/canonicalBlockAssembler.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;
const head = (number) => ({
  number,
  hash: hash(number),
  parentHash: hash(number - 1),
  timestamp: 1_000 + number,
});
const log = (blockNumber, index = 0) => ({
  address: "0x0000000000000000000000000000000000000001",
  blockNumber,
  blockHash: hash(blockNumber),
  transactionHash: hash(10_000 + blockNumber),
  transactionIndex: 1,
  logIndex: index,
  topics: [],
  data: "0x",
  removed: false,
});

describe("canonical block assembler", function () {
  it("buffers subscription events during bootstrap and emits only sealed blocks", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.acceptEvent({ kind: "canonical-head", head: head(101) });
    assembler.acceptEvent({ kind: "canonical-log", payload: log(101) });
    assembler.acceptEvent({ kind: "canonical-head", head: head(102) });

    const events = assembler.anchor(head(100));

    expect(events).to.have.length(1);
    expect(events[0]).to.deep.equal({
      kind: "canonical-block",
      block: head(101),
      logs: [log(101)],
    });
    expect(assembler.status()).to.deep.include({
      ready: true,
      committedBlocks: 1,
      gapCount: 0,
    });
  });

  it("emits sequential empty blocks after their child head", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.anchor(head(100));
    expect(
      assembler.acceptEvent({ kind: "canonical-head", head: head(101) }),
    ).to.deep.equal([]);
    expect(
      assembler.acceptEvent({ kind: "canonical-head", head: head(102) }),
    ).to.deep.equal([
      { kind: "canonical-block", block: head(101), logs: [] },
    ]);
  });

  it("exposes the unsealed direct child without committing it", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.anchor(head(100));
    assembler.acceptEvent({ kind: "canonical-log", payload: log(101) });
    assembler.acceptEvent({ kind: "canonical-head", head: head(101) });

    expect(assembler.currentProjection()).to.deep.equal({
      kind: "canonical-projection",
      block: head(101),
      logs: [log(101)],
    });
    expect(assembler.status()).to.deep.include({
      anchor: { number: 100, hash: hash(100) },
      committedBlocks: 0,
    });
  });

  it("does not project a head outside the anchored parent chain", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.anchor(head(100));
    assembler.acceptEvent({
      kind: "canonical-head",
      head: { ...head(101), parentHash: hash(99) },
    });

    expect(assembler.currentProjection()).to.equal(null);
  });

  it("deduplicates repeated log notifications", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.anchor(head(100));
    assembler.acceptEvent({ kind: "canonical-head", head: head(101) });
    assembler.acceptEvent({ kind: "canonical-log", payload: log(101) });
    assembler.acceptEvent({ kind: "canonical-log", payload: log(101) });

    const events = assembler.acceptEvent({
      kind: "canonical-head",
      head: head(102),
    });

    expect(events[0].logs).to.have.length(1);
  });

  it("invalidates on a late log instead of silently publishing stale state", function () {
    const assembler = new CanonicalBlockAssembler();
    assembler.anchor(head(100));
    assembler.acceptEvent({ kind: "canonical-head", head: head(101) });
    assembler.acceptEvent({ kind: "canonical-head", head: head(102) });

    expect(
      assembler.acceptEvent({ kind: "canonical-log", payload: log(101) }),
    ).to.deep.equal([
      {
        kind: "gap",
        reason: "canonical log arrived after its block was committed",
      },
    ]);
    expect(assembler.status()).to.include({ ready: false, gapCount: 1 });
  });

  it("requests a bounded backfill and resumes when the missing head arrives", function () {
    const missing = new CanonicalBlockAssembler();
    missing.anchor(head(100));
    const [request] = missing.acceptEvent({ kind: "canonical-head", head: head(102) });

    expect(request).to.include({
      kind: "canonical-backfill",
      reason: "canonical head sequence has a gap",
      fromBlock: 101,
      toBlock: 101,
    });
    expect(request.previousIdentity).to.deep.equal({ number: 100, hash: hash(100) });
    expect(request.nextIdentity).to.deep.equal(head(102));
    expect(missing.status()).to.include({ ready: true, gapCount: 0 });

    missing.acceptEvent({ kind: "canonical-log", payload: log(101) });
    expect(
      missing.acceptEvent({ kind: "canonical-head", head: head(101) }),
    ).to.deep.equal([
      { kind: "canonical-block", block: head(101), logs: [log(101)] },
    ]);
    expect(missing.status().pendingBackfill).to.equal(null);
  });

  it("invalidates a changed parent chain", function () {

    const changed = new CanonicalBlockAssembler();
    changed.anchor(head(100));
    changed.acceptEvent({
      kind: "canonical-head",
      head: { ...head(101), parentHash: hash(999) },
    });
    expect(
      changed.acceptEvent({ kind: "canonical-head", head: head(102) }),
    ).to.deep.equal([
      { kind: "gap", reason: "canonical parent hash sequence changed" },
    ]);
  });
});
