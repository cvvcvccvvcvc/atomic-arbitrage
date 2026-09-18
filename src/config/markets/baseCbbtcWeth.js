const WETH = "0x4200000000000000000000000000000000000006";
const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0x3f9b863EF4B295d6Ba370215bcCa3785FCC44f44",
  sourcePluginAddress: "0x8c89ab9250bd4fA9d6a54628902DB584fEE779C4",
  sourcePluginBeaconAddress: "0x106937fc03212a762be17d529893a32e47ba13a1",
  expectedSourcePluginImplementationAddress:
    "0xAF11628e68e8bD45375560E549Ab8411FA034D4F",
  token0Address: WETH,
  token1Address: CBBTC,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 8,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

export const BASE_WETH_CBBTC_EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "pancake-1bp",
    poolAddress: "0xc211e1f853a898bd1302385ccde55f33a8c4b3f3",
    routerAddress: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
    protocol: "pancake-v3",
    wordRadius: 1,
  }),
  Object.freeze({
    id: "aerodrome-low-fee",
    poolAddress: "0x7c7420dd105e2779316423ba3e973f434315efa9",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
  }),
  Object.freeze({
    id: "uniswap-5bp",
    poolAddress: "0x7aea2e8a3843516afa07293a10ac8e49906dabd1",
    protocol: "uniswap-v3",
    wordRadius: 1,
  }),
]);

export const BASE_WETH_CBBTC_GAS_POOL = Object.freeze({
  ...BASE_WETH_CBBTC_EXIT_POOLS[0],
  id: "base-gas-weth-cbbtc-pancake-1bp",
});

export const BASE_CBBTC_GAS_PRICING = Object.freeze({
  auxiliaryPools: Object.freeze([BASE_WETH_CBBTC_GAS_POOL]),
  gasPriceRoute: Object.freeze({
    id: BASE_WETH_CBBTC_GAS_POOL.id,
    poolIds: Object.freeze([BASE_WETH_CBBTC_GAS_POOL.id]),
    tokenPath: Object.freeze([WETH, CBBTC]),
  }),
});

const BASE = Object.freeze({
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  exitPools: BASE_WETH_CBBTC_EXIT_POOLS,
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
});

export const BASE_CBBTC_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-cbbtc-weth",
  name: "Base cbBTC/WETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x558684fDAd1D3b69f920b0C8E5Ae9ff797e3f045",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 100_000n,
    maximumDeposit: 100_000_000n,
    depositResolution: 10_000n,
  }),
});

export const BASE_WETH_CBBTC_MARKET = Object.freeze({
  ...BASE,
  id: "base-weth-cbbtc",
  name: "Base WETH/cbBTC ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0xCf27Dd90878Dd88FD58bFfFCBDfBC7E0Cf7cd779",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 50_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
