process.env.SHADOW_MARKET_IDS ??= "base-usdc-weth";
process.env.SHADOW_EXACT_AUDIT_PROFILE ??= "base-morpho-pancake";
process.env.SHADOW_EXACT_RPC_URL ??= "https://mainnet-preconf.base.org";
await import("./collectCanonicalIchiShadow.js");
