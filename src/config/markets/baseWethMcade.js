const WETH = "0x4200000000000000000000000000000000000006";
const MCADE = "0xc48823ec67720a04a9dfd8c7d109b2c3d6622094";

export const BASE_WETH_MCADE_MARKET = Object.freeze({
  id: "base-weth-mcade",
  name: "Base WETH/MCADE ICHI to Aerodrome Classic exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x07d39186f4fb67e6ac856133b9149403e4769fc5",
    sourcePoolAddress: "0x6fae4c404be7bdd12492385498f8c6e5177e4532",
    sourcePluginAddress: "0xd4eafc1c23ee0381606df082bea6fd9a4b66b9bc",
    expectedSourcePluginCodeHash:
      "0xb9ff8720bdf76e60c20724fc4afd0d110c1f69b19a1047b2a847511cdce18e4d",
    token0Address: WETH,
    token1Address: MCADE,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 0,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-classic-30bp",
      model: "volatile-constant-product",
      protocol: "aerodrome-classic",
      poolAddress: "0x2b4a56fc7f4b78b7e27801df979d350afdfa26b5",
      expectedPoolCodeHash:
        "0x7dd6ffe6daf4e82054c91becd71b8c9ba0a135f0f403da1ef7b0f81bb8ba4408",
      expectedStable: false,
      feeMode: "aerodrome-classic",
      feeSourceAddress: "0x420dd381b31aef6683db6b902084cb0ffece40da",
      expectedFeeSourceCodeHash:
        "0xe2a176e5d2bcfb214b784ec6d6733708a6376a464f203cc265c284c9f349fea3",
    }),
  ]),
  funding: Object.freeze({
    protocol: "morpho",
    expectedPremiumBps: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 50_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
  conservativeCost: Object.freeze({
    kind: "fixed-deposit-token",
    amount: 50_000_000_000_000n,
  }),
});
