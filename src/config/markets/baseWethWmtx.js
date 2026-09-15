const WMTX = "0x3e31966d4f81C72D2a55310A6365A56A4393E98D";
const WETH = "0x4200000000000000000000000000000000000006";

export const BASE_WMTX_WETH_MARKET = Object.freeze({
  id: "base-wmtx-weth",
  name: "Base WMTX/WETH ICHI to Aerodrome Classic exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xAC309f40A33618F4C056C2D92e46a054EBc45DE1",
    sourcePoolAddress: "0x18c772b1e324256d4eAe3D444AeD7E856a6D86e2",
    sourcePluginAddress: "0x0654432D663639af8E979f164B239d6E8512bA9c",
    expectedSourcePluginCodeHash:
      "0xdb2f35152d50f6c2878bad76310ee6315d6d026198f032bda3d366c3d23ffa7c",
    token0Address: WMTX,
    token1Address: WETH,
    expectedToken0Decimals: 6,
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
      poolAddress: "0x1dda8b6469df243971381f1f3f4137814ca68722",
      expectedPoolCodeHash:
        "0x7dd6ffe6daf4e82054c91becd71b8c9ba0a135f0f403da1ef7b0f81bb8ba4408",
      expectedStable: false,
      feeMode: "aerodrome-classic",
      feeSourceAddress: "0x420DD381b31aEf6683db6B902084cB0FFECe40Da",
      expectedFeeSourceCodeHash:
        "0xe2a176e5d2bcfb214b784ec6d6733708a6376a464f203cc265c284c9f349fea3",
    }),
  ]),
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
  sizing: Object.freeze({
    minimumDeposit: 1_000_000n,
    maximumDeposit: 340_604_559_468_874n,
    depositResolution: 100_000n,
  }),
});
