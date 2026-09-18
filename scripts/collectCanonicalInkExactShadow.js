import { INK_REVIEW_MARKETS } from "../src/config/markets/inkReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= INK_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "ink-pool-flash";
process.env.INK_RPC_URL ??= "https://rpc-qnd.inkonchain.com";
process.env.INK_WSS_URL ??= "wss://rpc-qnd.inkonchain.com";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.INK_RPC_URL;

const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
