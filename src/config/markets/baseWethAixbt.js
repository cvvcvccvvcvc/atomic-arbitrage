const WETH = "0x4200000000000000000000000000000000000006";
const AIXBT = "0x4F9Fd6Be4a90f2620860d680c0d4d5Fb53d1A825";

export const BASE_WETH_AIXBT_MARKET = Object.freeze({
  id: "base-weth-aixbt",
  name: "Base WETH/AIXBT Thirdfy ICHI to Aerodrome exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x0313Ef85a9a7C0C540450A83cc23B2342e91E126",
    sourcePoolAddress: "0xe3AD77aD97576358741BE55Ee4a0e6E8F32DaC27",
    sourcePluginAddress: "0xb87cee3c2Fe61E9fb3C911B0e1366C9E51979C8B",
    expectedSourcePluginCodeHash:
      "0xa47ec7c305c058fda3c3d6da2a487e73ea7aba6c0da4b78c658cd57710eef951",
    token0Address: WETH,
    token1Address: AIXBT,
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
      id: "aerodrome-dynamic",
      poolAddress: "0x22a52bb644f855ebd5ca2edb643ff70222d70c31",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 2,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
