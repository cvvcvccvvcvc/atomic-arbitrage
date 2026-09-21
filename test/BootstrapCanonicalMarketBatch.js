import { expect } from "chai";

import { bootstrapCanonicalMarketBatch } from "../src/app/services/bootstrapCanonicalMarketBatch.js";

function market(id, bootstrap) {
  let status = { ready: false };
  return {
    id,
    market: {
      async bootstrap(block) {
        status = await bootstrap(block);
      },
      status() {
        return status;
      },
    },
  };
}

describe("canonical market batch bootstrap", function () {
  it("passes one pinned header to every market", async function () {
    const header = { number: 100, hash: "0x100" };
    const seen = [];
    const markets = ["one", "two"].map((id) =>
      market(id, async (block) => {
        seen.push(block);
        return { blockNumber: block.number, blockHash: block.hash };
      }),
    );

    const result = await bootstrapCanonicalMarketBatch({
      resolveBlock: async () => header,
      markets,
    });

    expect(result).to.deep.equal({ block: header, attempts: 1 });
    expect(seen).to.deep.equal([header, header]);
  });

  it("restarts the complete batch when the pinned header changes", async function () {
    const headers = [
      { number: 100, hash: "0xold" },
      { number: 101, hash: "0xnew" },
    ];
    let resolves = 0;
    const attempts = [];
    const markets = [
      market("one", async (block) => ({
        blockNumber: block.number,
        blockHash: resolves === 1 ? "0xchanged" : block.hash,
      })),
    ];

    const result = await bootstrapCanonicalMarketBatch({
      resolveBlock: async () => headers[resolves++],
      markets,
      onAttempt: ({ attempt }) => attempts.push(attempt),
    });

    expect(result).to.deep.equal({ block: headers[1], attempts: 2 });
    expect(attempts).to.deep.equal([1, 2]);
  });

  it("does not repeat a deterministic market failure", async function () {
    let resolves = 0;
    const markets = [
      market("broken", async () => {
        throw new Error("unsupported pool implementation");
      }),
    ];
    let failure;
    try {
      await bootstrapCanonicalMarketBatch({
        resolveBlock: async () => {
          resolves += 1;
          return { number: 100, hash: "0x100" };
        },
        markets,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).to.be.instanceOf(Error);
    expect(failure.message).to.equal(
      "failed to bootstrap canonical market batch: broken: unsupported pool implementation",
    );
    expect(resolves).to.equal(1);
  });

  it("retries a temporarily unavailable pinned state", async function () {
    let attempts = 0;
    const header = { number: 100, hash: "0x100" };
    const markets = [
      market("recovering", async (block) => {
        attempts += 1;
        if (attempts === 1) throw new Error("cannot resolve block 100");
        return { blockNumber: block.number, blockHash: block.hash };
      }),
    ];

    const result = await bootstrapCanonicalMarketBatch({
      resolveBlock: async () => header,
      markets,
      retryDelayMs: 0,
    });

    expect(result).to.deep.equal({ block: header, attempts: 2 });
    expect(attempts).to.equal(2);
  });

  it("retries when an announced block has not reached the read upstream", async function () {
    let attempts = 0;
    const header = { number: 100, hash: "0x100" };
    const markets = [
      market("recovering", async (block) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error(
            'could not coalesce error (error={ "code": -32001, "message": "block not found: 0x64" })',
          );
        }
        return { blockNumber: block.number, blockHash: block.hash };
      }),
    ];

    const result = await bootstrapCanonicalMarketBatch({
      resolveBlock: async () => header,
      markets,
      retryDelayMs: 0,
    });

    expect(result).to.deep.equal({ block: header, attempts: 2 });
    expect(attempts).to.equal(2);
  });

  it("retries an internally inconsistent pinned oracle view", async function () {
    let attempts = 0;
    const headers = [
      { number: 100, hash: "0xold" },
      { number: 101, hash: "0xnew" },
    ];
    const markets = [
      market("recovering", async (block) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error(
            "raw source observations do not reproduce Vault TWAP ticks",
          );
        }
        return { blockNumber: block.number, blockHash: block.hash };
      }),
    ];

    const result = await bootstrapCanonicalMarketBatch({
      resolveBlock: async () => headers[Math.min(attempts, 1)],
      markets,
      retryDelayMs: 0,
    });

    expect(result).to.deep.equal({ block: headers[1], attempts: 2 });
    expect(attempts).to.equal(2);
  });
});
