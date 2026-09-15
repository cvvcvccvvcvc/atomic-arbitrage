const BNKR = "0x22aF33FE49fD1Fa80c7149773dDe5890D3c76F3b";
const WETH = "0x4200000000000000000000000000000000000006";

export const BASE_WETH_BNKR_MARKET = Object.freeze({
  id: "base-weth-bnkr",
  name: "Base WETH/BNKR ICHI to concentrated-liquidity exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x0f0824706b8daa0096377054D3f942ccb0d5E3D4",
    sourcePoolAddress: "0x680581725840958141Bb328666D8Fc185aC4FA49",
    sourcePluginAddress: "0x2e72FB5CebEFE6600Dd10a6bC74238FfE3008D42",
    expectedSourcePluginCodeHash:
      "0x8ea78c520be05b6ecb9dd9e7363cf6a4e7a31ac41cd0d08e8c6a08a34dae651f",
    token0Address: BNKR,
    token1Address: WETH,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-dynamic",
      poolAddress: "0xCDD442e2De893c07146B2F1072f8e077559f9aa4",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
    Object.freeze({
      id: "uniswap-100bp",
      poolAddress: "0xaec085e5a5ce8d96a7bdd3eb3a62445d4f6ce703",
      protocol: "uniswap-v3",
      wordRadius: 0,
      boundToLoadedLiquidity: true,
    }),
  ]),
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
