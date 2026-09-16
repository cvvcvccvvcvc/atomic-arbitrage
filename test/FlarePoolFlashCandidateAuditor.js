import { expect } from "chai";

import {
  flarePrimarySharePpm,
  priceFlareNativeCost,
} from "../src/app/services/flarePoolFlashCandidateAuditor.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  FLARE_TOKENS,
} from "../src/config/markets/flareReviewMarkets.js";

function selection({ route, primarySharePpm = null, fundingId = "unused" }) {
  return {
    funding: { id: fundingId },
    route,
    plan: {
      locallyProfitable: true,
      primarySharePpm,
      candidate: { amount: 1n },
      localNetProfitBaseUnits: 1n,
      marketFingerprint: {},
    },
  };
}

describe("Flare pool-flash candidate auditor", function () {
  it("maps direct and split routes to immutable executor shares", function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"];
    const fundingId = spec.funding.candidates[0].id;
    const primary = selection({ route: spec.routes[0], fundingId });
    const secondary = selection({ route: spec.routes[1], fundingId });
    const split = selection({
      route: { ...spec.parallelExits[0], kind: "parallel-split" },
      primarySharePpm: 456_789,
      fundingId,
    });
    expect(flarePrimarySharePpm(spec, primary)).to.equal(1_000_000);
    expect(flarePrimarySharePpm(spec, secondary)).to.equal(0);
    expect(flarePrimarySharePpm(spec, split)).to.equal(456_789);
  });

  it("prices gas directly when the deposit token is WFLR", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-wflr-usdt0"];
    const selected = {
      ...selection({ route: spec.routes[0] }),
      funding: { id: spec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec,
        selected,
        marketView: null,
        nativeCostWei: 123n,
      }),
    ).to.equal(123n);
  });

  it("uses the highest local WFLR exit value for a split gas price", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"];
    const selected = {
      ...selection({
        route: { ...spec.parallelExits[0], kind: "parallel-split" },
        primarySharePpm: 500_000,
      }),
      funding: { id: spec.funding.candidates[0].id },
    };
    const calls = [];
    const result = await priceFlareNativeCost({
      spec,
      selected,
      nativeCostWei: 10n ** 18n,
      marketView: {
        async quoteExactInput(poolId, token, amount) {
          calls.push({ poolId, token, amount });
          return { amountOut: poolId === selected.route.poolIds[0] ? 6_100n : 6_000n };
        },
      },
    });
    expect(result).to.equal(6_100n);
    expect(calls).to.have.length(2);
    expect(calls.every(({ token }) => token === FLARE_TOKENS.WFLR.address)).to.equal(
      true,
    );
  });

  it("prices FXRP directly and stXRP through the reviewed FXRP exit", async function () {
    const fxrpSpec = FLARE_REVIEW_MARKETS_BY_ID["flare-fxrp-stxrp"];
    const fxrpSelected = {
      ...selection({ route: fxrpSpec.routes[0] }),
      funding: { id: fxrpSpec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec: fxrpSpec,
        selected: fxrpSelected,
        marketView: null,
        nativeCostWei: 1n,
        fxrpEquivalent: 4_916n,
      }),
    ).to.equal(4_916n);

    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-stxrp-fxrp"];
    const selected = {
      ...selection({ route: spec.routes[0] }),
      funding: { id: spec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec,
        selected,
        nativeCostWei: 1n,
        fxrpEquivalent: 4_916n,
        marketView: {
          async quoteExactInput(_poolId, token, amount) {
            expect(token).to.equal(FLARE_TOKENS.FXRP.address);
            expect(amount).to.equal(4_916n);
            return { amountOut: 5_100n };
          },
        },
      }),
    ).to.equal(5_100n);
  });
});
