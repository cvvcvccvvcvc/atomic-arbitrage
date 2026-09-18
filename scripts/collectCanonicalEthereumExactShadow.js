import { ETHEREUM_REVIEW_MARKETS } from "../src/config/markets/index.js";

process.env.SHADOW_MARKET_IDS ??= ETHEREUM_REVIEW_MARKETS.map(
  ({ id }) => id,
).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.ETH_CHAINSTACK_RPC;
// Ethereum's normal 12-second cadence can exceed the generic 15-second guard.
// Three missed heads is the first useful indication that this stream is stale.
process.env.SHADOW_MAXIMUM_HEAD_SILENCE_MS ??= "45000";
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
