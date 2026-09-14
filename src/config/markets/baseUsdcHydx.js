const HYDX = "0x00000e7efa313F4E11Bfff432471eD9423AC6B30";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export const BASE_USDC_HYDX_MARKET = Object.freeze({
  id: "base-usdc-hydx",
  name: "Base USDC/HYDX ICHI to Hydrex Classic exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xff8b29e9f536f9a43da7868011b7b667fa8d73f7",
    sourcePoolAddress: "0x51f0B932855986B0E621c9D4DB6Eee1f4644D3D2",
    sourcePluginAddress: "0xe33a242990780Ab872Ae986AD68206478Fc85Ae1",
    expectedSourcePluginCodeHash:
      "0x4f659ee7e3a2cb0bb8fd69c82a01ffeffe5a6c1e4ec200ea39a68eec7716c728",
    token0Address: HYDX,
    token1Address: USDC,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 6,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "hydrex-classic-18bp",
      model: "volatile-constant-product",
      protocol: "hydrex-classic",
      poolAddress: "0x605abD1873737CA9a9Ec1CFa52CDfc8ef62c2E1d",
      expectedPoolCodeHash:
        "0x6b37c59693d77c2eff7e3d9e7b0c8455dfdc717348fdc5784b9f874e315d7c74",
      expectedStable: false,
      feeMode: "hydrex-classic",
    }),
  ]),
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 100_000_000_000n,
    depositResolution: 10_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 50_000n,
  }),
});
