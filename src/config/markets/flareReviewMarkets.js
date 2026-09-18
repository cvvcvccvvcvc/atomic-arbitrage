// Fixed-block reviewed Flare batch. Mutable balances and prices stay on-chain.
export const FLARE_CHAIN_ID = 14;

export const FLARE_TOKENS = Object.freeze({
  stFLR: Object.freeze({
    symbol: "stFLR",
    address: "0x0988C6ba244A90C07a917ebE609eB3264bE716fF",
    decimals: 18,
  }),
  stXRP: Object.freeze({
    symbol: "stXRP",
    address: "0x4C18Ff3C89632c3Dd62E796c0aFA5c07c4c1B2b3",
    decimals: 6,
  }),
  FXRP: Object.freeze({
    symbol: "FXRP",
    address: "0xAd552A648C74D49E10027AB8a618A3ad4901c5bE",
    decimals: 6,
  }),
  WFLR: Object.freeze({
    symbol: "WFLR",
    address: "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d",
    decimals: 18,
  }),
  USDT0: Object.freeze({
    symbol: "USD₮0",
    address: "0xe7cd86e13AC4309349F30B3435a9d337750fC82D",
    decimals: 6,
  }),
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze(["FLARE_EVM_ANCR_RPC", "FLARE_DRPC_RPC"]),
  wss: Object.freeze(["FLARE_DRPC_WSS"]),
});

const ENOSYS_ROUTER = "0x5FD34090E9b195d8482Ad3CC63dB078534F1b113";
const SPARK_V3_ROUTER = "0x8a1E35F5c98C4E85B36B7B253222eE17773b2781";
const ENOSYS_IMPLEMENTATION = "0x23F02a41dEa4fE6180b8e4AA56A745EA1ba4A88E";
const ENOSYS_IMPLEMENTATION_CODE_HASH =
  "0x02d3a45a90cfef62502d5de664d21b8b820db49f509718ef5f5d7c0bb01ae18d";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;

