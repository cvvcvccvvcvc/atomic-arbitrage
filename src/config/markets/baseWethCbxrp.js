const WETH = "0x4200000000000000000000000000000000000006";
const CBXRP = "0xcb585250f852C6c6bf90434AB21A00f02833a4af";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0xEE58348059c9AD6aC345be79C399da0c200627eD",
  sourcePluginAddress: "0xf825DaE61d8C3D157EF09f41A60A1f2bB27D9E9f",
  sourcePluginBeaconAddress: "0x106937fC03212A762be17D529893A32E47bA13a1",
  expectedSourcePluginImplementationAddress:
    "0xAF11628e68e8bD45375560E549Ab8411FA034D4F",
  token0Address: WETH,
  token1Address: CBXRP,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 6,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

const EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "aerodrome-5bp",
    poolAddress: "0xb90fe999be6869af0afc557dccfbe169ea3403d6",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 3,
  }),
]);

const BASE = Object.freeze({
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

export const BASE_WETH_CBXRP_MARKET = Object.freeze({
  ...BASE,
  id: "base-weth-cbxrp",
  name: "Base WETH/cbXRP ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0xb50e046c23ab67101bfdacac5d9e14217d95b8fc",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 50_000_000_000_000n,
  }),
});

export const BASE_CBXRP_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-cbxrp-weth",
  name: "Base cbXRP/WETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0xc3518c97375bc2fba44de018da20a95dd12caeee",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 9_999_999_900_000n,
    depositResolution: 100_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 100_000n,
  }),
});
