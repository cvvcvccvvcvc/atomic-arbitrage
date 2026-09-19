import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= Object.values(CANONICAL_SHADOW_MARKETS)
  .filter(({ chainId }) => chainId === 8453)
  .map(({ id }) => id)
  .join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
configureExactRpcDefault({
  providerNames: [
    "BASE_CHAINSTACK_RPC",
    "BASE_CANONICAL_RPC_URL",
    "BASE_RPC_URL",
  ],
});
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
