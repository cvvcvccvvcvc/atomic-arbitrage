import { expect } from "chai";

import { ConcentratedLiquidityReplicaSet } from "../src/app/services/concentratedLiquidityReplicaSet.js";

const block = (number, hash, parentHash) => ({ number, hash, parentHash });

function snapshotFor(spec, chainBlock, tick = 0, wordRadius = 1) {
  const centerWord = Math.floor(tick / 10) >> 8;
  return {
    protocol: spec.protocol,
    chainId: 8453,
    poolAddress: spec.poolAddress,
    quoteOrigin: spec.quoteOrigin ?? null,
    blockNumber: chainBlock.number,
    blockHash: chainBlock.hash,
    parentHash: chainBlock.parentHash,
    token0: { address: "0x0000000000000000000000000000000000000001", decimals: 18 },
    token1: { address: "0x0000000000000000000000000000000000000002", decimals: 6 },
    tickSpacing: 10,
    feePips: 100,
    sqrtPriceX96: 2n ** 96n,
    tick,
    liquidity: 1_000_000n,
    bitmaps: new Map(
      Array.from({ length: wordRadius * 2 + 1 }, (_, offset) => [
        centerWord - wordRadius + offset,
        0n,
      ]),
    ),
    ticks: new Map(),
  };
}

function harness({ blocks, failPoolAt, swapTickAt, wordRadius } = {}) {
  const chain =
    blocks ??
    new Map([
      [100, block(100, "0x100", "0x099")],
      [101, block(101, "0x101", "0x100")],
      [102, block(102, "0x102", "0x101")],
    ]);
  const pools = [
    { id: "pancake", poolAddress: "0x0000000000000000000000000000000000000010", protocol: "pancake-v3" },
    { id: "aerodrome", poolAddress: "0x0000000000000000000000000000000000000020", protocol: "aerodrome-slipstream" },
  ];
  const specByAddress = new Map(pools.map((pool) => [pool.poolAddress, pool]));
  const calls = { loads: [], updates: [] };
  const provider = {
    async getBlock(tag) {
      if (tag === "latest") return chain.get(Math.max(...chain.keys()));
      return chain.get(Number(tag)) ?? null;
    },
  };
  const loadSnapshot = async ({
    poolAddress,
    blockTag,
    wordRadius: loadedWordRadius,
    expectedPoolImplementationAddress,
    expectedPoolImplementationCodeHash,
  }) => {
    const spec = specByAddress.get(poolAddress);
    const chainBlock = chain.get(Number(blockTag));
    calls.loads.push({
      id: spec.id,
      blockNumber: Number(blockTag),
      expectedPoolImplementationAddress,
      expectedPoolImplementationCodeHash,
    });
    return snapshotFor(
      spec,
      chainBlock,
      swapTickAt?.blockNumber === Number(blockTag) ? swapTickAt.tick : 0,
      loadedWordRadius,
    );
  };
  const readBlockUpdate = async ({ snapshot, block: chainBlock }) => {
    const id = specByAddress.get(snapshot.poolAddress).id;
    calls.updates.push({ id, blockNumber: chainBlock.number });
    if (failPoolAt?.id === id && failPoolAt.blockNumber === chainBlock.number) {
      throw new Error("simulated RPC failure");
    }
    const tick = swapTickAt?.blockNumber === chainBlock.number ? swapTickAt.tick : 0;
    return {
      number: chainBlock.number,
      hash: chainBlock.hash,
      parentHash: chainBlock.parentHash,
      feePips: id === "pancake" ? 100 : 80,
      events:
        swapTickAt?.blockNumber === chainBlock.number
          ? [
              {
                kind: "swap",
                transactionIndex: 0,
                logIndex: 0,
                sqrtPriceX96: 2n ** 96n,
                liquidity: 1_000_000n,
                tick,
              },
            ]
          : [],
    };
  };
  const quote = async (snapshot) => ({ amountOut: BigInt(snapshot.blockNumber) });
  const replicas = new ConcentratedLiquidityReplicaSet({
    provider,
    pools: pools.map((pool) => ({ ...pool, wordRadius })),
    loadSnapshot,
    readBlockUpdate,
    quote,
  });
  return { replicas, calls };
}

