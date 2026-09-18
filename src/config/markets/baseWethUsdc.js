const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29",
  sourcePluginAddress: "0xf5cbFF5c671379836c431EE0941feB42b1d0e0Dd",
  sourcePluginBeaconAddress: "0x106937fc03212a762be17d529893a32e47ba13a1",
  expectedSourcePluginImplementationAddress:
    "0xAF11628e68e8bD45375560E549Ab8411FA034D4F",
  token0Address: WETH,
  token1Address: USDC,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 6,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

export const BASE_WETH_USDC_EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "pancake-1bp",
    poolAddress: "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38",
    protocol: "pancake-v3",
    wordRadius: 2,
  }),
  Object.freeze({
    id: "aerodrome-0.8bp",
    poolAddress: "0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd",
    routerAddress: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 32,
    boundToLoadedLiquidity: true,
  }),
]);

export const BASE_WETH_USDC_GAS_POOL = Object.freeze({
  ...BASE_WETH_USDC_EXIT_POOLS[0],
  id: "base-gas-weth-usdc-pancake-1bp",
});

export const BASE_USDC_GAS_PRICING = Object.freeze({
  auxiliaryPools: Object.freeze([BASE_WETH_USDC_GAS_POOL]),
  gasPriceRoute: Object.freeze({
    id: BASE_WETH_USDC_GAS_POOL.id,
    poolIds: Object.freeze([BASE_WETH_USDC_GAS_POOL.id]),
    tokenPath: Object.freeze([WETH, USDC]),
  }),
});

const BASE = Object.freeze({
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  exitPools: BASE_WETH_USDC_EXIT_POOLS,
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
});

export const BASE_WETH_USDC_MARKET = Object.freeze({
  ...BASE,
  id: "base-weth-usdc",
  name: "Base WETH/USDC ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x07e72e46c319a6d5aca28ad52f5c41a7821989ad",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 4_000_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});

export const BASE_USDC_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-usdc-weth",
  name: "Base USDC/WETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 100_000n,
  }),
});
