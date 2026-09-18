import { expect } from "chai";

import { createExitPoolReplicaSet } from "../src/app/services/createExitPoolReplicaSet.js";
import { MixedExitPoolReplicaSet } from "../src/app/services/mixedExitPoolReplicaSet.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";

function childReplica({ model, poolId, failAt = null, hashFor = (number) => `0x${number}` }) {
  let identity = null;
  const view = (captured) =>
    Object.freeze({
      blockNumber: captured.number,
      blockHash: captured.hash,
      pools: Object.freeze([
        Object.freeze({
          id: poolId,
          token0: Object.freeze({ address: TOKEN0 }),
          token1: Object.freeze({ address: TOKEN1 }),
        }),
      ]),
      quoteExactInput(id, tokenIn, amountIn) {
        return { model, id, tokenIn, amountIn, blockNumber: captured.number };
      },
      createQuoteSession() {
        let calls = 0;
        return Object.freeze({
          quoteExactInput(id, tokenIn, amountIn) {
            calls += 1;
            return { model, id, tokenIn, amountIn, calls };
          },
        });
      },
    });
  const update = async (argument) => {
    const number = Number(argument?.block?.number ?? argument?.number ?? argument);
    if (number === failAt) throw new Error(`${model} unavailable`);
    identity = { number, hash: hashFor(number) };
  };
  return {
    bootstrap: update,
    syncTo: update,
    commitBlock: update,
    readView() {
      return view(identity);
    },
    projectBlock({ block }) {
      return view({ number: Number(block.number), hash: block.hash });
    },
  };
}

function mixed(options = {}) {
  return new MixedExitPoolReplicaSet({
    replicas: [
      {
        model: "concentrated-liquidity",
        replica: childReplica({
          model: "concentrated-liquidity",
          poolId: "v3",
          ...options.concentrated,
        }),
      },
      {
        model: "volatile-constant-product",
        replica: childReplica({
          model: "volatile-constant-product",
          poolId: "classic",
          ...options.constantProduct,
        }),
      },
    ],
  });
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

describe("mixed exit-pool replica set", function () {
  it("publishes one block identity and dispatches quotes to each curve model", async function () {
    const replica = mixed();
    await replica.bootstrap(100);
    const view = replica.readView();

    expect(view.pools.map(({ id, model }) => ({ id, model }))).to.deep.equal([
      { id: "v3", model: "concentrated-liquidity" },
      { id: "classic", model: "volatile-constant-product" },
    ]);
    expect(view.quoteExactInput("v3", TOKEN0, 7n)).to.include({
      model: "concentrated-liquidity",
      blockNumber: 100,
    });
    expect(view.quoteExactInput("classic", TOKEN1, 8n)).to.include({
      model: "volatile-constant-product",
      blockNumber: 100,
    });
  });

  it("keeps independent sequential state for each curve owner", async function () {
    const replica = mixed();
    await replica.bootstrap(100);
    const session = replica.readView().createQuoteSession();

    expect(session.quoteExactInput("v3", TOKEN0, 1n)).to.include({ calls: 1 });
    expect(session.quoteExactInput("classic", TOKEN0, 1n)).to.include({ calls: 1 });
    expect(session.quoteExactInput("v3", TOKEN1, 1n)).to.include({ calls: 2 });
  });

  it("keeps the published generation when one curve model fails to advance", async function () {
    const replica = mixed({ constantProduct: { failAt: 101 } });
    await replica.bootstrap(100);
    const oldView = replica.readView();

    await expectRejection(
      replica.syncTo(101),
      "failed to update mixed exit-pool replicas: volatile-constant-product: volatile-constant-product unavailable",
    );
    expect(replica.readView()).to.equal(oldView);
    expect(replica.status()).to.include({ blockNumber: 100, poolCount: 2 });
  });

  it("projects both curve models without publishing the pending block", async function () {
    const replica = mixed();
    await replica.bootstrap(100);

    const projected = replica.projectBlock({
      block: { number: 101, hash: "0x101", parentHash: "0x100" },
      logs: [],
    });

    expect(projected.blockNumber).to.equal(101);
    expect(projected.quoteExactInput("classic", TOKEN0, 9n)).to.include({
      blockNumber: 101,
    });
    expect(replica.status().blockNumber).to.equal(100);
  });

  it("rejects child views from different block identities", async function () {
    const replica = mixed({
      constantProduct: { hashFor: (number) => `0xwrong${number}` },
    });
    await expectRejection(
      replica.bootstrap(100),
      "mixed exit-pool replicas have mismatched block identities",
    );
    expect(replica.status()).to.deep.equal({ ready: false });
  });

  it("is selected by the market factory only when curve models differ", function () {
    const replica = createExitPoolReplicaSet({
      provider: { getBlock() {} },
      pools: [
        {
          id: "v3",
          poolAddress: "0x0000000000000000000000000000000000000010",
          protocol: "uniswap-v3",
        },
        {
          id: "classic",
          model: "volatile-constant-product",
          poolAddress: "0x0000000000000000000000000000000000000020",
          protocol: "aerodrome-classic",
        },
      ],
    });
    expect(replica).to.be.instanceOf(MixedExitPoolReplicaSet);
  });
});
