import { expect } from "chai";

import {
  algebraInnerFeeGrowth,
  calculateAlgebraNftFeeAccrual,
} from "../src/domain/algebraNftFeeAccrual.js";

const Q128 = 1n << 128n;
const FEE_PRECISION = 10n ** 18n;

function ticks(lower0, lower1, upper0, upper1) {
  return new Map([
    [10, { outerFeeGrowth0Token: lower0, outerFeeGrowth1Token: lower1 }],
    [20, { outerFeeGrowth0Token: upper0, outerFeeGrowth1Token: upper1 }],
  ]);
}

describe("Algebra NFT fee accrual", function () {
  it("matches Algebra inner growth below, inside and above a position", function () {
    expect(
      algebraInnerFeeGrowth({
        currentTick: 5,
        lowerTick: 10,
        upperTick: 20,
        totalFeeGrowth0Token: 100n,
        totalFeeGrowth1Token: 200n,
        ticks: ticks(30n, 50n, 7n, 11n),
      }),
    ).to.deep.equal({ feeGrowth0Token: 23n, feeGrowth1Token: 39n });
    expect(
      algebraInnerFeeGrowth({
        currentTick: 15,
        lowerTick: 10,
        upperTick: 20,
        totalFeeGrowth0Token: 100n,
        totalFeeGrowth1Token: 200n,
        ticks: ticks(3n, 5n, 7n, 11n),
      }),
    ).to.deep.equal({ feeGrowth0Token: 90n, feeGrowth1Token: 184n });
    expect(
      algebraInnerFeeGrowth({
        currentTick: 25,
        lowerTick: 10,
        upperTick: 20,
        totalFeeGrowth0Token: 100n,
        totalFeeGrowth1Token: 200n,
        ticks: ticks(3n, 5n, 7n, 11n),
      }),
    ).to.deep.equal({ feeGrowth0Token: 4n, feeGrowth1Token: 6n });
  });

  it("uses uint256 wrap, Q128 floors and independent ICHI fee floors", function () {
    const maximum = (1n << 256n) - 1n;
    const result = calculateAlgebraNftFeeAccrual({
      currentTick: 15,
      totalFeeGrowth0Token: Q128,
      totalFeeGrowth1Token: 2n * Q128,
      ticks: ticks(0n, 0n, 0n, 0n),
      positions: [
        {
          id: "1",
          tickLower: 10,
          tickUpper: 20,
          liquidity: 10n,
          feeGrowthInside0LastX128: maximum - Q128 + 1n,
          feeGrowthInside1LastX128: Q128,
          tokensOwed0: 3n,
          tokensOwed1: 5n,
        },
      ],
      ammFee: (65n * FEE_PRECISION) / 100n,
      baseFee: (15n * FEE_PRECISION) / 100n,
      hasAmmFeeRecipient: true,
    });

    expect(result.positionFees[0]).to.include({
      pending0: 20n,
      pending1: 10n,
      grossFee0: 23n,
      grossFee1: 15n,
    });
    expect(result).to.include({
      grossFee0: 23n,
      grossFee1: 15n,
      retainedFee0: 6n,
      retainedFee1: 4n,
    });
  });

  it("does not take the optional AMM cut without a recipient", function () {
    const result = calculateAlgebraNftFeeAccrual({
      currentTick: 15,
      totalFeeGrowth0Token: Q128,
      totalFeeGrowth1Token: Q128,
      ticks: ticks(0n, 0n, 0n, 0n),
      positions: [
        {
          id: "1",
          tickLower: 10,
          tickUpper: 20,
          liquidity: 10n,
          feeGrowthInside0LastX128: 0n,
          feeGrowthInside1LastX128: 0n,
          tokensOwed0: 0n,
          tokensOwed1: 0n,
        },
      ],
      ammFee: (65n * FEE_PRECISION) / 100n,
      baseFee: (15n * FEE_PRECISION) / 100n,
      hasAmmFeeRecipient: false,
    });

    expect(result.retainedFee0).to.equal(9n);
    expect(result.retainedFee1).to.equal(9n);
  });
});
