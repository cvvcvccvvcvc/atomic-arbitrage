const WETH = "0x4200000000000000000000000000000000000006";
const DEXTF = "0xB69bBB15095C0949489FBB43951d2b750Fa7fA89";

export const BASE_WETH_DEXTF_MARKET = Object.freeze({
  id: "base-weth-dextf",
  name: "Base WETH/DEXTF ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xed485e9e60d0e1085eb159d15455a16ed56abeda",
    sourcePoolAddress: "0xc3f617c8a3da6d286c8f97af946a8f293632c852",
    sourcePluginAddress: "0x2d3a4a8676bf10eE32186d17D13a675158A80af5",
    expectedSourcePluginCodeHash:
      "0xb693fbfa28cfe29f04965cfe80803560847089b1b7dfce7846b4deefe1d42fb6",
    token0Address: WETH,
    token1Address: DEXTF,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-30bp",
      poolAddress: "0x5f198375776642b495af7c4cef69b9b6e9246f8a",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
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
