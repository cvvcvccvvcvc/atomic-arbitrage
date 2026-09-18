import { FLARE_REVIEW_MARKETS } from "../src/config/markets/flareReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= FLARE_REVIEW_MARKETS.map(({ id }) => id).join(",");
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
