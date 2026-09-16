import { expect } from "chai";
import { Interface } from "ethers";

import { decodeIchiVaultStateLog } from "../src/adapters/evm/ichiVaultLogDecoder.js";
import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../src/domain/concentratedLiquidity.js";
import {
  InvalidIchiVaultSnapshot,
  applyIchiVaultBlock,
  consultLocalTwapTick,
  cumulativeTickAt,
} from "../src/domain/ichiVaultState.js";

const ADDRESSES = Object.freeze({
  vault: "0x0000000000000000000000000000000000000010",
  sourcePool: "0x0000000000000000000000000000000000000020",
  sourcePlugin: "0x0000000000000000000000000000000000000030",
  sourcePluginBeacon: "0x0000000000000000000000000000000000000031",
  token0: "0x0000000000000000000000000000000000000040",
  token1: "0x0000000000000000000000000000000000000050",
  user: "0x0000000000000000000000000000000000000060",
});

function modelSnapshot() {
  const sqrtPriceX96 = sqrtRatioAtTick(20);
  const basePosition = {
    tickLower: -100,
    tickUpper: 100,
    liquidity: 1_000_000_000_000n,
    tokensOwed0: 7n,
    tokensOwed1: 11n,
  };
  const limitPosition = {
    tickLower: 100,
    tickUpper: 200,
    liquidity: 500_000_000_000n,
    tokensOwed0: 13n,
    tokensOwed1: 17n,
  };
  const base = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(basePosition.tickLower),
    sqrtRatioAtTick(basePosition.tickUpper),
    basePosition.liquidity,
  );
  const limit = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(limitPosition.tickLower),
    sqrtRatioAtTick(limitPosition.tickUpper),
    limitPosition.liquidity,
  );
  const free0 = 100n;
  const free1 = 1_000n;
  return Object.freeze({
    blockNumber: 10,
    blockHash: "0x10",
    parentHash: "0x09",
    blockTimestamp: 1_150,
    vaultAddress: ADDRESSES.vault,
    sourcePoolAddress: ADDRESSES.sourcePool,
    sourcePluginAddress: ADDRESSES.sourcePlugin,
    sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
    token0: ADDRESSES.token0,
    token1: ADDRESSES.token1,
    depositTokenIndex: 1,
    deposit0Max: 0n,
    deposit1Max: 1_000_000n,
    totalSupply: 10_000n,
    total0:
      free0 +
      base.amount0 +
      limit.amount0 +
      basePosition.tokensOwed0 +
      limitPosition.tokensOwed0,
    total1:
      free1 +
      base.amount1 +
      limit.amount1 +
      basePosition.tokensOwed1 +
      limitPosition.tokensOwed1,
    free0,
    free1,
    sqrtPriceX96,
    spotTick: 20,
    twapTick: 15,
    auxTwapTick: 20,
    twapPeriod: 100,
    auxTwapPeriod: 50,
    sourceCommunityFee: 1_000,
    basePosition: Object.freeze(basePosition),
    limitPosition: Object.freeze(limitPosition),
    oracleTimepoints: Object.freeze([
      Object.freeze({ index: 40, timestamp: 1_000, tickCumulative: 0n, tick: 10 }),
      Object.freeze({ index: 41, timestamp: 1_100, tickCumulative: 1_000n, tick: 20 }),
    ]),
  });
}

function block(events = [], timestamp = 1_200) {
  return {
    number: 11,
    hash: "0x11",
    parentHash: "0x10",
    timestamp,
    events,
  };
}

function encodedLog(iface, signature, values, address, index = 0) {
  const encoded = iface.encodeEventLog(iface.getEvent(signature), values);
  return {
    address,
    topics: encoded.topics,
    data: encoded.data,
    transactionIndex: 1,
    index,
  };
}

