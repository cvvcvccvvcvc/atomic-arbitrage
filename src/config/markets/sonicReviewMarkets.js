// Reviewed Sonic snapshot; no RPC URL or mutable balance is stored here.
import { SONIC_FLASH_LENDERS } from "../sonicFlashLenders.js";

export const SONIC_CHAIN_ID = 146;
export const SONIC_TOKENS = Object.freeze({
  OS: Object.freeze({
    symbol: "OS",
    address: "0xb1e25689D55734FD3ffFc939c4C3Eb52DFf8A794",
    decimals: 18,
  }),
  SWPx: Object.freeze({
    symbol: "SWPx",
    address: "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
    decimals: 18,
  }),
  USDC: Object.freeze({
    symbol: "USDC",
    address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
    decimals: 6,
  }),
  USDT: Object.freeze({
    symbol: "USDT",
    address: "0x6047828dc181963ba44974801FF68e538dA5eaF9",
    decimals: 6,
  }),
  WBTC: Object.freeze({
    symbol: "WBTC",
    address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
    decimals: 8,
  }),
  WETH: Object.freeze({
    symbol: "WETH",
    address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
    decimals: 18,
  }),
  scETH: Object.freeze({
    symbol: "scETH",
    address: "0x3bcE5CB273F0F148010BbEa2470e7b5df84C7812",
    decimals: 18,
  }),
  scUSD: Object.freeze({
    symbol: "scUSD",
    address: "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE",
    decimals: 6,
  }),
  stS: Object.freeze({
    symbol: "stS",
    address: "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
    decimals: 18,
  }),
  wS: Object.freeze({
    symbol: "wS",
    address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
    decimals: 18,
  }),
});

const SHADOW_V3_ROUTER = "0x5543c6176feb9b4b179078205d7c29eea2e2d695";
const SHADOW_V3_ROUTER_CODE_HASH =
  "0xc3b9345bed4ee4bb58fb711d23e24a99b86e7a73b55497cc010b4e405300d4d6";
const SHADOW_V3_POOL_DEPLOYER =
  "0x8BBDc15759a8eCf99A92E004E0C64ea9A5142d59";
const SHADOW_V3_FACTORY = "0xcD2d0637c94fe77C2896BbCBB174cefFb08DE6d7";
const SHADOW_V3_TICK_SPACING = Object.freeze({
  "shadow-usdc-weth": 100,
  "shadow-wbtc-usdc": 50,
  "shadow-ws-weth": 50,
  "shadow-sceth-weth": 5,
  "shadow-sts-ws": 1,
  "shadow-usdc-ws": 50,
  "shadow-scusd-usdc": 5,
  "shadow-usdt-usdc": 1,
});
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;

