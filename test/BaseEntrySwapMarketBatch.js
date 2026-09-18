import { expect } from "chai";

import { morphoPrincipal } from "../src/adapters/evm/readMorphoPrincipalCapacities.js";
import {
  BASE_ENTRY_SWAP_REVIEW_MARKETS,
  BASE_ENTRY_SWAP_REVIEW_MARKETS_BY_ID,
} from "../src/config/markets/baseEntrySwapReviewMarkets.js";
import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";

describe("Base entry-swap review market batch", function () {
  it("adds seven inverse directions through reviewed existing pool models", function () {
    expect(BASE_ENTRY_SWAP_REVIEW_MARKETS).to.have.length(7);
    expect(new Set(BASE_ENTRY_SWAP_REVIEW_MARKETS.map(({ id }) => id)).size).to.equal(7);
    for (const market of BASE_ENTRY_SWAP_REVIEW_MARKETS) {
      expect(BASE_ENTRY_SWAP_REVIEW_MARKETS_BY_ID[market.id]).to.equal(market);
      expect(CANONICAL_SHADOW_MARKETS[market.id]).to.equal(market);
      expect(market.strategy.kind).to.equal("entry-swap");
      expect(market.exitPools).to.not.be.empty;
    }
  });

  it("borrows the paired token rather than the Vault deposit token", function () {
    for (const market of BASE_ENTRY_SWAP_REVIEW_MARKETS) {
      const depositIndex = market.vaultSpec.expectedDepositTokenIndex;
      const pairedIndex = 1 - depositIndex;
      const expected = pairedIndex === 0
        ? market.vaultSpec.token0Address
        : market.vaultSpec.token1Address;
      expect(market.funding.tokenIndex).to.equal(pairedIndex);
      expect(morphoPrincipal(market).token.toLowerCase()).to.equal(
        expected.toLowerCase(),
      );
    }
  });

  it("reverses the two-hop KIBBLE route for cbBTC-funded entry", function () {
    const market = BASE_ENTRY_SWAP_REVIEW_MARKETS_BY_ID["base-kibble-cbbtc"];
    expect(market.exitRoutes[0].tokenPath).to.deep.equal([
      market.vaultSpec.token1Address,
      "0x4200000000000000000000000000000000000006",
      market.vaultSpec.token0Address,
    ]);
    expect(market.exitRoutes[0].poolIds).to.deep.equal([
      "aerodrome-weth-cbbtc-dynamic",
      "uniswap-kibble-weth-30bp",
    ]);
  });
});
