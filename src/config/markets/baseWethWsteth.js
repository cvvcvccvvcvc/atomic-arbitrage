const WETH = "0x4200000000000000000000000000000000000006";
const WSTETH = "0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452";

export const BASE_WSTETH_WETH_MARKET = Object.freeze({
  id: "base-wsteth-weth",
  name: "Base wstETH/WETH ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x8eaE89Ac0902f03258B3077cf3E58D153C57C278",
    sourcePoolAddress: "0x19398851F424e03eED4b09A47f3bf5b0Dd85805b",
    sourcePluginAddress: "0x5340391F92115dB4fc8f78B2A3eB8257DB8DB879",
    expectedSourcePluginCodeHash:
      "0x10b13f0c3faea7f188d0a9005f45eb14f40047e991e3f2fffb996c935a2421b8",
    token0Address: WETH,
    token1Address: WSTETH,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-0.9bp",
      poolAddress: "0x861a2922be165a5bd41b1e482b49216b465e1b5f",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 100_000_000_000_000n,
    maximumDeposit: 4_238_419_578_107_715_392_764n,
    depositResolution: 10_000_000_000_000n,
  }),
});
