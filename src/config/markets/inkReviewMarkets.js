export const INK_CHAIN_ID = 57_073;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;
const SLIPSTREAM_ROUTER = "0x63951637d667f23D5251DEdc0f9123D22d8595be";
const SLIPSTREAM_ROUTER_CODE_HASH =
  "0x43544e4a2090bfb5ee0b273b6330b755d6417f1b1953cb9e8bda6c02c9b3ed1a";
const UNISWAP_V3_ROUTER_02 = "0x177778f19e89dd1012bdbe603f144088a95c4b53";
const UNISWAP_V3_ROUTER_02_CODE_HASH =
  "0x1d1504372a9bbb60d7063bd1dec5b8c9be826b03a323ff1210e2db961caee86e";

export const INK_TOKENS = Object.freeze({
  KBTC: Object.freeze({ symbol: "kBTC", address: "0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98", decimals: 8 }),
  USDC_E: Object.freeze({ symbol: "USDC.e", address: "0xF1815bd50389c46847f0Bda824eC8da914045D14", decimals: 6 }),
  USDT0: Object.freeze({ symbol: "USD₮0", address: "0x0200C29006150606B650577BBE7B6248F58470c1", decimals: 6 }),
  WETH: Object.freeze({ symbol: "WETH", address: "0x4200000000000000000000000000000000000006", decimals: 18 }),
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze(["INK_RPC_URL"]),
  wss: Object.freeze(["INK_WSS_URL"]),
});
const RESERVOIR_ICHI_FACTORY = "0x65CD1f0ac298519BE4891B5812053e00BD2074AC";
const VELODROME_ICHI_FACTORY = "0x822b0bE4958ab5b4A48DA3c5f68Fc54846093618";
const VELODROME_NFT_MANAGER = "0x991d5546C4B442B4c5fdc4c8B8b8d131DEB24702";

const REVIEW_PRICE_E8 = Object.freeze({
  [INK_TOKENS.USDC_E.address.toLowerCase()]: 100_068_000n,
  [INK_TOKENS.USDT0.address.toLowerCase()]: 99_890_000n,
  [INK_TOKENS.WETH.address.toLowerCase()]: 239_908_700_000n,
});

function pool({ id, address, hash, token0, token1, protocol, feePips, tickSpacing = null }) {
  return Object.freeze({
    id,
    model: "concentrated-liquidity",
    protocol,
    poolAddress: address,
    expectedPoolCodeHash: hash,
    token0,
    token1,
    feePips,
    ...(protocol === "aerodrome-slipstream"
      ? {
          tickSpacing,
          routerAddress: SLIPSTREAM_ROUTER,
          expectedRouterCodeHash: SLIPSTREAM_ROUTER_CODE_HASH,
        }
      : {
          routerAddress: UNISWAP_V3_ROUTER_02,
          expectedRouterCodeHash: UNISWAP_V3_ROUTER_02_CODE_HASH,
        }),
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  });
}

