import { expect } from "chai";

import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";

const block = (number, hash) => ({ number, hash });

function childReplica({ kind, failAt, wrongHashAt, calls, delayAt } = {}) {
  let identity = null;
  const update = async (blockNumber, method, details = {}) => {
    calls.push({ kind, method, blockNumber, ...details });
    if (delayAt === blockNumber) await new Promise((resolve) => setTimeout(resolve, 10));
    if (failAt === blockNumber) throw new Error(`${kind} unavailable`);
    identity = {
      number: blockNumber,
      hash: wrongHashAt === blockNumber ? "0xwrong" : `0x${blockNumber}`,
    };
    return identity;
  };
  const viewFor = (captured) => {
    if (kind === "vault") {
      return Object.freeze({
        blockNumber: captured.number,
        blockHash: captured.hash,
        snapshot: Object.freeze({
          token0: TOKEN0,
          token1: TOKEN1,
          generation: captured.number,
        }),
        quoteImmediateExit: (amount) => ({ generation: captured.number, amount }),
      });
    }
    return Object.freeze({
      blockNumber: captured.number,
      blockHash: captured.hash,
      pools: Object.freeze([
        Object.freeze({
          id: "pancake",
          token0: Object.freeze({ address: TOKEN1 }),
          token1: Object.freeze({ address: TOKEN0 }),
        }),
      ]),
      quoteExactInput: (poolId, tokenIn, amountIn) => ({
        generation: captured.number,
        poolId,
        tokenIn,
        amountIn,
      }),
      createQuoteSession() {
        let calls = 0n;
        return Object.freeze({
          quoteExactInput(poolId, tokenIn, amountIn) {
            calls += 1n;
            return {
              generation: captured.number,
              poolId,
              tokenIn,
              amountIn,
              amountOut: amountIn + calls,
            };
          },
        });
      },
    });
  };
  return {
    bootstrap(blockNumber) {
      return update(blockNumber, "bootstrap");
    },
    syncTo(blockNumber) {
      return update(blockNumber, "syncTo");
    },
    commitBlock({ block: committedBlock, feePipsByPool }) {
      return update(Number(committedBlock.number), "commitBlock", {
        feePipsByPool,
      });
    },
    readView() {
      return viewFor(identity);
    },
    projectBlock({ block: projectedBlock }) {
      return viewFor({
        number: Number(projectedBlock.number),
        hash: projectedBlock.hash,
      });
    },
  };
}

function harness(options = {}) {
  const calls = [];
  const reads = [];
  const chain = new Map([
    [100, block(100, "0x100")],
    [101, block(101, "0x101")],
    [102, block(102, "0x102")],
  ]);
  const provider = {
    async getBlock(tag) {
      reads.push(tag);
      if (tag === "latest") return chain.get(102);
      return chain.get(Number(tag)) ?? null;
    },
  };
  const replica = new IchiExitMarketReplicaSet({
    provider,
    vaultReplica: childReplica({ kind: "vault", calls, ...options.vault }),
    exitPoolsReplica: childReplica({ kind: "pools", calls, ...options.pools }),
  });
  return { replica, calls, chain, reads };
}

async function expectRejection(promise, message) {
  let failure;
  try {
    await promise;
  } catch (error) {
    failure = error;
  }
  expect(failure).to.be.instanceOf(Error);
  expect(failure.message).to.equal(message);
}