describe("concentrated-liquidity replica set", function () {
  it("preserves reviewed proxy implementation identity during bootstrap", async function () {
    const chain = new Map([[100, block(100, "0x100", "0x099")]]);
    const pool = {
      id: "proxy",
      poolAddress: "0x0000000000000000000000000000000000000010",
      protocol: "enosys-v3",
      expectedPoolImplementationAddress:
        "0x0000000000000000000000000000000000000030",
      expectedPoolImplementationCodeHash: `0x${"12".repeat(32)}`,
      multicallAddress: null,
    };
    const calls = [];
    const replicas = new ConcentratedLiquidityReplicaSet({
      provider: { async getBlock() { return chain.get(100); } },
      pools: [pool],
      async loadSnapshot(options) {
        calls.push(options);
        return snapshotFor(pool, chain.get(100));
      },
    });

    await replicas.bootstrap(100);

    expect(calls[0]).to.include({
      expectedPoolImplementationAddress:
        pool.expectedPoolImplementationAddress,
      expectedPoolImplementationCodeHash:
        pool.expectedPoolImplementationCodeHash,
      multicallAddress: null,
    });
  });

  it("publishes all pools at one block and keeps old read views stable", async function () {
    const { replicas, calls } = harness();
    await replicas.bootstrap(100);
    const oldView = replicas.readView();

    const result = await replicas.syncTo(102);
    const currentView = replicas.readView();

    expect(result).to.include({ mode: "incremental", blocksApplied: 2, blockNumber: 102 });
    expect(calls.updates).to.have.length(4);
    expect(oldView.blockNumber).to.equal(100);
    expect(currentView.blockNumber).to.equal(102);
    expect((await oldView.quoteExactInput("pancake", "unused", 1n)).amountOut).to.equal(100n);
    expect((await currentView.quoteExactInput("pancake", "unused", 1n)).amountOut).to.equal(102n);
    expect(currentView.pools.map((pool) => pool.feePips)).to.deep.equal([100, 80]);
  });

  it("publishes a refreshed dynamic fee on a block without pool logs", async function () {
    const { replicas } = harness();
    await replicas.bootstrap(100);

    await replicas.commitBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
      feePipsByPool: new Map([["aerodrome", 125]]),
    });

    expect(
      replicas.readView().pools.find(({ id }) => id === "aerodrome").feePips,
    ).to.equal(125);
  });

  it("rebuilds every pool at the target block after a parent-hash mismatch", async function () {
    const blocks = new Map([
      [100, block(100, "0x100", "0x099")],
      [101, block(101, "0xnew101", "0xother100")],
    ]);
    const { replicas, calls } = harness({ blocks });
    await replicas.bootstrap(100);

    const result = await replicas.syncTo(101);

    expect(result).to.include({ mode: "reload", reason: "reorg-or-gap", blockNumber: 101 });
    expect(calls.updates).to.have.length(0);
    expect(calls.loads.filter((call) => call.blockNumber === 101)).to.have.length(2);
    expect(replicas.status().blockHash).to.equal("0xnew101");
  });

  it("does not publish a partial update when one pool read fails", async function () {
    const { replicas, calls } = harness({
      failPoolAt: { id: "aerodrome", blockNumber: 101 },
    });
    await replicas.bootstrap(100);
    const oldView = replicas.readView();

    const result = await replicas.syncTo(101);

    expect(result).to.include({
      mode: "reload",
      reason: "incremental-update-failed",
      blockNumber: 101,
    });
    expect(oldView.blockNumber).to.equal(100);
    expect(replicas.readView().blockNumber).to.equal(101);
    expect(calls.loads.filter((call) => call.blockNumber === 101)).to.have.length(2);
  });

  it("recenters the bitmap window after the active tick moves to an edge word", async function () {
    const { replicas, calls } = harness({
      swapTickAt: { blockNumber: 101, tick: 2_600 },
    });
    await replicas.bootstrap(100);

    const result = await replicas.syncTo(101);

    expect(result).to.include({
      mode: "reload",
      reason: "tick-window-recenter",
      blockNumber: 101,
    });
    expect(calls.loads.filter((call) => call.blockNumber === 101)).to.have.length(2);
    expect(replicas.status().pools.every((pool) => pool.tick === 2_600)).to.equal(true);
  });

  it("keeps a wider bitmap window while the active tick retains one word of padding", async function () {
    const { replicas, calls } = harness({
      swapTickAt: { blockNumber: 101, tick: 2_600 },
      wordRadius: 2,
    });
    await replicas.bootstrap(100);

    const result = await replicas.syncTo(101);

    expect(result).to.include({ mode: "incremental", blockNumber: 101 });
    expect(calls.loads.filter((call) => call.blockNumber === 101)).to.have.length(0);
    expect(replicas.status().pools.every((pool) => pool.tick === 2_600)).to.equal(true);
  });

  it("serializes concurrent header updates", async function () {
    const { replicas, calls } = harness();
    await replicas.bootstrap(100);

    const [first, second] = await Promise.all([
      replicas.syncTo(101),
      replicas.syncTo(102),
    ]);

    expect(first).to.include({ mode: "incremental", blockNumber: 101 });
    expect(second).to.include({ mode: "incremental", blockNumber: 102 });
    expect(calls.updates).to.have.length(4);
    expect(replicas.status().blockNumber).to.equal(102);
  });

  it("projects a pending block without changing canonical pool snapshots", async function () {
    const { replicas } = harness();
    await replicas.bootstrap(100);

    const projected = replicas.projectBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
    });

    expect(projected.blockNumber).to.equal(101);
    expect((await projected.quoteExactInput("pancake", "unused", 1n)).amountOut).to.equal(
      101n,
    );
    expect(replicas.status().blockNumber).to.equal(100);
  });

  it("commits an observed block without reading either pool again", async function () {
    const { replicas, calls } = harness();
    await replicas.bootstrap(100);

    const result = await replicas.commitBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
    });

    expect(result).to.include({ mode: "commitBlock", blockNumber: 101 });
    expect(replicas.status()).to.include({ blockNumber: 101, blockHash: "0x101" });
    expect(calls.updates).to.deep.equal([]);
  });
});
