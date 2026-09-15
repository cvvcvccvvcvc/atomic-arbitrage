const WETH = "0x4200000000000000000000000000000000000006";
const EURC = "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42";

export const BASE_EURC_WETH_MARKET = Object.freeze({
  id: "base-eurc-weth",
  name: "Base EURC/WETH ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xE72258d2844Dcd3092825D51bF3C380424723B2d",
    sourcePoolAddress: "0xB20f018Dde5A6FE7F93c31Da05a5Da9EfBc52772",
    sourcePluginAddress: "0xB984C1E2ccaA7DE48a7e7D8C5465f0c0D45efAA3",
    expectedSourcePluginCodeHash:
      "0xb9b6b6284079d97da8a9ff105f20f3e4d30181e6fc5e67f3e896de4879ad8886",
    token0Address: WETH,
    token1Address: EURC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-5bp",
      poolAddress: "0xaa5fe7dcc07dcb8b7afcd1b93874e7cb1e0ab50b",
      routerAddress: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 8_695_652_000_000n,
    depositResolution: 100_000n,
  }),
});
