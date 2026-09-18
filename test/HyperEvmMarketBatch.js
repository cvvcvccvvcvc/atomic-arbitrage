import { expect } from "chai";

import {
  HYPEREVM_REVIEW_MARKETS,
  HYPEREVM_REVIEW_MARKETS_BY_ID,
} from "../src/config/markets/hyperevmReviewMarkets.js";
import { exactInputRoutes } from "../src/domain/exactInputRoute.js";

function sides(market) {
  const tokens = [market.vaultSpec.token0Address, market.vaultSpec.token1Address];
  const index = market.vaultSpec.expectedDepositTokenIndex;
  return { deposit: tokens[index], paired: tokens[1 - index] };
}

function uniqueByAddress(values, key) {
  return new Map(values.map((value) => [value[key].toLowerCase(), value]));
}

describe("HyperEVM review market batch", function () {
  it("describes all 21 open, funded review directions", function () {
    expect(HYPEREVM_REVIEW_MARKETS).to.have.length(21);
    expect(Object.keys(HYPEREVM_REVIEW_MARKETS_BY_ID)).to.have.length(21);
    expect(
      HYPEREVM_REVIEW_MARKETS.reduce(
        (sum, market) => sum + market.structuralTvlUsd,
        0,
      ),
    ).to.be.closeTo(3_203_742.7248846265, 0.000001);

    for (const market of HYPEREVM_REVIEW_MARKETS) {
      expect(market.chainId).to.equal(999);
      expect(market.providerEnvironment).to.deep.equal({
        rpc: [
          "HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC",
          "HYPEREVM_CHAINSTACK_JSON_RPC_API_with_system_tx_WSS",
        ],
        wss: ["HYPEREVM_CHAINSTACK_WSS"],
      });
      expect(market.reviewStatus).to.equal("descriptor-reviewed");
      expect(market.funding).to.deep.equal({
        protocol: "morpho",
        expectedPremiumBps: 0,
      });
      expect(market.sizing.minimumDeposit).to.be.greaterThan(0n);
      expect(market.sizing.depositResolution).to.be.greaterThan(0n);
      expect(market.sizing.maximumDeposit).to.be.greaterThan(
        market.sizing.minimumDeposit,
      );
    }
  });

  it("uses executable exits that never reuse a source pool", function () {
    for (const market of HYPEREVM_REVIEW_MARKETS) {
      const { deposit, paired } = sides(market);
      expect(
        exactInputRoutes({
          routes: market.routes,
          pools: market.exitPools,
          tokenInAddress: paired,
          tokenOutAddress: deposit,
        }),
      ).to.have.length(1);
      expect(
        market.exitPools.some(
          ({ poolAddress }) =>
            poolAddress.toLowerCase() ===
            market.vaultSpec.sourcePoolAddress.toLowerCase(),
        ),
      ).to.equal(false);
    }
  });

  it("shares the reviewed 13 sources and 11 exit pools", function () {
    const sources = uniqueByAddress(
      HYPEREVM_REVIEW_MARKETS.map(({ vaultSpec }) => ({
        poolAddress: vaultSpec.sourcePoolAddress,
      })),
      "poolAddress",
    );
    const exits = uniqueByAddress(
      HYPEREVM_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools),
      "poolAddress",
    );
    const models = [...exits.values()].reduce((counts, { model }) => {
      counts.set(model, (counts.get(model) ?? 0) + 1);
      return counts;
    }, new Map());

    expect(sources.size).to.equal(13);
    expect(exits.size).to.equal(11);
    expect(models.get("concentrated-liquidity")).to.equal(8);
    expect(models.get("volatile-constant-product")).to.equal(1);
    expect(models.get("solidly-stable")).to.equal(2);
    expect(
      HYPEREVM_REVIEW_MARKETS.filter(
        ({ routes }) => routes[0].poolIds.length === 2,
      ),
    ).to.have.length(1);
  });

  it("refreshes the Ramses dynamic fee instead of carrying its bootstrap value", function () {
    const ramses = HYPEREVM_REVIEW_MARKETS.flatMap(
      ({ exitPools }) => exitPools,
    ).find(({ protocol }) => protocol === "ramses-v3");

    expect(ramses).to.include({ feeMode: "dynamic" });
  });

  it("prices native gas locally for every Ramses stablecoin direction", function () {
    const markets = HYPEREVM_REVIEW_MARKETS.filter(({ routes }) =>
      routes[0].poolIds.includes("ramses-usdt0-usdc-23p-04e63e"),
    );
    expect(markets).to.have.length(3);
    for (const market of markets) {
      const { deposit } = sides(market);
      expect(
        exactInputRoutes({
          routes: [market.gasPriceRoute],
          pools: market.exitPools,
          tokenInAddress: "0x5555555555555555555555555555555555555555",
          tokenOutAddress: deposit,
        }),
      ).to.have.length(1);
      expect(market.routes[0].poolIds).not.to.include(
        market.gasPriceRoute.poolIds[0],
      );
    }
  });

  it("pins every source and exit to a reviewed bytecode identity", function () {
    const hashes = [
      ...HYPEREVM_REVIEW_MARKETS.map(
        ({ vaultSpec }) => vaultSpec.expectedSourcePoolCodeHash,
      ),
      ...HYPEREVM_REVIEW_MARKETS.flatMap(({ exitPools }) =>
        exitPools.map(({ expectedPoolCodeHash }) => expectedPoolCodeHash),
      ),
    ];
    expect(hashes).to.have.length.greaterThan(21);
    for (const hash of hashes) expect(hash).to.match(/^0x[0-9a-f]{64}$/);
  });
});
