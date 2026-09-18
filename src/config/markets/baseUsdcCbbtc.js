import { BASE_CBBTC_GAS_PRICING } from "./baseCbbtcWeth.js";
import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0x0BA69825c4C033e72309F6AC0Bde0023b15Cc97c",
  sourcePluginAddress: "0xCE28D45c1a218A45460664283586F6A0a02aFe99",
  expectedSourcePluginCodeHash:
    "0x8e5515460344b206b1397d5c6d19f94136342c534070aadaccb19c66aa99c5d8",
  token0Address: USDC,
  token1Address: CBBTC,
  expectedToken0Decimals: 6,
  expectedToken1Decimals: 8,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

const EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "pancake-1bp",
    poolAddress: "0xb94b22332abf5f89877a14cc88f2abc48c34b3df",
    routerAddress: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
    protocol: "pancake-v3",
    wordRadius: 2,
  }),
  Object.freeze({
    id: "aerodrome-deep",
    poolAddress: "0x3e66e55e97ce60096f74b7c475e8249f2d31a9fb",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
  }),
  Object.freeze({
    id: "aerodrome-new-deep",
    poolAddress: "0x160D7E9d948B16c163332a277b393c288408eb12",
    routerAddress: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
  }),
  Object.freeze({
    id: "uniswap-5bp",
    poolAddress: "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
    protocol: "uniswap-v3",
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

export const BASE_USDC_CBBTC_MARKET = Object.freeze({
  ...BASE,
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-cbbtc",
  name: "Base USDC/cbBTC ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x5febc3c9c1ce9f8e506963c498cda2cf92eedd27",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 1_000_000_000_000n,
    depositResolution: 100_000n,
  }),
});

export const BASE_CBBTC_USDC_MARKET = Object.freeze({
  ...BASE,
  ...BASE_CBBTC_GAS_PRICING,
  id: "base-cbbtc-usdc",
  name: "Base cbBTC/USDC ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x25154C35b24aF82196bAc0D143dD973335201b6a",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000n,
    maximumDeposit: 100_000_000n,
    depositResolution: 100n,
  }),
});
