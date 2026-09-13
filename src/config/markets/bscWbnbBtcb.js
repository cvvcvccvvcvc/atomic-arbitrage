export const BSC_WBNB_BTCB_MARKET = Object.freeze({
  id: "bsc-wbnb-btcb",
  chainId: 56,
  name: "BSC WBNB/BTCB ICHI to Pancake V3",
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BSC_CANONICAL_RPC_URL"]),
    wss: Object.freeze(["BSC_CANONICAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x73C880022A1D1acAB963b79C8d1DcCBe8848eeE9",
    sourcePoolAddress: "0xebe40E120bAc0D8F9793C080B4Ce1653961930C8",
    sourcePluginAddress: "0x0950c8973A6D9cE4436898d9a10af1623cE594F0",
    expectedSourcePluginCodeHash:
      "0x96cfb5c5163d64c645c804098cf4f3a3044a2328f02d47c63e788803e5f0f42a",
    token0Address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c",
    token1Address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPool: Object.freeze({
    id: "pancake",
    poolAddress: "0x6bbc40579ad1bbd243895ca0acb086bb6300d636",
    routerAddress: "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4",
    protocol: "pancake-v3",
    wordRadius: 1,
  }),
  funding: Object.freeze({
    protocol: "aave-v3",
    poolAddress: "0x6807dc923806fE8Fd134338EABCA509979a7e0cB",
    expectedPremiumBps: 5,
  }),
  sizing: Object.freeze({
    minimumDeposit: 50_000_000_000_000_000n,
    maximumDeposit: 5_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
  conservativeGas: Object.freeze({
    units: 1_400_000n,
    gasPriceWei: 50_000_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "native-gas",
  }),
});
