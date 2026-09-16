import { BSC_REVIEW_MARKETS } from "../src/config/markets/bscReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= BSC_REVIEW_MARKETS.map(({ id }) => id).join(",");
await import("./collectCanonicalIchiShadow.js");
