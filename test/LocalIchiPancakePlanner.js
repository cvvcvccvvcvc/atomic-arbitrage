import { expect } from "chai";

import {
  localIchiExitFingerprint,
  localIchiPancakeFingerprint,
  planLocalIchiEntrySwapCandidate,
  planLocalIchiExitCandidate,
  planLocalIchiParallelExitCandidate,
  planLocalIchiPancakeCandidate,
} from "../src/app/services/planLocalIchiPancakeCandidate.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const Q96 = 1n << 96n;

function marketView() {
  return {
    vaultSnapshot: {
      token1Decimals: 6,
      total0: 1n,
      total1: 2n,
      deposit1Max: 3n,
      totalSupply: 4n,
      free0: 10n,
      free1: 20n,
      sqrtPriceX96: Q96,
      spotTick: 0,
      basePosition: {
        tickLower: -60,
        tickUpper: 60,
        liquidity: 0n,
        tokensOwed0: 30n,
        tokensOwed1: 40n,
      },
      limitPosition: {
        tickLower: -120,
        tickUpper: 120,
        liquidity: 0n,
        tokensOwed0: 50n,
        tokensOwed1: 60n,
      },
    },
    pools: [
      {
        id: "pancake",
        sqrtPriceX96: 5n,
        tick: -6,
        liquidity: 7n,
      },
    ],
    async quoteExactInput(poolId, tokenIn, amountIn) {
      expect({ poolId, tokenIn, amountIn }).to.deep.equal({
        poolId: "pancake",
        tokenIn: TOKEN0,
        amountIn: 8n,
      });
      return { amountOut: 9n };
    },
  };
}

