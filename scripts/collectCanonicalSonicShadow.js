import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= SONIC_REVIEW_MARKETS.map(({ id }) => id).join(",");
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
