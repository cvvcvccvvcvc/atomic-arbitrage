import { expect } from "chai";

import {
  SONIC_REVIEW_MARKETS,
  SONIC_REVIEW_MARKETS_BY_ID,
  sonicPoolFlashExitBindings,
  sonicPoolFlashExecutorConfiguration,
  supportsSonicPoolFlashExecutor,
} from "../src/config/markets/sonicReviewMarkets.js";
import { SONIC_FLASH_LENDERS } from "../src/config/sonicFlashLenders.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

const EXPECTED_RANKS = Object.freeze([
  2, 4, 6, 7, 8, 9, 10, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26,
  28, 29, 30,
]);

function depositAndPairedTokens(market) {
  const depositIndex = market.vaultSpec.expectedDepositTokenIndex;
  const tokens = [
    market.vaultSpec.token0Address,
    market.vaultSpec.token1Address,
  ];
  return {
    deposit: tokens[depositIndex],
    paired: tokens[1 - depositIndex],
  };
}

describe("Sonic review market batch", function () {
  it("exposes the reviewed 24-market batch to the Sonic shadow profile", function () {
    expect(SONIC_REVIEW_MARKETS).to.have.length(24);
    expect(Object.keys(SONIC_REVIEW_MARKETS_BY_ID)).to.have.length(24);
    expect(
      SONIC_REVIEW_MARKETS.map(({ selectionRank }) => selectionRank),
    ).to.deep.equal(EXPECTED_RANKS);
    expect(
      SONIC_REVIEW_MARKETS.reduce(
        (total, { structuralTvlUsd }) => total + structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(187_679.75, 0.001);
    expect(
      SONIC_REVIEW_MARKETS.filter(({ id }) => id.includes("-equalizer-")),
    ).to.have.length(1);
    for (const market of SONIC_REVIEW_MARKETS) {
      expect(market.chainId).to.equal(146);
      expect(market.reviewStatus).to.be.oneOf([
        "fixed-fork-reviewed",
        "exit-adapter-required",
      ]);
      expect(market.providerEnvironment.wss[0]).to.equal(
        "SONIC_CHAINSTACK_WSS",
      );
      expect(market.sizing.minimumDeposit)
        .to.be.a("bigint")
        .and.greaterThan(0n);
      expect(market.sizing.maximumDeposit).to.be.greaterThan(
        market.sizing.minimumDeposit,
      );
      expect(SONIC_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
    }
  });

  it("connects every exit route and keeps it independent from the source pool", function () {
    for (const market of SONIC_REVIEW_MARKETS) {
      const { deposit, paired } = depositAndPairedTokens(market);
      const normalized = exactInputRoutes({
        routes: market.routes,
        pools: market.exitPools,
        tokenInAddress: paired,
        tokenOutAddress: deposit,
      });
      expect(normalized).to.have.length(market.routes.length);
      expect(normalized.map(({ poolIds }) => poolIds)).to.deep.equal(
        market.routes.map(({ poolIds }) => poolIds),
      );
      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).to.equal(false);
    }
  });

  it("funds the exact deposit asset only through reviewed lender identities", function () {
    const lendersById = new Map(
      SONIC_FLASH_LENDERS.map((lender) => [lender.id, lender]),
    );
    for (const market of SONIC_REVIEW_MARKETS) {
      const { deposit } = depositAndPairedTokens(market);
      expect(market.funding.assetAddress.toLowerCase()).to.equal(
        deposit.toLowerCase(),
      );
      expect(market.funding.lenderIds).to.not.be.empty;
      expect(market.funding.candidates.map(({ id }) => id)).to.deep.equal(
        market.funding.lenderIds,
      );
      for (const lenderId of market.funding.lenderIds) {
        const lender = lendersById.get(lenderId);
        expect(lender, `${market.id} lender ${lenderId}`).to.not.equal(
          undefined,
        );
        expect(lender.assetAddress.toLowerCase()).to.equal(
          deposit.toLowerCase(),
        );
      }
    }
  });

  it("records the reviewed curve and route coverage without approximating it", function () {
    const pools = [
      ...new Map(
        SONIC_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map(
          (pool) => [pool.id, pool],
        ),
      ).values(),
    ];
    const counts = pools.reduce(
      (result, { model }) => ({ ...result, [model]: (result[model] ?? 0) + 1 }),
      {},
    );
    expect(counts).to.deep.equal({
      "concentrated-liquidity": 10,
      "balancer-weighted": 1,
      "balancer-gyro-eclp": 2,
      "volatile-constant-product": 2,
      "solidly-stable": 1,
    });
    expect(
      SONIC_REVIEW_MARKETS.filter(
        ({ routes }) => routes[0].poolIds.length === 2,
      ),
    ).to.have.length(3);
    expect(
      SONIC_REVIEW_MARKETS.filter(({ routes }) => routes.length === 2),
    ).to.have.length(2);
    expect(
      SONIC_REVIEW_MARKETS.every(
        ({ reviewStatus }) => reviewStatus === "fixed-fork-reviewed",
      ),
    ).to.equal(true);
  });

  it("binds direct Shadow, Solidly and Balancer routes to zero-fee Silo flash lenders", function () {
    const supported = SONIC_REVIEW_MARKETS.filter(
      supportsSonicPoolFlashExecutor,
    );
    expect(supported).to.have.length(24);
    for (const market of supported) {
      const config = sonicPoolFlashExecutorConfiguration(market);
      expect(config).to.include({
        expectedChainId: 146,
        lenderProtocol: 3,
        expectedLenderFee: 0,
      });
      const sequential = market.routes[0].poolIds.length === 2;
      expect(config.sequentialExit).to.equal(sequential);
      if (sequential) {
        expect(config.secondaryExitPoolAddress).not.to.equal(
          "0x0000000000000000000000000000000000000000",
        );
        const secondExit = sonicPoolFlashExitBindings(market)[1];
        if (secondExit.protocol === "shadow-v3") {
          expect(config.secondaryFirstPoolDeployer).to.equal(
            "0x8BBDc15759a8eCf99A92E004E0C64ea9A5142d59",
          );
          expect(config.secondarySecondPoolDeployer).to.equal(
            "0xcD2d0637c94fe77C2896BbCBB174cefFb08DE6d7",
          );
        }
        continue;
      }
      expect(config.secondaryExitProtocol).to.equal(0);
      const solidly = ["sonic-swapx-os-ws", "sonic-swapx-ws-swpx"].includes(
        market.id,
      );
      const balancer = config.primaryExitProtocol === 4;
      expect(config.primaryExitProtocol).to.equal(balancer ? 4 : solidly ? 3 : 1);
      if (balancer) {
        expect(config.expectedPrimaryExitRouteKey).to.equal(0);
        expect(config.primaryExitRouterAddress).not.to.equal(
          config.primaryExitPoolAddress,
        );
      } else if (solidly) {
        expect(config.primaryExitRouterAddress).to.equal(
          config.primaryExitPoolAddress,
        );
      } else {
        expect(config.expectedPrimaryExitRouteKey).to.be.greaterThan(0);
        expect(config.primaryFirstPoolDeployer).to.equal(
          "0x8BBDc15759a8eCf99A92E004E0C64ea9A5142d59",
        );
        expect(config.primarySecondPoolDeployer).to.equal(
          "0xcD2d0637c94fe77C2896BbCBB174cefFb08DE6d7",
        );
      }
    }
  });
});
