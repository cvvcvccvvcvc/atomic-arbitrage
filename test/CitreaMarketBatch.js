import { expect } from "chai";

import {
  CITREA_REVIEW_MARKETS,
  CITREA_REVIEW_MARKETS_BY_ID,
  citreaPoolFlashExecutorConfiguration,
  supportsCitreaPoolFlashExecutor,
} from "../src/config/markets/citreaReviewMarkets.js";
import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

function sides(market) {
  const tokens = [market.vaultSpec.token0Address, market.vaultSpec.token1Address];
  const depositIndex = market.vaultSpec.expectedDepositTokenIndex;
  return {
    deposit: tokens[depositIndex],
    paired: tokens[1 - depositIndex],
    principal:
      market.strategy?.kind === "entry-swap"
        ? tokens[1 - depositIndex]
        : tokens[depositIndex],
  };
}

describe("Citrea review market batch", function () {
  it("describes the seven funded directions with independent exits", function () {
    expect(CITREA_REVIEW_MARKETS).to.have.length(7);
    expect(Object.keys(CITREA_REVIEW_MARKETS_BY_ID)).to.have.length(7);
    expect(
      CITREA_REVIEW_MARKETS.reduce(
        (sum, market) => sum + market.structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(118_558.62316259771, 0.000001);

    for (const market of CITREA_REVIEW_MARKETS) {
      expect(CITREA_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(CANONICAL_SHADOW_MARKETS[market.id]).to.equal(market);
      expect(market.chainId).to.equal(4_114);
      expect(market.providerEnvironment).to.deep.equal({
        rpc: ["CITREA_RPC_URL", "CITREA_SCAN_RPC_URL"],
        wss: [],
      });
      expect(market.reviewStatus).to.equal("descriptor-reviewed");
      expect(market.sourceFeePercent).to.equal("dynamic");
      expect(market.vaultSpec.multicallAddress).to.equal(null);
      expect(market.exitPools.every((pool) => pool.multicallAddress === null)).to.equal(
        true,
      );
      expect(market.exitPools.every((pool) => pool.feeMode === "dynamic")).to.equal(
        true,
      );
    }
  });

  it("models five direct and two paired-principal entry directions", function () {
    expect(
      CITREA_REVIEW_MARKETS.filter(({ strategy }) => strategy === undefined),
    ).to.have.length(5);
    expect(
      CITREA_REVIEW_MARKETS.filter(
        ({ strategy }) => strategy?.kind === "entry-swap",
      ),
    ).to.have.length(2);

    for (const market of CITREA_REVIEW_MARKETS) {
      const { deposit, paired, principal } = sides(market);
      expect(market.funding.tokenIndex).to.equal(
        market.strategy?.kind === "entry-swap"
          ? 1 - market.vaultSpec.expectedDepositTokenIndex
          : market.vaultSpec.expectedDepositTokenIndex,
      );
      expect(market.funding.candidates).to.have.length(1);
      expect(market.funding.candidates[0]).to.include({
        protocol: "algebra-integral-pool",
        assetAddress: principal,
        expectedFeePips: 100,
      });
      expect(market.exitPools).to.have.length(2);
      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).to.equal(false);
      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.funding.candidates[0].lenderAddress.toLowerCase(),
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

  it("binds all seven directions to one immutable two-hop executor", function () {
    const supported = CITREA_REVIEW_MARKETS.filter(
      supportsCitreaPoolFlashExecutor,
    );
    expect(supported).to.have.length(7);
    for (const market of supported) {
      const config = citreaPoolFlashExecutorConfiguration(market);
      expect(config).to.include({
        expectedChainId: 4_114,
        entrySwap: market.strategy?.kind === "entry-swap",
        lenderProtocol: 1,
        expectedLenderFee: 100,
        primaryExitProtocol: 2,
        secondaryExitProtocol: 0,
        expectedPrimaryExitRouteKey: 0,
        primaryExitPoolAddress: market.exitPools[0].poolAddress,
      });
      expect(config.primaryExitIntermediateToken.toLowerCase()).to.equal(
        market.routes[0].tokenPath[1].toLowerCase(),
      );
    }
  });

  it("pins every source, exit and lender to a reviewed bytecode identity", function () {
    for (const market of CITREA_REVIEW_MARKETS) {
      expect(market.vaultSpec.expectedSourcePoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
      expect(market.vaultSpec.sourcePluginBeaconAddress).to.equal(
        "0x72d71092d225437b373fD6D71513572413fE16cB",
      );
      expect(market.vaultSpec.expectedSourcePluginImplementationAddress).to.equal(
        "0x9fad6Fd657ffD9045a1377C692F8Bb2d3d57C7B6",
      );
      for (const pool of market.exitPools) {
        expect(pool.expectedPoolCodeHash).to.match(/^0x[0-9a-f]{64}$/);
      }
      expect(market.funding.candidates[0].expectedPoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
    }
  });
});
