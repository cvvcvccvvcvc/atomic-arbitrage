import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= SONIC_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "sonic-silo-shadow";
configureExactRpcDefault({
  providerNames: [
    "SONIC_CHAINSTACK_RPC",
    "SONIC_CANONICAL_RPC_URL",
    "SONIC_RPC_URL",
  ],
});
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
