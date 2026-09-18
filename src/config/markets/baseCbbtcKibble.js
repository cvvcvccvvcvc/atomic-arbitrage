import { BASE_CBBTC_GAS_PRICING } from "./baseCbbtcWeth.js";

const KIBBLE = "0x64cc19A52f4D631eF5BE07947CABA14aE00c52Eb";
const WETH = "0x4200000000000000000000000000000000000006";
const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";

export const BASE_CBBTC_KIBBLE_MARKET = Object.freeze({
  ...BASE_CBBTC_GAS_PRICING,
  id: "base-cbbtc-kibble",
  name: "Base cbBTC/KIBBLE ICHI through WETH to cbBTC",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x11455f9Fdc04f8E311F80Ca5512aa639864fbB32",
    sourcePoolAddress: "0x57a7A9A089Ad233001B8956b64De8E8D302E4Efa",
    sourcePluginAddress: "0x2D6E154de344853e277D4F136Eb218a3483e04FF",
    expectedSourcePluginCodeHash:
      "0x409c833a61374e76d1320fba82c9ce79f1fabc2ddb3ef06ce9482c993eb03e5d",
    token0Address: KIBBLE,
    token1Address: CBBTC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 8,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-kibble-weth-30bp",
      poolAddress: "0x8c686cfA6b5c79D921F70FF05Bc142bFF37d78eB",
      protocol: "uniswap-v3",
      wordRadius: 1,
    }),
    Object.freeze({
      id: "aerodrome-weth-cbbtc-dynamic",
      poolAddress: "0x70aCDF2Ad0bf2402C957154f944c19Ef4e1cbAE1",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
    }),
  ]),
  exitRoutes: Object.freeze([
    Object.freeze({
      id: "kibble-weth-cbbtc",
      poolIds: Object.freeze([
        "uniswap-kibble-weth-30bp",
        "aerodrome-weth-cbbtc-dynamic",
      ]),
      tokenPath: Object.freeze([KIBBLE, WETH, CBBTC]),
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000n,
    maximumDeposit: 50_000_000n,
    depositResolution: 100n,
  }),
});
