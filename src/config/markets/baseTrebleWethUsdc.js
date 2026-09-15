import { BASE_WETH_USDC_EXIT_POOLS } from "./baseWethUsdc.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0x82E4c6Da2d953F074329481CA3c770bA74A8961A",
  sourcePluginAddress: "0x9A9214930C6c4fCfC5dF70a9c83D2Bfa6a2bf69D",
  expectedSourcePluginCodeHash:
    "0x78b8aeec90d44fbf009f9eeb46c87a0b5adce165304048ddfd999c21cfef36b9",
  token0Address: WETH,
  token1Address: USDC,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 6,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
  feeAccrualModel: Object.freeze({
    type: "algebra-integral-nft",
    vaultFactoryAddress: "0xbA096706A850caF1cADAEfE7529Db1343a0c187E",
    nftManagerAddress: "0x457225b7A8310C2e0300686916c74B158183976e",
  }),
});

const BASE = Object.freeze({
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  exitPools: BASE_WETH_USDC_EXIT_POOLS,
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
});

export const BASE_TREBLE_USDC_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-treble-usdc-weth",
  name: "Base Trebleswap USDC/WETH ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0xa0cabee4d9f5beb83aaca2e030436d3c514d4fb4",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 100_000n,
  }),
});

export const BASE_TREBLE_WETH_USDC_MARKET = Object.freeze({
  ...BASE,
  id: "base-treble-weth-usdc",
  name: "Base Trebleswap WETH/USDC ICHI to concentrated-liquidity exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x669505c9126b5ac9f7ca2bf701f6221bab92d244",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000_000_000_000n,
    maximumDeposit: 10_000_000_000_000_000_000n,
    depositResolution: 100_000_000_000_000n,
  }),
});
