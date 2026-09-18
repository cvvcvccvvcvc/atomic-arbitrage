import { expect } from "chai";

import {
  INK_REVIEW_MARKETS,
  INK_REVIEW_MARKETS_BY_ID,
  inkPoolFlashExecutorConfiguration,
  supportsInkPoolFlashExecutor,
} from "../src/config/markets/inkReviewMarkets.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

describe("Ink review market batch", function () {
  it("describes the five independently routed pool-flash directions", function () {
    expect(INK_REVIEW_MARKETS).to.have.length(5);
    expect(Object.keys(INK_REVIEW_MARKETS_BY_ID)).to.have.length(5);
    expect(
      INK_REVIEW_MARKETS.reduce(
        (sum, market) => sum + market.structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(24_103.191257274458, 0.000001);

    for (const market of INK_REVIEW_MARKETS) {
      expect(INK_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(market.chainId).to.equal(57_073);
      expect(market.providerEnvironment).to.deep.equal({
        rpc: ["INK_RPC_URL"],
        wss: ["INK_WSS_URL"],
      });
      expect(market.reviewStatus).to.equal("fixed-state-ready-public-rpc-only");
      expect(market.funding.protocol).to.equal("selector");
      expect(market.funding.candidates).to.have.length(1);
      expect(market.funding.candidates[0].protocol).to.equal(
        "uniswap-v3-pool",
      );
    }
  });

  it("keeps source, exit and lender pools distinct", function () {
    for (const market of INK_REVIEW_MARKETS) {
      const source = market.vaultSpec.sourcePoolAddress.toLowerCase();
      const exit = market.exitPools[0].poolAddress.toLowerCase();
      const lender = market.funding.candidates[0].lenderAddress.toLowerCase();
      expect(new Set([source, exit, lender])).to.have.length(3);

      const tokens = [
        market.vaultSpec.token0Address,
        market.vaultSpec.token1Address,
      ];
      const depositIndex = market.vaultSpec.expectedDepositTokenIndex;
      expect(
        exactInputRoutes({
          routes: market.routes,
          pools: market.exitPools,
          tokenInAddress: tokens[1 - depositIndex],
          tokenOutAddress: tokens[depositIndex],
        }),
      ).to.have.length(1);
      expect(market.funding.candidates[0].assetAddress.toLowerCase()).to.equal(
        tokens[depositIndex].toLowerCase(),
      );
    }
  });

  it("pins every source, exit and lender to reviewed bytecode", function () {
    for (const market of INK_REVIEW_MARKETS) {
      expect(market.vaultSpec.expectedSourcePoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
      expect(market.exitPools[0].expectedPoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
      expect(market.funding.candidates[0].expectedPoolCodeHash).to.match(
        /^0x[0-9a-f]{64}$/,
      );
    }
  });

  it("binds all five direct routes to the restricted pool-flash executor", function () {
    expect(INK_REVIEW_MARKETS.filter(supportsInkPoolFlashExecutor)).to.have.length(5);
    for (const market of INK_REVIEW_MARKETS) {
      const config = inkPoolFlashExecutorConfiguration(market);
      expect(config).to.include({
        expectedChainId: 57_073,
        vaultAddress: market.vaultSpec.vaultAddress,
        sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
        lenderPoolAddress: market.funding.candidates[0].lenderAddress,
        primaryExitPoolAddress: market.exitPools[0].poolAddress,
      });
      expect([1, 7]).to.include(config.primaryExitProtocol);
    }
  });
});