const EXIT_POOLS = Object.freeze({
  stflrWflr: Object.freeze({
    id: "spark-v3-stflr-wflr-5bp",
    model: "concentrated-liquidity",
    protocol: "spark-v3",
    poolAddress: "0x0C7E900F7a649aa8dC21a3EBbfE685596066adDA",
    routerAddress: SPARK_V3_ROUTER,
    expectedRouterCodeHash:
      "0x3c60d44293548379e6d73664853c83ac82f98e3da639dae0c87c1ad03e69b17b",
    expectedPoolCodeHash:
      "0xb143ce279374926f0ba403c75f15b7ed907ab49c8d1e4edd9bf8b790ff527c95",
    expectedFeePips: 500,
    token0: FLARE_TOKENS.stFLR,
    token1: FLARE_TOKENS.WFLR,
    wordRadius: 8,
    boundToLoadedLiquidity: true,
  }),
  xrp: Object.freeze({
    id: "enosys-stxrp-fxrp-5bp",
    model: "concentrated-liquidity",
    protocol: "enosys-v3",
    poolAddress: "0xa4cE7dAfC6fB5acEEDd0070620b72aB8f09b0770",
    routerAddress: ENOSYS_ROUTER,
    expectedRouterCodeHash:
      "0xd986f2767661b3fae2f930b2e8d84cd6960b18b7586cb6b0c44e5e2032afbf82",
    expectedPoolCodeHash:
      "0x161ec2f5563949ecdefe34e294cb75109eaee0df6e0ed60eeb4bfa2a801f105d",
    expectedPoolImplementationAddress: ENOSYS_IMPLEMENTATION,
    expectedPoolImplementationCodeHash: ENOSYS_IMPLEMENTATION_CODE_HASH,
    expectedFeePips: 500,
    token0: FLARE_TOKENS.stXRP,
    token1: FLARE_TOKENS.FXRP,
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  wflrUsdt0Spark: Object.freeze({
    id: "spark-v3-wflr-usdt0-5bp",
    model: "concentrated-liquidity",
    protocol: "spark-v3",
    poolAddress: "0x63873f0d7165689022FeEf1B77428DF357b33dcf",
    routerAddress: SPARK_V3_ROUTER,
    expectedRouterCodeHash:
      "0x3c60d44293548379e6d73664853c83ac82f98e3da639dae0c87c1ad03e69b17b",
    expectedPoolCodeHash:
      "0x7790880435c75d1ac7e5c61d9d7c937e9a9e2f0043ae4c5cfa8defc36196b71d",
    expectedFeePips: 500,
    token0: FLARE_TOKENS.WFLR,
    token1: FLARE_TOKENS.USDT0,
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
  wflrUsdt0Enosys: Object.freeze({
    id: "enosys-wflr-usdt0-30bp",
    model: "concentrated-liquidity",
    protocol: "enosys-v3",
    poolAddress: "0x3C2a7B76795E58829FAAa034486D417dd0155162",
    routerAddress: ENOSYS_ROUTER,
    expectedRouterCodeHash:
      "0xd986f2767661b3fae2f930b2e8d84cd6960b18b7586cb6b0c44e5e2032afbf82",
    expectedPoolCodeHash:
      "0x161ec2f5563949ecdefe34e294cb75109eaee0df6e0ed60eeb4bfa2a801f105d",
    expectedPoolImplementationAddress: ENOSYS_IMPLEMENTATION,
    expectedPoolImplementationCodeHash: ENOSYS_IMPLEMENTATION_CODE_HASH,
    expectedFeePips: 3_000,
    token0: FLARE_TOKENS.WFLR,
    token1: FLARE_TOKENS.USDT0,
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
});

const SOURCE_IDENTITY = Object.freeze({
  sourcePluginBeaconAddress: "0x5c31150b4007BFF5Fa46aa39684208957b817AA7",
  expectedSourcePluginImplementationAddress:
    "0x161C886a5ef51c4B20f2F4ca2caDB20c93245705",
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
  feeAccrualModel: Object.freeze({
    type: "algebra-integral-address",
    vaultFactoryAddress: "0xAD8408D13381815fDb1B598bf162e7bE8740b780",
  }),
});

const FLASH_LENDERS = Object.freeze({
  stflr: Object.freeze({
    id: "spark-v4-stflr-sprk-1bp-flash",
    protocol: "algebra-integral-pool",
    lenderAddress: "0x321621bF87037ff2f6438530B5F0F11C8837aD22",
    expectedFeePips: 100,
    expectedPluginAddress: "0xe197569b92249a0F8f02d9339ddc2DC5A8569F83",
    expectedPoolCodeHash:
      "0xcf844685d49cba15b88fe584f243c5849bf0a915a2fc2269c145771d91b225f8",
  }),
  xrp: Object.freeze({
    id: "spark-v3-stxrp-fxrp-5bp",
    protocol: "uniswap-v3-pool",
    lenderAddress: "0xffEd33D28ca65e52e927849F456D8e820B324508",
    expectedFeePips: 500,
    expectedPoolCodeHash:
      "0x08c15c53844aaa1cb6861de52ddb8effacb0bb83d04f2148be21f7dd7073b9f5",
  }),
  wflr: Object.freeze({
    id: "spark-v3-wflr-fxrp-5bp",
    protocol: "uniswap-v3-pool",
    lenderAddress: "0x589689984a06E4640593eDec64e415c415940C7F",
    expectedFeePips: 500,
    expectedPoolCodeHash:
      "0x129a0a204ee1333cd738d825a7dc1b1e556174d14f71a295ff216a827e237dcb",
  }),
  usdt0: Object.freeze({
    id: "spark-v3-usdt0-usdce-1bp",
    protocol: "uniswap-v3-pool",
    lenderAddress: "0x0B40111B4Cf6dD1001F36f9c631956FefA56BC3b",
    expectedFeePips: 100,
    expectedPoolCodeHash:
      "0xc863b7f58882f860c4580c361d72b7cdae6cc9c8ff88f8aae52f41af7ffd89a8",
  }),
});

function sourceSpec({ vaultAddress, sourcePoolAddress, sourcePluginAddress, token0, token1, depositIndex, sourcePoolCodeHash }) {
  return Object.freeze({
    vaultAddress,
    sourcePoolAddress,
    expectedSourcePoolCodeHash: sourcePoolCodeHash,
    sourcePluginAddress,
    token0Address: token0.address,
    token1Address: token1.address,
    expectedToken0Decimals: token0.decimals,
    expectedToken1Decimals: token1.decimals,
    expectedDepositTokenIndex: depositIndex,
    ...SOURCE_IDENTITY,
  });
}

function directRoute(pool, paired, deposit) {
  return Object.freeze({
    id: pool.id,
    poolIds: Object.freeze([pool.id]),
    tokenPath: Object.freeze([paired.address, deposit.address]),
  });
}

function funding(lender, asset) {
  const candidate = Object.freeze({ ...lender, assetAddress: asset.address });
  return Object.freeze({
    protocol: "selector",
    assetAddress: asset.address,
    lenderIds: Object.freeze([candidate.id]),
    candidates: Object.freeze([candidate]),
  });
}

function market({ id, name, structuralTvlUsd, vaultSpec, exits, lender, deposit, paired, sizing }) {
  const routes = exits.map((pool) => directRoute(pool, paired, deposit));
  return Object.freeze({
    id,
    name,
    chainId: FLARE_CHAIN_ID,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    reviewStatus: "fixed-fork-reviewed",
    structuralTvlUsd,
    sourceFeePercent: "0.05",
    vaultSpec,
    exitPools: Object.freeze(exits),
    routes: Object.freeze(routes),
    parallelExits: Object.freeze(
      exits.length === 2
        ? [
            Object.freeze({
              id: `${exits[0].id}+${exits[1].id}`,
              primaryRouteId: routes[0].id,
              secondaryRouteId: routes[1].id,
              poolIds: Object.freeze([exits[0].id, exits[1].id]),
            }),
          ]
        : [],
    ),
    funding: funding(lender, deposit),
    sizing: Object.freeze(sizing),
  });
}

const XRP_SOURCE = Object.freeze({
  sourcePoolAddress: "0x2a91D9296ee2fe4139b49c7071b2f29f59a9f9aE",
  sourcePluginAddress: "0x8FC68C56376964e4150bFf5e2a287694fEE03060",
  sourcePoolCodeHash:
    "0xbb5f893c702609e2fdf2e867bc9f7f1f4c8fac809cdafe6499b35202c5b4e29a",
});
const WFLR_SOURCE = Object.freeze({
  sourcePoolAddress: "0x19228319d394D871E78e428286418c5dF3b9d857",
  sourcePluginAddress: "0x5104055d83A2dC13b2B83CAfBa3cf58Fc886FFe3",
  sourcePoolCodeHash:
    "0xc7a76d61308013e709b1fa1ed554e0950e203b3ce3745fe848da211cc420c26b",
});
const STFLR_SOURCE = Object.freeze({
  sourcePoolAddress: "0x54B971682f4438EBd0C3FF4dCba67fB7E16B9DE4",
  sourcePluginAddress: "0xa16D1Bd2d29daa364dc804700c3bD1d715B9225C",
  sourcePoolCodeHash:
    "0x85a48ff0cb6390a5af6a15c3b58f20de3131533fea778367c94818eed54ea184",
});

export const FLARE_REVIEW_MARKETS = Object.freeze([
  market({
    id: "flare-stflr-wflr",
    name: "Flare stFLR/WFLR ICHI atomic review",
    structuralTvlUsd: 895_610,
    vaultSpec: sourceSpec({
      vaultAddress: "0x678dd462b7CfF1b0771AD5B131302126F980751C",
      ...STFLR_SOURCE,
      token0: FLARE_TOKENS.stFLR,
      token1: FLARE_TOKENS.WFLR,
      depositIndex: 0,
    }),
    exits: [EXIT_POOLS.stflrWflr],
    lender: FLASH_LENDERS.stflr,
    deposit: FLARE_TOKENS.stFLR,
    paired: FLARE_TOKENS.WFLR,
    sizing: { minimumDeposit: 10n ** 18n, maximumDeposit: 20_000_000n * 10n ** 18n, depositResolution: 10n ** 18n },
  }),
  market({
    id: "flare-wflr-stflr",
    name: "Flare WFLR/stFLR ICHI atomic review",
    structuralTvlUsd: 54_510,
    vaultSpec: sourceSpec({
      vaultAddress: "0x686CE9A368de844C07A5326ec51Fe482158dF3be",
      ...STFLR_SOURCE,
      token0: FLARE_TOKENS.stFLR,
      token1: FLARE_TOKENS.WFLR,
      depositIndex: 1,
    }),
    exits: [EXIT_POOLS.stflrWflr],
    lender: FLASH_LENDERS.wflr,
    deposit: FLARE_TOKENS.WFLR,
    paired: FLARE_TOKENS.stFLR,
    sizing: { minimumDeposit: 10n ** 18n, maximumDeposit: 5_000_000n * 10n ** 18n, depositResolution: 10n ** 18n },
  }),
  market({
    id: "flare-stxrp-fxrp",
    name: "Flare stXRP/FXRP ICHI atomic review",
    structuralTvlUsd: 594_990,
    vaultSpec: sourceSpec({
      vaultAddress: "0x46a8e5d76a34b75a199ACBf318e0e5ccc65fc6eB",
      ...XRP_SOURCE,
      token0: FLARE_TOKENS.stXRP,
      token1: FLARE_TOKENS.FXRP,
      depositIndex: 0,
    }),
    exits: [EXIT_POOLS.xrp],
    lender: FLASH_LENDERS.xrp,
    deposit: FLARE_TOKENS.stXRP,
    paired: FLARE_TOKENS.FXRP,
    sizing: { minimumDeposit: 1_000_000n, maximumDeposit: 18_000_000_000n, depositResolution: 10_000n },
  }),
  market({
    id: "flare-fxrp-stxrp",
    name: "Flare FXRP/stXRP ICHI atomic review",
    structuralTvlUsd: 262_780,
    vaultSpec: sourceSpec({
      vaultAddress: "0xF7fCdd3436b5331F6843fC55DDA0DbB0CC3b5A47",
      ...XRP_SOURCE,
      token0: FLARE_TOKENS.stXRP,
      token1: FLARE_TOKENS.FXRP,
      depositIndex: 1,
    }),
    exits: [EXIT_POOLS.xrp],
    lender: FLASH_LENDERS.xrp,
    deposit: FLARE_TOKENS.FXRP,
    paired: FLARE_TOKENS.stXRP,
    sizing: { minimumDeposit: 1_000_000n, maximumDeposit: 15_000_000_000n, depositResolution: 10_000n },
  }),
  market({
    id: "flare-wflr-usdt0",
    name: "Flare WFLR/USD₮0 ICHI atomic review",
    structuralTvlUsd: 350_350,
    vaultSpec: sourceSpec({
      vaultAddress: "0x490E3982E534c22D8324496aF88368c10e587aB9",
      ...WFLR_SOURCE,
      token0: FLARE_TOKENS.WFLR,
      token1: FLARE_TOKENS.USDT0,
      depositIndex: 0,
    }),
    exits: [EXIT_POOLS.wflrUsdt0Spark, EXIT_POOLS.wflrUsdt0Enosys],
    lender: FLASH_LENDERS.wflr,
    deposit: FLARE_TOKENS.WFLR,
    paired: FLARE_TOKENS.USDT0,
    sizing: { minimumDeposit: 10n ** 18n, maximumDeposit: 5_000_000n * 10n ** 18n, depositResolution: 10n ** 16n },
  }),
  market({
    id: "flare-usdt0-wflr",
    name: "Flare USD₮0/WFLR ICHI atomic review",
    structuralTvlUsd: 5_130,
    vaultSpec: sourceSpec({
      vaultAddress: "0x589A1C16985C875fC24E79B38Aa3126F6AD38478",
      ...WFLR_SOURCE,
      token0: FLARE_TOKENS.WFLR,
      token1: FLARE_TOKENS.USDT0,
      depositIndex: 1,
    }),
    exits: [EXIT_POOLS.wflrUsdt0Spark, EXIT_POOLS.wflrUsdt0Enosys],
    lender: FLASH_LENDERS.usdt0,
    deposit: FLARE_TOKENS.USDT0,
    paired: FLARE_TOKENS.WFLR,
    sizing: { minimumDeposit: 1_000_000n, maximumDeposit: 3_000_000_000_000n, depositResolution: 10_000n },
  }),
]);

export const FLARE_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(FLARE_REVIEW_MARKETS.map((entry) => [entry.id, entry])),
);

/** Builds the immutable constructor tuple for one reviewed Flare executor. */
export function flareExecutorConfiguration(market) {
  if (!FLARE_REVIEW_MARKETS.includes(market)) {
    throw new TypeError("market must be a reviewed Flare market descriptor");
  }
  const lender = market.funding.candidates[0];
  const primary = market.exitPools[0];
  const secondary = market.exitPools[1] ?? null;
  return Object.freeze({
    expectedChainId: market.chainId,
    expectedPrimaryExitRouterCodeHash: primary.expectedRouterCodeHash,
    expectedSecondaryExitRouterCodeHash:
      secondary?.expectedRouterCodeHash ?? ZERO_HASH,
    expectedLenderPoolCodeHash: lender.expectedPoolCodeHash,
    vaultAddress: market.vaultSpec.vaultAddress,
    depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
    entrySwap: false,
    sequentialExit: false,
    lenderProtocol: lender.protocol === "algebra-integral-pool" ? 1 : 0,
    expectedLenderFee: lender.expectedFeePips,
    expectedLenderPluginAddress:
      lender.expectedPluginAddress ?? ZERO_ADDRESS,
    primaryExitProtocol: 0,
    secondaryExitProtocol: 0,
    expectedPrimaryExitRouteKey: primary.expectedFeePips,
    expectedSecondaryExitRouteKey: secondary?.expectedFeePips ?? 0,
    primaryExitIntermediateToken: ZERO_ADDRESS,
    primaryFirstPoolDeployer: ZERO_ADDRESS,
    primarySecondPoolDeployer: ZERO_ADDRESS,
    secondaryExitIntermediateToken: ZERO_ADDRESS,
    secondaryFirstPoolDeployer: ZERO_ADDRESS,
    secondarySecondPoolDeployer: ZERO_ADDRESS,
    sequentialIntermediateToken: ZERO_ADDRESS,
    sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
    lenderPoolAddress: lender.lenderAddress,
    primaryExitPoolAddress: primary.poolAddress,
    primaryExitRouterAddress: primary.routerAddress,
    secondaryExitPoolAddress: secondary?.poolAddress ?? ZERO_ADDRESS,
    secondaryExitRouterAddress: secondary?.routerAddress ?? ZERO_ADDRESS,
  });
}
