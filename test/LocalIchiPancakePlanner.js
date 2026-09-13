import { expect } from "chai";

import {
  localIchiPancakeFingerprint,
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
});
