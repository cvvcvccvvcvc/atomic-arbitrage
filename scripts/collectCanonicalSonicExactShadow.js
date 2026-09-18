import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= SONIC_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "sonic-silo-shadow";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.SONIC_CHAINSTACK_RPC;
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