const EXIT_POOLS = Object.freeze({
  "shadow-usdc-weth": Object.freeze({
    id: "shadow-usdc-weth",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0x6fb30f3fcb864d49cdff15061ed5c6adfee40b40",
    expectedPoolCodeHash:
      "0xf4a3bb383ae36146b43899205c4eebad9e9b97634d98ad3b14c9e9688ea53918",
    token0: SONIC_TOKENS["USDC"],
    token1: SONIC_TOKENS["WETH"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-wbtc-usdc": Object.freeze({
    id: "shadow-wbtc-usdc",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0x8bc2f9e725cbb07c338df4e77c82190119ddd823",
    expectedPoolCodeHash:
      "0xf1c1d8fafe08611c7e10173c1c9227cfb6038807c4bf63697cb995915a157e43",
    token0: SONIC_TOKENS["WBTC"],
    token1: SONIC_TOKENS["USDC"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-ws-weth": Object.freeze({
    id: "shadow-ws-weth",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0xb6d9b069f6b96a507243d501d1a23b3fccfc85d3",
    expectedPoolCodeHash:
      "0x5cf185b0050a1a460d0ffafc985a7bec0e4aadeb5b15d2b0672de6dfdb201dcd",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["WETH"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-sceth-weth": Object.freeze({
    id: "shadow-sceth-weth",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0xc291ca0a0a0e793dc6a0442a34e1607ce1905389",
    expectedPoolCodeHash:
      "0xe9435f2198bec29497766d81041c1e24423006810de5abb6711a03c3b393c4c8",
    token0: SONIC_TOKENS["scETH"],
    token1: SONIC_TOKENS["WETH"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-sts-ws": Object.freeze({
    id: "shadow-sts-ws",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0xde861c8fc9ab78fe00490c5a38813d26e2d09c95",
    expectedPoolCodeHash:
      "0x819cca5632873825c20ae249f4ca47e19711250b0383b2e110547331fe5afaca",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["stS"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-usdc-ws": Object.freeze({
    id: "shadow-usdc-ws",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0x324963c267c354c7660ce8ca3f5f167e05649970",
    expectedPoolCodeHash:
      "0x1d186abfd606e38f53d759fd45922646baf2fa8aca5035740ea08c804f665a6b",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["USDC"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-scusd-usdc": Object.freeze({
    id: "shadow-scusd-usdc",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0x2c13383855377faf5a562f1aef47e4be7a0f12ac",
    expectedPoolCodeHash:
      "0x29ac2775a862eb6a841f2a85eae4de6635866caa490f49a7fb56d85427af219f",
    token0: SONIC_TOKENS["USDC"],
    token1: SONIC_TOKENS["scUSD"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "shadow-usdt-usdc": Object.freeze({
    id: "shadow-usdt-usdc",
    model: "concentrated-liquidity",
    protocol: "shadow-v3",
    poolAddress: "0x9053fe060f412ad5677f934f89e07524343ee8e7",
    expectedPoolCodeHash:
      "0x34f351ddbd2a4ce60abbe2471cdc1161ca8b87768862bc7f45d69a24faa76971",
    token0: SONIC_TOKENS["USDC"],
    token1: SONIC_TOKENS["USDT"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "swapx-swpx-wbtc": Object.freeze({
    id: "swapx-swpx-wbtc",
    model: "concentrated-liquidity",
    protocol: "algebra-integral",
    poolAddress: "0x3d67c89ffd3351bdcb6c763444924e61e6771275",
    expectedPoolCodeHash:
      "0xc1b880f9f60412d6f44e32abc35eb45506d30c38ba73c9bcdcb05fb377b2bffb",
    token0: SONIC_TOKENS["WBTC"],
    token1: SONIC_TOKENS["SWPx"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "swapx-ws-swpx": Object.freeze({
    id: "swapx-ws-swpx",
    model: "concentrated-liquidity",
    protocol: "algebra-integral",
    poolAddress: "0xbeca246a76942502f61bfe88f60bbc87dafefe80",
    expectedPoolCodeHash:
      "0xfc202fc80d249ec4b556136c7ac2cc3b8d88d72114ee7f6bb37da429f6f49c00",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["SWPx"],
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  "swapx-v2-ws-swpx": Object.freeze({
    id: "swapx-v2-ws-swpx",
    model: "volatile-constant-product",
    protocol: "swapx-v2",
    poolAddress: "0xf5d31549b9a1e5b8228f49542684ee97b707840e",
    expectedPoolCodeHash:
      "0x4cb8b396e10250626a3ea2faf5dc783c68ec3bbff3a3c830e6f2c9e3049d1b68",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["SWPx"],
    poolStyle: "solidly",
    expectedStable: false,
    feeMode: "fixed",
    fixedFeePips: 10_000,
  }),
  "swapx-v2-ws-os": Object.freeze({
    id: "swapx-v2-ws-os",
    model: "solidly-stable",
    protocol: "swapx-v2",
    poolAddress: "0xcfe67b6c7b65c8d038e666b3241a161888b7f2b0",
    expectedPoolCodeHash:
      "0x46f65f209b5e3207fee32433375b7d7a59813e8965328b1e4df796029ce9fb31",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["OS"],
    poolStyle: "solidly",
    expectedStable: true,
    feeMode: "fixed",
    fixedFeePips: 100,
  }),
  "defive-ws-wbtc": Object.freeze({
    id: "defive-ws-wbtc",
    model: "volatile-constant-product",
    protocol: "defive-v2",
    poolAddress: "0xff35316216ba851456bb49aa5233cc5d95840594",
    expectedPoolCodeHash:
      "0x6571e2405a30827fb6d2b4be3745a655d06d5673d64b6d4b6502af3a37f685a6",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["WBTC"],
    poolStyle: "uniswap-v2",
    expectedStable: false,
    feeMode: "fixed",
    fixedFeePips: 1_800,
    expectedFactoryAddress: "0x47524ca6578E172878aBf6fD6f3E1Cd106c551e6",
  }),
  "beets-usdc-sts": Object.freeze({
    id: "beets-usdc-sts",
    model: "balancer-weighted",
    protocol: "beets-balancer-v2",
    poolAddress: "0x713fb5036dc70012588d77a5b066f1dd05c712d7",
    vaultAddress: "0xBA12222222228d8Ba445958a75a0704d566BF2C8",
    poolId:
      "0x713fb5036dc70012588d77a5b066f1dd05c712d7000200000000000000000041",
    feePips: 4000,
    normalizedWeights: Object.freeze([300000000000000000, 700000000000000000]),
    expectedPoolCodeHash:
      "0x33f50729998dd45872d227e128143af26503a638becfac4d8e6940a333997547",
    token0: SONIC_TOKENS["USDC"],
    token1: SONIC_TOKENS["stS"],
  }),
  "beets-wbtc-weth": Object.freeze({
    id: "beets-wbtc-weth",
    model: "balancer-gyro-eclp",
    protocol: "beets-balancer-v2-gyro",
    poolAddress: "0x7a2284a1f44fe05db25cbe382475d02ee8f339a7",
    vaultAddress: "0xBA12222222228d8Ba445958a75a0704d566BF2C8",
    poolId:
      "0x7a2284a1f44fe05db25cbe382475d02ee8f339a700020000000000000000011e",
    feePips: 1000,
    expectedRateProviders: Object.freeze([
      "0x20A7E5f22a16cFB5b33258aBDC1d6d48f104bc89",
      "0x0000000000000000000000000000000000000000",
    ]),
    expectedPoolCodeHash:
      "0xb9dcd4d9e5485179ba3990488456302a5e15d34a46475fc7cd8b7bf961f41f37",
    token0: SONIC_TOKENS["WBTC"],
    token1: SONIC_TOKENS["WETH"],
  }),
  "beets-ws-sts": Object.freeze({
    id: "beets-ws-sts",
    model: "balancer-gyro-eclp",
    protocol: "beets-balancer-v2-gyro",
    poolAddress: "0x34b883e1d8d8b7750fb2311202564c5396dc8a9f",
    vaultAddress: "0xBA12222222228d8Ba445958a75a0704d566BF2C8",
    poolId:
      "0x34b883e1d8d8b7750fb2311202564c5396dc8a9f00020000000000000000010c",
    feePips: 150,
    expectedRateProviders: Object.freeze([
      "0x0000000000000000000000000000000000000000",
      "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
    ]),
    expectedPoolCodeHash:
      "0x53af824cdc30894ac47d1b697ff09bfe5e94b368c86439223aa296498c4a85df",
    token0: SONIC_TOKENS["wS"],
    token1: SONIC_TOKENS["stS"],
  }),
});

// Fixed review prices from the screened Sonic snapshot. They only choose a
// sensible local-search range; live Vault and lender limits remain decisive.
const REVIEW_PRICE_E8 = Object.freeze({
  [SONIC_TOKENS["USDC"].address.toLowerCase()]: 99_969_650n,
  [SONIC_TOKENS["scUSD"].address.toLowerCase()]: 99_911_657n,
  [SONIC_TOKENS["WETH"].address.toLowerCase()]: 239_662_006_313n,
  [SONIC_TOKENS["WBTC"].address.toLowerCase()]: 7_565_599_662_863n,
  [SONIC_TOKENS["wS"].address.toLowerCase()]: 2_583_159n,
  [SONIC_TOKENS["stS"].address.toLowerCase()]: 2_733_120n,
  [SONIC_TOKENS["OS"].address.toLowerCase()]: 2_580_496n,
});

function unitsForUsdCents(cents, decimals, priceE8) {
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function fundingFor(assetAddress) {
  const candidates = SONIC_FLASH_LENDERS.filter(
    (lender) =>
      lender.assetAddress.toLowerCase() === assetAddress.toLowerCase(),
  );
  const lenderIds = candidates.map(({ id }) => id);
  if (lenderIds.length === 0)
    throw new Error(`no reviewed Sonic lender for ${assetAddress}`);
  return Object.freeze({
    protocol: "selector",
    assetAddress,
    lenderIds: Object.freeze(lenderIds),
    candidates: Object.freeze(candidates),
  });
}

function gasPriceRoute(depositTokenAddress) {
  const deposit = depositTokenAddress.toLowerCase();
  const wS = SONIC_TOKENS.wS.address;
  if (deposit === wS.toLowerCase()) return null;
  const paths = {
    [SONIC_TOKENS.USDC.address.toLowerCase()]: {
      poolIds: ["shadow-usdc-ws"],
      tokenPath: [wS, SONIC_TOKENS.USDC.address],
    },
    [SONIC_TOKENS.WETH.address.toLowerCase()]: {
      poolIds: ["shadow-ws-weth"],
      tokenPath: [wS, SONIC_TOKENS.WETH.address],
    },
    [SONIC_TOKENS.WBTC.address.toLowerCase()]: {
      poolIds: ["shadow-usdc-ws", "shadow-wbtc-usdc"],
      tokenPath: [wS, SONIC_TOKENS.USDC.address, SONIC_TOKENS.WBTC.address],
    },
    [SONIC_TOKENS.scUSD.address.toLowerCase()]: {
      poolIds: ["shadow-usdc-ws", "shadow-scusd-usdc"],
      tokenPath: [wS, SONIC_TOKENS.USDC.address, SONIC_TOKENS.scUSD.address],
    },
    [SONIC_TOKENS.USDT.address.toLowerCase()]: {
      poolIds: ["shadow-usdc-ws", "shadow-usdt-usdc"],
      tokenPath: [wS, SONIC_TOKENS.USDC.address, SONIC_TOKENS.USDT.address],
    },
    [SONIC_TOKENS.stS.address.toLowerCase()]: {
      poolIds: ["shadow-sts-ws"],
      tokenPath: [wS, SONIC_TOKENS.stS.address],
    },
  };
  const path = paths[deposit];
  if (!path) return null;
  return Object.freeze({
    id: `sonic-gas-${path.poolIds.join("+")}`,
    poolIds: Object.freeze(path.poolIds),
    tokenPath: Object.freeze(path.tokenPath),
  });
}

function reviewedExitPool(pool) {
  if (pool.protocol !== "shadow-v3") return pool;
  const expectedRouteKey = SHADOW_V3_TICK_SPACING[pool.id];
  if (!Number.isInteger(expectedRouteKey) || expectedRouteKey <= 0) {
    throw new Error(`missing Shadow V3 tick spacing for ${pool.id}`);
  }
  return Object.freeze({
    ...pool,
    routerAddress: SHADOW_V3_ROUTER,
    expectedRouterCodeHash: SHADOW_V3_ROUTER_CODE_HASH,
    expectedRouteKey,
  });
}

function freezeMarket(spec) {
  const depositIndex = spec.vaultSpec.expectedDepositTokenIndex;
  const depositTokenAddress =
    depositIndex === 0
      ? spec.vaultSpec.token0Address
      : spec.vaultSpec.token1Address;
  const decimals =
    depositIndex === 0
      ? spec.vaultSpec.expectedToken0Decimals
      : spec.vaultSpec.expectedToken1Decimals;
  const reviewPriceE8 = REVIEW_PRICE_E8[depositTokenAddress.toLowerCase()];
  if (reviewPriceE8 === undefined) {
    throw new Error(`missing Sonic review price for ${depositTokenAddress}`);
  }
  const reviewedTvlCents = Math.ceil(spec.structuralTvlUsd * 100);
  const minimumDeposit = unitsForUsdCents(100, decimals, reviewPriceE8);
  const reviewedExitPools = spec.exitPools.map(reviewedExitPool);
  const nativeGasRoute = gasPriceRoute(depositTokenAddress);
  const auxiliaryPools = (nativeGasRoute?.poolIds ?? [])
    .filter((poolId) => !reviewedExitPools.some(({ id }) => id === poolId))
    .map((poolId) => reviewedExitPool(EXIT_POOLS[poolId]));
  return Object.freeze({
    ...spec,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze([
        "SONIC_CHAINSTACK_RPC",
        "SONIC_CANONICAL_RPC_URL",
        "SONIC_RPC_URL",
      ]),
      wss: Object.freeze([
        "SONIC_CHAINSTACK_WSS",
        "SONIC_CANONICAL_WSS_URL",
        "SONIC_WSS_URL",
      ]),
    }),
    exitPools: Object.freeze(reviewedExitPools),
    auxiliaryPools: Object.freeze(auxiliaryPools),
    ...(nativeGasRoute ? { gasPriceRoute: nativeGasRoute } : {}),
    routes: Object.freeze(
      spec.routes.map((route) =>
        Object.freeze({
          ...route,
          poolIds: Object.freeze(route.poolIds),
          tokenPath: Object.freeze(route.tokenPath),
        }),
      ),
    ),
    sizing: Object.freeze({
      minimumDeposit,
      maximumDeposit: unitsForUsdCents(
        reviewedTvlCents * 10,
        decimals,
        reviewPriceE8,
      ),
      depositResolution: unitsForUsdCents(1, decimals, reviewPriceE8),
    }),
  });
}

export const SONIC_REVIEW_MARKETS = Object.freeze([
  freezeMarket({
    id: "sonic-swapx-usdc-weth",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/WETH ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 2,
    structuralTvlUsd: 29670.96,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x048d4F8DdeE53dD41c35a1A2a691C0Ef91eff3D6",
      sourcePoolAddress: "0xeC4Ee7d6988Ab06F7a8DAaf8C5FDfFdE6321Be68",
      expectedSourcePoolCodeHash:
        "0xb007ad8313a30970b9d0442ac6dfbb274fd1c44680277a9828c460d524a5df09",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xA7C3502F60bDe06B4964DA0E2a1fdCEBFfBaB5A9",
      expectedSourcePluginCodeHash:
        "0x4d5329d01a089267450c0b2d66ed21711f7e777ffd6bd797e5cb88a1079ac6c6",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdc-weth"]],
    routes: [
      {
        id: "shadow-usdc-weth",
        poolIds: ["shadow-usdc-weth"],
        tokenPath: [
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-weth-sceth",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WETH/scETH ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 4,
    structuralTvlUsd: 19077.6,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0x0f385EEa80cB6909A1dbA5CDc763e97F8589f47D",
      sourcePoolAddress: "0xDa2fDdeb3D654E1F32E2664d8d95C9329e34E5c8",
      expectedSourcePoolCodeHash:
        "0x7cbb016c1afd5d9a42cda01601ae3edbfc6cb5d8516edd6e64dd8965d9c670a3",
      token0Address: "0x3bcE5CB273F0F148010BbEa2470e7b5df84C7812",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xa05d1AbDa4EA5c9A9d401C2E6f92AA66cF28660B",
      expectedSourcePluginCodeHash:
        "0xb4a9e85ece6d78cd11cb5342c2c2be5640df6427524bc73fa89e58faca0fa97a",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-sceth-weth"]],
    routes: [
      {
        id: "shadow-sceth-weth",
        poolIds: ["shadow-sceth-weth"],
        tokenPath: [
          "0x3bcE5CB273F0F148010BbEa2470e7b5df84C7812",
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
        ],
      },
    ],
    funding: fundingFor("0x50c42dEAcD8Fc9773493ED674b675bE577f2634b"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-ws",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/wS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 6,
    structuralTvlUsd: 12271.18,
    sourceFeePercent: "0.2",
    vaultSpec: Object.freeze({
      vaultAddress: "0xc263e421Df94bdf57B27120A9B7B8534A6901D95",
      sourcePoolAddress: "0x5C4B7d607aAF7B5CDE9F09b5F03Cf3b5c923AEEa",
      expectedSourcePoolCodeHash:
        "0x09bd8a003dc13063b6178032be1a792964b3ca2aeb2c2a222e9fae0d1fe5f35c",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x20430C07DfeF00391b72f00Ae865D3aa31F723d1",
      expectedSourcePluginCodeHash:
        "0x6f085c217b9f15ee7cb1b12dfae2430c3a028e7078d88116f2d48c47f19083a0",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdc-ws"]],
    routes: [
      {
        id: "shadow-usdc-ws",
        poolIds: ["shadow-usdc-ws"],
        tokenPath: [
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-sts",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/stS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 7,
    structuralTvlUsd: 12264.34,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x86D13feF5e2F4F96c2c592aE7Fd096EB5AC424AC",
      sourcePoolAddress: "0x5DDbeF774488cc68266d5F15bFB08eaA7cd513F9",
      expectedSourcePoolCodeHash:
        "0xa0bc1618b4a459beb199b1fcc9be5d1e71ed545f7f834c641fecc896ca7e956d",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x8593956F38643fa58C5A5f2bA4faf775DC159678",
      expectedSourcePluginCodeHash:
        "0x013607913f5db60fa5b6da0373873fe59855e5e743e2f2a5703c2d740a279667",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["beets-usdc-sts"]],
    routes: [
      {
        id: "beets-usdc-sts",
        poolIds: ["beets-usdc-sts"],
        tokenPath: [
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-usdt",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/USDT ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 8,
    structuralTvlUsd: 10392.82,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0xC751b73E97e2Bd7D141989Ba418772223dB93664",
      sourcePoolAddress: "0x0d13400CC7c46D77a43957fE614ba58C827dfde6",
      expectedSourcePoolCodeHash:
        "0xc3535a437f4c0a3b3e4e2bfa9066959d46e031f660b196ae91b9253d7142459e",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0x6047828dc181963ba44974801FF68e538dA5eaF9",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x4335e200cf1Eb7FEC9C61D3d5c14276f80ddB66F",
      expectedSourcePluginCodeHash:
        "0x9159744660df13aa0d9ba8a38431a10200e36816748b8507d990ff2f0a7bd078",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdt-usdc"]],
    routes: [
      {
        id: "shadow-usdt-usdc",
        poolIds: ["shadow-usdt-usdc"],
        tokenPath: [
          "0x6047828dc181963ba44974801FF68e538dA5eaF9",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-weth-wbtc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WETH/WBTC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 9,
    structuralTvlUsd: 10319.35,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x3A63C5F6BCAa76D656d194fd574Ba8ac92a3b15f",
      sourcePoolAddress: "0x8452998D652758e344C4aaaa6B50f6430c98d473",
      expectedSourcePoolCodeHash:
        "0x36fae72cbd3c2fafdcfd24611e5e2cf4be5f2a42e79f57a68e3b68c0c0f116b0",
      token0Address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xbC00C79779241e4DfB3A924aCef1C6A14418E10f",
      expectedSourcePluginCodeHash:
        "0x8a53f31ba82c81ee179c4c1b44287027ee77ac7134a657b376261cb707285251",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["beets-wbtc-weth"]],
    routes: [
      {
        id: "beets-wbtc-weth",
        poolIds: ["beets-wbtc-weth"],
        tokenPath: [
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
        ],
      },
    ],
    funding: fundingFor("0x50c42dEAcD8Fc9773493ED674b675bE577f2634b"),
  }),
  freezeMarket({
    id: "sonic-swapx-sts-ws",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic stS/wS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 10,
    structuralTvlUsd: 10266.2,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0xa68D5DbAe00960De66DdEaD4d53faea39f21983b",
      sourcePoolAddress: "0xD760791B29e7894FB827A94Ca433254bb5aFB653",
      expectedSourcePoolCodeHash:
        "0xe5c5587643311f6f234c69c636f6b816c7f367356c5a6fcc6de3b29d15217d76",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xf1A6E8851695381a118fed7950BFbd0C08490710",
      expectedSourcePluginCodeHash:
        "0x4998f1a2d06407da6c65867e4dba8baa142a95e19f56dcf33300fdb2f6255b59",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-sts-ws"], EXIT_POOLS["beets-ws-sts"]],
    routes: [
      {
        id: "shadow-sts-ws",
        poolIds: ["shadow-sts-ws"],
        tokenPath: [
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
        ],
      },
      {
        id: "beets-ws-sts",
        poolIds: ["beets-ws-sts"],
        tokenPath: [
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
        ],
      },
    ],
    funding: fundingFor("0xE5DA20F15420aD15DE0fa650600aFc998bbE3955"),
  }),
  freezeMarket({
    id: "sonic-swapx-weth-ws",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WETH/wS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 12,
    structuralTvlUsd: 8380.31,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x04A5AE9fc90A66244E1448A01adA904A68CcCc68",
      sourcePoolAddress: "0xF58fC088C33aD46113940173cB0da3Dd08c4AA88",
      expectedSourcePoolCodeHash:
        "0x218e4cf806b3203ae4ca20c25163c9ce2739a88a54d15be624e27ba880e3349f",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x821254a6d626C32b8ad22F6969ED7095e8E48B22",
      expectedSourcePluginCodeHash:
        "0xf7794d8366f20569c02a1bb0b294a3a9a38567a45f02a74faaacffccab279dc6",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-ws-weth"]],
    routes: [
      {
        id: "shadow-ws-weth",
        poolIds: ["shadow-ws-weth"],
        tokenPath: [
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
        ],
      },
    ],
    funding: fundingFor("0x50c42dEAcD8Fc9773493ED674b675bE577f2634b"),
  }),
  freezeMarket({
    id: "sonic-swapx-wbtc-swpx",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WBTC/SWPx ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 14,
    structuralTvlUsd: 7005.09,
    sourceFeePercent: "3.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x3568068a8072A4b96b3AD92dA83C0AF5FcA9845e",
      sourcePoolAddress: "0x3d67c89fFd3351BdCB6C763444924e61E6771275",
      expectedSourcePoolCodeHash:
        "0xc1b880f9f60412d6f44e32abc35eb45506d30c38ba73c9bcdcb05fb377b2bffb",
      token0Address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
      token1Address: "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xcb37482d9394ae8a0999D3C8Bf38336950615958",
      expectedSourcePluginCodeHash:
        "0x07cf7c1fd1a2521a1f218457cea504c750a8227c05140463e4a1e136d9d8d757",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["swapx-ws-swpx"], EXIT_POOLS["defive-ws-wbtc"]],
    routes: [
      {
        id: "swapx-ws-swpx-then-defive-ws-wbtc",
        poolIds: ["swapx-ws-swpx", "defive-ws-wbtc"],
        tokenPath: [
          "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
        ],
      },
    ],
    funding: fundingFor("0x0555E30da8f98308EdB960aa94C0Db47230d2B9c"),
  }),
  freezeMarket({
    id: "sonic-swapx-weth-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WETH/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 15,
    structuralTvlUsd: 6996.45,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x6c7b6f02e9f5E525fc70f120f47D4A893f977d0E",
      sourcePoolAddress: "0xeC4Ee7d6988Ab06F7a8DAaf8C5FDfFdE6321Be68",
      expectedSourcePoolCodeHash:
        "0xb007ad8313a30970b9d0442ac6dfbb274fd1c44680277a9828c460d524a5df09",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xA7C3502F60bDe06B4964DA0E2a1fdCEBFfBaB5A9",
      expectedSourcePluginCodeHash:
        "0x4d5329d01a089267450c0b2d66ed21711f7e777ffd6bd797e5cb88a1079ac6c6",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdc-weth"]],
    routes: [
      {
        id: "shadow-usdc-weth",
        poolIds: ["shadow-usdc-weth"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
        ],
      },
    ],
    funding: fundingFor("0x50c42dEAcD8Fc9773493ED674b675bE577f2634b"),
  }),
  freezeMarket({
    id: "sonic-swapx-ws-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic wS/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 16,
    structuralTvlUsd: 6888.66,
    sourceFeePercent: "0.2",
    vaultSpec: Object.freeze({
      vaultAddress: "0x5F62d612c69fF7BE3FBd9a0cD530D57bCbC7b642",
      sourcePoolAddress: "0x5C4B7d607aAF7B5CDE9F09b5F03Cf3b5c923AEEa",
      expectedSourcePoolCodeHash:
        "0x09bd8a003dc13063b6178032be1a792964b3ca2aeb2c2a222e9fae0d1fe5f35c",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x20430C07DfeF00391b72f00Ae865D3aa31F723d1",
      expectedSourcePluginCodeHash:
        "0x6f085c217b9f15ee7cb1b12dfae2430c3a028e7078d88116f2d48c47f19083a0",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdc-ws"]],
    routes: [
      {
        id: "shadow-usdc-ws",
        poolIds: ["shadow-usdc-ws"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
    ],
    funding: fundingFor("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38"),
  }),
  freezeMarket({
    id: "sonic-swapx-wbtc-weth",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WBTC/WETH ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 17,
    structuralTvlUsd: 6855.83,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x5A9A58D8a3f0ba1B38F63fE9d56ebBEC129915bd",
      sourcePoolAddress: "0x8452998D652758e344C4aaaa6B50f6430c98d473",
      expectedSourcePoolCodeHash:
        "0x36fae72cbd3c2fafdcfd24611e5e2cf4be5f2a42e79f57a68e3b68c0c0f116b0",
      token0Address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xbC00C79779241e4DfB3A924aCef1C6A14418E10f",
      expectedSourcePluginCodeHash:
        "0x8a53f31ba82c81ee179c4c1b44287027ee77ac7134a657b376261cb707285251",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["beets-wbtc-weth"]],
    routes: [
      {
        id: "beets-wbtc-weth",
        poolIds: ["beets-wbtc-weth"],
        tokenPath: [
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
        ],
      },
    ],
    funding: fundingFor("0x0555E30da8f98308EdB960aa94C0Db47230d2B9c"),
  }),
  freezeMarket({
    id: "sonic-swapx-os-ws",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic OS/wS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 18,
    structuralTvlUsd: 6639.71,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0xc4A71981DC8ee8ee704b6217DaebAd6ECe185aeb",
      sourcePoolAddress: "0xa76Beaf111BaD5dD866fa4835D66b9aA2Eb1FdEc",
      expectedSourcePoolCodeHash:
        "0x27e719726964ca79350a7297a9d1b4a531d01585c16974374d0ac2c35040fc67",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0xb1e25689D55734FD3ffFc939c4C3Eb52DFf8A794",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x977F5c57C1D815F24BB080F5B6F06Bd24c495F5e",
      expectedSourcePluginCodeHash:
        "0x737ea797d4f0b8c29c685dae8f37a0add84f95ba49b52d5482267ebcd87745cf",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["swapx-v2-ws-os"]],
    routes: [
      {
        id: "swapx-v2-ws-os",
        poolIds: ["swapx-v2-ws-os"],
        tokenPath: [
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0xb1e25689D55734FD3ffFc939c4C3Eb52DFf8A794",
        ],
      },
    ],
    funding: fundingFor("0xb1e25689D55734FD3ffFc939c4C3Eb52DFf8A794"),
  }),
  freezeMarket({
    id: "sonic-swapx-wbtc-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WBTC/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 19,
    structuralTvlUsd: 6036.31,
    sourceFeePercent: "0.3",
    vaultSpec: Object.freeze({
      vaultAddress: "0xb5ba2817CB2C352926C81642c753084Dfe4Be533",
      sourcePoolAddress: "0x3ccee9FD8258e47E16F5274Ee539e8bfF3D92C38",
      expectedSourcePoolCodeHash:
        "0xb4461544f691d2bc405aed12cdfb573ed7c585e29400fadb0f220210a90be10c",
      token0Address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
      token1Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x4F5D4dD3D07C88Cb61e67419BA5EBC3221873626",
      expectedSourcePluginCodeHash:
        "0xcb29da24a3c8a538c2e9800fcac070e9e04b15d4789989ce78cd33f0efceb183",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-wbtc-usdc"]],
    routes: [
      {
        id: "shadow-wbtc-usdc",
        poolIds: ["shadow-wbtc-usdc"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
        ],
      },
    ],
    funding: fundingFor("0x0555E30da8f98308EdB960aa94C0Db47230d2B9c"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-scusd",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/scUSD ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 20,
    structuralTvlUsd: 5500.42,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0xF77CeeD15596BfC127D17bA45dEA9767BC349Be0",
      sourcePoolAddress: "0xDd35c88B1754879EF86BBF3A24F81fCCA5Eb6B5D",
      expectedSourcePoolCodeHash:
        "0xe3ff693a43a856a43385e60eac23ca2d2b37971187fd87949eb415e82db5a6db",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xBC3065522Ac62f98d81a3ebD2Ff5B3771312b128",
      expectedSourcePluginCodeHash:
        "0xc3432b8a579c72242cb49dc995ff5ab7cec0f9563bfe6f8c5834802c8cbc67a0",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-scusd-usdc"]],
    routes: [
      {
        id: "shadow-scusd-usdc",
        poolIds: ["shadow-scusd-usdc"],
        tokenPath: [
          "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-ws-sts",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic wS/stS ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 21,
    structuralTvlUsd: 5101.73,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0xfD10ac67449C16F368a4BB49f544E0A865A77614",
      sourcePoolAddress: "0xD760791B29e7894FB827A94Ca433254bb5aFB653",
      expectedSourcePoolCodeHash:
        "0xe5c5587643311f6f234c69c636f6b816c7f367356c5a6fcc6de3b29d15217d76",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xf1A6E8851695381a118fed7950BFbd0C08490710",
      expectedSourcePluginCodeHash:
        "0x4998f1a2d06407da6c65867e4dba8baa142a95e19f56dcf33300fdb2f6255b59",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-sts-ws"], EXIT_POOLS["beets-ws-sts"]],
    routes: [
      {
        id: "shadow-sts-ws",
        poolIds: ["shadow-sts-ws"],
        tokenPath: [
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
      {
        id: "beets-ws-sts",
        poolIds: ["beets-ws-sts"],
        tokenPath: [
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
    ],
    funding: fundingFor("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38"),
  }),
  freezeMarket({
    id: "sonic-swapx-ws-swpx",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic wS/SWPx ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 22,
    structuralTvlUsd: 4753.5,
    sourceFeePercent: "5.0",
    vaultSpec: Object.freeze({
      vaultAddress: "0xfDEc32751Faade573B285C8CC606677beE656A4C",
      sourcePoolAddress: "0xbeca246A76942502f61bFe88F60bbc87DaFefe80",
      expectedSourcePoolCodeHash:
        "0xfc202fc80d249ec4b556136c7ac2cc3b8d88d72114ee7f6bb37da429f6f49c00",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x52219bDa0070B0022Fa8dc460775a6D9D2eB0E47",
      expectedSourcePluginCodeHash:
        "0x650f3c0d77047a7ae30eb47ad5843e77c05963aeb8c4b1ba5074d49dedcdd306",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["swapx-v2-ws-swpx"]],
    routes: [
      {
        id: "swapx-v2-ws-swpx",
        poolIds: ["swapx-v2-ws-swpx"],
        tokenPath: [
          "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
    ],
    funding: fundingFor("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-swpx",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/SWPx ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 23,
    structuralTvlUsd: 4115.95,
    sourceFeePercent: "5.0",
    vaultSpec: Object.freeze({
      vaultAddress: "0x5De651be21beeDe8ABE808D1425b278ac4a3604B",
      sourcePoolAddress: "0x467865E7Ce29E7ED8f362D51Fd7141117B234b44",
      expectedSourcePoolCodeHash:
        "0x1320b8885f90f8ec563a824c68d48e2312b86ef67522f2ec4807d5acb120da0b",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xDd31e2A3eFe747582ac520d4128D50632c1DCd01",
      expectedSourcePluginCodeHash:
        "0x4f5456227f2b77e820b54793519dfd51e63b172afbf0458faa1faaf716e31ad3",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["swapx-swpx-wbtc"], EXIT_POOLS["shadow-wbtc-usdc"]],
    routes: [
      {
        id: "swapx-swpx-wbtc-then-shadow-wbtc-usdc",
        poolIds: ["swapx-swpx-wbtc", "shadow-wbtc-usdc"],
        tokenPath: [
          "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-weth-swpx",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic WETH/SWPx ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 24,
    structuralTvlUsd: 3945.34,
    sourceFeePercent: "5.0",
    vaultSpec: Object.freeze({
      vaultAddress: "0x31d3419c0A2780836C603C086266f803f655e7F0",
      sourcePoolAddress: "0x9c2a7bb01951bE15fe835886188fA13255eF9486",
      expectedSourcePoolCodeHash:
        "0xc08daeeebdd790b64a0686df90b6fceafe52a9143b767b2af2e913743ef8f77c",
      token0Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      token1Address: "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xc00F6877aFbcF5388c1E8E93E64321bF401e29c4",
      expectedSourcePluginCodeHash:
        "0x65485b1d1d8e70e9a4e279e77b43319e303c33141f3d1b1ab94720e3dc1a2d59",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["swapx-ws-swpx"], EXIT_POOLS["shadow-ws-weth"]],
    routes: [
      {
        id: "swapx-ws-swpx-then-shadow-ws-weth",
        poolIds: ["swapx-ws-swpx", "shadow-ws-weth"],
        tokenPath: [
          "0xA04BC7140c26fc9BB1F36B1A604C7A5a88fb0E70",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
        ],
      },
    ],
    funding: fundingFor("0x50c42dEAcD8Fc9773493ED674b675bE577f2634b"),
  }),
  freezeMarket({
    id: "sonic-swapx-scusd-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic scUSD/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 25,
    structuralTvlUsd: 3173.56,
    sourceFeePercent: "0.01",
    vaultSpec: Object.freeze({
      vaultAddress: "0x776C31466F19D4e2c71bCE16c0549a8Bc0E37e17",
      sourcePoolAddress: "0xDd35c88B1754879EF86BBF3A24F81fCCA5Eb6B5D",
      expectedSourcePoolCodeHash:
        "0xe3ff693a43a856a43385e60eac23ca2d2b37971187fd87949eb415e82db5a6db",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0xBC3065522Ac62f98d81a3ebD2Ff5B3771312b128",
      expectedSourcePluginCodeHash:
        "0xc3432b8a579c72242cb49dc995ff5ab7cec0f9563bfe6f8c5834802c8cbc67a0",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-scusd-usdc"]],
    routes: [
      {
        id: "shadow-scusd-usdc",
        poolIds: ["shadow-scusd-usdc"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE",
        ],
      },
    ],
    funding: fundingFor("0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE"),
  }),
  freezeMarket({
    id: "sonic-swapx-sts-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic stS/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 26,
    structuralTvlUsd: 3143.67,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x79cFAb400429c81f1656DF4D65363cb5FD340509",
      sourcePoolAddress: "0x5DDbeF774488cc68266d5F15bFB08eaA7cd513F9",
      expectedSourcePoolCodeHash:
        "0xa0bc1618b4a459beb199b1fcc9be5d1e71ed545f7f834c641fecc896ca7e956d",
      token0Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      token1Address: "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x8593956F38643fa58C5A5f2bA4faf775DC159678",
      expectedSourcePluginCodeHash:
        "0x013607913f5db60fa5b6da0373873fe59855e5e743e2f2a5703c2d740a279667",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["beets-usdc-sts"]],
    routes: [
      {
        id: "beets-usdc-sts",
        poolIds: ["beets-usdc-sts"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955",
        ],
      },
    ],
    funding: fundingFor("0xE5DA20F15420aD15DE0fa650600aFc998bbE3955"),
  }),
  freezeMarket({
    id: "sonic-swapx-usdc-wbtc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic USDC/WBTC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 28,
    structuralTvlUsd: 2055.13,
    sourceFeePercent: "0.3",
    vaultSpec: Object.freeze({
      vaultAddress: "0xeaEFa49b10Ea464b4746380401e8eb3e1AE37964",
      sourcePoolAddress: "0x3ccee9FD8258e47E16F5274Ee539e8bfF3D92C38",
      expectedSourcePoolCodeHash:
        "0xb4461544f691d2bc405aed12cdfb573ed7c585e29400fadb0f220210a90be10c",
      token0Address: "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
      token1Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x4F5D4dD3D07C88Cb61e67419BA5EBC3221873626",
      expectedSourcePluginCodeHash:
        "0xcb29da24a3c8a538c2e9800fcac070e9e04b15d4789989ce78cd33f0efceb183",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-wbtc-usdc"]],
    routes: [
      {
        id: "shadow-wbtc-usdc",
        poolIds: ["shadow-wbtc-usdc"],
        tokenPath: [
          "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c",
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
        ],
      },
    ],
    funding: fundingFor("0x29219dd400f2Bf60E5a23d13Be72B486D4038894"),
  }),
  freezeMarket({
    id: "sonic-swapx-ws-weth",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic wS/WETH ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 29,
    structuralTvlUsd: 1476.66,
    sourceFeePercent: "0.5",
    vaultSpec: Object.freeze({
      vaultAddress: "0x0f5AcFC6D67410232589265a71E80661d0352848",
      sourcePoolAddress: "0xF58fC088C33aD46113940173cB0da3Dd08c4AA88",
      expectedSourcePoolCodeHash:
        "0x218e4cf806b3203ae4ca20c25163c9ce2739a88a54d15be624e27ba880e3349f",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourcePluginAddress: "0x821254a6d626C32b8ad22F6969ED7095e8E48B22",
      expectedSourcePluginCodeHash:
        "0xf7794d8366f20569c02a1bb0b294a3a9a38567a45f02a74faaacffccab279dc6",
      feeAccrualModel: Object.freeze({
        type: "algebra-integral-nft-v1",
        vaultFactoryAddress: "0x34513e8A327987Bb44acF5A925a7f3b4092d8b5F",
        nftManagerAddress: "0xd82Fe82244ad01AaD671576202F9b46b76fAdFE2",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-ws-weth"]],
    routes: [
      {
        id: "shadow-ws-weth",
        poolIds: ["shadow-ws-weth"],
        tokenPath: [
          "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
    ],
    funding: fundingFor("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38"),
  }),
  freezeMarket({
    id: "sonic-equalizer-ws-usdc",
    chainId: SONIC_CHAIN_ID,
    name: "Sonic wS/USDC ICHI atomic review",
    reviewStatus: "fixed-fork-reviewed",
    selectionRank: 30,
    structuralTvlUsd: 1348.98,
    sourceFeePercent: "0.1",
    vaultSpec: Object.freeze({
      vaultAddress: "0x238C26DDEa068190Fe715b095463B82796F0058B",
      sourcePoolAddress: "0xb1BC4B830FCbA2184B92e15b9133c41160518038",
      expectedSourcePoolCodeHash:
        "0x70e68d482c64c8ea455cd15b4fbfa325683c0f08af6d50d02bdfe3adc4664744",
      token0Address: "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
      token1Address: "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1200,
      expectedAuxTwapPeriod: 60,
      sourceModel: Object.freeze({
        type: "standard-v3",
        poolStyle: "equalizer-v3",
        expectedPoolCodeHash:
          "0x70e68d482c64c8ea455cd15b4fbfa325683c0f08af6d50d02bdfe3adc4664744",
      }),
      feeAccrualModel: Object.freeze({
        type: "standard-v3-address",
        poolStyle: "equalizer-v3",
        vaultFactoryAddress: "0x7D18F2D60E4fd6F485419727515807d09A542eb9",
      }),
    }),
    exitPools: [EXIT_POOLS["shadow-usdc-ws"]],
    routes: [
      {
        id: "shadow-usdc-ws",
        poolIds: ["shadow-usdc-ws"],
        tokenPath: [
          "0x29219dd400f2Bf60E5a23d13Be72B486D4038894",
          "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38",
        ],
      },
    ],
    funding: fundingFor("0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38"),
  }),
]);

export const SONIC_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(SONIC_REVIEW_MARKETS.map((market) => [market.id, market])),
);

const BEETS_BALANCER_V2_VAULT_CODE_HASH =
  "0x7e0f85e62efeef5984be737158db8dd08d5d8b0fd45844911666a277ebaf6964";
const SWAPX_ALGEBRA_ROUTER = "0xE6E9F79e551Dd3FAeF8aBe035896fc65A9eEB26c";
const SWAPX_ALGEBRA_ROUTER_CODE_HASH =
  "0x5f9ff3c6c1ecd79f1474f84617388e8890f859bc728ae3a02d2cd769d7f8a30b";
const DEFIVE_V2_ROUTER = "0xC159D904cA8C2449df0AE4836197278f2f68C725";
const DEFIVE_V2_ROUTER_CODE_HASH =
  "0x5be55d71339258e069a5251945c657732d6a7be3a018ed89014b5b10d5b58ee0";

function sonicSiloLender(market) {
  return market?.funding?.candidates?.find(
    ({ protocol, expectedFeeBps }) =>
      protocol === "silo-v2-erc3156" && expectedFeeBps === 0,
  );
}

/** Direct Shadow V3, Solidly-compatible and Balancer V2 routes. */
export function sonicPoolFlashExitBindings(market) {
  if (!SONIC_REVIEW_MARKETS.includes(market)) return Object.freeze([]);
  const supportedProtocols = new Set([
    "shadow-v3",
    "swapx-v2",
    "beets-balancer-v2",
    "beets-balancer-v2-gyro",
  ]);
  const route = market.routes.find(({ poolIds }) => {
    if (poolIds.length !== 1) return false;
    const exit = market.exitPools.find(({ id }) => id === poolIds[0]);
    return exit && supportedProtocols.has(exit.protocol);
  });
  if (!route) {
    const sequentialRoute = market.routes.find(({ poolIds }) => {
      if (poolIds.length !== 2) return false;
      const [first, second] = poolIds.map((poolId) =>
        market.exitPools.find(({ id }) => id === poolId),
      );
      return (
        first?.protocol === "algebra-integral" &&
        ["shadow-v3", "defive-v2"].includes(second?.protocol)
      );
    });
    return Object.freeze(
      sequentialRoute
        ? sequentialRoute.poolIds.map((poolId) =>
            market.exitPools.find(({ id }) => id === poolId),
          )
        : [],
    );
  }
  return Object.freeze(
    [market.exitPools.find(({ id }) => id === route.poolIds[0])],
  );
}

export function supportsSonicPoolFlashExecutor(market) {
  const exits = sonicPoolFlashExitBindings(market);
  if (exits.length !== 1 && exits.length !== 2) {
    return false;
  }
  const [exit, secondExit] = exits;
  if (secondExit) {
    return (
      exit.protocol === "algebra-integral" &&
      (secondExit.protocol === "shadow-v3" ||
        (secondExit.protocol === "defive-v2" &&
          secondExit.poolStyle === "uniswap-v2" &&
          Number.isInteger(secondExit.fixedFeePips) &&
          typeof secondExit.expectedFactoryAddress === "string")) &&
      sonicSiloLender(market) !== undefined
    );
  }
  const balancer = exit.protocol.startsWith("beets-balancer-v2");
  return (
    ((exit.protocol === "shadow-v3" &&
      typeof exit.routerAddress === "string" &&
      Number.isInteger(exit.expectedRouteKey)) ||
      (exit.protocol === "swapx-v2" &&
        exit.poolStyle === "solidly" &&
        typeof exit.expectedStable === "boolean") ||
      (balancer &&
        typeof exit.vaultAddress === "string" &&
        typeof exit.poolId === "string")) &&
    sonicSiloLender(market) !== undefined
  );
}

/** Builds one immutable Silo/direct-exit tuple for a reviewed Sonic market. */
export function sonicPoolFlashExecutorConfiguration(market) {
  if (!supportsSonicPoolFlashExecutor(market)) {
    throw new TypeError("market has no reviewed Sonic pool-flash executor binding");
  }
  const lender = sonicSiloLender(market);
  const [exit, secondExit = null] = sonicPoolFlashExitBindings(market);
  const sequential = secondExit !== null;
  const solidly = exit.protocol === "swapx-v2";
  const balancer = exit.protocol.startsWith("beets-balancer-v2");
  const secondIsV2 = secondExit?.protocol === "defive-v2";
  const primaryIsShadow = !sequential && exit.protocol === "shadow-v3";
  const secondIsShadow = secondExit?.protocol === "shadow-v3";
  const sequentialRoute = sequential
    ? market.routes.find(
        ({ poolIds }) =>
          poolIds.length === 2 &&
          poolIds[0] === exit.id &&
          poolIds[1] === secondExit.id,
      )
    : null;
  return Object.freeze({
    expectedChainId: market.chainId,
    expectedPrimaryExitRouterCodeHash: sequential
      ? SWAPX_ALGEBRA_ROUTER_CODE_HASH
      : balancer
      ? BEETS_BALANCER_V2_VAULT_CODE_HASH
      : solidly
        ? exit.expectedPoolCodeHash
        : exit.expectedRouterCodeHash,
    expectedSecondaryExitRouterCodeHash: sequential
      ? secondIsV2
        ? DEFIVE_V2_ROUTER_CODE_HASH
        : secondExit.expectedRouterCodeHash
      : ZERO_HASH,
    expectedLenderPoolCodeHash: lender.proxyCodeHash,
    vaultAddress: market.vaultSpec.vaultAddress,
    depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
    entrySwap: false,
    sequentialExit: sequential,
    lenderProtocol: 3,
    expectedLenderFee: 0,
    expectedLenderPluginAddress: ZERO_ADDRESS,
    primaryExitProtocol: sequential ? 5 : balancer ? 4 : solidly ? 3 : 1,
    secondaryExitProtocol: sequential ? secondIsV2 ? 6 : 1 : 0,
    expectedPrimaryExitRouteKey: sequential
      ? 0
      : balancer
      ? 0
      : solidly
      ? exit.expectedStable ? 1 : 0
      : exit.expectedRouteKey,
    expectedSecondaryExitRouteKey: sequential
      ? secondIsV2
        ? 0
        : secondExit.expectedRouteKey
      : 0,
    primaryExitIntermediateToken: ZERO_ADDRESS,
    primaryFirstPoolDeployer: primaryIsShadow
      ? SHADOW_V3_POOL_DEPLOYER
      : ZERO_ADDRESS,
    primarySecondPoolDeployer: primaryIsShadow
      ? SHADOW_V3_FACTORY
      : ZERO_ADDRESS,
    secondaryExitIntermediateToken: ZERO_ADDRESS,
    secondaryFirstPoolDeployer: secondIsV2
      ? secondExit.expectedFactoryAddress
      : secondIsShadow
        ? SHADOW_V3_POOL_DEPLOYER
      : ZERO_ADDRESS,
    secondarySecondPoolDeployer: secondIsShadow
      ? SHADOW_V3_FACTORY
      : ZERO_ADDRESS,
    sequentialIntermediateToken: sequential
      ? sequentialRoute.tokenPath[1]
      : ZERO_ADDRESS,
    sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
    lenderPoolAddress: lender.lenderAddress,
    primaryExitPoolAddress: exit.poolAddress,
    primaryExitRouterAddress: sequential
      ? SWAPX_ALGEBRA_ROUTER
      : balancer
      ? exit.vaultAddress
      : solidly
        ? exit.poolAddress
        : exit.routerAddress,
    secondaryExitPoolAddress: sequential
      ? secondExit.poolAddress
      : ZERO_ADDRESS,
    secondaryExitRouterAddress: sequential
      ? secondIsV2
        ? DEFIVE_V2_ROUTER
        : secondExit.routerAddress
      : ZERO_ADDRESS,
  });
}
