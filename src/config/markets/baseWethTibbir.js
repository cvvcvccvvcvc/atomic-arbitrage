const WETH = "0x4200000000000000000000000000000000000006";
const TIBBIR = "0xA4A2E2ca3fBfE21aed83471D28b6f65A233C6e00";

export const BASE_WETH_TIBBIR_MARKET = Object.freeze({
  id: "base-weth-tibbir",
  name: "Base WETH/TIBBIR ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x5c95bb22f83400efbebdf9215a5b2670335cff1a",
    sourcePoolAddress: "0xB3f0828eB3375B609b49E9Fb959472a29cD6E49a",
    sourcePluginAddress: "0x1C33C59EF1832bE0Dc87775FC2e3038586862ac1",
    expectedSourcePluginCodeHash:
      "0xa21960bd62cff480d4db3fcdcd0d1d1ab44e097f93753b592fcba732b7ec37b2",
    token0Address: WETH,
    token1Address: TIBBIR,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-25bp",
      poolAddress: "0x0e4409f7a8eba3213f336daf608985302e79328c",
      routerAddress: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