const POOLS = Object.freeze({
  reservoirWethUsdcE: pool({ id: "reservoir-weth-usdce-30bp", address: "0xD5Aa1bD330A94332F071dA5Bb3651EC372EA6926", hash: "0x6db698d415285391b091a82286d4623d14603cc3a72e26fb176f813547bea1a2", token0: INK_TOKENS.WETH, token1: INK_TOKENS.USDC_E, protocol: "uniswap-v3", feePips: 3_000 }),
  velodromeUsdt0Kbtc: pool({ id: "velodrome-usdt0-kbtc-20bp", address: "0xDCF119Db83668e8724474dC05F6507CC7430120f", hash: "0xceb29219373169a64430e2cebb96043da4024035322b917fed19fb4490458bf2", token0: INK_TOKENS.USDT0, token1: INK_TOKENS.KBTC, protocol: "aerodrome-slipstream", feePips: 2_000, tickSpacing: 100 }),
  velodromeUsdt0Weth: pool({ id: "velodrome-usdt0-weth-20bp", address: "0xaC7fC3e9b9d3377a90650fe62B858fF56bD841C9", hash: "0xceb29219373169a64430e2cebb96043da4024035322b917fed19fb4490458bf2", token0: INK_TOKENS.USDT0, token1: INK_TOKENS.WETH, protocol: "aerodrome-slipstream", feePips: 2_000, tickSpacing: 100 }),
  velodromeWethUsdcE: pool({ id: "velodrome-weth-usdce-20bp", address: "0x67ce303f24b3841698891Cece349072856B80A9C", hash: "0xceb29219373169a64430e2cebb96043da4024035322b917fed19fb4490458bf2", token0: INK_TOKENS.WETH, token1: INK_TOKENS.USDC_E, protocol: "aerodrome-slipstream", feePips: 2_000, tickSpacing: 100 }),
  velodromeUsdt0UsdcE: pool({ id: "velodrome-usdt0-usdce-1bp", address: "0x317728bcCE5d1C2895b71b01eEBbB6989ae504aE", hash: "0xceb29219373169a64430e2cebb96043da4024035322b917fed19fb4490458bf2", token0: INK_TOKENS.USDT0, token1: INK_TOKENS.USDC_E, protocol: "aerodrome-slipstream", feePips: 100, tickSpacing: 1 }),
  uniswapUsdt0Weth: pool({ id: "uniswap-usdt0-weth-30bp", address: "0x356667DA30C89cC36c65D394500424d5Eba8731c", hash: "0xa6b25e4e346f645be9b52ccbc3e28abec82f44fa2e19182f945f3f22bdf7e8dc", token0: INK_TOKENS.USDT0, token1: INK_TOKENS.WETH, protocol: "uniswap-v3", feePips: 3_000 }),
  uniswapUsdt0Kbtc: pool({ id: "uniswap-usdt0-kbtc-30bp", address: "0x6ab98b2e11A3CaDb7021c390B9011B6a7C03cdFE", hash: "0x69fede3a5cc3988313449f0e363e35063362b5266d987dc00068cc71e8e8eb33", token0: INK_TOKENS.USDT0, token1: INK_TOKENS.KBTC, protocol: "uniswap-v3", feePips: 3_000 }),
  velodromeWethKbtc: pool({ id: "velodrome-weth-kbtc-20bp", address: "0xeDaFd349bDac6bAaefC13d06b3Aa2Db779534656", hash: "0xceb29219373169a64430e2cebb96043da4024035322b917fed19fb4490458bf2", token0: INK_TOKENS.WETH, token1: INK_TOKENS.KBTC, protocol: "aerodrome-slipstream", feePips: 2_000, tickSpacing: 100 }),
});