describe("ICHI Vault canonical state", function () {
  it("reproduces Algebra interpolation and negative TWAP rounding", function () {
    const snapshot = modelSnapshot();
    expect(cumulativeTickAt(snapshot, 1_050)).to.equal(500n);
    expect(consultLocalTwapTick(snapshot, 100, 1_150)).to.equal(15);

    const negative = {
      ...snapshot,
      spotTick: -11,
      oracleTimepoints: [
        { index: 1, timestamp: 1_000, tickCumulative: 0n, tick: -10 },
        { index: 2, timestamp: 1_010, tickCumulative: -101n, tick: -11 },
      ],
    };
    expect(cumulativeTickAt(negative, 1_005)).to.equal(-50n);
    expect(consultLocalTwapTick(negative, 5, 1_010)).to.equal(-11);
  });

  it("writes one pre-swap oracle point and updates position totals", function () {
    const snapshot = modelSnapshot();
    const nextSqrtPrice = sqrtRatioAtTick(40);
    const next = applyIchiVaultBlock(
      snapshot,
      block([
        {
          kind: "sourceSwap",
          sqrtPriceX96: sqrtRatioAtTick(30),
          tick: 30,
          transactionIndex: 0,
          logIndex: 1,
        },
        {
          kind: "sourceSwap",
          sqrtPriceX96: nextSqrtPrice,
          tick: 40,
          transactionIndex: 0,
          logIndex: 2,
        },
      ]),
    );

    expect(next.oracleTimepoints).to.have.length(2);
    expect(next.oracleTimepoints.at(-1)).to.deep.equal({
      index: 42,
      timestamp: 1_200,
      tickCumulative: 3_000n,
      tick: 20,
    });
    expect(next.spotTick).to.equal(40);
    expect(next.sqrtPriceX96).to.equal(nextSqrtPrice);
    expect(next.twapTick).to.equal(20);
    expect(next.auxTwapTick).to.equal(20);
    expect(next.total0).not.to.equal(snapshot.total0);
    expect(next.total1).not.to.equal(snapshot.total1);
    expect(snapshot.oracleTimepoints).to.have.length(2);
  });

  it("advances counterfactual TWAP on a block without a source swap", function () {
    const afterSwap = applyIchiVaultBlock(
      modelSnapshot(),
      block([
        {
          kind: "sourceSwap",
          sqrtPriceX96: sqrtRatioAtTick(30),
          tick: 30,
          transactionIndex: 0,
          logIndex: 0,
        },
      ]),
    );
    const next = applyIchiVaultBlock(afterSwap, {
      number: 12,
      hash: "0x12",
      parentHash: "0x11",
      timestamp: 1_250,
      events: [],
    });

    expect(next.twapTick).to.equal(25);
    expect(next.auxTwapTick).to.equal(30);
  });

  it("applies token transfers, deposits and deposit-limit changes", function () {
    const next = applyIchiVaultBlock(
      modelSnapshot(),
      block([
        {
          kind: "tokenTransfer",
          token: ADDRESSES.token1,
          from: ADDRESSES.user,
          to: ADDRESSES.vault,
          value: 500n,
          transactionIndex: 1,
          logIndex: 1,
        },
        {
          kind: "vaultDeposit",
          shares: 100n,
          amount0: 0n,
          amount1: 500n,
          transactionIndex: 1,
          logIndex: 2,
        },
        {
          kind: "depositMax",
          deposit0Max: 0n,
          deposit1Max: 2_000_000n,
          transactionIndex: 2,
          logIndex: 0,
        },
      ]),
    );

    expect(next.free1).to.equal(1_500n);
    expect(next.totalSupply).to.equal(10_100n);
    expect(next.deposit1Max).to.equal(2_000_000n);
    expect(next.total1 - modelSnapshot().total1).to.equal(500n);
  });

  it("applies token0-only deposits for the inverse Vault", function () {
    const snapshot = Object.freeze({
      ...modelSnapshot(),
      depositTokenIndex: 0,
      deposit0Max: 1_000_000n,
      deposit1Max: 0n,
    });
    const next = applyIchiVaultBlock(
      snapshot,
      block([
        {
          kind: "tokenTransfer",
          token: ADDRESSES.token0,
          from: ADDRESSES.user,
          to: ADDRESSES.vault,
          value: 500n,
          transactionIndex: 1,
          logIndex: 1,
        },
        {
          kind: "vaultDeposit",
          shares: 100n,
          amount0: 500n,
          amount1: 0n,
          transactionIndex: 1,
          logIndex: 2,
        },
      ]),
    );

    expect(next.free0).to.equal(snapshot.free0 + 500n);
    expect(next.totalSupply).to.equal(snapshot.totalSupply + 100n);
    expect(next.total0 - snapshot.total0).to.equal(500n);
  });

  it("fails closed on a gap, reorg or complex Vault event", function () {
    const snapshot = modelSnapshot();
    expect(() =>
      applyIchiVaultBlock(snapshot, { ...block(), number: 12 }),
    ).to.throw(InvalidIchiVaultSnapshot, "non-sequential block");
    expect(() =>
      applyIchiVaultBlock(snapshot, { ...block(), parentHash: "0xwrong" }),
    ).to.throw(InvalidIchiVaultSnapshot, "parent hash mismatch");
    expect(() =>
      applyIchiVaultBlock(
        snapshot,
        block([
          {
            kind: "invalidate",
            reason: "Vault rebalance",
            transactionIndex: 0,
            logIndex: 0,
          },
        ]),
      ),
    ).to.throw(InvalidIchiVaultSnapshot, "Vault rebalance");
  });
});

