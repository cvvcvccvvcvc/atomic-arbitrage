import { expect } from "chai";
import { Interface } from "ethers";

import { decodeConcentratedLiquidityLog } from "../src/adapters/evm/concentratedLiquidityLogDecoder.js";
import {
  amountsForConcentratedLiquidity,
  quoteConcentratedLiquidityExactInput,
} from "../src/domain/concentratedLiquidity.js";
import { applyConcentratedLiquidityBlock } from "../src/domain/concentratedLiquidityState.js";
import { optimizeTwoPoolSplit } from "../src/domain/twoPoolSplitOptimizer.js";

function snapshot() {
  return {
    blockNumber: 10,
    blockHash: "0x10",
    parentHash: "0x09",
    tickSpacing: 10,
    tick: 5,
    liquidity: 1_000n,
    feePips: 100,
    bitmaps: new Map([[0, 0n]]),
    ticks: new Map(),
  };
}

describe("concentrated-liquidity state", function () {
  it("invalidates a proxy pool generation when its implementation changes", function () {
    const iface = new Interface(["event Upgraded(address indexed implementation)"]);
    const event = iface.encodeEventLog(iface.getEvent("Upgraded"), [
      "0x0000000000000000000000000000000000000001",
    ]);
    const decoded = decodeConcentratedLiquidityLog({
      topics: event.topics,
      data: event.data,
      transactionIndex: 1,
      logIndex: 2,
    });

    expect(decoded).to.include({ kind: "invalidate" });
    expect(() =>
      applyConcentratedLiquidityBlock(snapshot(), {
        number: 11,
        hash: "0x11",
        parentHash: "0x10",
        feePips: 100,
        events: [decoded],
      }),
    ).to.throw("unsupported pool event invalidate");
  });

  it("values an empty position as zero without requiring initialized bounds", function () {
    expect(amountsForConcentratedLiquidity(0n, 0n, 0n, 0n)).to.deep.equal({
      amount0: 0n,
      amount1: 0n,
    });
  });

  it("applies in-range mint and burn changes to ticks and active liquidity", function () {
    const afterMint = applyConcentratedLiquidityBlock(snapshot(), {
      number: 11,
      hash: "0x11",
      parentHash: "0x10",
      feePips: 120,
      events: [
        {
          kind: "mint",
          tickLower: 0,
          tickUpper: 10,
          liquidity: 100n,
          transactionIndex: 0,
          logIndex: 0,
        },
      ],
    });

    expect(afterMint.liquidity).to.equal(1_100n);
    expect(afterMint.ticks.get(0)).to.deep.equal({
      liquidityGross: 100n,
      liquidityNet: 100n,
    });
    expect(afterMint.ticks.get(10)).to.deep.equal({
      liquidityGross: 100n,
      liquidityNet: -100n,
    });
    expect(afterMint.bitmaps.get(0)).to.equal(3n);
    expect(afterMint.feePips).to.equal(120);

    const afterBurn = applyConcentratedLiquidityBlock(afterMint, {
      number: 12,
      hash: "0x12",
      parentHash: "0x11",
      feePips: 100,
      events: [
        {
          kind: "burn",
          tickLower: 0,
          tickUpper: 10,
          liquidity: 100n,
          transactionIndex: 0,
          logIndex: 0,
        },
      ],
    });
    expect(afterBurn.liquidity).to.equal(1_000n);
    expect(afterBurn.ticks.size).to.equal(0);
    expect(afterBurn.bitmaps.get(0)).to.equal(0n);
  });

  it("uses raw tick bitmap resolution for Algebra Integral liquidity changes", function () {
    const algebra = {
      ...snapshot(),
      tickSpacing: 60,
      bitmapTickSpacing: 1,
      tick: -224_874,
      liquidity: 2_000n,
      bitmaps: new Map([[-878, 1n << 128n]]),
      ticks: new Map([
        [-224_640, { liquidityGross: 1_000n, liquidityNet: -1_000n }],
      ]),
    };
    const afterBurn = applyConcentratedLiquidityBlock(algebra, {
      number: 11,
      hash: "0x11",
      parentHash: "0x10",
      feePips: 100,
      events: [
        {
          kind: "burn",
          tickLower: -229_320,
          tickUpper: -224_640,
          liquidity: 1_000n,
          transactionIndex: 0,
          logIndex: 0,
        },
      ],
    });

    expect(afterBurn.ticks.has(-224_640)).to.equal(false);
    expect(afterBurn.bitmaps.get(-878)).to.equal(0n);
    expect(afterBurn.ignoredBoundaryChanges).to.equal(1);
    expect(afterBurn.liquidity).to.equal(1_000n);
  });

  it("rejects a block gap or reorg instead of quoting stale state", function () {
    expect(() =>
      applyConcentratedLiquidityBlock(snapshot(), {
        number: 12,
        hash: "0x12",
        parentHash: "0x10",
        feePips: 100,
        events: [],
      }),
    ).to.throw("non-sequential block");
    expect(() =>
      applyConcentratedLiquidityBlock(snapshot(), {
        number: 11,
        hash: "0x11",
        parentHash: "0xwrong",
        feePips: 100,
        events: [],
      }),
    ).to.throw("parent hash mismatch");
  });

  it("normalizes Aerodrome, Pancake and Hydrex Swap events", function () {
    const iface = new Interface([
      "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
      "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)",
      "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 overrideFee, uint24 pluginFee)",
    ]);
    const values = [
      "0x0000000000000000000000000000000000000001",
      "0x0000000000000000000000000000000000000002",
      5n,
      -10n,
      123n,
      456n,
      -7,
    ];
    const decode = (signature, extraValues = []) => {
      const encoded = iface.encodeEventLog(iface.getEvent(signature), [
        ...values,
        ...extraValues,
      ]);
      return decodeConcentratedLiquidityLog({
        topics: encoded.topics,
        data: encoded.data,
        transactionIndex: 2,
        index: 3,
      });
    };
    const expected = {
      kind: "swap",
      sqrtPriceX96: 123n,
      liquidity: 456n,
      tick: -7,
      transactionIndex: 2,
      logIndex: 3,
    };
    expect(
      decode("Swap(address,address,int256,int256,uint160,uint128,int24)"),
    ).to.deep.equal(expected);
    expect(
      decode(
        "Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)",
        [8n, 9n],
      ),
    ).to.deep.equal(expected);
    expect(
      decode(
        "Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)",
        [8n, 9n],
      ),
    ).to.deep.equal(expected);
  });

  it("normalizes a Ramses indexed-position Mint event", function () {
    const iface = new Interface([
      "event Mint(address sender, address indexed owner, uint256 index, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
    ]);
    const encoded = iface.encodeEventLog(iface.getEvent("Mint"), [
      "0x0000000000000000000000000000000000000001",
      "0x0000000000000000000000000000000000000002",
      297_118n,
      7,
      8,
      1_710_973_942_528_000n,
      1n,
      2n,
    ]);

    expect(
      decodeConcentratedLiquidityLog({
        topics: encoded.topics,
        data: encoded.data,
        transactionIndex: 3,
        logIndex: 4,
      }),
    ).to.deep.equal({
      kind: "mint",
      tickLower: 7,
      tickUpper: 8,
      liquidity: 1_710_973_942_528_000n,
      owner: "0x0000000000000000000000000000000000000002",
      transactionIndex: 3,
      logIndex: 4,
    });
  });

  it("fails closed when a quote reaches an unloaded bitmap word", async function () {
    const incomplete = {
      chainId: 8453,
      poolAddress: "0x0000000000000000000000000000000000000003",
      token0: {
        address: "0x0000000000000000000000000000000000000001",
        decimals: 18,
      },
      token1: {
        address: "0x0000000000000000000000000000000000000002",
        decimals: 6,
      },
      tickSpacing: 1,
      feePips: 100,
      sqrtPriceX96: 1n << 96n,
      tick: 0,
      liquidity: 1_000_000n,
      bitmaps: new Map([[0, 0n]]),
      ticks: new Map(),
    };
    let failure;
    try {
      await quoteConcentratedLiquidityExactInput(
        incomplete,
        incomplete.token0.address,
        1_000_000n,
      );
    } catch (error) {
      failure = error;
    }
    expect(failure?.name).to.equal("IncompleteTickSnapshot");
    expect(failure?.maximumAmountIn).to.be.a("bigint");
    expect(failure.maximumAmountIn).to.be.at.least(0n);
  });
});

describe("two-pool split optimizer", function () {
  const quoteA = async (amount) => 120n * amount - amount * amount;
  const quoteB = async (amount) => 100n * amount - amount * amount;

  it("finds the concave optimum with logarithmic quote count", async function () {
    const result = await optimizeTwoPoolSplit({
      totalInput: 60n,
      quoteA,
      quoteB,
      inputResolution: 1n,
      minimumSplitImprovement: 1n,
    });
    expect(result.optimum.amountA).to.equal(35n);
    expect(result.optimum.amountB).to.equal(25n);
    expect(result.improvement).to.equal(1_250n);
    expect(result.splitAccepted).to.equal(true);
    expect(result.quoteCalls).to.be.lessThan(40);
  });

  it("keeps the best single route when the split increment is not met", async function () {
    const result = await optimizeTwoPoolSplit({
      totalInput: 60n,
      quoteA,
      quoteB,
      inputResolution: 1n,
      minimumSplitImprovement: 1_251n,
    });
    expect(result.splitAccepted).to.equal(false);
    expect(result.selected.amountA).to.equal(60n);
    expect(result.selected.amountB).to.equal(0n);
  });
});
