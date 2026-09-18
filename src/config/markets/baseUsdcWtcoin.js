import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const WTCOIN = "0x5cDa0E1CA4ce2af96315f7F8963C85399c172204";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export const BASE_USDC_WTCOIN_MARKET = Object.freeze({
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-wtcoin",
  name: "Base USDC/wtCOIN ICHI to concentrated-liquidity exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x5DF66A84A4fDE518FB6F1c20880f556b612a3275",
    sourcePoolAddress: "0xab5d32fF95b58bD5e77De08738a391973eE88C81",
    sourcePluginAddress: "0x988eD03dEF0A9f1213696Fd84e76E1315A3D0652",
    expectedSourcePluginCodeHash:
      "0xb39e134485ce23e9c8b55014207d98930fe13621971c07da7ad8f23a9def807e",
    token0Address: WTCOIN,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-30bp",
      poolAddress: "0x4618dfcbc52d9fbcd45ec4a65fc61b5da57ad205",
      routerAddress: "0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 2,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 100_000n,
  }),
});
