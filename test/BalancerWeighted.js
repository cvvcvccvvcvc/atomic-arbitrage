import { expect } from "chai";

import { quoteBalancerWeightedExactInput } from "../src/domain/balancerWeighted.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";

function snapshot(overrides = {}) {
  return {
    model: "balancer-weighted",
    poolAddress: "0x0000000000000000000000000000000000000003",
    token0: { address: TOKEN0, decimals: 18 },
    token1: { address: TOKEN1, decimals: 18 },
    balance0: 1_000n * 10n ** 18n,
    balance1: 2_000n * 10n ** 18n,
    normalizedWeight0: 500_000_000_000_000_000n,
    normalizedWeight1: 500_000_000_000_000_000n,
    scalingFactor0: 10n ** 18n,
    scalingFactor1: 10n ** 18n,
    swapFeePercentage: 1_000_000_000_000_000n,
    ...overrides,
  };
}

describe("Balancer weighted exact-input quote", function () {
  it("matches the closed-form 50/50 result with Balancer fee rounding", function () {
    const result = quoteBalancerWeightedExactInput(
      snapshot(),
      TOKEN0,
      10n * 10n ** 18n,
    );
    expect(result.amountOut).to.equal(19_782_374_082_911_710_000n);
    expect(result.feeAmount).to.equal(10n ** 16n);
  });

  it("rejects inputs above Balancer's maximum ratio", function () {
    expect(() =>
      quoteBalancerWeightedExactInput(
        snapshot({ swapFeePercentage: 0n }),
        TOKEN0,
        301n * 10n ** 18n,
      ),
    ).to.throw("30% maximum input ratio");
  });
});
