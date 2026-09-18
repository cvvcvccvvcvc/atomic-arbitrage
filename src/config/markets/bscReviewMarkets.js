export const BSC_CHAIN_ID = 56;

export const BSC_TOKENS = Object.freeze({
  BTCB: Object.freeze({
    symbol: "BTCB",
    address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c",
    decimals: 18,
  }),
  ETH: Object.freeze({
    symbol: "ETH",
    address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8",
    decimals: 18,
  }),
  THE: Object.freeze({
    symbol: "THE",
    address: "0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11",
    decimals: 18,
  }),
  USDT: Object.freeze({
    symbol: "USDT",
    address: "0x55d398326f99059fF775485246999027B3197955",
    decimals: 18,
  }),
  WBNB: Object.freeze({
    symbol: "WBNB",
    address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
    decimals: 18,
  }),
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze([
    "BSC_CHAINSTACK_RPC",
    "BSC_CANONICAL_RPC_URL",
    "BSC_ANCR_RPC",
    "BSC_DRPC_RPC",
    "BSC_INFURA_RPC",
    "BSC_ALCHEMY_RPC",
  ]),
  wss: Object.freeze([
    "BSC_CHAINSTACK_WSS",
    "BSC_CANONICAL_WSS_URL",
    "BSC_DRPC_WSS",
  ]),
});

const AAVE_FUNDING = Object.freeze({
  protocol: "aave-v3",
  poolAddress: "0x6807dc923806fE8Fd134338EABCA509979a7e0cB",
  expectedPremiumBps: 5,
  expectedPoolCodeHash:
    "0xa2aac688c1cbeae86c0b468a926632c775c7a40f1b5dec59948f9f1562c53e9e",
});
const PANCAKE_V3_ROUTER = "0x1b81D678ffb9C0263b24A97847620C99d213eB14";
const PANCAKE_V3_ROUTER_CODE_HASH =
  "0x61002a11263b2c38ff8d5ded90a655987ed98f171a31840ee0014dd7052bccda";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;

const REVIEW_PRICE_E8 = Object.freeze({
  [BSC_TOKENS.BTCB.address.toLowerCase()]: 7_562_295_771_080n,
  [BSC_TOKENS.ETH.address.toLowerCase()]: 239_389_405_368n,
  [BSC_TOKENS.THE.address.toLowerCase()]: 6_635_073n,
  [BSC_TOKENS.USDT.address.toLowerCase()]: 99_942_511n,
  [BSC_TOKENS.WBNB.address.toLowerCase()]: 71_227_168_161n,
});

