import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const DAI = "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "uniswap-1bp",
    poolAddress: "0xC18F50d6A832f12F6DcAaeEe8D0c87A65B96787E",
    protocol: "uniswap-v3",
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  Object.freeze({
    id: "pancake-1bp",
    poolAddress: "0x345825A980BD94e1480bC4f20FE4e3DAE2F23Dd3",
    protocol: "pancake-v3",
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
]);

export const BASE_USDC_DAI_MARKET = Object.freeze({
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-dai",
  name: "Base USDC/DAI ICHI to concentrated-liquidity exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x91EB3c5928A08B9aDa859C447F7cc0fFDd7ef097",
    sourcePoolAddress: "0xd604cf300A4aE4345426dF42FFb296aa35b4bef2",
    sourcePluginAddress: "0x2Ce5fC138B4a717BD410faD4bE6bAD10AD5685b8",
    expectedSourcePluginCodeHash:
      "0xa03024a176b68ef5e6bdc598ee4f25d2949fba664396c23c30553b88819ebf2c",
    token0Address: DAI,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: EXIT_POOLS,
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 100_000n,
  }),
});
