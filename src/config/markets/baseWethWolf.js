const WETH = "0x4200000000000000000000000000000000000006";
const WOLF = "0x77Ca224436B132CD83581826669025Ed9cfd9b94";

export const BASE_WETH_WOLF_MARKET = Object.freeze({
  id: "base-weth-wolf",
  name: "Base WETH/WOLF ICHI to Uniswap V3 exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x13b4AB6b3D78487F5511cA98d08C6722223eB9c4",
    sourcePoolAddress: "0x363D5FAaEA0cdd277f8F7E6578dcEfbFB4A17520",
    sourcePluginAddress: "0x9e655C1187C5Ed840Ba8079185a01703287FFC49",
    expectedSourcePluginCodeHash:
      "0xa9a460c30b1721c4e41aaba3a00734d5cc8b0ac2a61693ac8d3d159b64bc4e8c",
    token0Address: WETH,
    token1Address: WOLF,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-1bp",
      poolAddress: "0x62952aA2b466017eaabE06420c672eB3E152Df58",
      protocol: "uniswap-v3",
      wordRadius: 4,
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