function unitsForUsdCents(cents, decimals, priceE8) {
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function concentratedPool({
  id,
  poolAddress,
  protocol = "pancake-v3",
  expectedPoolCodeHash,
  expectedFeePips,
}) {
  return Object.freeze({
    id,
    model: "concentrated-liquidity",
    protocol,
    poolAddress,
    expectedPoolCodeHash,
    expectedFeePips,
    ...(protocol === "pancake-v3"
      ? {
          routerAddress: PANCAKE_V3_ROUTER,
          expectedRouterCodeHash: PANCAKE_V3_ROUTER_CODE_HASH,
        }
      : {}),
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  });
}

const EXIT_POOLS = Object.freeze({
  "btcb-wbnb-1bp": concentratedPool({
    id: "btcb-wbnb-1bp",
    poolAddress: "0x62Edaf2a56c9FB55be5F9B1399Ac067f6a37013b",
    expectedPoolCodeHash:
      "0x4bebe3a1cb782e1ce6bd4c787dfb5f805df8e82375490a2abf989f9a1f56c095",
    expectedFeePips: 100,
  }),
  "btcb-wbnb-5bp": concentratedPool({
    id: "btcb-wbnb-5bp",
    poolAddress: "0x6bbc40579ad1BBD243895cA0ACB086BB6300d636",
    expectedPoolCodeHash:
      "0xc38d6ce99870d4b3ed202442ed089fed813cf27b110447533a8787e761862b5e",
    expectedFeePips: 500,
  }),
  "usdt-wbnb-1bp": concentratedPool({
    id: "usdt-wbnb-1bp",
    poolAddress: "0x172fcD41E0913e95784454622d1c3724f546f849",
    expectedPoolCodeHash:
      "0x6796316e56ef0dd38755758b3239f271b2398ef028c8200bcf7fc8cc00ae1cfd",
    expectedFeePips: 100,
  }),
  "usdt-wbnb-5bp": concentratedPool({
    id: "usdt-wbnb-5bp",
    poolAddress: "0x36696169C63e42cd08ce11f5deeBbCeBae652050",
    expectedPoolCodeHash:
      "0xd7248234db5666b9ac33c1a14bfc68453197ce8708dae5c1306467a43f5da4d8",
    expectedFeePips: 500,
  }),
  "eth-usdt-1bp": concentratedPool({
    id: "eth-usdt-1bp",
    poolAddress: "0x9F599F3D64a9D99eA21e68127Bb6CE99f893DA61",
    expectedPoolCodeHash:
      "0x4a0c0c33149150e6deaf20b93764058b1153f694fd21d51fdb8b1b48480d3e89",
    expectedFeePips: 100,
  }),
  "eth-usdt-5bp": concentratedPool({
    id: "eth-usdt-5bp",
    poolAddress: "0xBe141893E4c6AD9272e8C04BAB7E6a10604501a5",
    expectedPoolCodeHash:
      "0x0d9b610fc1176bac2727a923ab644030a7881c53fd077e8d411d6d49d01d5f9b",
    expectedFeePips: 500,
  }),
  "the-usdt-v2-20bp": Object.freeze({
    id: "the-usdt-v2-20bp",
    model: "volatile-constant-product",
    protocol: "thena-v2",
    poolAddress: "0xA051eF9A6FBea340Bb734d022e7B6a3aD9fD9B06",
    expectedPoolCodeHash:
      "0x87e67ac40fb3302f360eafe4757100830c47ac28f49b774885e868b696d0361a",
    poolStyle: "solidly",
    expectedStable: false,
    feeMode: "fixed",
    fixedFeePips: 2_000,
  }),
  "the-usdt-30bp": concentratedPool({
    id: "the-usdt-30bp",
    poolAddress: "0x49C10837F0EB30B9637cE4918B5c387b90413646",
    protocol: "uniswap-v3",
    expectedPoolCodeHash:
      "0x51d2d09163294a2ff1d005e094d6d24b9010e936580abc2fff34fc335e559a1b",
    expectedFeePips: 3_000,
  }),
  "eth-wbnb-1bp": concentratedPool({
    id: "eth-wbnb-1bp",
    poolAddress: "0x62Fcb3C1794FB95BD8B1A97f6Ad5D8a7e4943a1e",
    expectedPoolCodeHash:
      "0x263df95ba0bfb97ff89e20c4bffd93340d00af4593a26aa58363e1e353490dc8",
    expectedFeePips: 100,
  }),
  "eth-wbnb-5bp": concentratedPool({
    id: "eth-wbnb-5bp",
    poolAddress: "0xD0e226f674bBf064f54aB47F42473fF80DB98CBA",
    expectedPoolCodeHash:
      "0xfd8b11aa94f00fd9d15f8d0bc9dca4ad8f002b21fd61f6baf5e0fa725d381a0e",
    expectedFeePips: 500,
  }),
});

function directRoutes(poolIds, pairedTokenAddress, depositTokenAddress) {
  return Object.freeze(
    poolIds.map((poolId) =>
      Object.freeze({
        id: poolId,
        poolIds: Object.freeze([poolId]),
        tokenPath: Object.freeze([pairedTokenAddress, depositTokenAddress]),
        boundToLoadedLiquidity: true,
      }),
    ),
  );
}

function gasPriceRoute(depositToken) {
  if (depositToken.address === BSC_TOKENS.WBNB.address) return null;
  if (depositToken.address === BSC_TOKENS.USDT.address) {
    return Object.freeze({
      id: "bsc-wbnb-usdt-gas",
      poolIds: Object.freeze([EXIT_POOLS["usdt-wbnb-1bp"].id]),
      tokenPath: Object.freeze([
        BSC_TOKENS.WBNB.address,
        BSC_TOKENS.USDT.address,
      ]),
      boundToLoadedLiquidity: true,
    });
  }
  return null;
}

function freezeMarket(spec) {
  const depositIndex = spec.vaultSpec.expectedDepositTokenIndex;
  const tokens = [spec.token0, spec.token1];
  const depositToken = tokens[depositIndex];
  const pairedToken = tokens[1 - depositIndex];
  const priceE8 = REVIEW_PRICE_E8[depositToken.address.toLowerCase()];
  if (priceE8 === undefined) {
    throw new Error(`missing BSC review price for ${depositToken.address}`);
  }
  const maximumCents = Math.ceil(spec.structuralTvlUsd * 1_000);
  const nativeGasRoute = gasPriceRoute(depositToken);
  const auxiliaryPools = nativeGasRoute
    ? nativeGasRoute.poolIds
        .filter((poolId) => !spec.poolIds.includes(poolId))
        .map((poolId) => EXIT_POOLS[poolId])
    : [];
  return Object.freeze({
    id: spec.id,
    name: spec.name,
    chainId: BSC_CHAIN_ID,
    reviewStatus: "fixed-state-ready",
    structuralTvlUsd: spec.structuralTvlUsd,
    sourceFeePercent: spec.sourceFeePercent,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    vaultSpec: Object.freeze({
      ...spec.vaultSpec,
      token0Address: spec.token0.address,
      token1Address: spec.token1.address,
      expectedToken0Decimals: spec.token0.decimals,
      expectedToken1Decimals: spec.token1.decimals,
    }),
    exitPools: Object.freeze(spec.poolIds.map((id) => EXIT_POOLS[id])),
    auxiliaryPools: Object.freeze(auxiliaryPools),
    routes: directRoutes(
      spec.poolIds,
      pairedToken.address,
      depositToken.address,
    ),
    ...(nativeGasRoute ? { gasPriceRoute: nativeGasRoute } : {}),
    funding: AAVE_FUNDING,
    sizing: Object.freeze({
      minimumDeposit: unitsForUsdCents(100, depositToken.decimals, priceE8),
      maximumDeposit: unitsForUsdCents(
        maximumCents,
        depositToken.decimals,
        priceE8,
      ),
      depositResolution: unitsForUsdCents(1, depositToken.decimals, priceE8),
    }),
    conservativeCost: Object.freeze({
      kind: "fixed-deposit-token",
      amount: unitsForUsdCents(10, depositToken.decimals, priceE8),
    }),
  });
}

const WBNB_BTCB_SOURCE = Object.freeze({
  sourcePoolAddress: "0xebe40E120bAc0D8F9793C080B4Ce1653961930C8",
  sourcePluginAddress: "0x0950c8973A6D9cE4436898d9a10af1623cE594F0",
  expectedSourcePluginCodeHash:
    "0x96cfb5c5163d64c645c804098cf4f3a3044a2328f02d47c63e788803e5f0f42a",
});

const WBNB_USDT_SOURCE = Object.freeze({
  sourcePoolAddress: "0x9EA0f51Fd2133d995Cf00229bc523737415ad318",
  sourcePluginAddress: "0x0Dffbae76d5e5641678d457A7EaF0ee13019fd4f",
  expectedSourcePluginCodeHash:
    "0xf015f603b75e92556bec130c7e26ebd61e607ddf900113e1cde7111737936853",
});

export const BSC_REVIEW_MARKETS = Object.freeze([
  freezeMarket({
    id: "bsc-wbnb-btcb",
    name: "BSC WBNB/BTCB ICHI atomic review",
    structuralTvlUsd: 25_356.84,
    sourceFeePercent: "0.199",
    token0: BSC_TOKENS.BTCB,
    token1: BSC_TOKENS.WBNB,
    poolIds: ["btcb-wbnb-1bp", "btcb-wbnb-5bp"],
    vaultSpec: {
      ...WBNB_BTCB_SOURCE,
      vaultAddress: "0x73C880022A1D1acAB963b79C8d1DcCBe8848eeE9",
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
    },
  }),
  freezeMarket({
    id: "bsc-wbnb-usdt-a",
    name: "BSC WBNB/USDT ICHI atomic review A",
    structuralTvlUsd: 5_845.06,
    sourceFeePercent: "0.0515",
    token0: BSC_TOKENS.USDT,
    token1: BSC_TOKENS.WBNB,
    poolIds: ["usdt-wbnb-1bp", "usdt-wbnb-5bp"],
    vaultSpec: {
      ...WBNB_USDT_SOURCE,
      vaultAddress: "0x2B3cf44cd82E4475aeC06f4051Ae4a3ddD16BE24",
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 600,
      expectedAuxTwapPeriod: 900,
    },
  }),
  freezeMarket({
    id: "bsc-usdt-eth",
    name: "BSC USDT/ETH ICHI atomic review",
    structuralTvlUsd: 4_185.09,
    sourceFeePercent: "0.1515",
    token0: BSC_TOKENS.ETH,
    token1: BSC_TOKENS.USDT,
    poolIds: ["eth-usdt-1bp", "eth-usdt-5bp"],
    vaultSpec: {
      vaultAddress: "0x3840b22C6b1bbad4ffbB1b790a1c5301cE3F05B3",
      sourcePoolAddress: "0x8829ABfA1a7B017078195C10a966d7411a0C9515",
      sourcePluginAddress: "0xE75E14e87844A3bD5B73E429C7d25A07Ff870c12",
      expectedSourcePluginCodeHash:
        "0x429b80f444cde67bb1600e43d0a125758de7bce7a35d2a1743dc20761529045d",
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
    },
  }),
  freezeMarket({
    id: "bsc-btcb-wbnb",
    name: "BSC BTCB/WBNB ICHI atomic review",
    structuralTvlUsd: 3_490.17,
    sourceFeePercent: "0.199",
    token0: BSC_TOKENS.BTCB,
    token1: BSC_TOKENS.WBNB,
    poolIds: ["btcb-wbnb-1bp", "btcb-wbnb-5bp"],
    vaultSpec: {
      ...WBNB_BTCB_SOURCE,
      vaultAddress: "0x756B21617f3782289089991a9A6b6F4c5A455d68",
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 900,
    },
  }),
  freezeMarket({
    id: "bsc-wbnb-usdt-b",
    name: "BSC WBNB/USDT ICHI atomic review B",
    structuralTvlUsd: 3_171.24,
    sourceFeePercent: "0.0515",
    token0: BSC_TOKENS.USDT,
    token1: BSC_TOKENS.WBNB,
    poolIds: ["usdt-wbnb-1bp", "usdt-wbnb-5bp"],
    vaultSpec: {
      ...WBNB_USDT_SOURCE,
      vaultAddress: "0x0e20AC1161c7282A11e609Da7384b82D30b0C005",
      expectedDepositTokenIndex: 1,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
    },
  }),
  freezeMarket({
    id: "bsc-usdt-the",
    name: "BSC USDT/THE ICHI atomic review",
    structuralTvlUsd: 1_705.89,
    sourceFeePercent: "1.0021",
    token0: BSC_TOKENS.USDT,
    token1: BSC_TOKENS.THE,
    poolIds: ["the-usdt-v2-20bp", "the-usdt-30bp"],
    vaultSpec: {
      vaultAddress: "0xA2EbD5d2FD39546782d9c98E63F799DCFF9874F8",
      sourcePoolAddress: "0xbE3040bda2dE61949d3ACEc64FA9A86DD5130b7B",
      sourcePluginAddress: "0x9d41b2f7543C125D1Dccc3e9d53f418ac23D0E3c",
      expectedSourcePluginCodeHash:
        "0x47e6a85b306775e78b649f16780171e5ebbd63b128e20c45bd8e83fdc35b2391",
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 900,
    },
  }),
  freezeMarket({
    id: "bsc-eth-wbnb",
    name: "BSC ETH/WBNB ICHI atomic review",
    structuralTvlUsd: 1_364.12,
    sourceFeePercent: "0.199",
    token0: BSC_TOKENS.ETH,
    token1: BSC_TOKENS.WBNB,
    poolIds: ["eth-wbnb-1bp", "eth-wbnb-5bp"],
    vaultSpec: {
      vaultAddress: "0xccDd139adcfC5077531A595a1c1b441304f2919D",
      sourcePoolAddress: "0x58F04AAda1051885a3C4e296aaB0A454Ea1233A3",
      sourcePluginAddress: "0xcFe6c49A035421838a9900418f228f069b889C2f",
      expectedSourcePluginCodeHash:
        "0x78a2d815f8433389a957501c50ae1d65563d14b2535f0de3f5e7076fb6d49cfc",
      expectedDepositTokenIndex: 0,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
    },
  }),
]);

export const BSC_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(BSC_REVIEW_MARKETS.map((market) => [market.id, market])),
);

