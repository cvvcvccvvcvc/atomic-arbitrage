import { CITREA_REVIEW_MARKETS } from "../src/config/markets/citreaReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= CITREA_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_CANONICAL_TRANSPORT ??= "http-poll";
process.env.SHADOW_CANONICAL_RPC_URL ??= "https://rpc.mainnet.citrea.xyz";
process.env.SHADOW_CANONICAL_RPC_FALLBACK_URLS ??= "https://rpc.citreascan.com";
process.env.SHADOW_RPC_BATCH_MAX_COUNT ??= "100";
process.env.SHADOW_HTTP_POLL_INTERVAL_MS ??= "1000";

const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