function unitsForUsdCents(cents, token) {
  const priceE8 = REVIEW_PRICE_E8[token.address.toLowerCase()];
  if (priceE8 === undefined) throw new Error(`no Ink review price for ${token.symbol}`);
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(token.decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function sourceSpec({ vaultAddress, sourcePool, depositTokenIndex, farmingContract = null }) {
  const velodrome = sourcePool.protocol === "aerodrome-slipstream";
  return Object.freeze({
    vaultAddress,
    sourcePoolAddress: sourcePool.poolAddress,
    expectedSourcePoolCodeHash: sourcePool.expectedPoolCodeHash,
    token0Address: sourcePool.token0.address,
    token1Address: sourcePool.token1.address,
    expectedToken0Decimals: sourcePool.token0.decimals,
    expectedToken1Decimals: sourcePool.token1.decimals,
    expectedDepositTokenIndex: depositTokenIndex,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
    sourceModel: Object.freeze({
      type: "standard-v3",
      poolStyle: velodrome ? "aerodrome-slipstream" : "uniswap-v3",
      expectedPoolCodeHash: sourcePool.expectedPoolCodeHash,
    }),
    feeAccrualModel: velodrome
      ? Object.freeze({
          type: "standard-v3-nft",
          poolStyle: "aerodrome-slipstream",
          vaultFactoryAddress: VELODROME_ICHI_FACTORY,
          nftManagerAddress: VELODROME_NFT_MANAGER,
          expectedFarmingContract: farmingContract,
        })
      : Object.freeze({
          type: "standard-v3-address",
          poolStyle: "uniswap-v3",
          vaultFactoryAddress: RESERVOIR_ICHI_FACTORY,
        }),
  });
}

function funding(lender, asset, tokenIndex) {
  const candidate = Object.freeze({
    id: `${lender.id}-flash`,
    protocol: "uniswap-v3-pool",
    lenderAddress: lender.poolAddress,
    assetAddress: asset.address,
    expectedFeePips: lender.feePips,
    expectedPoolCodeHash: lender.expectedPoolCodeHash,
  });
  return Object.freeze({
    protocol: "selector",
    tokenIndex,
    lenderIds: Object.freeze([candidate.id]),
    candidates: Object.freeze([candidate]),
  });
}

function market({ id, vaultAddress, sourcePool, depositTokenIndex, structuralTvlUsd, exitPool, lender, farmingContract = null }) {
  const tokens = [sourcePool.token0, sourcePool.token1];
  const deposit = tokens[depositTokenIndex];
  const paired = tokens[1 - depositTokenIndex];
  const needsGasRoute =
    deposit.address === INK_TOKENS.USDT0.address &&
    paired.address !== INK_TOKENS.WETH.address;
  const gasPriceRoute = needsGasRoute
    ? Object.freeze({
        id: "ink-weth-usdt0-gas",
        poolIds: Object.freeze([POOLS.uniswapUsdt0Weth.id]),
        tokenPath: Object.freeze([
          INK_TOKENS.WETH.address,
          INK_TOKENS.USDT0.address,
        ]),
      })
    : null;
  return Object.freeze({
    id,
    name: `Ink ${deposit.symbol}/${paired.symbol} ICHI atomic review`,
    chainId: INK_CHAIN_ID,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    reviewStatus: "fixed-state-ready-public-rpc-only",
    structuralTvlUsd,
    sourceFeePercent: sourcePool.feePips / 10_000,
    vaultSpec: sourceSpec({ vaultAddress, sourcePool, depositTokenIndex, farmingContract }),
    exitPools: Object.freeze([exitPool]),
    auxiliaryPools: Object.freeze(
      gasPriceRoute && gasPriceRoute.poolIds[0] !== exitPool.id
        ? [POOLS.uniswapUsdt0Weth]
        : [],
    ),
    ...(gasPriceRoute ? { gasPriceRoute } : {}),
    routes: Object.freeze([Object.freeze({
      id: `${id}-route`,
      poolIds: Object.freeze([exitPool.id]),
      tokenPath: Object.freeze([paired.address, deposit.address]),
      boundToLoadedLiquidity: true,
    })]),
    funding: funding(lender, deposit, depositTokenIndex),
    sizing: Object.freeze({
      minimumDeposit: unitsForUsdCents(100, deposit),
      maximumDeposit: unitsForUsdCents(Math.ceil(structuralTvlUsd * 1_000), deposit),
      depositResolution: unitsForUsdCents(1, deposit),
    }),
  });
}

export const INK_REVIEW_MARKETS = Object.freeze([
  market({ id: "ink-usdce-weth-reservoir", vaultAddress: "0xB3d903BE7FC055DE1Fd69BB599f36ACDCe83b7Be", sourcePool: POOLS.reservoirWethUsdcE, depositTokenIndex: 1, structuralTvlUsd: 4_050.434108452285, exitPool: POOLS.velodromeWethUsdcE, lender: POOLS.velodromeUsdt0UsdcE }),
  market({ id: "ink-weth-usdce-reservoir", vaultAddress: "0x8E3954c71BB583129635EE9dcAA9ac9f0AE2Ea96", sourcePool: POOLS.reservoirWethUsdcE, depositTokenIndex: 0, structuralTvlUsd: 2_912.2039923687116, exitPool: POOLS.velodromeWethUsdcE, lender: POOLS.velodromeUsdt0Weth }),
  market({ id: "ink-usdt0-kbtc", vaultAddress: "0x136D9556248B25880758a9D0Dfe5c65B561fF771", sourcePool: POOLS.velodromeUsdt0Kbtc, depositTokenIndex: 0, structuralTvlUsd: 3_843.6240409441, exitPool: POOLS.uniswapUsdt0Kbtc, lender: POOLS.velodromeUsdt0UsdcE, farmingContract: "0x088De0D7d0B15d7B8029c7355Dd676B98d3A5588" }),
  market({ id: "ink-usdt0-weth", vaultAddress: "0xE77F70A14aE7125Db96f8A8d60e8E4299E244eE6", sourcePool: POOLS.velodromeUsdt0Weth, depositTokenIndex: 0, structuralTvlUsd: 12_045.114604157343, exitPool: POOLS.uniswapUsdt0Weth, lender: POOLS.velodromeUsdt0UsdcE, farmingContract: "0x4Ac5A0f61Ce403243c0C34A1B3684952b758a4c7" }),
  market({ id: "ink-weth-usdt0", vaultAddress: "0xa484864e6c74Ef0Be6541eD01EA736C5b40D62ef", sourcePool: POOLS.velodromeUsdt0Weth, depositTokenIndex: 1, structuralTvlUsd: 1_251.8145113520188, exitPool: POOLS.uniswapUsdt0Weth, lender: POOLS.velodromeWethKbtc, farmingContract: "0x8A80dEE7B3Ee8Be4d48D4Df1450A87544b4CA245" }),
]);

export const INK_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(INK_REVIEW_MARKETS.map((reviewMarket) => [reviewMarket.id, reviewMarket])),
);

export function inkPoolFlashExitBindings(market) {
  if (!INK_REVIEW_MARKETS.includes(market)) return Object.freeze([]);
  return Object.freeze(
    market.exitPools.filter(({ protocol }) =>
      protocol === "aerodrome-slipstream" || protocol === "uniswap-v3"),
  );
}

export function supportsInkPoolFlashExecutor(market) {
  const [exit] = inkPoolFlashExitBindings(market);
  const [lender] = market?.funding?.candidates ?? [];
  return Boolean(
    INK_REVIEW_MARKETS.includes(market) &&
      market.routes.length === 1 &&
      market.routes[0].poolIds.length === 1 &&
      market.routes[0].poolIds[0] === exit?.id &&
      lender?.protocol === "uniswap-v3-pool" &&
      typeof exit?.routerAddress === "string" &&
      typeof exit?.expectedRouterCodeHash === "string" &&
      (exit.protocol === "uniswap-v3" || Number.isInteger(exit.tickSpacing)),
  );
}

/** Builds one immutable Slipstream-funded direct-exit tuple for Ink. */
export function inkPoolFlashExecutorConfiguration(market) {
  if (!supportsInkPoolFlashExecutor(market)) {
    throw new TypeError("market has no reviewed Ink pool-flash executor binding");
  }
  const [exit] = inkPoolFlashExitBindings(market);
  const [lender] = market.funding.candidates;
  const slipstream = exit.protocol === "aerodrome-slipstream";
  return Object.freeze({
    expectedChainId: market.chainId,
    expectedPrimaryExitRouterCodeHash: exit.expectedRouterCodeHash,
    expectedSecondaryExitRouterCodeHash: ZERO_HASH,
    expectedLenderPoolCodeHash: lender.expectedPoolCodeHash,
    vaultAddress: market.vaultSpec.vaultAddress,
    depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
    entrySwap: false,
    sequentialExit: false,
    lenderProtocol: 0,
    expectedLenderFee: lender.expectedFeePips,
    expectedLenderPluginAddress: ZERO_ADDRESS,
    primaryExitProtocol: slipstream ? 1 : 7,
    secondaryExitProtocol: 0,
    expectedPrimaryExitRouteKey: slipstream
      ? exit.tickSpacing
      : exit.feePips,
    expectedSecondaryExitRouteKey: 0,
    primaryExitIntermediateToken: ZERO_ADDRESS,
    primaryFirstPoolDeployer: ZERO_ADDRESS,
    primarySecondPoolDeployer: ZERO_ADDRESS,
    secondaryExitIntermediateToken: ZERO_ADDRESS,
    secondaryFirstPoolDeployer: ZERO_ADDRESS,
    secondarySecondPoolDeployer: ZERO_ADDRESS,
    sequentialIntermediateToken: ZERO_ADDRESS,
    sourcePoolAddress: market.vaultSpec.sourcePoolAddress,
    lenderPoolAddress: lender.lenderAddress,
    primaryExitPoolAddress: exit.poolAddress,
    primaryExitRouterAddress: exit.routerAddress,
    secondaryExitPoolAddress: ZERO_ADDRESS,
    secondaryExitRouterAddress: ZERO_ADDRESS,
  });
}
