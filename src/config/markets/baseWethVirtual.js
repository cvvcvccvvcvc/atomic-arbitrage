const VIRTUAL = "0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b";
const WETH = "0x4200000000000000000000000000000000000006";

export const BASE_WETH_VIRTUAL_MARKET = Object.freeze({
  id: "base-weth-virtual",
  name: "Base WETH/VIRTUAL ICHI to Aerodrome Classic exit",
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  vaultSpec: Object.freeze({
    vaultAddress: "0xBC8F518DF711D98771076180014C2DE5d245B55C",
    sourcePoolAddress: "0xc142affc7191aa77eF644A790da10A9AA8B01F7E",
    sourcePluginAddress: "0xe3E8A21D1297A557E65A1d72eeFEAE3f4C8c4945",
    expectedSourcePluginCodeHash:
      "0x11ba22974199be5a157ce28b77325f335d997fb912d1dc16ca5b4e8e90806c66",
    token0Address: VIRTUAL,
    token1Address: WETH,
    expectedToken0Decimals: 18,
    expectedToken1Decimals: 18,
    expectedDepositTokenIndex: 1,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  }),
  exitPools: Object.freeze([
    Object.freeze({
      id: "aerodrome-classic-dynamic",
      model: "volatile-constant-product",
      protocol: "aerodrome-classic",
      poolAddress: "0x21594b992F68495dD28d605834b58889d0a727c7",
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
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
