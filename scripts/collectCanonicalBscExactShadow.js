import { BSC_REVIEW_MARKETS } from "../src/config/markets/bscReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= BSC_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "bsc-aave-pancake";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.BSC_CHAINSTACK_RPC;
process.env.SHADOW_CANONICAL_HEAD_DELAY_MS ??= "150";
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
