import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const MRDN = "0xE57E601c06689D3e2BF7DB7bebb14B4ff28400C6";

export const BASE_USDC_MRDN_MARKET = Object.freeze({
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-mrdn",
  name: "Base USDC/MRDN ICHI to Aerodrome Slipstream exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xf1b9d70e54d01e10433a7d9a17361555e1e819ac",
    sourcePoolAddress: "0xcecf4d16114e601276ba7e8c39a309fbfc605f0e",
    sourcePluginAddress: "0x937Aa7168620324d3bC9f6D89f3AC438dBCCF08f",
    expectedSourcePluginCodeHash:
      "0xbfc22d731eaba22792e0bf38caefeebb03d03387e4334e7ae7450af6a2793613",
    token0Address: USDC,
    token1Address: MRDN,
    expectedToken0Decimals: 6,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-100bp",
      poolAddress: "0x99d9b916f55883a88713287677b05a31e436e086",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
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
