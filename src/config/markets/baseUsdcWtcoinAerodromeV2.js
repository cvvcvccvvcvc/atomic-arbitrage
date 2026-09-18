import { BASE_USDC_GAS_PRICING } from "./baseWethUsdc.js";

const WTCOIN = "0x5cDa0E1CA4ce2af96315f7F8963C85399c172204";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export const BASE_USDC_WTCOIN_AERODROME_V2_MARKET = Object.freeze({
  ...BASE_USDC_GAS_PRICING,
  id: "base-usdc-wtcoin-aerodrome-v2",
  name: "Base USDC/wtCOIN AerodromeV2 ICHI to Hydrex exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x7e90E63EA54115f19C11015B84DCe52D823eFB2C",
    sourcePoolAddress: "0x4618dFcbC52d9fbCd45Ec4A65fc61B5DA57Ad205",
    sourceModel: Object.freeze({
      type: "standard-v3",
      poolStyle: "aerodrome-slipstream",
      expectedPoolCodeHash:
        "0x18308290b554b22918ea53c7e4e49eb871181d182749bf9e3a65ef949d3be808",
    }),
    token0Address: WTCOIN,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
    feeAccrualModel: Object.freeze({
      type: "standard-v3-nft",
      poolStyle: "aerodrome-slipstream",
      vaultFactoryAddress: "0xC327B361A0CAbA1257f674877bD03dfd0b6E3222",
      nftManagerAddress: "0xa990C6a764b73BF43cee5Bb40339c3322FB9D55F",
      expectedFarmingContract: "0xaE647a60CD11Fa3AEF86460f72a36bA02F3cDC29",
    }),
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "hydrex-dynamic",
      poolAddress: "0xab5d32ff95b58bd5e77de08738a391973ee88c81",
      protocol: "hydrex-algebra",
      feeMode: "dynamic",
      wordRadius: 2,
      boundToLoadedLiquidity: true,
      expectedPoolCodeHash:
        "0x9aae178e8cdf0408ef2b8ac0915fc1f72185f17a9103940b4d70f543ab1549b3",
      routerAddress: "0x6f4bE24d7dC93b6ffcBAb3Fd0747c5817Cea3F9e",
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 100_000n,
  }),
});
