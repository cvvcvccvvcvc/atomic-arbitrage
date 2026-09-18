import { getAddress } from "ethers";

export const CITREA_CHAIN_ID = 4_114;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;

export const CITREA_TOKENS = Object.freeze({
  WCBTC: Object.freeze({
    symbol: "WCBTC",
    address: "0x3100000000000000000000000000000000000006",
    decimals: 18,
  }),
  WBTCE: Object.freeze({
    symbol: "WBTC.e",
    address: "0xDF240DC08B0FdaD1d93b74d5048871232f6BEA3d",
    decimals: 8,
  }),
  USDC: Object.freeze({
    symbol: "USDC.e",
    address: "0xE045e6c36cF77FAA2CfB54466D71A3aEF7bbE839",
    decimals: 6,
  }),
  ctUSD: Object.freeze({
    symbol: "ctUSD",
    address: "0x8D82c4E3c936C7B5724A382a9c5a4E6Eb7aB6d5D",
    decimals: 6,
  }),
  CTR: Object.freeze({
    symbol: "CTR",
    address: "0x547AfD93B9c47D552059FEb556909e017f8a9b25",
    decimals: 18,
  }),
  SUMA: Object.freeze({
    symbol: "SUMA",
    address: "0x60BF948001E7B7ea03DdAADDae048Af7402e7b74",
    decimals: 18,
  }),
  ZNT: Object.freeze({
    symbol: "ZNT",
    address: "0xBc249b89A877018080E7D381524D34cd0Ddc27b8",
    decimals: 18,
  }),
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze(["CITREA_RPC_URL", "CITREA_SCAN_RPC_URL"]),
  wss: Object.freeze([]),
});
const ICHI_FACTORY = "0x1E3B3F9562adaF0351A558f8A1cE281E5a2623AC";
const SATSUMA_ROUTER = "0x3012E9049d05B4B5369D690114D5A5861EbB85cb";
const SATSUMA_ROUTER_CODE_HASH =
  "0xf5f17b72cf516cab524b959ad19ca45bcc395456273d612d532afb75472553b1";
const PLUGIN_BEACON = "0x72d71092d225437b373fD6D71513572413fE16cB";
const PLUGIN_IMPLEMENTATION = "0x9fad6Fd657ffD9045a1377C692F8Bb2d3d57C7B6";

