import { ETHEREUM_REVIEW_MARKETS } from "../src/config/markets/index.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= ETHEREUM_REVIEW_MARKETS.map(
  ({ id }) => id,
).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
configureExactRpcDefault({
  providerNames: [
    "ETH_CHAINSTACK_RPC",
    "ETH_ALCHEMY_RPC",
    "ETH_INFURA_RPC",
    "ETH_DRPC_RPC",
    "ETH_ANCR_RPC",
  ],
});
// Ethereum's normal 12-second cadence can exceed the generic 15-second guard.
// Three missed heads is the first useful indication that this stream is stale.
process.env.SHADOW_MAXIMUM_HEAD_SILENCE_MS ??= "45000";
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
