const WEETH = "0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A";
const WETH = "0x4200000000000000000000000000000000000006";

export const BASE_WETH_WEETH_MARKET = Object.freeze({
  id: "base-weth-weeth",
  name: "Base WETH/weETH ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x124D94Caa5523ebdC9EC8C20A1Ea54a587aAe6A0",
    sourcePoolAddress: "0x1c419ac8FBaf8082Eb7276fC2f243A74daf1c927",
    sourcePluginAddress: "0x094A89C34138f93e0F3CdfdCdC35c3e5Be47A61D",
    expectedSourcePluginCodeHash:
      "0x3234b31410aae684bf28c63604b3c33c49c276cc959c2910a0bee44240f9c4cc",
    token0Address: WEETH,
    token1Address: WETH,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-0.85bp",
      poolAddress: "0xbD3cd0D9d429b41F0a2e1C026552Bd598294d5E0",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 2,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
