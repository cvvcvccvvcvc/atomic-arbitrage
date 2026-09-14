const CBETH = "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22";
const WETH = "0x4200000000000000000000000000000000000006";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0xB1383DC47D9971Fc999C3A9088F79E744b376e97",
  sourcePluginAddress: "0x663aB4fEFF685c4595a73bC572c5B4B56C75Ff70",
  expectedSourcePluginCodeHash:
    "0x250434c90ddeb9d755cbd741db1007cdf8d7f912cea1beef57281190406958db",
  token0Address: CBETH,
  token1Address: WETH,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 18,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

const EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "aerodrome-0.65bp",
    poolAddress: "0x47ca96ea59c13f72745928887f84c9f52c3d7348",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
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

export const BASE_WETH_CBETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-weth-cbeth",
  name: "Base WETH/cbETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x8a81412aef2deb9b4bf713f67b2f648af3cdf05a",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 5_000_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 50_000_000_000_000n,
  }),
});

export const BASE_CBETH_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-cbeth-weth",
  name: "Base cbETH/WETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x50572147b065cf490d4a3e6278bde3957df29060",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 5_000_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 50_000_000_000_000n,
  }),
});
