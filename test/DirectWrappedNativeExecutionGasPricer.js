import { expect } from "chai";

import {
  priceDirectWrappedNativeExecutionGas,
  priceReviewedWrappedNativeExecutionGas,
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../src/adapters/evm/priceDirectWrappedNativeExecutionGas.js";

const WRAPPED_NATIVE = "0x5555555555555555555555555555555555555555";
const TOKEN = "0xb88339cb7199b77e23db6e890353e22632ba630f";
const selected = Object.freeze({
  route: Object.freeze({ id: "direct", poolIds: Object.freeze(["direct"]) }),
});

describe("direct wrapped-native execution gas pricing", function () {
  it("prices native gas through the exact selected route", async function () {
    const spec = {
      id: "market",
      vaultSpec: {
        expectedDepositTokenIndex: 1,
        token0Address: WRAPPED_NATIVE,
        token1Address: TOKEN,
      },
    };
    expect(
      supportsDirectWrappedNativeGasPricing({
        spec,
        selected,
        wrappedNativeAddress: WRAPPED_NATIVE,
      }),
    ).to.equal(true);
    expect(
      await priceDirectWrappedNativeExecutionGas({
        nativeCostWei: 100n,
        spec,
        selected,
        wrappedNativeAddress: WRAPPED_NATIVE,
        marketView: {
          async quoteExactInput(routeId, tokenIn, amountIn) {
            expect([routeId, tokenIn, amountIn]).to.deep.equal([
              "direct",
              WRAPPED_NATIVE,
              100n,
            ]);
            return { amountOut: 200n };
          },
        },
      }),
    ).to.equal(202n);
  });

  it("uses native units directly for a wrapped-native deposit", async function () {
    const spec = {
      id: "market",
      vaultSpec: {
        expectedDepositTokenIndex: 0,
        token0Address: WRAPPED_NATIVE,
        token1Address: TOKEN,
      },
    };
    expect(
      await priceDirectWrappedNativeExecutionGas({
        nativeCostWei: 100n,
        spec,
        selected,
        wrappedNativeAddress: WRAPPED_NATIVE,
      }),
    ).to.equal(101n);
  });

  it("uses paired principal units for an entry-swap market", async function () {
    const spec = {
      id: "entry-market",
      strategy: { kind: "entry-swap" },
      vaultSpec: {
        expectedDepositTokenIndex: 1,
        token0Address: WRAPPED_NATIVE,
        token1Address: TOKEN,
      },
    };
    expect(
      await priceDirectWrappedNativeExecutionGas({
        nativeCostWei: 100n,
        spec,
        selected,
        wrappedNativeAddress: WRAPPED_NATIVE,
      }),
    ).to.equal(101n);
  });

  it("prices gas through a separate reviewed multi-hop route", async function () {
    const intermediate = "0x0000000000000000000000000000000000000001";
    const spec = {
      id: "multi-hop-market",
      vaultSpec: {
        expectedDepositTokenIndex: 1,
        token0Address: intermediate,
        token1Address: TOKEN,
      },
      gasPriceRoute: {
        id: "native-intermediate-deposit",
        poolIds: ["native-intermediate", "intermediate-deposit"],
        tokenPath: [WRAPPED_NATIVE, intermediate, TOKEN],
      },
    };
    const pools = [
      {
        id: "native-intermediate",
        token0: { address: WRAPPED_NATIVE },
        token1: { address: intermediate },
      },
      {
        id: "intermediate-deposit",
        token0: { address: intermediate },
        token1: { address: TOKEN },
      },
    ];
    const calls = [];
    expect(
      supportsReviewedWrappedNativeGasPricing({
        spec,
        wrappedNativeAddress: WRAPPED_NATIVE,
      }),
    ).to.equal(true);
    expect(
      await priceReviewedWrappedNativeExecutionGas({
        nativeCostWei: 100n,
        spec,
        wrappedNativeAddress: WRAPPED_NATIVE,
        marketView: {
          pools,
          async quotePoolExactInput(poolId, tokenIn, amountIn) {
            calls.push({ poolId, tokenIn, amountIn });
            return { amountOut: amountIn * 2n };
          },
        },
      }),
    ).to.equal(404n);
    expect(calls.map(({ poolId }) => poolId)).to.deep.equal([
      "native-intermediate",
      "intermediate-deposit",
    ]);
  });
});
