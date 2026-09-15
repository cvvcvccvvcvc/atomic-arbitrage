const WETH = "0x4200000000000000000000000000000000000006";
const CBDOGE = "0xcbD06E5A2B0C65597161de254AA074E489dEb510";

export const BASE_CBDOGE_WETH_MARKET = Object.freeze({
  id: "base-cbdoge-weth",
  name: "Base cbDOGE/WETH ICHI to concentrated-liquidity exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x1877087D654ddE334e116283892782135b4764Ee",
    sourcePoolAddress: "0x8772C46a7d10d7189d21Eb635A9D271c83F66263",
    sourcePluginAddress: "0x0d8735287B4256Df437dc48944Ece49c91FBD32e",
    expectedSourcePluginCodeHash:
      "0x27b6da8afb12a0e117e0c5dd28fbffa5bc73330330ccaaf9f819e4fd95feaa4e",
    token0Address: WETH,
    token1Address: CBDOGE,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 8,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "pancake-25bp",
      poolAddress: "0x28138bFEaDDC0f9Ab6Bb9303e67e2dA17fF2A7E1",
      routerAddress: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
      protocol: "pancake-v3",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
    Object.freeze({
      id: "aerodrome-100bp",
      poolAddress: "0xfb338cb462c9e44cae9f442feb09e8e904ffed47",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 100_000_000n,
    maximumDeposit: 6_701_559_400_000_000n,
    depositResolution: 10_000_000n,
  }),
});
