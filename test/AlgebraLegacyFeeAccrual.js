import { expect } from "chai";

import {
  algebraLegacyPositionKey,
  applyAlgebraLegacyFeeEvidence,
} from "../src/adapters/evm/algebraLegacyFeeAccrual.js";

const Q128 = 1n << 128n;

describe("Algebra address-position fee accrual", function () {
  it("matches the packed position keys used by legacy ICHI Vaults", function () {
    const owner = "0x26d48a1695c7e23b68798f086c93fb5431deaeaf";

    expect(algebraLegacyPositionKey(owner, 88_740, 887_220)).to.equal(
      "0x00000000000026d48a1695c7e23b68798f086c93fb5431deaeaf015aa40d89b4",
    );
    expect(algebraLegacyPositionKey(owner, 86_940, 88_740)).to.equal(
      "0x00000000000026d48a1695c7e23b68798f086c93fb5431deaeaf01539c015aa4",
    );
  });

  it("crystallizes gross legacy fees in tokensOwed without collecting them", function () {
    const position = {
      tickLower: -10,
      tickUpper: 10,
      liquidity: 100n,
      tokensOwed0: 0n,
      tokensOwed1: 0n,
    };
    const result = applyAlgebraLegacyFeeEvidence(
      {
        sqrtPriceX96: 1n << 96n,
        spotTick: 0,
        basePosition: position,
        limitPosition: { ...position, liquidity: 0n },
        free0: 7n,
        free1: 11n,
      },
      {
        rawFree0: 7n,
        rawFree1: 11n,
        ammFee: 0n,
        baseFee: 200_000_000_000_000_000n,
        hasAmmFeeRecipient: false,
        positions: [
          {
            id: "base",
            ...position,
            feeGrowthInside0LastX128: 0n,
            feeGrowthInside1LastX128: 0n,
          },
          {
            id: "limit",
            ...position,
            liquidity: 0n,
            feeGrowthInside0LastX128: 0n,
            feeGrowthInside1LastX128: 0n,
          },
        ],
      },
      {
        globalState: { price: 1n << 96n, tick: 0, unlocked: true },
        totalFeeGrowth0Token: Q128,
        totalFeeGrowth1Token: 2n * Q128,
        ticks: new Map([
          [-10, { outerFeeGrowth0Token: 0n, outerFeeGrowth1Token: 0n }],
          [10, { outerFeeGrowth0Token: 0n, outerFeeGrowth1Token: 0n }],
        ]),
      },
    );

    expect(result.free0).to.equal(7n);
    expect(result.free1).to.equal(11n);
    expect(result.total0).to.equal(107n);
    expect(result.total1).to.equal(211n);
    expect(result.feeAccrual).to.include({
      grossFee0: 100n,
      grossFee1: 200n,
      retainedFee0: 80n,
      retainedFee1: 160n,
    });
    expect(result.basePosition).to.include({
      tokensOwed0: 100n,
      tokensOwed1: 200n,
    });
  });
});
