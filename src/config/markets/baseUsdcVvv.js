import { BASE_WETH_USDC_GAS_POOL } from "./baseWethUsdc.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const VVV = "0xacfE6019Ed1A7Dc6f7B508C02d1b04ec88cC21bf";

export const BASE_VVV_USDC_MARKET = Object.freeze({
  id: "base-vvv-usdc",
  name: "Base VVV/USDC ICHI to Uniswap V3 exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x79314ccc98CBc74826Df59c336BA8Ad01f301D2d",
    sourcePoolAddress: "0x02107bAb40bBA06AE979A15f67B5AD3853c5E116",
    sourcePluginAddress: "0xd038D720D6784067e67176fd4DA5939C49Efae9f",
    expectedSourcePluginCodeHash:
      "0x61bce41e401bdc14d78bdff807ff0f072a09b7f79f7ef5fd1964c7a2ef1ce19d",
    token0Address: USDC,
    token1Address: VVV,
    expectedToken0Decimals: 6,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-30bp",
      poolAddress: "0x67a11022b7b6ed66f81233f6c8ed6e48f7826530",
      protocol: "uniswap-v3",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
  ]),
  auxiliaryPools: Object.freeze([BASE_WETH_USDC_GAS_POOL]),
  gasPriceRoute: Object.freeze({
    id: "base-gas-weth-usdc-vvv",
    poolIds: Object.freeze([
      BASE_WETH_USDC_GAS_POOL.id,
      "uniswap-30bp",
    ]),
    tokenPath: Object.freeze([WETH, USDC, VVV]),
  }),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 1_000_000_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
