import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";

const baseMarketIds = Object.values(CANONICAL_SHADOW_MARKETS)
  .filter(({ chainId }) => chainId === 8453)
  .map(({ id }) => id);

if (baseMarketIds.length === 0) {
  throw new Error("canonical registry contains no Base markets");
}

process.env.SHADOW_MARKET_IDS ??= baseMarketIds.join(",");
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
