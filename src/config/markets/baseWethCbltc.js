const WETH = "0x4200000000000000000000000000000000000006";
const CBLTC = "0xcb17C9Db87B595717C857a08468793f5bAb6445F";

export const BASE_WETH_CBLTC_MARKET = Object.freeze({
  id: "base-weth-cbltc",
  name: "Base WETH/cbLTC ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xdd007099dba63deb59837e56534467759bd80637",
    sourcePoolAddress: "0x8C8063a449Eb9F020449Fec4D9F0Bca845188929",
    sourcePluginAddress: "0x051E209cf1dB5E4Dbf28b0BF1bE9063244B6e61F",
    expectedSourcePluginCodeHash:
      "0x2612a15a45c246c6a59eece5614e2b111380f0b479c27d802447d377339ef6b5",
    token0Address: WETH,
    token1Address: CBLTC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 8,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 600,
    expectedAuxTwapPeriod: 300,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-25bp",
      poolAddress: "0x200681425b0c8d78c6a467512c5d49fa56bac88a",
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
