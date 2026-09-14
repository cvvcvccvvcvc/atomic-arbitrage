import { expect } from "chai";
import { Interface } from "ethers";

import { decodeConstantProductLog } from "../src/adapters/evm/constantProductLogDecoder.js";
import { constantProductFeeReader } from "../src/adapters/evm/constantProductFeeReader.js";
import { quoteConstantProductExactInput } from "../src/domain/constantProduct.js";
import { applyConstantProductBlock } from "../src/domain/constantProductState.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";
const POOL = "0x0000000000000000000000000000000000000010";
const FACTORY = "0x0000000000000000000000000000000000000020";

function snapshot() {
  return {
    model: "volatile-constant-product",
    protocol: "hydrex-classic",
    poolAddress: POOL,
    blockNumber: 100,
    blockHash: "0x100",
    parentHash: "0x099",
    token0: { address: TOKEN0, decimals: 18 },
    token1: { address: TOKEN1, decimals: 6 },
    reserve0: 100_000n,
    reserve1: 50_000n,
    stable: false,
    feePips: 1_800,
  };
}

describe("constant-product local state", function () {
  it("normalizes Hydrex and Aerodrome Classic fee units into pips", function () {
    const hydrex = constantProductFeeReader({
      poolAddress: POOL,
      feeMode: "hydrex-classic",
    });
    const aerodrome = constantProductFeeReader({
      poolAddress: POOL,
      feeMode: "aerodrome-classic",
      feeSourceAddress: FACTORY,
    });

    expect(hydrex.target).to.equal(POOL);
    expect(hydrex.args).to.deep.equal([]);
    expect(hydrex.normalize(180n)).to.equal(1_800);
    expect(aerodrome.target).to.equal(FACTORY);
    expect(aerodrome.args).to.deep.equal([POOL, false]);
    expect(aerodrome.normalize(30n)).to.equal(3_000);
  });

  it("matches Hydrex volatile fee rounding in either direction", function () {
    const state = snapshot();
    const forward = quoteConstantProductExactInput(state, TOKEN0, 10_000n);
    const reverse = quoteConstantProductExactInput(state, TOKEN1, 10_000n);

    const net = 10_000n - (10_000n * 1_800n) / 1_000_000n;
    expect(forward).to.include({
      feeAmount: 18n,
      amountInAfterFee: net,
      amountOut: (net * state.reserve1) / (state.reserve0 + net),
    });
    expect(reverse.amountOut).to.equal(
      (net * state.reserve0) / (state.reserve1 + net),
    );
  });

  it("decodes Sync and applies the last ordered reserves without mutating the snapshot", function () {
    const iface = new Interface(["event Sync(uint256 reserve0, uint256 reserve1)"]);
    const encoded = iface.encodeEventLog(iface.getEvent("Sync"), [120_000n, 40_000n]);
    const event = decodeConstantProductLog({
      address: POOL,
      topics: encoded.topics,
      data: encoded.data,
      transactionIndex: 2,
      index: 3,
    });
    const before = snapshot();
    const after = applyConstantProductBlock(before, {
      number: 101,
      hash: "0x101",
      parentHash: "0x100",
      feePips: 2_000,
      events: [event],
    });

    expect(after).to.include({
      blockNumber: 101,
      blockHash: "0x101",
      reserve0: 120_000n,
      reserve1: 40_000n,
      feePips: 2_000,
    });
    expect(before).to.include({ reserve0: 100_000n, reserve1: 50_000n });
  });

  it("rejects gaps and non-volatile snapshots", function () {
    expect(() =>
      applyConstantProductBlock(snapshot(), {
        number: 102,
        hash: "0x102",
        parentHash: "0x101",
        feePips: 1_800,
        events: [],
      }),
    ).to.throw("non-sequential block");
    expect(() =>
      quoteConstantProductExactInput({ ...snapshot(), stable: true }, TOKEN0, 1n),
    ).to.throw("is not a volatile constant-product pool");
  });
});
