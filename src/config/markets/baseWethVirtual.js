const VIRTUAL = "0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b";
const WETH = "0x4200000000000000000000000000000000000006";

const SOURCE = Object.freeze({
  sourcePoolAddress: "0xc142affc7191aa77eF644A790da10A9AA8B01F7E",
  sourcePluginAddress: "0xe3E8A21D1297A557E65A1d72eeFEAE3f4C8c4945",
  expectedSourcePluginCodeHash:
    "0x11ba22974199be5a157ce28b77325f335d997fb912d1dc16ca5b4e8e90806c66",
  token0Address: VIRTUAL,
  token1Address: WETH,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 18,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

export const BASE_WETH_VIRTUAL_EXIT_POOLS = Object.freeze([
  Object.freeze({
    id: "aerodrome-new-5bp",
    poolAddress: "0x9520E1a3BFd86DA6c1E9e5Ee4B9c2F11c413358F",
    routerAddress: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 1,
    boundToLoadedLiquidity: true,
  }),
  Object.freeze({
    id: "aerodrome-old-6bp",
    poolAddress: "0xC200F21EfE67c7F41B81A854c26F9cdA80593065",
    routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 1,
    boundToLoadedLiquidity: true,
  }),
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
]);

const BASE = Object.freeze({
  chainId: 8453,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
    wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
  }),
  exitPools: BASE_WETH_VIRTUAL_EXIT_POOLS,
  funding: Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 }),
});

export const BASE_WETH_VIRTUAL_MARKET = Object.freeze({
  ...BASE,
  id: "base-weth-virtual",
  name: "Base WETH/VIRTUAL ICHI to Aerodrome exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0xBC8F518DF711D98771076180014C2DE5d245B55C",
    expectedDepositTokenIndex: 1,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 100_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});

export const BASE_VIRTUAL_WETH_MARKET = Object.freeze({
  ...BASE,
  id: "base-virtual-weth",
  name: "Base VIRTUAL/WETH ICHI to Aerodrome exits",
  vaultSpec: Object.freeze({
    ...SOURCE,
    vaultAddress: "0x64ED1Ed19A2c007f5c60C79c2C28694f3fD8d4E8",
    expectedDepositTokenIndex: 0,
  }),
  sizing: Object.freeze({
    minimumDeposit: 10_000_000_000_000_000n,
    maximumDeposit: 10_000_000_000_000_000_000_000_000n,
    depositResolution: 1_000_000_000_000_000n,
  }),
});
