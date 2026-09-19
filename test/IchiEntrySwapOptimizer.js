import { expect } from "chai";

import {
  optimizeIchiEntrySwapPrincipal,
  quoteIchiEntrySwapCycle,
} from "../src/domain/ichiEntrySwapOptimizer.js";
import { MinimumQuoteCapacityExceeded } from "../src/domain/minimumQuoteCapacityExceeded.js";

const PRINCIPAL = "0x0000000000000000000000000000000000000001";
const DEPOSIT = "0x0000000000000000000000000000000000000002";

function vaultSnapshot() {
  return {
    token0: PRINCIPAL,
    token1: DEPOSIT,
    token0Decimals: 18,
    token1Decimals: 18,
    depositTokenIndex: 1,
    deposit0Max: 0n,
    deposit1Max: 10_001n,
    totalSupply: 2_000n,
    total0: 1_000n,
    total1: 1_000n,
    free0: 1_000n,
    free1: 1_000n,
    sqrtPriceX96: 1n << 96n,
    spotTick: 0,
    twapTick: 0,
    auxTwapTick: 0,
    basePosition: { tickLower: -100, tickUpper: 100, liquidity: 0n },
    limitPosition: { tickLower: -200, tickUpper: -100, liquidity: 0n },
  };
}

describe("ICHI entry-swap optimizer", function () {
  it("uses one sequential session for entry and residual exit", async function () {
    const calls = [];
    const result = await quoteIchiEntrySwapCycle({
      vaultSnapshot: vaultSnapshot(),
      principalAmount: 100n,
      routeId: "shared",
      createQuoteSession() {
        let call = 0;
        return {
          quoteExactInput(routeId, tokenIn, amountIn) {
            call += 1;
            calls.push({ call, routeId, tokenIn, amountIn });
            return { amountOut: call === 1 ? amountIn * 2n : amountIn / 2n };
          },
        };
      },
    });

    expect(calls.map(({ tokenIn }) => tokenIn)).to.deep.equal([
      PRINCIPAL,
      DEPOSIT,
    ]);
    expect(result).to.include({ principalAmount: 100n, depositAmount: 200n });
    expect(result.finalPrincipalAmount).to.equal(
      result.returnedPrincipalAmount + result.residualPrincipalAmount,
    );
  });

  it("finds a principal optimum and includes the lender fee", async function () {
    const result = await optimizeIchiEntrySwapPrincipal({
      vaultSnapshot: vaultSnapshot(),
      routeId: "shared",
      createQuoteSession() {},
      minimumPrincipal: 100n,
      maximumPrincipal: 1_000n,
      principalResolution: 10n,
      proportionalCostBps: 100,
      quoteCycle: async ({ principalAmount }) => {
        const distance = principalAmount > 500n
          ? principalAmount - 500n
          : 500n - principalAmount;
        return {
          principalAmount,
          grossProfit: 200n - distance,
        };
      },
    });

    expect(result.optimum.principalAmount).to.equal(500n);
    expect(result.optimum.fundingCostPrincipal).to.equal(5n);
    expect(result.optimum.netProfit).to.equal(195n);
    expect(result.quoteCalls).to.be.lessThan(30);
  });

  it("finds the largest feasible principal after a bounded quote error", async function () {
    const capacityError = new Error("bounded snapshot exhausted");
    const result = await optimizeIchiEntrySwapPrincipal({
      vaultSnapshot: vaultSnapshot(),
      routeId: "shared",
      createQuoteSession() {},
      minimumPrincipal: 100n,
      maximumPrincipal: 1_000n,
      principalResolution: 10n,
      quoteCapacityFromError: (error) => error === capacityError ? true : null,
      quoteCycle: async ({ principalAmount }) => {
        if (principalAmount > 650n) throw capacityError;
        return { principalAmount, grossProfit: principalAmount };
      },
    });

    expect(result.quoteCapacityLimited).to.equal(true);
    expect(result.boundedMaximum).to.equal(650n);
    expect(result.optimum.principalAmount).to.equal(650n);
  });

  it("classifies a minimum size outside local route capacity", async function () {
    const capacityError = new Error("bounded snapshot exhausted");
    let failure;
    try {
      await optimizeIchiEntrySwapPrincipal({
        vaultSnapshot: vaultSnapshot(),
        routeId: "shared",
        createQuoteSession() {},
        minimumPrincipal: 100n,
        maximumPrincipal: 1_000n,
        principalResolution: 10n,
        quoteCapacityFromError: (error) =>
          error === capacityError ? true : null,
        async quoteCycle() {
          throw capacityError;
        },
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).to.be.instanceOf(MinimumQuoteCapacityExceeded);
    expect(failure.message).to.equal(
      "minimum principal exceeds the quote capacity",
    );
  });
});