const POOLS = Object.freeze({
  ctrCtusd: Object.freeze({
    id: "satsuma-ctr-ctusd-dynamic-2aad2c",
    address: "0x78de0adA441a6BFE092967bB40cE30d7c77aAd2c",
    codeHash: "0x101009ff40021b8e193dfa9a51d13dd2d5bca8df619d1f337cc52224af951c5b",
    plugin: "0x677F914e7ea60B15f7C59b0fb7218EbA374057Bd",
    token0: CITREA_TOKENS.CTR,
    token1: CITREA_TOKENS.ctUSD,
    wordRadius: 8,
  }),
  ctrSuma: Object.freeze({
    id: "satsuma-ctr-suma-dynamic-c2ef0",
    address: "0xEa3fa2B0C8223b1367BdFFcAA030e6a77c3c2ef0",
    codeHash: "0x342302ddba3f02804c8bbf9f542280dc2bb4b62092d24f3828203d3c52a3dce6",
    plugin: "0xDe96715be6E237a5e865ccbDc7907bd8A2Cc1C3E",
    token0: CITREA_TOKENS.CTR,
    token1: CITREA_TOKENS.SUMA,
    wordRadius: 8,
  }),
  ctrZnt: Object.freeze({
    id: "satsuma-ctr-znt-dynamic-f73f",
    address: "0x0557b48aF1503D1A50f76a24938998a664fcF73f",
    codeHash: "0x048dcc7d14d41ac7438b5ea4f8ae9379718acd5c4f94e881c6d440f6241b129a",
    plugin: "0xB167374496d25ab20059D71f2B20d80904fFcc84",
    token0: CITREA_TOKENS.CTR,
    token1: CITREA_TOKENS.ZNT,
    wordRadius: 8,
  }),
  sumaCtusd: Object.freeze({
    id: "satsuma-suma-ctusd-dynamic-437f67",
    address: "0x298A4e0ec1aF98066b79836eA99DcC2dD5437F67",
    codeHash: "0xcc23f1d0915f5982a2a08ce48e503068f0a894b1eb596b9f121075a82670372c",
    plugin: "0x8c25071BF303a86C8Ca8f71A5B544657B546fBC6",
    token0: CITREA_TOKENS.SUMA,
    token1: CITREA_TOKENS.ctUSD,
    wordRadius: 8,
  }),
  wcbtcCtusd: Object.freeze({
    id: "satsuma-wcbtc-ctusd-dynamic-17080",
    address: "0x5d4b518984AE9778479EE2eA782b9925BBF17080",
    codeHash: "0xfb9949883f4d3ae5ed1a25ee8a440deeef9d3c55482f27b47de3500d349395f1",
    plugin: "0xbD535009C1eC8FbE8D71fad7B2bD805884D43a72",
    token0: CITREA_TOKENS.WCBTC,
    token1: CITREA_TOKENS.ctUSD,
    wordRadius: 8,
  }),
  wcbtcUsdc: Object.freeze({
    id: "satsuma-wcbtc-usdc-dynamic-11945",
    address: "0xa82EeE40f1c88D773c93771d5B1fAC61DB311945",
    codeHash: "0xc792d890bd6a69d19d20341573a8f55954cd27881506bf4847e7f03d29e657f1",
    plugin: "0xCeFBB7fc1d1f097F4C2f6C5dE74A14388FADFdbb",
    token0: CITREA_TOKENS.WCBTC,
    token1: CITREA_TOKENS.USDC,
    wordRadius: 8,
  }),
  usdcCtusd: Object.freeze({
    id: "satsuma-ctusd-usdc-dynamic-91165",
    address: "0x172D2AB563AFDaACE7247A6592EE1be62e791165",
    codeHash: "0xb8ef18184113097ce0f0d4cd4f9b4024d2de3b26a51080a7b2e42b628d30e47e",
    plugin: "0x097F2D5Dc62a1d87E8aD8f90Cee4F9c604F75787",
    token0: CITREA_TOKENS.ctUSD,
    token1: CITREA_TOKENS.USDC,
    wordRadius: 2,
  }),
  wbtceWcbtc: Object.freeze({
    id: "satsuma-wcbtc-wbtce-dynamic-be2cc8",
    address: "0xAEa5cf09209631b6A3a69d5798034e2eFDBE2Cc8",
    codeHash: "0x3f9538fc1c3d290d79daf46fb0300c4d084a1383041a31558bd18cfadf4aed27",
    plugin: "0xf1De33f69631237BCa52e1E35eEe34138FEB4e95",
    token0: CITREA_TOKENS.WCBTC,
    token1: CITREA_TOKENS.WBTCE,
    wordRadius: 2,
  }),
});

const PRICE_E8 = Object.freeze({
  [CITREA_TOKENS.WCBTC.address.toLowerCase()]: 7_580_000_000_000n,
  [CITREA_TOKENS.USDC.address.toLowerCase()]: 100_000_000n,
  [CITREA_TOKENS.ctUSD.address.toLowerCase()]: 100_000_000n,
  [CITREA_TOKENS.CTR.address.toLowerCase()]: 1_141_666n,
  [CITREA_TOKENS.SUMA.address.toLowerCase()]: 1_341_973n,
});

