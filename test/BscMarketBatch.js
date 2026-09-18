import { expect } from "chai";

import {
  BSC_REVIEW_MARKETS,
  BSC_REVIEW_MARKETS_BY_ID,
  bscPoolFlashExecutorConfiguration,
  supportsBscPoolFlashExecutor,
} from "../src/config/markets/bscReviewMarkets.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

function tokens(market) {
  const values = [
    market.vaultSpec.token0Address,
    market.vaultSpec.token1Address,
  ];
  const deposit = market.vaultSpec.expectedDepositTokenIndex;
  return { deposit: values[deposit], paired: values[1 - deposit] };
}

describe("BSC review market batch", function () {
  it("exposes one seven-market chain profile", function () {
    expect(BSC_REVIEW_MARKETS).to.have.length(7);
    expect(Object.keys(BSC_REVIEW_MARKETS_BY_ID)).to.have.length(7);
    expect(
      BSC_REVIEW_MARKETS.reduce(
        (total, market) => total + market.structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(45_118.41, 0.001);
    for (const market of BSC_REVIEW_MARKETS) {
      expect(market.chainId).to.equal(56);
      expect(BSC_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(market.providerEnvironment.rpc).to.include("BSC_DRPC_RPC");
      expect(market.providerEnvironment.wss).to.include("BSC_DRPC_WSS");
      expect(market.funding).to.include({
        protocol: "aave-v3",
        expectedPremiumBps: 5,
      });
      expect(market.sizing.minimumDeposit).to.be.greaterThan(0n);
      expect(market.sizing.maximumDeposit).to.be.greaterThan(
        market.sizing.minimumDeposit,
      );
      expect(market.conservativeCost.amount).to.be.greaterThan(0n);
    }
  });

  it("connects every paired token to the exact deposit token", function () {
    for (const market of BSC_REVIEW_MARKETS) {
      const { deposit, paired } = tokens(market);
      const normalized = exactInputRoutes({
        routes: market.routes,
        pools: market.exitPools.map((pool) => ({
          ...pool,
          token0: {
            address:
              pool.id.includes("btcb-wbnb")
                ? "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c"
                : pool.id.includes("usdt-wbnb")
                  ? "0x55d398326f99059fF775485246999027B3197955"
                  : pool.id.includes("eth-usdt")
                    ? "0x2170Ed0880ac9A755fd29B2688956BD959F933F8"
                    : pool.id.includes("the-usdt")
                      ? "0x55d398326f99059fF775485246999027B3197955"
                      : "0x2170Ed0880ac9A755fd29B2688956BD959F933F8",
          },
          token1: {
            address:
              pool.id.includes("btcb-wbnb") ||
              pool.id.includes("usdt-wbnb") ||
              pool.id.includes("eth-wbnb")
                ? "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c"
                : pool.id.includes("eth-usdt")
                  ? "0x55d398326f99059fF775485246999027B3197955"
                  : "0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11",
          },
        })),
        tokenInAddress: paired,
        tokenOutAddress: deposit,
      });
      expect(normalized).to.have.length(2);
      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).to.equal(false);
    }
  });

  it("shares repeated source and exit state instead of duplicating it", function () {
    expect(
      new Set(
        BSC_REVIEW_MARKETS.map(({ vaultSpec }) =>
          vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).size,
    ).to.equal(5);
    expect(
      new Set(
        BSC_REVIEW_MARKETS.flatMap(({ exitPools }) =>
          exitPools.map(({ poolAddress }) => poolAddress.toLowerCase()),
        ),
      ).size,
    ).to.equal(10);
  });

  it("prices USDT settlement gas through one shared WBNB/USDT pool", function () {
    for (const id of ["bsc-usdt-eth", "bsc-usdt-the"]) {
      const market = BSC_REVIEW_MARKETS_BY_ID[id];
      expect(market.gasPriceRoute).to.deep.equal({
        id: "bsc-wbnb-usdt-gas",
        poolIds: ["usdt-wbnb-1bp"],
        tokenPath: [
          "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
          "0x55d398326f99059fF775485246999027B3197955",
        ],
        boundToLoadedLiquidity: true,
      });
      expect(market.auxiliaryPools.map(({ id: poolId }) => poolId)).to.deep.equal([
        "usdt-wbnb-1bp",
      ]);
    }
  });

  it("binds all seven direct portfolios to Aave and immutable exits", function () {
    const supported = BSC_REVIEW_MARKETS.filter(supportsBscPoolFlashExecutor);
    expect(supported).to.have.length(7);
    for (const market of supported) {
      const config = bscPoolFlashExecutorConfiguration(market);
      expect(config).to.include({
        expectedChainId: 56,
        lenderProtocol: 2,
        expectedLenderFee: 5,
        vaultAddress: market.vaultSpec.vaultAddress,
      });
      if (market.id === "bsc-usdt-the") {
        expect(config).to.include({
          primaryExitProtocol: 3,
          secondaryExitProtocol: 0,
          primaryExitPoolAddress: market.exitPools[0].poolAddress,
          primaryExitRouterAddress: market.exitPools[0].poolAddress,
          secondaryExitPoolAddress: "0x0000000000000000000000000000000000000000",
        });
      } else {
        expect(config).to.include({
          primaryExitProtocol: 0,
          secondaryExitProtocol: 0,
          primaryExitPoolAddress: market.exitPools[0].poolAddress,
          secondaryExitPoolAddress: market.exitPools[1].poolAddress,
        });
      }
    }
  });
});
