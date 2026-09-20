import { expect } from "chai";
import { Interface } from "ethers";

import { decodeConstantProductLog } from "../src/adapters/evm/constantProductLogDecoder.js";
import { constantProductFeeReader } from "../src/adapters/evm/constantProductFeeReader.js";
import { quoteConstantProductExactInput } from "../src/domain/constantProduct.js";
import { quoteSolidlyStableExactInput } from "../src/domain/solidlyStable.js";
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
  it("normalizes dynamic fees and accepts a reviewed fixed fee", function () {
    const hydrex = constantProductFeeReader({
      poolAddress: POOL,
      feeMode: "hydrex-classic",
    });
    const aerodrome = constantProductFeeReader({
      poolAddress: POOL,
      feeMode: "aerodrome-classic",
      feeSourceAddress: FACTORY,
    });
    const fixed = constantProductFeeReader({
      poolAddress: POOL,
      feeMode: "fixed",
      fixedFeePips: 3_000,
    });

    expect(hydrex.target).to.equal(POOL);
    expect(hydrex.args).to.deep.equal([]);
    expect(hydrex.normalize(180n)).to.equal(1_800);
    expect(aerodrome.target).to.equal(FACTORY);
    expect(aerodrome.args).to.deep.equal([POOL, false]);
    expect(aerodrome.normalize(30n)).to.equal(3_000);
    expect(fixed).to.include({ target: null, fixedFeePips: 3_000 });
  });

  it("deducts a token transfer fee before the pool fee and price impact", function () {
    const state = {
      ...snapshot(),
      inputTransferFeeToken: TOKEN1,
      inputTransferFeePips: 10_000,
    };
    const quote = quoteConstantProductExactInput(state, TOKEN1, 10_000n);
    const received = 9_900n;
    const afterPoolFee = received - (received * 1_800n) / 1_000_000n;

    expect(quote).to.include({
      transferFeeAmount: 100n,
      amountInReceived: received,
      amountInAfterFee: afterPoolFee,
      reserve1After: state.reserve1 + received,
      amountOut:
        (afterPoolFee * state.reserve0) / (state.reserve1 + afterPoolFee),
    });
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

  it("matches the reviewed Sonic Solidly stable pool in both directions", function () {
    const state = {
      ...snapshot(),
      model: "solidly-stable",
      poolAddress: "0xcfe67b6c7b65c8d038e666b3241a161888b7f2b0",
      token0: { address: TOKEN0, decimals: 18 },
      token1: { address: TOKEN1, decimals: 18 },
      reserve0: 200_241_906_098_500_528_514_939n,
      reserve1: 212_304_261_917_506_402_405_728n,
      stable: true,
      feePips: 100,
    };

    expect(quoteSolidlyStableExactInput(state, TOKEN0, 10n ** 18n).amountOut).to.equal(
      999_949_976_765_490_212n,
    );
    expect(quoteSolidlyStableExactInput(state, TOKEN1, 10n ** 18n).amountOut).to.equal(
      999_850_000_871_291_460n,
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

  it("decodes Uniswap V2 Sync and live sell-tax changes", function () {
    const syncInterface = new Interface([
      "event Sync(uint112 reserve0, uint112 reserve1)",
    ]);
    const taxInterface = new Interface([
      "event ProjectTaxBasisPointsChanged(uint256,uint256,uint256,uint256)",
    ]);
    const sync = syncInterface.encodeEventLog(syncInterface.getEvent("Sync"), [
      130_000n,
      30_000n,
    ]);
    const tax = taxInterface.encodeEventLog(
      taxInterface.getEvent("ProjectTaxBasisPointsChanged"),
      [100n, 50n, 100n, 75n],
    );
    const state = {
      ...snapshot(),
      inputTransferFeeToken: TOKEN1,
      inputTransferFeeConfiguredPips: 10_000,
      inputTransferFeeEnabled: true,
      inputTransferFeePips: 10_000,
    };
    const events = [
      decodeConstantProductLog(
        { topics: sync.topics, data: sync.data, index: 0 },
        state,
      ),
      decodeConstantProductLog(
        { topics: tax.topics, data: tax.data, index: 1 },
        state,
      ),
    ];
    const after = applyConstantProductBlock(state, {
      number: 101,
      hash: "0x101",
      parentHash: "0x100",
      feePips: 3_000,
      events,
    });

    expect(after).to.include({
      reserve0: 130_000n,
      reserve1: 30_000n,
      inputTransferFeeConfiguredPips: 7_500,
      inputTransferFeePips: 7_500,
    });
  });

  it("ignores unrelated logs while transfer-fee tracking is enabled", function () {
    const unrelatedInterface = new Interface(["event Unrelated(uint256 value)"]);
    const unrelated = unrelatedInterface.encodeEventLog(
      unrelatedInterface.getEvent("Unrelated"),
      [1n],
    );

    expect(
      decodeConstantProductLog(
        { topics: unrelated.topics, data: unrelated.data, index: 0 },
        { ...snapshot(), inputTransferFeeToken: TOKEN1 },
      ),
    ).to.equal(null);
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
