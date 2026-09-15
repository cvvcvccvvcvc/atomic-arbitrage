const WETH = "0x4200000000000000000000000000000000000006";
const KTA = "0xc0634090F2Fe6c6d75e61Be2b949464aBB498973";

export const BASE_KTA_WETH_MARKET = Object.freeze({
  id: "base-kta-weth",
  name: "Base KTA/WETH ICHI to Aerodrome exits",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0x3D1ca7E78AD41b0d47d5743e39d818A81A8D1AE7",
    sourcePoolAddress: "0xC874416E1FDEE2dc291Fe1a4B7b91FB4c5875fc2",
    sourcePluginAddress: "0x2b90ec92eb9AC5dDf9a7Eb776d53303e54602204",
    expectedSourcePluginCodeHash:
      "0xd814d81a50e58a5cb5399d0b43e80556f43863bf911188d1797a885afe55d169",
    token0Address: WETH,
    token1Address: KTA,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-25bp",
      poolAddress: "0x46D710c35BdfB800a18A820712310048Ef8B5256",
      routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
      protocol: "aerodrome-slipstream",
      feeMode: "dynamic",
      wordRadius: 1,
      boundToLoadedLiquidity: true,
    }),
    Object.freeze({
      id: "aerodrome-classic-30bp",
      model: "volatile-constant-product",
      protocol: "aerodrome-classic",
      poolAddress: "0xd9edc75a3a797ec92ca370f19051babebfb2edee",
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
    minimumDeposit: 1_000_000_000_000_000_000n,
    maximumDeposit: 125_325_847_202_727_087_607_949_105n,
    depositResolution: 10_000_000_000_000_000n,
  }),
});
