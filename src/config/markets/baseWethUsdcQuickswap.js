import { BASE_WETH_USDC_EXIT_POOLS } from "./baseWethUsdc.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export const BASE_WETH_USDC_QUICKSWAP_MARKET = Object.freeze({
  id: "base-weth-usdc-quickswap",
  name: "Base WETH/USDC QuickSwap ICHI to concentrated-liquidity exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x136798cF528Dd92429966E0d1D1A441d4fFE4EfB",
    sourcePoolAddress: "0x5a9Ad2BB92B0B3E5C571FDD5125114E04E02be1a",
    sourcePluginAddress: "0xa6eF2Fea1347e6380F0e5C0D5Eab41486aBee1aE",
    expectedSourcePluginCodeHash:
      "0x4d6605fe59e3d0ce58ae998bf9f60fb14b42a62ce191b08e751144fd9af151a1",
    token0Address: WETH,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 600,
    expectedAuxTwapPeriod: 300,
    feeAccrualModel: Object.freeze({
      type: "algebra-integral-address",
      vaultFactoryAddress: "0x8f4E7E81a2871d84c7DCDaB6Ba6F53b6b13003Ce",
    }),
  }),
  exitPools: BASE_WETH_USDC_EXIT_POOLS,
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
