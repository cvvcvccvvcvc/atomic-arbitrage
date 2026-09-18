import { FLARE_REVIEW_MARKETS } from "../src/config/markets/flareReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= FLARE_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "flare-pool-flash";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.FLARE_EVM_ANCR_RPC;
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