export function supportsBscPoolFlashExecutor(market) {
  const exits = bscPoolFlashExitBindings(market);
  return (
    BSC_REVIEW_MARKETS.includes(market) &&
    market.funding === AAVE_FUNDING &&
    exits.length > 0 &&
    exits.length <= 2 &&
    exits.every(
      (pool) =>
        (pool.protocol === "pancake-v3" &&
          typeof pool.routerAddress === "string" &&
          Number.isInteger(pool.expectedFeePips)) ||
        (pool.protocol === "thena-v2" &&
          pool.poolStyle === "solidly" &&
          pool.expectedStable === false),
    )
  );
}

export function bscPoolFlashExitBindings(market) {
  if (!BSC_REVIEW_MARKETS.includes(market)) return Object.freeze([]);
  return Object.freeze(
    market.exitPools.filter(
      ({ protocol }) => protocol === "pancake-v3" || protocol === "thena-v2",
    ),
  );
}

/** Builds the immutable Aave/Pancake tuple for one reviewed BSC market. */
export function bscPoolFlashExecutorConfiguration(market) {
  if (!supportsBscPoolFlashExecutor(market)) {
    throw new TypeError("market has no reviewed BSC pool-flash executor binding");
  }
  const [primary, secondary = null] = bscPoolFlashExitBindings(market);
  const exitConfiguration = (pool) =>
    pool.protocol === "thena-v2"
      ? Object.freeze({
          protocol: 3,
          routeKey: pool.expectedStable ? 1 : 0,
          routerAddress: pool.poolAddress,
          routerCodeHash: pool.expectedPoolCodeHash,
        })
      : Object.freeze({
          protocol: 0,
          routeKey: pool.expectedFeePips,
          routerAddress: pool.routerAddress,
          routerCodeHash: pool.expectedRouterCodeHash,
        });
  const primaryBinding = exitConfiguration(primary);
  const secondaryBinding = secondary ? exitConfiguration(secondary) : null;
  return Object.freeze({
    expectedChainId: market.chainId,
    expectedPrimaryExitRouterCodeHash: primaryBinding.routerCodeHash,
    expectedSecondaryExitRouterCodeHash:
      secondaryBinding?.routerCodeHash ?? ZERO_HASH,
    expectedLenderPoolCodeHash: AAVE_FUNDING.expectedPoolCodeHash,
    vaultAddress: market.vaultSpec.vaultAddress,
    depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
    entrySwap: false,
    sequentialExit: false,
    lenderProtocol: 2,
    expectedLenderFee: AAVE_FUNDING.expectedPremiumBps,
    expectedLenderPluginAddress: ZERO_ADDRESS,
    primaryExitProtocol: primaryBinding.protocol,
    secondaryExitProtocol: secondaryBinding?.protocol ?? 0,
    expectedPrimaryExitRouteKey: primaryBinding.routeKey,
    expectedSecondaryExitRouteKey: secondaryBinding?.routeKey ?? 0,
    primaryExitIntermediateToken: ZERO_ADDRESS,
    primaryFirstPoolDeployer: ZERO_ADDRESS,
    primarySecondPoolDeployer: ZERO_ADDRESS,
    secondaryExitIntermediateToken: ZERO_ADDRESS,
    secondaryFirstPoolDeployer: ZERO_ADDRESS,
    secondarySecondPoolDeployer: ZERO_ADDRESS,
    sequentialIntermediateToken: ZERO_ADDRESS,
    sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
    lenderPoolAddress: AAVE_FUNDING.poolAddress,
    primaryExitPoolAddress: primary.poolAddress,
    primaryExitRouterAddress: primaryBinding.routerAddress,
    secondaryExitPoolAddress: secondary?.poolAddress ?? ZERO_ADDRESS,
    secondaryExitRouterAddress: secondaryBinding?.routerAddress ?? ZERO_ADDRESS,
  });
}