describe("ICHI Vault state log decoder", function () {
  const snapshot = modelSnapshot();
  const vault = new Interface([
    "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
    "event Rebalance(int24 tick, uint256 totalAmount0, uint256 totalAmount1, uint256 feeAmount0, uint256 feeAmount1, uint256 totalSupply)",
    "event RewardsCollected(uint256 reward, uint256 bonusReward)",
  ]);
  const token = new Interface([
    "event Transfer(address indexed from, address indexed to, uint256 value)",
  ]);
  const pool = new Interface([
    "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 price, uint128 liquidity, int24 tick, uint24 overrideFee, uint24 pluginFee)",
    "event Burn(address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1, uint24 pluginFee)",
    "event BurnFee(address indexed owner, uint24 pluginFee)",
    "event Fee(uint16 fee)",
    "event CommunityFee(uint16 communityFeeNew)",
    "event SwapFee(address indexed sender, uint24 overrideFee, uint24 pluginFee)",
  ]);
  const standardPool = new Interface([
    "event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
    "event Flash(address indexed sender, address indexed recipient, uint256 amount0, uint256 amount1, uint256 paid0, uint256 paid1)",
    "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  ]);
  const beacon = new Interface([
    "event Upgraded(address indexed implementation)",
  ]);
  const factory = new Interface([
    "event BaseFee(address indexed sender, uint256 baseFee)",
  ]);

  it("normalizes deposits and relevant token transfers", function () {
    const deposit = decodeIchiVaultStateLog(
      encodedLog(
        vault,
        "Deposit",
        [ADDRESSES.user, ADDRESSES.user, 100n, 0n, 500n],
        ADDRESSES.vault,
      ),
      snapshot,
    );
    const transfer = decodeIchiVaultStateLog(
      encodedLog(
        token,
        "Transfer",
        [ADDRESSES.user, ADDRESSES.vault, 500n],
        ADDRESSES.token1,
      ),
      snapshot,
    );

    expect(deposit).to.include({ kind: "vaultDeposit", shares: 100n });
    expect(transfer).to.include({
      kind: "tokenTransfer",
      token: ADDRESSES.token1,
      value: 500n,
    });
  });

  it("normalizes source swaps and invalidates a Vault rebalance", function () {
    const swap = decodeIchiVaultStateLog(
      encodedLog(
        pool,
        "Swap",
        [ADDRESSES.user, ADDRESSES.user, 1n, -2n, 123n, 456n, -7, 8n, 0n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const rebalance = decodeIchiVaultStateLog(
      encodedLog(
        vault,
        "Rebalance",
        [-7, 1n, 2n, 3n, 4n, 5n],
        ADDRESSES.vault,
      ),
      snapshot,
    );

    expect(swap).to.include({
      kind: "sourceSwap",
      sqrtPriceX96: 123n,
      tick: -7,
    });
    expect(rebalance).to.include({ kind: "invalidate" });
    expect(rebalance.reason).to.contain("Rebalance");
  });

  it("recognizes farming rewards and reloads the Vault conservatively", function () {
    const rewards = decodeIchiVaultStateLog(
      encodedLog(
        vault,
        "RewardsCollected",
        [1n, 0n],
        ADDRESSES.vault,
      ),
      snapshot,
    );

    expect(rewards).to.include({ kind: "invalidate" });
    expect(rewards.reason).to.contain("RewardsCollected");
  });

  it("normalizes a standard Swap emitted by an Algebra-style source", function () {
    const swap = decodeIchiVaultStateLog(
      encodedLog(
        standardPool,
        "Swap",
        [ADDRESSES.user, ADDRESSES.user, 1n, -2n, 123n, 456n, -7],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );

    expect(swap).to.include({
      kind: "sourceSwap",
      sqrtPriceX96: 123n,
      tick: -7,
    });
  });

  it("ignores fee-free burn-zero and invalidates position or beacon changes", function () {
    const burnZero = decodeIchiVaultStateLog(
      encodedLog(
        pool,
        "Burn",
        [ADDRESSES.vault, -100, 100, 0n, 0n, 0n, 0n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const burnPosition = decodeIchiVaultStateLog(
      encodedLog(
        pool,
        "Burn",
        [ADDRESSES.vault, -100, 100, 1n, 0n, 0n, 0n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const externalStandardBurn = decodeIchiVaultStateLog(
      encodedLog(
        standardPool,
        "Burn",
        [ADDRESSES.user, -100, 100, 1n, 2n, 3n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const upgraded = decodeIchiVaultStateLog(
      encodedLog(
        beacon,
        "Upgraded",
        [ADDRESSES.user],
        ADDRESSES.sourcePluginBeacon,
      ),
      snapshot,
    );

    expect(burnZero).to.equal(null);
    expect(burnPosition).to.include({ kind: "invalidate" });
    expect(externalStandardBurn).to.equal(null);
    expect(upgraded).to.include({ kind: "invalidate" });
  });

  it("ignores source fee evidence but invalidates community-fee changes", function () {
    const fee = decodeIchiVaultStateLog(
      encodedLog(pool, "Fee", [500n], ADDRESSES.sourcePool),
      snapshot,
    );
    const swapFee = decodeIchiVaultStateLog(
      encodedLog(
        pool,
        "SwapFee",
        [ADDRESSES.user, 100n, 0n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const burnFee = decodeIchiVaultStateLog(
      encodedLog(
        pool,
        "BurnFee",
        [ADDRESSES.user, 100n],
        ADDRESSES.sourcePool,
      ),
      snapshot,
    );
    const communityFee = decodeIchiVaultStateLog(
      encodedLog(pool, "CommunityFee", [900n], ADDRESSES.sourcePool),
      snapshot,
    );

    expect(fee).to.equal(null);
    expect(swapFee).to.equal(null);
    expect(burnFee).to.equal(null);
    expect(communityFee).to.include({ kind: "invalidate" });
    expect(communityFee.reason).to.contain("CommunityFee");
  });

  it("marks standard V3 LP fees dirty after Flash", function () {
    const standardSnapshot = {
      ...snapshot,
      sourcePoolModel: "standard-v3",
      sourcePluginAddress: null,
      sourcePluginBeaconAddress: null,
      feeAccrual: {
        type: "standard-v3-address",
        vaultFactoryAddress: ADDRESSES.user,
        rawFree0: snapshot.free0,
        rawFree1: snapshot.free1,
        positions: [],
      },
    };
    const flash = decodeIchiVaultStateLog(
      encodedLog(
        standardPool,
        "Flash",
        [ADDRESSES.user, ADDRESSES.user, 1n, 2n, 3n, 4n],
        ADDRESSES.sourcePool,
      ),
      standardSnapshot,
    );
    const next = applyIchiVaultBlock(
      standardSnapshot,
      block([flash]),
    );

    expect(flash).to.include({ kind: "sourceFeeAccrual" });
    expect(next.feeAccrualDirty).to.equal(true);
  });

  it("invalidates fee-model deposits and factory fee changes", function () {
    const feeSnapshot = {
      ...snapshot,
      feeAccrual: {
        vaultFactoryAddress: ADDRESSES.user,
        rawFree0: snapshot.free0,
        rawFree1: snapshot.free1,
        positions: [],
      },
    };
    const deposit = decodeIchiVaultStateLog(
      encodedLog(
        vault,
        "Deposit",
        [ADDRESSES.user, ADDRESSES.user, 100n, 0n, 500n],
        ADDRESSES.vault,
      ),
      feeSnapshot,
    );
    const baseFee = decodeIchiVaultStateLog(
      encodedLog(
        factory,
        "BaseFee",
        [ADDRESSES.user, 1n],
        ADDRESSES.user,
      ),
      feeSnapshot,
    );

    expect(deposit).to.include({ kind: "invalidate" });
    expect(deposit.reason).to.contain("fee checkpoints");
    expect(baseFee).to.include({ kind: "invalidate" });
    expect(baseFee.reason).to.contain("fee configuration");
  });
});
