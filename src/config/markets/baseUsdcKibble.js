import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const KIBBLE = "0x64cc19A52f4D631eF5BE07947CABA14aE00c52Eb";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export const BASE_USDC_KIBBLE_MARKET = Object.freeze({
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-kibble",
  name: "Base USDC/KIBBLE ICHI to Uniswap V3 exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x62bFE37646F8D914787E01ed0Ea44e9FF518DE24",
    sourcePoolAddress: "0xCd280042F629FA2384179911f9Cb1F932b9F26C8",
    sourcePluginAddress: "0xBb2c7d2dEe3AafCA5AC34CA97E7cB51863EdFA31",
    expectedSourcePluginCodeHash:
      "0x829b66bc74b1342c160d9a23c63bccf5bd3ce516635a74616e530e4c848e751f",
    token0Address: KIBBLE,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-100bp",
      poolAddress: "0x7c8dF6593A45A6EDB133467c2D88F693f3003089",
      protocol: "uniswap-v3",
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
