import {
  CITREA_REVIEW_MARKETS,
  supportsCitreaPoolFlashExecutor,
} from "../src/config/markets/citreaReviewMarkets.js";

process.env.SHADOW_MARKET_IDS ??= CITREA_REVIEW_MARKETS.filter(
  supportsCitreaPoolFlashExecutor,
)
  .map(({ id }) => id)
  .join(",");
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "citrea-algebra-path";
process.env.SHADOW_EXACT_RPC_URL ??= "https://rpc.mainnet.citrea.xyz";

await import("./collectCanonicalCitreaShadow.js");
