import { expect } from "chai";
import { Interface } from "ethers";

import { ConstantProductReplicaSet } from "../src/app/services/constantProductReplicaSet.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";
const POOL = "0x0000000000000000000000000000000000000010";
const blocks = new Map([
  [100, { number: 100, hash: "0x100", parentHash: "0x099" }],
  [101, { number: 101, hash: "0x101", parentHash: "0x100" }],
]);

function poolSnapshot(block) {
  return {
    model: "volatile-constant-product",
    protocol: "hydrex-classic",
    poolAddress: POOL,
    blockNumber: block.number,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: TOKEN0, decimals: 18 },
    token1: { address: TOKEN1, decimals: 6 },
    reserve0: 100_000n,
    reserve1: 50_000n,
    stable: false,
    feePips: 1_800,
  };
}

function harness() {
  const calls = { loads: [], updates: [] };
  const provider = {
    async getBlock(tag) {
      if (tag === "latest") return blocks.get(101);
      return blocks.get(Number(tag)) ?? null;
    },
  };
  const replica = new ConstantProductReplicaSet({
    provider,
    pools: [
      {
        id: "hydrex",
        model: "volatile-constant-product",
        protocol: "hydrex-classic",
        poolAddress: POOL,
      },
    ],
    async loadSnapshot({ blockTag }) {
      calls.loads.push(Number(blockTag));
      return poolSnapshot(blocks.get(Number(blockTag)));
    },
    async readBlockUpdate({ block }) {
      calls.updates.push(block.number);
      return {
        ...block,
        feePips: 1_800,
        events: [
          {
            kind: "sync",
            reserve0: 120_000n,
            reserve1: 40_000n,
            transactionIndex: 0,
            logIndex: 0,
          },
        ],
      };
    },
  });
  return { replica, calls };
}

describe("constant-product replica set", function () {
  it("publishes coherent immutable generations and advances without a reload", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);
    const oldView = replica.readView();
    const result = await replica.syncTo(101);
    const currentView = replica.readView();

    expect(result).to.include({ mode: "incremental", blockNumber: 101 });
    expect(calls).to.deep.equal({ loads: [100], updates: [101] });
    expect(oldView.pools[0]).to.include({ reserve0: 100_000n, reserve1: 50_000n });
    expect(currentView.pools[0]).to.include({ reserve0: 120_000n, reserve1: 40_000n });
  });

  it("quotes a sequential round trip on isolated pool state", async function () {
    const { replica } = harness();
    await replica.bootstrap(100);
    const view = replica.readView();
    const session = view.createQuoteSession();

    const entry = session.quoteExactInput("hydrex", TOKEN0, 10_000n);
    const exit = session.quoteExactInput("hydrex", TOKEN1, entry.amountOut);
    const fresh = view.quoteExactInput("hydrex", TOKEN1, entry.amountOut);

    expect(exit.amountOut).to.be.greaterThan(fresh.amountOut);
    expect(exit.amountOut).to.be.lessThan(10_000n);
    expect(view.pools[0]).to.include({ reserve0: 100_000n, reserve1: 50_000n });
  });

  it("projects Sync and refreshed fee locally without provider reads", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);
    const iface = new Interface(["event Sync(uint256 reserve0, uint256 reserve1)"]);
    const encoded = iface.encodeEventLog(iface.getEvent("Sync"), [110_000n, 45_000n]);
    const projected = replica.projectBlock({
      block: blocks.get(101),
      logs: [
        {
          address: POOL,
          topics: encoded.topics,
          data: encoded.data,
          blockNumber: 101,
          transactionIndex: 0,
          index: 0,
        },
      ],
      feePipsByPool: new Map([["hydrex", 2_000]]),
    });

    expect(projected.pools[0]).to.include({
      reserve0: 110_000n,
      reserve1: 45_000n,
      feePips: 2_000,
    });
    expect(replica.status().blockNumber).to.equal(100);
    expect(calls.updates).to.deep.equal([]);
  });
});
