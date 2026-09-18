import { expect } from "chai";

import { morphoPrincipal } from "../src/adapters/evm/readMorphoPrincipalCapacities.js";
import {
  ETHEREUM_REVIEW_MARKETS,
  ETHEREUM_REVIEW_MARKETS_BY_ID,
} from "../src/config/markets/ethereumReviewMarkets.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

describe("Ethereum review market batch", function () {
  it("describes the ten open, independently routed Morpho directions", function () {
    expect(ETHEREUM_REVIEW_MARKETS).to.have.length(10);
    expect(Object.keys(ETHEREUM_REVIEW_MARKETS_BY_ID)).to.have.length(10);
    expect(
      ETHEREUM_REVIEW_MARKETS.reduce(
        (sum, market) => sum + market.structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(149_355.59, 0.000001);

    for (const market of ETHEREUM_REVIEW_MARKETS) {
      expect(ETHEREUM_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(market.chainId).to.equal(1);
      expect(market.reviewStatus).to.equal("fixed-state-ready");
      expect(market.providerEnvironment.rpc[0]).to.equal("ETH_CHAINSTACK_RPC");
      expect(market.vaultSpec.sourceModel).to.include({
        type: "standard-v3",
        hasAuxTwapPeriod: false,
      });
      expect(market.vaultSpec.feeAccrualModel.type).to.equal(
        "standard-v3-address",
      );
      expect(market.funding).to.deep.equal({
        protocol: "morpho",
        expectedPremiumBps: 0,
      });
      expect(morphoPrincipal(market).holder).to.equal(
        "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb",
      );
    }
  });

  it("keeps every exit independent from its source and route-connected", function () {
    for (const market of ETHEREUM_REVIEW_MARKETS) {
      const depositIndex = market.vaultSpec.expectedDepositTokenIndex;
      const tokens = [
        market.vaultSpec.token0Address,
        market.vaultSpec.token1Address,
      ];
      const deposit = tokens[depositIndex];
      const paired = tokens[1 - depositIndex];

      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).to.equal(false);
      expect(
        exactInputRoutes({
          routes: market.routes,
          pools: market.exitPools,
          tokenInAddress: paired,
          tokenOutAddress: deposit,
        }),
      ).to.have.length(1);
    }
  });

  it("pins every source and exit to reviewed bytecode", function () {
    for (const market of ETHEREUM_REVIEW_MARKETS) {
      expect(market.vaultSpec.expectedSourcePoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
      for (const pool of market.exitPools) {
        expect(pool.expectedPoolCodeHash).to.match(/^0x[0-9a-f]{64}$/);
      }
    }
  });
});
