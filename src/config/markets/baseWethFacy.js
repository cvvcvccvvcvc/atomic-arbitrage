const WETH = "0x4200000000000000000000000000000000000006";
const FACY = "0xFAC77f01957ed1B3DD1cbEa992199B8f85B6E886";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0xF19787f048b3401546aa7A979afa79D555C114Dd",
  sourcePluginAddress: "0xC30236Ed14a98A33b018A2382DB9aCDBd8572Bf7",
  expectedSourcePluginCodeHash:
    "0x688a0bbadf1c8efc4342703b194b01c5a8070266ee54a698185d3072f0d79afe",
  token0Address: WETH,
  token1Address: FACY,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 18,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

const EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "pancake-25bp",
    poolAddress: "0x6678D9C544B34B843fdB92B18054E05288fD42D4",
    protocol: "pancake-v3",
    wordRadius: 0,
    boundToLoadedLiquidity: true,
  }),
]);

const COMMON = Object.freeze({
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  exitPools: EXIT_POOLS,
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
});

export const BASE_WETH_FACY_MARKET = Object.freeze({
  ...COMMON,
  id: "base-weth-facy",
  name: "Base WETH/FACY ICHI to Pancake V3 exit",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x167EbB31851509Fb7C5Ba719F9a6285F98A30329",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});

export const BASE_FACY_WETH_MARKET = Object.freeze({
  ...COMMON,
  id: "base-facy-weth",
  name: "Base FACY/WETH ICHI to Pancake V3 exit",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x7dc7c66a8316f2389fea294e55cc2bc20f7314e5",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000_000_000_000_000n,
    maximumDeposit: 10_000_000_000_000_000_000_000_000n,
    depositResolution: 100_000_000_000_000_000n,
  }),
});
