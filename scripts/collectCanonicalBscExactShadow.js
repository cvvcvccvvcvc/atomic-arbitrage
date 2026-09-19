import { BSC_REVIEW_MARKETS } from "../src/config/markets/bscReviewMarkets.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

process.env.SHADOW_MARKET_IDS ??= BSC_REVIEW_MARKETS.map(({ id }) => id).join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "bsc-aave-pancake";
configureExactRpcDefault({
  providerNames: [
    "BSC_CHAINSTACK_RPC",
    "BSC_CANONICAL_RPC_URL",
    "BSC_ANCR_RPC",
    "BSC_DRPC_RPC",
    "BSC_INFURA_RPC",
    "BSC_ALCHEMY_RPC",
  ],
});
process.env.SHADOW_CANONICAL_HEAD_DELAY_MS ??= "150";
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
