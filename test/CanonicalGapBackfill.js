import { expect } from "chai";

import { loadCanonicalGapBackfill } from "../src/adapters/evm/loadCanonicalGapBackfill.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;
const head = (number, parent = number - 1) => ({
  number,
  hash: hash(number),
  parentHash: hash(parent),
  timestamp: 1_000 + number,
});
const log = (blockNumber, index = 0) => ({
  address: "0x0000000000000000000000000000000000000001",
  blockNumber,
  blockHash: hash(blockNumber),
  transactionHash: hash(10_000 + blockNumber),
  transactionIndex: 1,
  index,
  topics: [],
  data: "0x",
  removed: false,
});

async function expectRejection(operation, message) {
  let failure;
  try {
    await operation;
  } catch (error) {
    failure = error;
  }
  expect(failure).to.be.instanceOf(Error);
  expect(failure.message).to.include(message);
}

describe("canonical gap backfill", function () {
  it("loads and validates every missing header and filtered log", async function () {
    const reads = [];
    const provider = {
      async getBlock(number) {
        reads.push(["block", number]);
        return head(number);
      },
      async getLogs(filter) {
        reads.push(["logs", filter.fromBlock, filter.address]);
        return filter.address === "0x1" ? [log(filter.fromBlock)] : [];
      },
    };

    const result = await loadCanonicalGapBackfill({
      provider,
      filters: [{ address: "0x1" }, { address: "0x2" }],
      previousIdentity: head(100),
      nextIdentity: head(103),
    });

    expect(result.map(({ block }) => block.number)).to.deep.equal([101, 102]);
    expect(result[0].logs).to.have.length(1);
    expect(result[0].logs[0]).to.include({ blockNumber: 101, logIndex: 0 });
    expect(reads).to.have.length(6);
  });

  it("rejects an oversized or disconnected range", async function () {
    let reads = 0;
    const provider = {
      async getBlock(number) {
        reads += 1;
        return number === 102 ? head(102, 999) : head(number);
      },
      async getLogs() {
        return [];
      },
    };
    await expectRejection(
      loadCanonicalGapBackfill({
        provider,
        filters: [{}],
        previousIdentity: head(100),
        nextIdentity: head(103),
      }),
      "canonical backfill chain changed at block 102",
    );
    await expectRejection(
      loadCanonicalGapBackfill({
        provider,
        filters: [{}],
        previousIdentity: head(100),
        nextIdentity: head(120),
        maximumBlocks: 16,
      }),
      "canonical backfill requires 19 blocks",
    );
    expect(reads).to.equal(2);
  });
});