function unitsForUsdCents(cents, token) {
  const priceE8 = PRICE_E8[token.address.toLowerCase()];
  if (priceE8 === undefined) throw new Error(`no review price for ${token.symbol}`);
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(token.decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function exitPool(pool) {
  return Object.freeze({
    id: pool.id,
    model: "concentrated-liquidity",
    protocol: "algebra-integral",
    poolAddress: pool.address,
    routerAddress: SATSUMA_ROUTER,
    expectedRouterCodeHash: SATSUMA_ROUTER_CODE_HASH,
    expectedPoolCodeHash: pool.codeHash,
    token0: pool.token0,
    token1: pool.token1,
    feeMode: "dynamic",
    wordRadius: pool.wordRadius,
    multicallAddress: null,
  });
}

function vaultSpec({ vaultAddress, source, depositTokenIndex }) {
  return Object.freeze({
    vaultAddress,
    sourcePoolAddress: source.address,
    expectedSourcePoolCodeHash: source.codeHash,
    sourcePluginAddress: source.plugin,
    sourcePluginBeaconAddress: PLUGIN_BEACON,
    expectedSourcePluginImplementationAddress: PLUGIN_IMPLEMENTATION,
    token0Address: source.token0.address,
    token1Address: source.token1.address,
    expectedToken0Decimals: source.token0.decimals,
    expectedToken1Decimals: source.token1.decimals,
    expectedDepositTokenIndex: depositTokenIndex,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
    feeAccrualModel: Object.freeze({
      type: "algebra-integral-address",
      vaultFactoryAddress: ICHI_FACTORY,
    }),
    multicallAddress: null,
  });
}

function funding(lender, asset, tokenIndex) {
  const candidate = Object.freeze({
    id: `${lender.id}-flash`,
    protocol: "algebra-integral-pool",
    lenderAddress: lender.address,
    assetAddress: asset.address,
    expectedFeePips: 100,
    expectedPluginAddress: lender.plugin,
    expectedPoolCodeHash: lender.codeHash,
  });
  return Object.freeze({
    protocol: "selector",
    tokenIndex,
    lenderIds: Object.freeze([candidate.id]),
    candidates: Object.freeze([candidate]),
  });
}

function route(id, pools, tokens) {
  return Object.freeze({
    id,
    poolIds: Object.freeze(pools.map((pool) => pool.id)),
    tokenPath: Object.freeze(tokens.map((token) => token.address)),
  });
}

function gasPriceRoute(deposit) {
  const address = getAddress(deposit.address);
  if (address === getAddress(CITREA_TOKENS.WCBTC.address)) return null;
  if (address === getAddress(CITREA_TOKENS.USDC.address)) {
    return route("citrea-wcbtc-usdc-gas", [POOLS.wcbtcUsdc], [
      CITREA_TOKENS.WCBTC,
      CITREA_TOKENS.USDC,
    ]);
  }
  if (address === getAddress(CITREA_TOKENS.ctUSD.address)) {
    return route(
      "citrea-wcbtc-usdc-ctusd-gas",
      [POOLS.wcbtcUsdc, POOLS.usdcCtusd],
      [CITREA_TOKENS.WCBTC, CITREA_TOKENS.USDC, CITREA_TOKENS.ctUSD],
    );
  }
  if (address === getAddress(CITREA_TOKENS.SUMA.address)) {
    return route(
      "citrea-wcbtc-usdc-ctusd-suma-gas",
      [POOLS.wcbtcUsdc, POOLS.usdcCtusd, POOLS.sumaCtusd],
      [
        CITREA_TOKENS.WCBTC,
        CITREA_TOKENS.USDC,
        CITREA_TOKENS.ctUSD,
        CITREA_TOKENS.SUMA,
      ],
    );
  }
  if (address === getAddress(CITREA_TOKENS.CTR.address)) {
    return route(
      "citrea-wcbtc-usdc-ctusd-suma-ctr-gas",
      [POOLS.wcbtcUsdc, POOLS.usdcCtusd, POOLS.sumaCtusd, POOLS.ctrSuma],
      [
        CITREA_TOKENS.WCBTC,
        CITREA_TOKENS.USDC,
        CITREA_TOKENS.ctUSD,
        CITREA_TOKENS.SUMA,
        CITREA_TOKENS.CTR,
      ],
    );
  }
  throw new Error(`no Citrea native gas-pricing route for ${deposit.symbol}`);
}

function market({
  id,
  name,
  structuralTvlUsd,
  vaultAddress,
  source,
  depositTokenIndex,
  routePools,
  tokenPath,
  lender,
  strategy = null,
}) {
  const deposit = depositTokenIndex === 0 ? source.token0 : source.token1;
  const paired = depositTokenIndex === 0 ? source.token1 : source.token0;
  const principal = strategy === "entry-swap" ? paired : deposit;
  const sizingMaximum = unitsForUsdCents(
    Math.ceil(structuralTvlUsd * 1_000),
    principal,
  );
  const routeSpec = route(`${id}-route`, routePools, tokenPath);
  const nativeGasRoute = gasPriceRoute(principal);
  const auxiliaryPools = nativeGasRoute
    ? nativeGasRoute.poolIds
        .map((poolId) => Object.values(POOLS).find(({ id: candidate }) => candidate === poolId))
        .filter(
          (pool) =>
            !routePools.some(({ id: routePoolId }) => routePoolId === pool.id),
        )
    : [];
  return Object.freeze({
    id,
    name,
    chainId: CITREA_CHAIN_ID,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    reviewStatus: "descriptor-reviewed",
    structuralTvlUsd,
    sourceFeePercent: "dynamic",
    ...(strategy ? { strategy: Object.freeze({ kind: strategy }) } : {}),
    vaultSpec: vaultSpec({ vaultAddress, source, depositTokenIndex }),
    exitPools: Object.freeze(routePools.map(exitPool)),
    auxiliaryPools: Object.freeze(auxiliaryPools.map(exitPool)),
    routes: Object.freeze([routeSpec]),
    ...(nativeGasRoute ? { gasPriceRoute: nativeGasRoute } : {}),
    funding: funding(lender, principal, strategy === "entry-swap" ? 1 - depositTokenIndex : depositTokenIndex),
    sizing:
      strategy === "entry-swap"
        ? Object.freeze({
            minimumPrincipal: unitsForUsdCents(100, principal),
            maximumPrincipal: sizingMaximum,
            principalResolution: unitsForUsdCents(1, principal),
          })
        : Object.freeze({
            minimumDeposit: unitsForUsdCents(100, deposit),
            maximumDeposit: sizingMaximum,
            depositResolution: unitsForUsdCents(1, deposit),
          }),
  });
}

export const CITREA_REVIEW_MARKETS = Object.freeze([
  market({
    id: "citrea-ctr-ctusd",
    name: "Citrea CTR/ctUSD Satsuma ICHI atomic review",
    structuralTvlUsd: 56_141.073234138785,
    vaultAddress: "0xcAb47638478935A6FEac6B919Da6976db740D7d1",
    source: POOLS.ctrCtusd,
    depositTokenIndex: 0,
    routePools: [POOLS.sumaCtusd, POOLS.ctrSuma],
    tokenPath: [CITREA_TOKENS.ctUSD, CITREA_TOKENS.SUMA, CITREA_TOKENS.CTR],
    lender: POOLS.ctrZnt,
  }),
  market({
    id: "citrea-ctusd-ctr",
    name: "Citrea ctUSD/CTR Satsuma ICHI atomic review",
    structuralTvlUsd: 38_785.4286220982,
    vaultAddress: "0x5704c4116F3D34CB1b6a8559e20998D67030431d",
    source: POOLS.ctrCtusd,
    depositTokenIndex: 1,
    routePools: [POOLS.ctrSuma, POOLS.sumaCtusd],
    tokenPath: [CITREA_TOKENS.CTR, CITREA_TOKENS.SUMA, CITREA_TOKENS.ctUSD],
    lender: POOLS.usdcCtusd,
  }),
  market({
    id: "citrea-ctr-suma",
    name: "Citrea CTR/SUMA Satsuma ICHI atomic review",
    structuralTvlUsd: 11_690.937802730843,
    vaultAddress: "0xdB617d7dae5A4441582a5768e6f9dB999a3c8623",
    source: POOLS.ctrSuma,
    depositTokenIndex: 0,
    routePools: [POOLS.sumaCtusd, POOLS.ctrCtusd],
    tokenPath: [CITREA_TOKENS.SUMA, CITREA_TOKENS.ctUSD, CITREA_TOKENS.CTR],
    lender: POOLS.ctrZnt,
  }),
  market({
    id: "citrea-ctusd-suma",
    name: "Citrea ctUSD/SUMA Satsuma ICHI atomic review",
    structuralTvlUsd: 7_355.427245740122,
    vaultAddress: "0x5A4785D8cA59b5e6B418a12f3E0da3Dc3DC65A31",
    source: POOLS.sumaCtusd,
    depositTokenIndex: 1,
    routePools: [POOLS.ctrSuma, POOLS.ctrCtusd],
    tokenPath: [CITREA_TOKENS.SUMA, CITREA_TOKENS.CTR, CITREA_TOKENS.ctUSD],
    lender: POOLS.usdcCtusd,
  }),
  market({
    id: "citrea-wcbtc-ctusd",
    name: "Citrea WCBTC/ctUSD Satsuma ICHI atomic review",
    structuralTvlUsd: 1_943.8906509384826,
    vaultAddress: "0xe6cA7dEd0a0D5B07B40999E90f84f85B242441Dd",
    source: POOLS.wcbtcCtusd,
    depositTokenIndex: 0,
    routePools: [POOLS.usdcCtusd, POOLS.wcbtcUsdc],
    tokenPath: [CITREA_TOKENS.ctUSD, CITREA_TOKENS.USDC, CITREA_TOKENS.WCBTC],
    lender: POOLS.wbtceWcbtc,
  }),
  market({
    id: "citrea-usdc-wcbtc-entry",
    name: "Citrea USDC.e/WCBTC Satsuma ICHI with WCBTC entry swap",
    structuralTvlUsd: 1_430.5788061325713,
    vaultAddress: "0x2C667401846c5B8820e8C43bb04Fd39A6D92C54A",
    source: POOLS.wcbtcUsdc,
    depositTokenIndex: 1,
    routePools: [POOLS.wcbtcCtusd, POOLS.usdcCtusd],
    tokenPath: [CITREA_TOKENS.WCBTC, CITREA_TOKENS.ctUSD, CITREA_TOKENS.USDC],
    lender: POOLS.wbtceWcbtc,
    strategy: "entry-swap",
  }),
  market({
    id: "citrea-suma-ctr-entry",
    name: "Citrea SUMA/CTR Satsuma ICHI with CTR entry swap",
    structuralTvlUsd: 1_211.2868008187072,
    vaultAddress: "0x4dfEA0f6a5D0E962eac721dA40FCEa65B6F6dA3c",
    source: POOLS.ctrSuma,
    depositTokenIndex: 1,
    routePools: [POOLS.ctrCtusd, POOLS.sumaCtusd],
    tokenPath: [CITREA_TOKENS.CTR, CITREA_TOKENS.ctUSD, CITREA_TOKENS.SUMA],
    lender: POOLS.ctrZnt,
    strategy: "entry-swap",
  }),
]);

export const CITREA_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(CITREA_REVIEW_MARKETS.map((market) => [market.id, market])),
);

export function supportsCitreaPoolFlashExecutor(market) {
  if (!CITREA_REVIEW_MARKETS.includes(market)) return false;
  const [routeSpec] = market.routes;
  const lender = market.funding.candidates[0];
  return (
    market.routes.length === 1 &&
    routeSpec.poolIds.length === 2 &&
    market.exitPools.length === 2 &&
    market.exitPools.every(
      ({ protocol, routerAddress }) =>
        protocol === "algebra-integral" &&
        getAddress(routerAddress) === getAddress(SATSUMA_ROUTER),
    ) &&
    lender.protocol === "algebra-integral-pool"
  );
}

/** Builds one immutable Satsuma pool-flash/two-hop Algebra route. */
export function citreaPoolFlashExecutorConfiguration(market) {
  if (!supportsCitreaPoolFlashExecutor(market)) {
    throw new TypeError("market has no reviewed Citrea pool-flash executor binding");
  }
  const [primary] = market.exitPools;
  const [routeSpec] = market.routes;
  const lender = market.funding.candidates[0];
  return Object.freeze({
    expectedChainId: market.chainId,
    expectedPrimaryExitRouterCodeHash: primary.expectedRouterCodeHash,
    expectedSecondaryExitRouterCodeHash: ZERO_HASH,
    expectedLenderPoolCodeHash: lender.expectedPoolCodeHash,
    vaultAddress: market.vaultSpec.vaultAddress,
    depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
    entrySwap: market.strategy?.kind === "entry-swap",
    sequentialExit: false,
    lenderProtocol: 1,
    expectedLenderFee: lender.expectedFeePips,
    expectedLenderPluginAddress: lender.expectedPluginAddress,
    primaryExitProtocol: 2,
    secondaryExitProtocol: 0,
    expectedPrimaryExitRouteKey: 0,
    expectedSecondaryExitRouteKey: 0,
    primaryExitIntermediateToken: routeSpec.tokenPath[1],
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
    secondaryExitPoolAddress: ZERO_ADDRESS,
    secondaryExitRouterAddress: ZERO_ADDRESS,
  });
}