describe("local ICHI Pancake candidate planner", function () {
  it("plans an entry-swap candidate in principal-token units", async function () {
    const view = marketView();
    view.vaultSnapshot = {
      ...view.vaultSnapshot,
      token0: TOKEN0,
      token1: "0x0000000000000000000000000000000000000002",
      token0Decimals: 18,
      token1Decimals: 6,
      depositTokenIndex: 1,
    };
    view.pools = [{
      id: "shared",
      model: "volatile-constant-product",
      token0: { address: TOKEN0 },
      token1: { address: view.vaultSnapshot.token1 },
      feePips: 3_000,
      reserve0: 1_000n,
      reserve1: 1_000n,
    }];
    view.exitRoutes = [{
      id: "shared",
      poolIds: ["shared"],
      tokenPath: [TOKEN0, view.vaultSnapshot.token1],
    }];
    const session = { quoteExactInput() {} };
    view.createQuoteSession = () => session;
    let optimizerInput;
    const result = await planLocalIchiEntrySwapCandidate({
      marketView: view,
      poolId: "shared",
      minimumPrincipal: 10n ** 18n,
      maximumPrincipal: 2n * 10n ** 18n,
      principalResolution: 10n ** 16n,
      now: (() => {
        const values = [1, 2.5];
        return () => values.shift();
      })(),
      async optimize(input) {
        optimizerInput = input;
        const optimum = {
          principalAmount: 10n ** 18n,
          depositAmount: 2_000_000n,
          grossProfit: 20n,
          totalCostPrincipal: 5n,
          netProfit: 15n,
          returnedPrincipalAmount: 8n,
          returnedDepositAmount: 7n,
          residualPrincipalAmount: 12n,
        };
        return {
          optimum,
          selected: optimum,
          quoteCalls: 11,
          evaluatedCandidates: 11,
          boundedMaximum: 2n * 10n ** 18n,
          quoteCapacityLimited: false,
        };
      },
    });

    expect(optimizerInput.createQuoteSession()).to.equal(session);
    expect(result).to.include({
      strategyKind: "entry-swap",
      principalTokenAddress: TOKEN0,
      localNetProfitBaseUnits: 15n,
      entrySwapInputBaseUnits: 10n ** 18n,
      entrySwapOutputBaseUnits: 2_000_000n,
      plannerLatencyMs: 1.5,
    });
    expect(result.candidate).to.deep.equal({ display: "2.0", amount: 2_000_000n });
    expect(result.principal).to.deep.equal({ display: "1.0", amount: 10n ** 18n });
  });

  it("selects one executable candidate and records the exact market fingerprint", async function () {
    const view = marketView();
    let optimizerInput;
    const result = await planLocalIchiPancakeCandidate({
      marketView: view,
      token0Address: TOKEN0,
      minimumDeposit: 100_000_000n,
      maximumDeposit: 5_000_000_000n,
      depositResolution: 1_000_000n,
      minimumGrossProfit: 10n,
      now: (() => {
        const values = [10, 12.5];
        return () => values.shift();
      })(),
      async optimize(input) {
        optimizerInput = input;
        expect(await input.quoteToken0Exit(8n)).to.equal(9n);
        return {
          optimum: {
            deposit1: 2_000_000_000n,
            grossProfit: 11n,
            totalCostToken1: 0n,
            netProfit: 11n,
            exitAmount1: 9n,
            vaultExit: { amount0: 8n },
          },
          selected: { deposit1: 2_000_000_000n },
          quoteCalls: 24,
          evaluatedCandidates: 24,
        };
      },
    });

    expect(optimizerInput).to.include({
      vaultSnapshot: view.vaultSnapshot,
      minimumDeposit: 100_000_000n,
      maximumDeposit: 5_000_000_000n,
      depositResolution: 1_000_000n,
      minimumNetProfit: 10n,
    });
    expect(result).to.deep.equal({
      candidate: { display: "2000.0", amount: 2_000_000_000n },
      locallyProfitable: true,
      localGrossProfitBaseUnits: 11n,
      localEstimatedCostBaseUnits: 0n,
      localNetProfitBaseUnits: 11n,
      localWethSoldBaseUnits: 8n,
      localSwapOutputBaseUnits: 9n,
      quoteCalls: 24,
      evaluatedCandidates: 24,
      plannerLatencyMs: 2.5,
      marketFingerprint: localIchiPancakeFingerprint(view),
    });
    expect(result.marketFingerprint).to.include({
      vaultBaseLiquidity: 0n,
      vaultBaseWETH: 30n,
      vaultBaseUSDC: 40n,
      vaultLimitLiquidity: 0n,
      vaultLimitWETH: 50n,
      vaultLimitUSDC: 60n,
      sourceSqrtPriceX96: Q96,
      sourceTick: 0,
      vaultFreeWETH: 10n,
      vaultFreeUSDC: 20n,
    });
  });

  it("formats the candidate with the configured deposit-token decimals", async function () {
    const view = marketView();
    view.vaultSnapshot.token1Decimals = 18;
    const result = await planLocalIchiPancakeCandidate({
      marketView: view,
      token0Address: TOKEN0,
      minimumDeposit: 1n,
      maximumDeposit: 2_000_000_000_000_000_000n,
      depositResolution: 1n,
      async optimize() {
        return {
          optimum: {
            deposit1: 2_000_000_000_000_000_000n,
            grossProfit: 0n,
            exitAmount1: 0n,
            vaultExit: { amount0: 0n },
          },
          selected: null,
          quoteCalls: 0,
          evaluatedCandidates: 1,
        };
      },
    });

    expect(result.candidate.display).to.equal("2.0");
  });

  it("plans the inverse token0-deposit direction with neutral token fields", async function () {
    const view = marketView();
    view.vaultSnapshot = {
      ...view.vaultSnapshot,
      token0: TOKEN0,
      token1: "0x0000000000000000000000000000000000000002",
      token0Decimals: 18,
      depositTokenIndex: 0,
      deposit0Max: 3_000_000_000_000_000_000n,
    };
    view.quoteExactInput = async (poolId, tokenIn, amountIn) => {
      expect({ poolId, tokenIn, amountIn }).to.deep.equal({
        poolId: "pancake",
        tokenIn: view.vaultSnapshot.token1,
        amountIn: 8n,
      });
      return { amountOut: 9n };
    };
    let optimizerInput;
    const result = await planLocalIchiExitCandidate({
      marketView: view,
      depositTokenIndex: 0,
      minimumDeposit: 1n,
      maximumDeposit: 2_000_000_000_000_000_000n,
      depositResolution: 1n,
      poolId: "pancake",
      now: (() => {
        const values = [20, 21.25];
        return () => values.shift();
      })(),
      async optimize(input) {
        optimizerInput = input;
        expect(await input.quotePairedTokenExit(8n)).to.deep.equal({ amountOut: 9n });
        return {
          optimum: {
            depositAmount: 2_000_000_000_000_000_000n,
            grossProfit: 11n,
            totalCostDepositToken: 1n,
            netProfit: 10n,
            exitAmount: 9n,
            pairedAmount: 8n,
          },
          selected: { depositAmount: 2_000_000_000_000_000_000n },
          quoteCalls: 12,
          evaluatedCandidates: 12,
        };
      },
    });

    expect(optimizerInput).to.include({
      depositTokenIndex: 0,
      vaultSnapshot: view.vaultSnapshot,
    });
    expect(result).to.include({
      depositTokenIndex: 0,
      pairedTokenAddress: view.vaultSnapshot.token1,
      locallyProfitable: true,
      pairedTokenSoldBaseUnits: 8n,
      swapOutputBaseUnits: 9n,
      plannerLatencyMs: 1.25,
    });
    expect(result.candidate).to.deep.equal({
      display: "2.0",
      amount: 2_000_000_000_000_000_000n,
    });
    expect(result.marketFingerprint).to.deep.equal(
      localIchiExitFingerprint(view, "pancake"),
    );
  });

  it("returns an executor-ready millionths split without RPC quotes", async function () {
    const view = marketView();
    view.vaultSnapshot = {
      ...view.vaultSnapshot,
      token0: TOKEN0,
      token1: "0x0000000000000000000000000000000000000002",
      token0Decimals: 18,
      depositTokenIndex: 0,
      deposit0Max: 10_000n,
    };
    view.pools = [
      { id: "primary", feePips: 100, sqrtPriceX96: 1n, tick: 0, liquidity: 1n },
      { id: "secondary", feePips: 500, sqrtPriceX96: 1n, tick: 0, liquidity: 1n },
    ];
    view.quoteExactInput = async (_poolId, _tokenIn, amountIn) => ({
      amountOut: amountIn * 1_000n - amountIn * amountIn,
    });
    const result = await planLocalIchiParallelExitCandidate({
      marketView: view,
      depositTokenIndex: 0,
      minimumDeposit: 1n,
      maximumDeposit: 2_000n,
      depositResolution: 1n,
      splitId: "primary+secondary",
      primaryPoolId: "primary",
      secondaryPoolId: "secondary",
      async optimize(input) {
        const exitAmount = await input.quotePairedTokenExit(1_000n);
        const optimum = {
          depositAmount: 1_500n,
          grossProfit: exitAmount,
          totalCostDepositToken: 1n,
          netProfit: exitAmount - 1n,
          exitAmount,
          pairedAmount: 1_000n,
        };
        return {
          optimum,
          selected: optimum,
          quoteCalls: 1,
          evaluatedCandidates: 1,
          boundedMaximum: 2_000n,
        };
      },
    });

    expect(result).to.include({
      locallyProfitable: true,
      primarySharePpm: 500_000,
      primaryAmountBaseUnits: 500n,
      secondaryAmountBaseUnits: 500n,
      splitAccepted: true,
      splitImprovementBaseUnits: 500_000n,
      swapOutputBaseUnits: 500_000n,
    });
    expect(result.marketFingerprint.exitRouteFeePips).to.deep.equal([100, 500]);
  });
});