describe("ICHI exit-market replica set", function () {
  it("publishes one coherent generation and keeps captured views stable", async function () {
    const { replica } = harness();
    await replica.bootstrap(100);
    const oldView = replica.readView();

    const result = await replica.syncTo(101);
    const currentView = replica.readView();

    expect(result).to.deep.equal({ mode: "syncTo", blockNumber: 101, blockHash: "0x101" });
    expect(oldView.blockNumber).to.equal(100);
    expect(oldView.quoteImmediateExit(7n)).to.deep.equal({ generation: 100, amount: 7n });
    expect(currentView.blockNumber).to.equal(101);
    expect(currentView.quoteExactInput("pancake", TOKEN0, 8n)).to.include({
      generation: 101,
      amountIn: 8n,
    });
    expect(currentView.quotePoolExactInput("pancake", TOKEN1, 9n)).to.include({
      generation: 101,
      amountIn: 9n,
    });
  });

  it("quotes forward and reverse routes through one isolated session", async function () {
    const { replica } = harness();
    await replica.bootstrap(100);
    const view = replica.readView();
    const session = view.createQuoteSession();

    const forward = await session.quoteExactInput("pancake", TOKEN0, 8n);
    const reverse = await session.quoteExactInput("pancake", TOKEN1, 9n);

    expect(forward).to.include({ tokenIn: TOKEN0.toLowerCase(), amountOut: 9n });
    expect(reverse).to.include({ tokenIn: TOKEN1.toLowerCase(), amountOut: 11n });
  });

  it("does not publish a partial child update", async function () {
    const { replica } = harness({ pools: { failAt: 101 } });
    await replica.bootstrap(100);
    const oldView = replica.readView();

    await expectRejection(
      replica.syncTo(101),
      "failed to update coherent market replicas: exit pools: pools unavailable",
    );

    expect(replica.status()).to.include({ ready: true, blockNumber: 100 });
    expect(replica.readView().blockHash).to.equal(oldView.blockHash);
    expect(replica.readView().quoteImmediateExit(9n)).to.deep.equal(
      oldView.quoteImmediateExit(9n),
    );
  });

  it("rejects a mismatched child block identity", async function () {
    const { replica } = harness({ vault: { wrongHashAt: 100 } });

    await expectRejection(
      replica.bootstrap(100),
      "Vault replica is not at the confirmed market block identity",
    );
    expect(replica.status()).to.deep.equal({ ready: false });
  });

  it("uses a supplied header without an extra provider read", async function () {
    const { replica, reads } = harness();

    await replica.bootstrap({ number: 100, hash: "0x100" });

    expect(replica.status()).to.include({ blockNumber: 100, blockHash: "0x100" });
    expect(reads).to.deep.equal([]);
  });

  it("projects a pending child block without publishing it", async function () {
    const { replica } = harness();
    await replica.bootstrap(100);

    const pending = replica.projectBlock({
      block: {
        number: 101,
        hash: "0x101",
        parentHash: "0x100",
        timestamp: 1_101,
      },
      logs: [],
    });

    expect(pending.blockNumber).to.equal(101);
    expect(pending.quoteImmediateExit(4n)).to.deep.equal({
      generation: 101,
      amount: 4n,
    });
    expect(replica.status().blockNumber).to.equal(100);
  });

  it("commits one observed block through both child replicas", async function () {
    const { replica, calls, reads } = harness();
    await replica.bootstrap(100);

    const result = await replica.commitBlock({
      block: {
        number: 101,
        hash: "0x101",
        parentHash: "0x100",
        timestamp: 1_101,
      },
      logs: [],
    });

    expect(result).to.deep.equal({
      mode: "commitBlock",
      blockNumber: 101,
      blockHash: "0x101",
    });
    expect(replica.status().blockNumber).to.equal(101);
    expect(calls.slice(-2).map(({ method }) => method)).to.deep.equal([
      "commitBlock",
      "commitBlock",
    ]);
    expect(reads).to.deep.equal([100]);
  });

  it("forwards refreshed pool fees only to the exit-pool replica", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);
    const fees = new Map([["aerodrome", 85]]);

    await replica.commitBlock({
      block: {
        number: 101,
        hash: "0x101",
        parentHash: "0x100",
        timestamp: 1_101,
      },
      logs: [],
      feePipsByPool: fees,
    });

    expect(calls.slice(-2)).to.deep.include({
      kind: "pools",
      method: "commitBlock",
      blockNumber: 101,
      feePipsByPool: fees,
    });
    expect(calls.slice(-2).find(({ kind }) => kind === "vault").feePipsByPool)
      .to.equal(undefined);
  });

  it("serializes concurrent updates", async function () {
    const { replica, calls } = harness();
    await replica.bootstrap(100);

    const [first, second] = await Promise.all([replica.syncTo(101), replica.syncTo(102)]);

    expect(first.blockNumber).to.equal(101);
    expect(second.blockNumber).to.equal(102);
    expect(replica.status()).to.include({ blockNumber: 102, poolCount: 1 });
    expect(calls.map(({ kind, blockNumber }) => `${kind}:${blockNumber}`)).to.deep.equal([
      "vault:100",
      "pools:100",
      "vault:101",
      "pools:101",
      "vault:102",
      "pools:102",
    ]);
  });
});
