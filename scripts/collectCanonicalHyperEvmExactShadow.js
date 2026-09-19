import { HYPEREVM_REVIEW_MARKETS } from "../src/config/markets/index.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= HYPEREVM_REVIEW_MARKETS.map(
  ({ id }) => id,
).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
configureExactRpcDefault({
  providerNames: ["HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC"],
});
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
