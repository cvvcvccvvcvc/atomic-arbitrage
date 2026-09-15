const WETH = "0x4200000000000000000000000000000000000006";
const DEGEN = "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed";

export const BASE_WETH_DEGEN_MARKET = Object.freeze({
  id: "base-weth-degen",
  name: "Base WETH/DEGEN Pancake ICHI to Uniswap exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x5308a901E12995f9ebbD76A82712FD4AF97325BF",
    sourcePoolAddress: "0x54D281c7cc029a9Dd71F9ACb7487dd95B1EecF5a",
    sourceModel: Object.freeze({
      type: "standard-v3",
      poolStyle: "pancake-v3",
      hasAuxTwapPeriod: false,
      expectedPoolCodeHash:
        "0x02d0bc2cd139b9b3634ae5e455543c847fe9b46eb5bfba048d70b12b105f4cfe",
    }),
    token0Address: WETH,
    token1Address: DEGEN,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 600,
    expectedAuxTwapPeriod: 0,
    feeAccrualModel: Object.freeze({
      type: "standard-v3-address",
      poolStyle: "pancake-v3",
      vaultFactoryAddress: "0x24430E837efB64EF87bb32be03437fc6005EEF74",
    }),
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "uniswap-100bp",
      poolAddress: "0x0ca6485b7e9cf814a3fd09d81672b07323535b64",
      protocol: "uniswap-v3",
      feeMode: "fixed",
      wordRadius: 3,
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
