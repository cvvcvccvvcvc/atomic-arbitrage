import { HYPEREVM_REVIEW_MARKETS } from "../src/config/markets/index.js";

process.env.SHADOW_MARKET_IDS ??= HYPEREVM_REVIEW_MARKETS.map(
  ({ id }) => id,
).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
process.env.SHADOW_EXACT_RPC_URL ??=
  process.env.HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC;
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
