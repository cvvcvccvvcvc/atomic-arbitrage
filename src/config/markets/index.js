import {
  BASE_CBBTC_WETH_MARKET,
  BASE_WETH_CBBTC_MARKET,
} from "./baseCbbtcWeth.js";
import { BSC_WBNB_BTCB_MARKET } from "./bscWbnbBtcb.js";

export const CANONICAL_SHADOW_MARKETS = Object.freeze(
  Object.fromEntries(
    [
      BASE_CBBTC_WETH_MARKET,
      BASE_WETH_CBBTC_MARKET,
      BSC_WBNB_BTCB_MARKET,
    ].map((market) => [market.id, market]),
  ),
);

export function canonicalShadowMarket(marketId) {
  const market = CANONICAL_SHADOW_MARKETS[marketId];
  if (!market) {
    throw new Error(
      `unknown canonical shadow market ${marketId}; expected one of ${[
        ...Object.keys(CANONICAL_SHADOW_MARKETS),
      ].join(", ")}`,
    );
  }
  return market;
}
