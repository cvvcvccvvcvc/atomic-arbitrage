import { BASE_WETH_VIRTUAL_EXIT_POOLS } from "./baseWethVirtual.js";

const VIRTUAL = "0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b";
const CEO = "0xA66f68ef2D8091e13585a502464bd11A159cF710";
const WETH = "0x4200000000000000000000000000000000000006";

const VIRTUAL_GAS_POOL = Object.freeze({
  ...BASE_WETH_VIRTUAL_EXIT_POOLS[0],
  id: "base-gas-weth-virtual-aerodrome-5bp",
});

export const BASE_VIRTUAL_CEO_MARKET = Object.freeze({
  auxiliaryPools: Object.freeze([VIRTUAL_GAS_POOL]),
  gasPriceRoute: Object.freeze({
    id: VIRTUAL_GAS_POOL.id,
    poolIds: Object.freeze([VIRTUAL_GAS_POOL.id]),
    tokenPath: Object.freeze([WETH, VIRTUAL]),
  }),
  id: "base-virtual-ceo",
  name: "Base VIRTUAL/CEO legacy ICHI to taxed Uniswap V2 exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x26d48a1695c7e23b68798f086c93fb5431deaeaf",
    sourcePoolAddress: "0x0829f78f95f593d1fce6318e3f038fa27e13a920",
    sourcePluginAddress: "0x4ac7768b93959375c80634f9b45a213e02194206",
    expectedSourcePluginCodeHash:
      "0xa5cb6edcda150ccabb9d24139a9bf5f4a3cfe216a7ce796482a212cb052bc60b",
    token0Address: VIRTUAL,
    token1Address: CEO,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
    feeAccrualModel: Object.freeze({
      type: "algebra-integral-address",
      vaultFactoryAddress: "0xaF5EA18bc8296e1EdF253d6f766a6e184eCAf1c3",
    }),
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-v2-30bp-taxed",
      model: "volatile-constant-product",
      protocol: "uniswap-v2",
      poolStyle: "uniswap-v2",
      poolAddress: "0x376875233c50F3f62Eb1e052F0D7aCdbbdb36a9d",
      expectedPoolCodeHash:
        "0x5b83bdbcc56b2e630f2807bbadd2b0c21619108066b92a58de081261089e9ce5",
      expectedStable: false,
      expectedFactoryAddress: "0x8909dc15e40173ff4699343b6eb8132c65e18ec6",
      feeMode: "fixed",
      fixedFeePips: 3_000,
      inputTransferFee: Object.freeze({
        mode: "project-sell-tax-bps",
        tokenAddress: CEO,
      }),
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000_000_000_000_000n,
    maximumDeposit: 6_599_999_999_999_999_999_999_999n,
    depositResolution: 100_000_000_000_000_000n,
  }),
});
