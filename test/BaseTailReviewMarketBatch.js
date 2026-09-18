import { expect } from "chai";

import { morphoPrincipal } from "../src/adapters/evm/readMorphoPrincipalCapacities.js";
import {
  BASE_TAIL_REVIEW_MARKETS,
  BASE_TAIL_REVIEW_MARKETS_BY_ID,
} from "../src/config/markets/baseTailReviewMarkets.js";
import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";

describe("Base tail review market batch", function () {
  it("registers six entry swaps and one direct market", function () {
    expect(BASE_TAIL_REVIEW_MARKETS).to.have.length(7);
    expect(new Set(BASE_TAIL_REVIEW_MARKETS.map(({ id }) => id)).size).to.equal(7);
    expect(
      BASE_TAIL_REVIEW_MARKETS.filter(
        ({ strategy }) => strategy?.kind === "entry-swap",
      ),
    ).to.have.length(6);
    for (const market of BASE_TAIL_REVIEW_MARKETS) {
      expect(BASE_TAIL_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(CANONICAL_SHADOW_MARKETS[market.id]).to.equal(market);
      expect(market.exitPools).to.not.be.empty;
    }
    expect(
      Object.values(CANONICAL_SHADOW_MARKETS).filter(
        ({ chainId }) => chainId === 8453,
      ),
    ).to.have.length(57);
  });

  it("funds every entry swap with its paired token", function () {
    for (const market of BASE_TAIL_REVIEW_MARKETS.filter(
      ({ strategy }) => strategy?.kind === "entry-swap",
    )) {
      const pairedIndex = 1 - market.vaultSpec.expectedDepositTokenIndex;
      const expected =
        pairedIndex === 0
          ? market.vaultSpec.token0Address
          : market.vaultSpec.token1Address;
      expect(market.funding.tokenIndex).to.equal(pairedIndex);
      expect(morphoPrincipal(market).token.toLowerCase()).to.equal(
        expected.toLowerCase(),
      );
    }
  });

  it("models the cbBTC to wtMSTR entry as one reversible two-hop route", function () {
    const market = BASE_TAIL_REVIEW_MARKETS_BY_ID["base-wtmstr-cbbtc"];
    expect(market.exitRoutes).to.deep.equal([
      {
        id: "cbbtc-usdc-wtmstr",
        poolIds: [
          "uniswap-cbbtc-usdc-5bp",
          "hydrex-usdc-wtmstr-30bp",
        ],
        tokenPath: [
          market.vaultSpec.token0Address,
          "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          market.vaultSpec.token1Address,
        ],
      },
    ]);
  });
});
