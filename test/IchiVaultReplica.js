import { expect } from "chai";

import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";

const block = (number, hash, parentHash, timestamp = 1_000 + number) => ({
  number,
  hash,
  parentHash,
  timestamp,
});

const vaultSpec = Object.freeze({
  vaultAddress: "0x0000000000000000000000000000000000000010",
  sourcePoolAddress: "0x0000000000000000000000000000000000000020",
  sourcePluginAddress: "0x0000000000000000000000000000000000000030",
  sourcePluginBeaconAddress: "0x0000000000000000000000000000000000000031",
  expectedSourcePluginImplementationAddress:
    "0x0000000000000000000000000000000000000032",
  token0Address: "0x0000000000000000000000000000000000000040",
  token1Address: "0x0000000000000000000000000000000000000050",
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

function harness({ blocks, failAt, dirtyAt, spec = vaultSpec } = {}) {
  const chain =
    blocks ??
    new Map([
      [100, block(100, "0x100", "0x099")],
      [101, block(101, "0x101", "0x100")],
      [102, block(102, "0x102", "0x101")],
    ]);
  const calls = { loads: [], updates: [], feeRefreshes: [] };
  const provider = {
    async getBlock(tag) {
      if (tag === "latest") return chain.get(Math.max(...chain.keys()));
      return chain.get(Number(tag)) ?? null;
    },
  };
  const loadSnapshot = async ({ blockTag }) => {
    const chainBlock = chain.get(Number(blockTag));
    calls.loads.push(Number(blockTag));
    return Object.freeze({
      vaultAddress: spec.vaultAddress,
      sourcePoolAddress: spec.sourcePoolAddress,
      sourcePluginAddress: spec.sourcePluginAddress,
      sourcePluginBeaconAddress: spec.sourcePluginBeaconAddress ?? null,
      sourcePluginCodeHash: spec.expectedSourcePluginCodeHash ?? null,
      token0: spec.token0Address,
      token1: spec.token1Address,
      blockNumber: chainBlock.number,
      blockHash: chainBlock.hash,
      parentHash: chainBlock.parentHash,
      blockTimestamp: chainBlock.timestamp,
      spotTick: chainBlock.number,
      twapTick: chainBlock.number - 1,
      auxTwapTick: chainBlock.number - 2,
    });
  };
  const readBlockUpdate = async ({ block: chainBlock }) => {
    calls.updates.push(chainBlock.number);
    if (failAt === chainBlock.number) throw new Error("simulated update failure");
    return chainBlock;
  };
  const applyBlock = (snapshot, chainBlock) =>
    Object.freeze({
      ...snapshot,
      blockNumber: chainBlock.number,
      blockHash: chainBlock.hash,
      parentHash: chainBlock.parentHash,
      spotTick: chainBlock.number,
      feeAccrualDirty: chainBlock.number === dirtyAt,
    });
  const refreshFeeAccrual = async ({ snapshot, blockTag }) => {
    calls.feeRefreshes.push(Number(blockTag));
    return Object.freeze({
      ...snapshot,
      feeAccrualDirty: false,
      refreshedFeeBlock: Number(blockTag),
    });
  };
  const quote = (snapshot, deposit1) => ({
    blockNumber: snapshot.blockNumber,
    deposit1,
  });
  const replica = new IchiVaultReplica({
    provider,
    vaultSpec: spec,
    loadSnapshot,
    readBlockUpdate,
    applyBlock,
    quote,
    refreshFeeAccrual,
  });
  return { replica, calls };
}

describe("ICHI Vault replica service", function () {
  it("accepts a direct plugin identity without a beacon", async function () {
    const spec = {
      ...vaultSpec,
      sourcePluginBeaconAddress: undefined,
      expectedSourcePluginImplementationAddress: undefined,
      expectedSourcePluginCodeHash: `0x${"11".repeat(32)}`,
    };
    const { replica } = harness({ spec });

    await replica.bootstrap(100);

    expect(replica.readView().snapshot).to.include({
      sourcePluginBeaconAddress: null,
      sourcePluginCodeHash: spec.expectedSourcePluginCodeHash,
    });
  });

  it("rejects an incomplete or ambiguous plugin identity", function () {
    expect(
      () =>
        harness({
          spec: {
            ...vaultSpec,
            expectedSourcePluginImplementationAddress: undefined,
          },
        }),
    ).to.throw("exactly one complete plugin identity");
    expect(
      () =>
        harness({
          spec: {
            ...vaultSpec,
            expectedSourcePluginCodeHash: `0x${"22".repeat(32)}`,
          },
        }),
    ).to.throw("exactly one complete plugin identity");
  });

  it("publishes one immutable generation after sequential updates", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);
    const oldView = replica.readView();

    const result = await replica.syncTo(102);
    const currentView = replica.readView();

    expect(result).to.include({
      mode: "incremental",
      blocksApplied: 2,
      blockNumber: 102,
    });
    expect(calls.updates).to.deep.equal([101, 102]);
    expect(oldView.blockNumber).to.equal(100);
    expect(currentView.blockNumber).to.equal(102);
    expect(oldView.quoteImmediateExit(7n)).to.deep.equal({
      blockNumber: 100,
      deposit1: 7n,
    });
    expect(currentView.quoteImmediateExit(7n)).to.deep.equal({
      blockNumber: 102,
      deposit1: 7n,
    });
  });

  it("reloads instead of publishing a failed incremental state", async function () {
    const { replica, calls } = harness({ failAt: 101 });
    await replica.bootstrap(100);
    const oldView = replica.readView();

    const result = await replica.syncTo(101);

    expect(result).to.include({
      mode: "reload",
      reason: "incremental-update-failed",
      blockNumber: 101,
    });
    expect(oldView.blockNumber).to.equal(100);
    expect(replica.readView().blockNumber).to.equal(101);
    expect(calls.loads).to.deep.equal([100, 101]);
  });

  it("serializes concurrent block updates", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);

    const [first, second] = await Promise.all([
      replica.syncTo(101),
      replica.syncTo(102),
    ]);

    expect(first).to.include({ mode: "incremental", blockNumber: 101 });
    expect(second).to.include({ mode: "incremental", blockNumber: 102 });
    expect(calls.updates).to.deep.equal([101, 102]);
    expect(replica.status().blockNumber).to.equal(102);
  });

  it("projects a pending block without changing the canonical snapshot", async function () {
    const { replica } = harness();
    await replica.bootstrap(100);

    const projected = replica.projectBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
    });

    expect(projected.blockNumber).to.equal(101);
    expect(projected.quoteImmediateExit(3n)).to.deep.equal({
      blockNumber: 101,
      deposit1: 3n,
    });
    expect(replica.status().blockNumber).to.equal(100);
  });

  it("commits an observed block without reading it again", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);

    const result = await replica.commitBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
    });

    expect(result).to.include({ mode: "commitBlock", blockNumber: 101 });
    expect(replica.status()).to.include({ blockNumber: 101, blockHash: "0x101" });
    expect(calls.updates).to.deep.equal([]);
  });

  it("refreshes LP fee evidence before publishing a dirty canonical block", async function () {
    const { replica, calls } = harness({ dirtyAt: 101 });
    await replica.bootstrap(100);

    const result = await replica.commitBlock({
      block: block(101, "0x101", "0x100"),
      logs: [],
    });

    expect(result).to.include({ mode: "commitBlock", blockNumber: 101 });
    expect(calls.feeRefreshes).to.deep.equal([101]);
    expect(replica.readView().snapshot).to.include({
      feeAccrualDirty: false,
      refreshedFeeBlock: 101,
    });
  });
});
