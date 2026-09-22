import { expect } from "chai";

import {
  optimizeIchiDeposit,
  optimizeIchiToken1Deposit,
} from "../src/domain/ichiDepositOptimizer.js";
import { MinimumQuoteCapacityExceeded } from "../src/domain/minimumQuoteCapacityExceeded.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";

function vaultSnapshot() {
  return {
    token0: TOKEN0,
    token1: TOKEN1,
    deposit1Max: 10_001n,
    totalSupply: 10_000n,
    total0: 0n,
    total1: 10_000n,
    free0: 0n,
    free1: 10_000n,
    sqrtPriceX96: 1n << 96n,
    spotTick: 0,
    twapTick: 0,
    auxTwapTick: 0,
    basePosition: { tickLower: -100, tickUpper: 100, liquidity: 0n },
    limitPosition: { tickLower: -200, tickUpper: -100, liquidity: 0n },
  };
}

describe("ICHI deposit optimizer", function () {
  it("finds a single-peaked optimum with logarithmic candidate evaluations", async function () {
    const result = await optimizeIchiToken1Deposit({
      vaultSnapshot: vaultSnapshot(),
      quoteToken0Exit: async () => 0n,
      minimumDeposit: 1_000n,
      maximumDeposit: 10_000n,
      depositResolution: 100n,
      fixedCostToken1: 0n,
      minimumNetProfit: 0n,
    });

    // The synthetic Vault returns the deposit exactly, so every point ties and
    // the deterministic search keeps the smallest boundary candidate.
    expect(result.optimum.deposit1).to.equal(1_000n);
    expect(result.optimum.netProfit).to.equal(0n);
    expect(result.quoteCalls).to.be.lessThan(25);
    expect(result.selected).to.equal(result.optimum);
  });

  it("caps the search one base unit below deposit1Max and applies the net gate", async function () {
    const result = await optimizeIchiToken1Deposit({
      vaultSnapshot: vaultSnapshot(),
      quoteToken0Exit: () => 0n,
      minimumDeposit: 1_000n,
      maximumDeposit: 50_000n,
      depositResolution: 1n,
      fixedCostToken1: 1n,
      minimumNetProfit: 0n,
    });

    expect(result.boundedMaximum).to.equal(10_000n);
    expect(result.optimum.netProfit).to.equal(-1n);
    expect(result.selected).to.equal(null);
  });

  it("searches past unexecutable dust quotes without selecting them", async function () {
    const result = await optimizeIchiDeposit({
      vaultSnapshot: {
        ...vaultSnapshot(),
        total0: 10_000n,
        free0: 10_000n,
      },
      quotePairedTokenExit: (amountIn) => ({
        amountOut: amountIn >= 1_000n ? amountIn * 2n : 0n,
        executable: amountIn >= 1_000n,
      }),
      minimumDeposit: 100n,
      maximumDeposit: 10_000n,
      depositResolution: 100n,
    });

    expect(result.selected).to.equal(result.optimum);
    expect(result.optimum.exitExecutable).to.equal(true);
    expect(result.optimum.pairedAmount).to.be.at.least(1_000n);
    expect(result.quoteCalls).to.be.lessThan(35);
  });

  it("does not select a positive Vault result when its exit quote is unexecutable", async function () {
    const result = await optimizeIchiDeposit({
      vaultSnapshot: vaultSnapshot(),
      quotePairedTokenExit: () => ({ amountOut: 0n, executable: false }),
      minimumDeposit: 100n,
      maximumDeposit: 1_000n,
      depositResolution: 100n,
    });

    expect(result.optimum.exitExecutable).to.equal(false);
    expect(result.selected).to.equal(null);
  });

  it("includes a conservative proportional funding cost in sizing", async function () {
    const result = await optimizeIchiToken1Deposit({
      vaultSnapshot: vaultSnapshot(),
      quoteToken0Exit: () => 0n,
      minimumDeposit: 1_001n,
      maximumDeposit: 1_001n,
      depositResolution: 1n,
      fixedCostToken1: 2n,
      proportionalCostBps: 5,
    });

    expect(result.optimum).to.include({
      grossProfit: 0n,
      fixedCostToken1: 2n,
      proportionalCostToken1: 1n,
      totalCostToken1: 3n,
      netProfit: -3n,
    });
    expect(result.selected).to.equal(null);
  });

  it("evaluates exact configured bounds when they are off the search grid", async function () {
    const result = await optimizeIchiToken1Deposit({
      vaultSnapshot: vaultSnapshot(),
      quoteToken0Exit: () => 0n,
      minimumDeposit: 1_049n,
      maximumDeposit: 9_951n,
      depositResolution: 100n,
    });

    expect(result.optimum.deposit1).to.equal(1_049n);
    expect(result.optimum.netProfit).to.equal(0n);
  });

  it("optimizes a token0 deposit and its token1 exit in token0 units", async function () {
    const state = {
      ...vaultSnapshot(),
      depositTokenIndex: 0,
      deposit0Max: 10_001n,
      total0: 10_000n,
      total1: 0n,
      free0: 10_000n,
      free1: 0n,
    };
    const result = await optimizeIchiDeposit({
      vaultSnapshot: state,
      depositTokenIndex: 0,
      quotePairedTokenExit: () => 0n,
      minimumDeposit: 1_000n,
      maximumDeposit: 10_000n,
      depositResolution: 100n,
      fixedCostDepositToken: 2n,
    });

    expect(result.optimum).to.include({
      depositTokenIndex: 0,
      depositAmount: 1_000n,
      fixedCostDepositToken: 2n,
      totalCostDepositToken: 2n,
      netProfit: -2n,
    });
    expect(result.optimum.vaultExit.amount0).to.equal(1_000n);
    expect(result.quoteCalls).to.be.lessThan(25);
  });

  it("finds the largest local quote range after a classified capacity error", async function () {
    const capacityError = Object.assign(
      new Error("bounded snapshot exhausted"),
      { maximumAmountIn: 1_500n },
    );
    const successfulQuotes = [];
    const result = await optimizeIchiDeposit({
      vaultSnapshot: {
        ...vaultSnapshot(),
        total0: 10_000n,
        total1: 10_000n,
        free0: 10_000n,
        free1: 10_000n,
      },
      depositTokenIndex: 1,
      quotePairedTokenExit: (amount) => {
        if (amount > 1_500n) throw capacityError;
        successfulQuotes.push(amount);
        return amount;
      },
      minimumDeposit: 100n,
      maximumDeposit: 10_000n,
      depositResolution: 100n,
      quoteCapacityFromError: (error) =>
        error === capacityError ? error.maximumAmountIn : null,
    });

    expect(result.quoteCapacityLimited).to.equal(true);
    expect(result.quoteCapacityFailures).to.equal(1);
    expect(result.boundedMaximum).to.be.lessThan(10_000n);
    expect(Math.max(...successfulQuotes.map(Number))).to.be.at.most(1_500);
  });

  it("finds an unknown local quote boundary with logarithmic exit quotes", async function () {
    const capacityError = new Error("maximum input ratio");
    const result = await optimizeIchiDeposit({
      vaultSnapshot: {
        ...vaultSnapshot(),
        total0: 10_000n,
        total1: 10_000n,
        free0: 10_000n,
        free1: 10_000n,
      },
      depositTokenIndex: 1,
      quotePairedTokenExit: (amount) => {
        if (amount > 1_500n) throw capacityError;
        return amount;
      },
      minimumDeposit: 100n,
      maximumDeposit: 10_000n,
      depositResolution: 100n,
      quoteCapacityFromError: (error) =>
        error === capacityError ? true : null,
    });

    expect(result.quoteCapacityLimited).to.equal(true);
    expect(result.quoteCapacityFailures).to.be.greaterThan(1);
    expect(result.boundedMaximum).to.be.lessThan(10_000n);
    expect(result.quoteCalls).to.be.lessThan(30);
  });

  it("classifies a minimum size outside local exit capacity", async function () {
    const capacityError = new Error("bounded snapshot exhausted");
    let failure;
    try {
      await optimizeIchiDeposit({
        vaultSnapshot: vaultSnapshot(),
        quotePairedTokenExit() {
          throw capacityError;
        },
        minimumDeposit: 100n,
        maximumDeposit: 1_000n,
        depositResolution: 100n,
        quoteCapacityFromError: (error) =>
          error === capacityError ? true : null,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).to.be.instanceOf(MinimumQuoteCapacityExceeded);
    expect(failure.message).to.equal(
      "minimum deposit exceeds the exit quote capacity",
    );
  });
});
