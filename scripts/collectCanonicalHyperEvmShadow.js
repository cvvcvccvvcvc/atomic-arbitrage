import { HYPEREVM_REVIEW_MARKETS } from "../src/config/markets/hyperevmReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= HYPEREVM_REVIEW_MARKETS.map(({ id }) => id).join(",");
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
