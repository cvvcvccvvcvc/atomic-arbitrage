import { CANONICAL_SHADOW_MARKETS } from "../src/config/markets/index.js";

process.env.SHADOW_MARKET_IDS ??= Object.values(CANONICAL_SHADOW_MARKETS)
  .filter(({ chainId }) => chainId === 8453)
  .map(({ id }) => id)
  .join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "canonical-morpho-v3";
process.env.SHADOW_EXACT_RPC_URL ??= process.env.BASE_CHAINSTACK_RPC;
const { runCanonicalIchiShadow } = await import("./collectCanonicalIchiShadow.js");
await runCanonicalIchiShadow();
