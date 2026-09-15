const WETH = "0x4200000000000000000000000000000000000006";
const CBADA = "0xcbADA732173e39521CDBE8bf59a6Dc85A9fc7b8c";

export const BASE_WETH_CBADA_MARKET = Object.freeze({
  id: "base-weth-cbada",
  name: "Base WETH/cbADA ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x129ade4112d36353397d6184bd9c55ebe864ec7c",
    sourcePoolAddress: "0x034196aee7968d4c85b00b40c4e88ef706577cfa",
    sourcePluginAddress: "0xe6DFBf9D9CCd1ca94d9000e35B8D99d601e464a1",
    expectedSourcePluginCodeHash:
      "0xf7b8447616a7e51ec23c311904904470eb3954c287dc7c73e8a674d35ff7bc05",
    token0Address: WETH,
    token1Address: CBADA,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 600,
    expectedAuxTwapPeriod: 300,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-25bp",
      poolAddress: "0xb862f23ba38c8c65e256782b31e8c08c9aefd612",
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
