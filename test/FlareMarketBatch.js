import { expect } from "chai";

import {
  FLARE_REVIEW_MARKETS,
  FLARE_REVIEW_MARKETS_BY_ID,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

function sides(market) {
  const tokens = [market.vaultSpec.token0Address, market.vaultSpec.token1Address];
  const index = market.vaultSpec.expectedDepositTokenIndex;
  return { deposit: tokens[index], paired: tokens[1 - index] };
}

describe("Flare review market batch", function () {
  it("describes all six fixed-state reviewed directions", function () {
    expect(FLARE_REVIEW_MARKETS).to.have.length(6);
    expect(Object.keys(FLARE_REVIEW_MARKETS_BY_ID)).to.have.length(6);
    expect(
      FLARE_REVIEW_MARKETS.reduce((sum, market) => sum + market.structuralTvlUsd, 0),
    ).to.equal(2_163_370);
    for (const market of FLARE_REVIEW_MARKETS) {
      expect(market.chainId).to.equal(14);
      expect(market.providerEnvironment.rpc).to.deep.equal([
        "FLARE_EVM_ANCR_RPC",
        "FLARE_DRPC_RPC",
      ]);
      expect(market.reviewStatus).to.equal("fixed-fork-reviewed");
      expect(market.sizing.minimumDeposit).to.be.greaterThan(0n);
      expect(market.sizing.maximumDeposit).to.be.greaterThan(
        market.sizing.minimumDeposit,
      );
    }
  });

  it("uses only independent direct exits and funding pools", function () {
    for (const market of FLARE_REVIEW_MARKETS) {
      const { deposit, paired } = sides(market);
      expect(
        exactInputRoutes({
          routes: market.routes,
          pools: market.exitPools,
          tokenInAddress: paired,
          tokenOutAddress: deposit,
        }),
      ).to.have.length(market.routes.length);
      const prohibited = new Set([
        market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ...market.exitPools.map(({ poolAddress }) => poolAddress.toLowerCase()),
      ]);
      for (const candidate of market.funding.candidates) {
        expect(candidate.assetAddress.toLowerCase()).to.equal(
          deposit.toLowerCase(),
        );
        expect(prohibited.has(candidate.lenderAddress.toLowerCase())).to.equal(
          false,
        );
      }
    }
  });

  it("enables a parallel split only for the two reviewed WFLR/USD₮0 exits", function () {
    const splitMarkets = FLARE_REVIEW_MARKETS.filter(
      ({ parallelExits }) => parallelExits.length > 0,
    );
    expect(splitMarkets.map(({ id }) => id)).to.deep.equal([
      "flare-wflr-usdt0",
      "flare-usdt0-wflr",
    ]);
    for (const market of splitMarkets) {
      expect(market.parallelExits[0].poolIds).to.deep.equal(
        market.exitPools.map(({ id }) => id),
      );
    }
  });

  it("binds both Enosys proxies to the reviewed implementation", function () {
    const enosys = [
      ...new Map(
        FLARE_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools)
          .filter(({ protocol }) => protocol === "enosys-v3")
          .map((pool) => [pool.id, pool]),
      ).values(),
    ];
    expect(enosys).to.have.length(2);
    for (const pool of enosys) {
      expect(pool.expectedPoolImplementationAddress).to.equal(
        "0x23F02a41dEa4fE6180b8e4AA56A745EA1ba4A88E",
      );
      expect(pool.expectedPoolImplementationCodeHash).to.match(/^0x[0-9a-f]{64}$/);
    }
  });

  it("builds one complete immutable executor configuration per market", function () {
    for (const market of FLARE_REVIEW_MARKETS) {
      const config = flareExecutorConfiguration(market);
      expect(config).to.include({
        expectedChainId: 14,
        vaultAddress: market.vaultSpec.vaultAddress,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
        sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
        lenderPoolAddress: market.funding.candidates[0].lenderAddress,
      });
      expect(config.expectedLenderFee).to.be.greaterThan(0);
      expect(config.expectedLenderPoolCodeHash).to.match(/^0x[0-9a-f]{64}$/);
      expect(config.expectedPrimaryExitRouteKey).to.be.greaterThan(0);
    }
    expect(() => flareExecutorConfiguration({})).to.throw(
      "market must be a reviewed Flare market descriptor",
    );
  });
});
