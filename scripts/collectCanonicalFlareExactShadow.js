import { FLARE_REVIEW_MARKETS } from "../src/config/markets/flareReviewMarkets.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= FLARE_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "flare-pool-flash";
configureExactRpcDefault({
  providerNames: ["FLARE_EVM_ANCR_RPC", "FLARE_DRPC_RPC"],
});
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
