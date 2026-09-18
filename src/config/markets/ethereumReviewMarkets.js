export const ETHEREUM_CHAIN_ID = 1;

export const ETHEREUM_TOKENS = Object.freeze({
  AUSD: Object.freeze({ symbol: "AUSD", address: "0x00000000eFE302BEAA2b3e6e1b18d08D69a9012a", decimals: 6 }),
  BLB: Object.freeze({ symbol: "BLB", address: "0x904f36d74bED2Ef2729Eaa1c7A5B70dEA2966a02", decimals: 18 }),
  DEXTF: Object.freeze({ symbol: "DEXTF", address: "0x5F64Ab1544D28732F0A24F4713c2C8ec0dA089f0", decimals: 18 }),
  ICHI9: Object.freeze({ symbol: "ICHI", address: "0x903bEF1736CDdf2A537176cf3C64579C3867A881", decimals: 9 }),
  ICHI18: Object.freeze({ symbol: "ICHI", address: "0x111111517e4929D3dcbdfa7CCe55d30d4B6BC4d6", decimals: 18 }),
  MPDAO: Object.freeze({ symbol: "mpDAO", address: "0x798bcB35D2d48C8cE7eF8171860B8d53A98b361d", decimals: 6 }),
  SWETH: Object.freeze({ symbol: "swETH", address: "0xf951E335afb289353dc249e82926178EaC7DEd78", decimals: 18 }),
  USDC: Object.freeze({ symbol: "USDC", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 }),
  USDT: Object.freeze({ symbol: "USDT", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 }),
  WBTC: Object.freeze({ symbol: "WBTC", address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", decimals: 8 }),
  WETH: Object.freeze({ symbol: "WETH", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 }),
  WNXM: Object.freeze({ symbol: "wNXM", address: "0x0d438F3b5175Bebc262bF23753C1E53d03432bDE", decimals: 18 }),
});

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze([
    "ETH_CHAINSTACK_RPC",
    "ETH_ALCHEMY_RPC",
    "ETH_INFURA_RPC",
    "ETH_DRPC_RPC",
    "ETH_ANCR_RPC",
  ]),
  wss: Object.freeze(["ETH_CHAINSTACK_WSS"]),
});
const ICHI_FACTORY = "0x5a40DFaF8C1115196A1CDF529F97122030F26112";
const PANCAKE_ICHI_FACTORY = "0x8Dd50926e12BD71904bCCc6D86DFA55D42715094";
const MORPHO_FUNDING = Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 });

const REVIEW_PRICE_E8 = Object.freeze({
  [ETHEREUM_TOKENS.AUSD.address.toLowerCase()]: 99_927_178n,
  [ETHEREUM_TOKENS.USDC.address.toLowerCase()]: 99_969_022n,
  [ETHEREUM_TOKENS.USDT.address.toLowerCase()]: 99_930_645n,
  [ETHEREUM_TOKENS.WBTC.address.toLowerCase()]: 7_570_160_449_011n,
  [ETHEREUM_TOKENS.WETH.address.toLowerCase()]: 239_843_744_645n,
  [ETHEREUM_TOKENS.WNXM.address.toLowerCase()]: 6_157_385_511n,
});

function concentratedPool({ id, address, hash, token0, token1, protocol = "uniswap-v3" }) {
  return Object.freeze({
    id,
    model: "concentrated-liquidity",
    protocol,
    poolAddress: address,
    expectedPoolCodeHash: hash,
    token0,
    token1,
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  });
}

function constantProductPool({ id, address, hash, token0, token1, protocol, factoryAddress }) {
  return Object.freeze({
    id,
    model: "volatile-constant-product",
    protocol,
    poolAddress: address,
    expectedPoolCodeHash: hash,
    token0,
    token1,
    poolStyle: "uniswap-v2",
    feeMode: "fixed",
    fixedFeePips: 3_000,
    expectedFactoryAddress: factoryAddress,
  });
}

const POOLS = Object.freeze({
  ichi9WnxmSource: concentratedPool({ id: "uniswap-ichi9-wnxm-30bp-source", address: "0x0002e63328169d7feea121f1e32e4f620abf0352", hash: "0xd4b2586f18fe0d825fd6586ced7f2c3830959956f36604764ab30fa8d0f34274", token0: ETHEREUM_TOKENS.WNXM, token1: ETHEREUM_TOKENS.ICHI9 }),
  ichi9WethSushi: constantProductPool({ id: "sushi-ichi9-weth-30bp", address: "0x9cd028b1287803250b1e226f0180eb725428d069", hash: "0xcd82e2d9daddbf51cbce8d5429a0996e16fc670c4056566f19cf8864ad45a746", token0: ETHEREUM_TOKENS.ICHI9, token1: ETHEREUM_TOKENS.WETH, protocol: "sushi-v2", factoryAddress: "0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac" }),
  wnxmWeth: concentratedPool({ id: "uniswap-wnxm-weth-30bp", address: "0xc02d0fa00c0bec48186026c71da2e54ebf680139", hash: "0x1a9bfbfa28babe5a4abf42539406c132d66b97214d8016504a42fe4f8341fce6", token0: ETHEREUM_TOKENS.WNXM, token1: ETHEREUM_TOKENS.WETH }),
  wethSwethPancakeSource: concentratedPool({ id: "pancake-weth-sweth-5bp-source", address: "0x6db0f81db2c3b2a85a802d511577d8522d0d8c14", hash: "0xe8877572bd051cee091fac0d01a3edc574a62bd44c75c7c70b65091a4159160a", token0: ETHEREUM_TOKENS.WETH, token1: ETHEREUM_TOKENS.SWETH, protocol: "pancake-v3" }),
  wethSweth: concentratedPool({ id: "uniswap-weth-sweth-5bp", address: "0x30ea22c879628514f1494d4bbfef79d21a6b49a2", hash: "0xab2df67233c729ed8375cdc84a5ce43f69be110865a6635e992f45d6af804efb", token0: ETHEREUM_TOKENS.WETH, token1: ETHEREUM_TOKENS.SWETH }),
  mpdaoUsdtSource: concentratedPool({ id: "uniswap-mpdao-usdt-100bp-source", address: "0x31861636f7eaf26c639c7e2fbfed258e760f0f2a", hash: "0xd9363a0af0a1bf56abb65ae824fc27a4f3f31d6b3fa8ff90aad7fc6a0735673c", token0: ETHEREUM_TOKENS.MPDAO, token1: ETHEREUM_TOKENS.USDT }),
  mpdaoWethSource: concentratedPool({ id: "uniswap-mpdao-weth-100bp-source", address: "0xc526429c000df97ac0782384b90698b352d13d20", hash: "0xad063b63fc1f824ef07d981486f09a8c330b393ec1061b50914d925d33b05732", token0: ETHEREUM_TOKENS.MPDAO, token1: ETHEREUM_TOKENS.WETH }),
  wethUsdt: concentratedPool({ id: "uniswap-weth-usdt-30bp", address: "0x4e68ccd3e89f51c3074ca5072bbac773960dfa36", hash: "0x97fa75f9d265c8e1eaa82fb01cbeb07677e39d709937493d728b0bf6d5e8a3a2", token0: ETHEREUM_TOKENS.WETH, token1: ETHEREUM_TOKENS.USDT }),
  blbWethPancakeSource: concentratedPool({ id: "pancake-blb-weth-100bp-source", address: "0x6fd5029ba47ba8dbee130da71e2546b5c96b4b12", hash: "0xc6b131fc332e9ba486bf5e6a38099c90ab793a7fd52543e585888cc5233f6927", token0: ETHEREUM_TOKENS.BLB, token1: ETHEREUM_TOKENS.WETH, protocol: "pancake-v3" }),
  blbUsdcPancake: concentratedPool({ id: "pancake-blb-usdc-100bp", address: "0x1e631d6e251a72582797f092a8e0732e9a2733c3", hash: "0xb03fa083bb007aedd34416e6efa9e3b611962af368fccb3a3059e710a61c1656", token0: ETHEREUM_TOKENS.BLB, token1: ETHEREUM_TOKENS.USDC, protocol: "pancake-v3" }),
  usdcWeth: concentratedPool({ id: "uniswap-usdc-weth-5bp", address: "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640", hash: "0xa981b66c747a3d9fa29d7e200d5faaa2826960523d0e5a0df8148e8868c480b4", token0: ETHEREUM_TOKENS.USDC, token1: ETHEREUM_TOKENS.WETH }),
  ausdUsdtSource: concentratedPool({ id: "uniswap-ausd-usdt-5bp-source", address: "0xe56f322182834d4b9bc7e39d4e0f2863c19d07c6", hash: "0x5cb1fa405f109117e454dba7ab03128059a9e927853bd22534242f7adc9d0c4a", token0: ETHEREUM_TOKENS.AUSD, token1: ETHEREUM_TOKENS.USDT }),
  ausdUsdt: concentratedPool({ id: "uniswap-ausd-usdt-1bp", address: "0x84f0bde4a5e023b022f2d2c1ae5b5b7884a4bb7e", hash: "0xec9caa53d9a29a355937a567bd85071cdae0671fa185fbb799066e30ec0f3309", token0: ETHEREUM_TOKENS.AUSD, token1: ETHEREUM_TOKENS.USDT }),
  wbtcIchi9Source: concentratedPool({ id: "uniswap-wbtc-ichi9-30bp-source", address: "0x6800c4e46091f9f3a100d1a97a892ef3db61954c", hash: "0x1333a644f56ed3fbcf8e4ad3edd3d03b3956ee6ac6a5ee90fbea62fadd691845", token0: ETHEREUM_TOKENS.WBTC, token1: ETHEREUM_TOKENS.ICHI9 }),
  wbtcWeth: concentratedPool({ id: "uniswap-wbtc-weth-30bp", address: "0xcbcdf9626bc03e24f779434178a73a0b4bad62ed", hash: "0x385084b66be309c0ba96c1488cf8999e306533675a3826b64bf5b3c8f4949ae1", token0: ETHEREUM_TOKENS.WBTC, token1: ETHEREUM_TOKENS.WETH }),
  ichi18UsdcSource: concentratedPool({ id: "uniswap-ichi18-usdc-100bp-source", address: "0x8f0350c8be74b4cb0458cbf04d16753000fda9d0", hash: "0x4eb2cc432a2ac3db49c226e6acd5f0a323cecea4007dcb1bb1cc3b794f18edfe", token0: ETHEREUM_TOKENS.ICHI18, token1: ETHEREUM_TOKENS.USDC }),
  ichi18Wbtc: concentratedPool({ id: "uniswap-ichi18-wbtc-30bp", address: "0x1622f1bef90233a6993f3bc85759adf5b9d9d7b9", hash: "0x02b20cb885fae78ceba201cba41aaa6d7a30ffa9d53e4278bd06c7341aa745e8", token0: ETHEREUM_TOKENS.ICHI18, token1: ETHEREUM_TOKENS.WBTC }),
  wbtcUsdc: concentratedPool({ id: "uniswap-wbtc-usdc-30bp", address: "0x99ac8ca7087fa4a2a1fb6357269965a2014abc35", hash: "0x05a61f398aa6975df5ff334201bf14fd9833804d5ac23813b83500e493c85e6c", token0: ETHEREUM_TOKENS.WBTC, token1: ETHEREUM_TOKENS.USDC }),
  wethUsdtPancakeSource: concentratedPool({ id: "pancake-weth-usdt-5bp-source", address: "0x6ca298d2983ab03aa1da7679389d955a4efee15c", hash: "0xd326effefb0513ab9d8d70ef279db845f69cc55df3b141bdb06ef5d92de293cd", token0: ETHEREUM_TOKENS.WETH, token1: ETHEREUM_TOKENS.USDT, protocol: "pancake-v3" }),
  dextfWethSource: concentratedPool({ id: "uniswap-dextf-weth-30bp-source", address: "0xe9c761b372a9e98c966baac334a05fc8c12771b3", hash: "0xb1070998adf9fc0c68b0788b6403787e6c45e090dcb995331b4e9597fa56d6be", token0: ETHEREUM_TOKENS.DEXTF, token1: ETHEREUM_TOKENS.WETH }),
  dextfWethV2: constantProductPool({ id: "uniswap-v2-dextf-weth-30bp", address: "0xa1444ac5b8ac4f20f748558fe4e848087f528e00", hash: "0x5b83bdbcc56b2e630f2807bbadd2b0c21619108066b92a58de081261089e9ce5", token0: ETHEREUM_TOKENS.DEXTF, token1: ETHEREUM_TOKENS.WETH, protocol: "uniswap-v2", factoryAddress: "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f" }),
});

function unitsForUsdCents(cents, token) {
  const priceE8 = REVIEW_PRICE_E8[token.address.toLowerCase()];
  if (priceE8 === undefined) throw new Error(`no Ethereum review price for ${token.symbol}`);
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(token.decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function gasPriceRoute(depositToken) {
  const routes = {
    [ETHEREUM_TOKENS.AUSD.address.toLowerCase()]: [
      [POOLS.wethUsdt, POOLS.ausdUsdt],
      [ETHEREUM_TOKENS.WETH, ETHEREUM_TOKENS.USDT, ETHEREUM_TOKENS.AUSD],
    ],
    [ETHEREUM_TOKENS.USDC.address.toLowerCase()]: [
      [POOLS.usdcWeth],
      [ETHEREUM_TOKENS.WETH, ETHEREUM_TOKENS.USDC],
    ],
    [ETHEREUM_TOKENS.USDT.address.toLowerCase()]: [
      [POOLS.wethUsdt],
      [ETHEREUM_TOKENS.WETH, ETHEREUM_TOKENS.USDT],
    ],
    [ETHEREUM_TOKENS.WBTC.address.toLowerCase()]: [
      [POOLS.wbtcWeth],
      [ETHEREUM_TOKENS.WETH, ETHEREUM_TOKENS.WBTC],
    ],
    [ETHEREUM_TOKENS.WNXM.address.toLowerCase()]: [
      [POOLS.wnxmWeth],
      [ETHEREUM_TOKENS.WETH, ETHEREUM_TOKENS.WNXM],
    ],
  };
  const route = routes[depositToken.address.toLowerCase()];
  if (!route) return null;
  const [pools, tokens] = route;
  return Object.freeze({
    id: `ethereum-gas-${pools.map(({ id }) => id).join("+")}`,
    poolIds: Object.freeze(pools.map(({ id }) => id)),
    tokenPath: Object.freeze(tokens.map(({ address }) => address)),
    boundToLoadedLiquidity: true,
  });
}

function market({ id, vaultAddress, sourcePool, factoryAddress = ICHI_FACTORY, depositTokenIndex, twapPeriod, structuralTvlUsd, sourceFeePercent, exitPools, tokenPath }) {
  const sourceStyle = sourcePool.protocol === "pancake-v3" ? "pancake-v3" : "uniswap-v3";
  const tokens = [sourcePool.token0, sourcePool.token1];
  const depositToken = tokens[depositTokenIndex];
  const routeId = exitPools.map(({ id: poolId }) => poolId).join("+");
  const nativeGasRoute = gasPriceRoute(depositToken);
  const auxiliaryPools = (nativeGasRoute?.poolIds ?? [])
    .filter((poolId) => !exitPools.some(({ id: exitPoolId }) => exitPoolId === poolId))
    .map((poolId) => Object.values(POOLS).find(({ id: candidate }) => candidate === poolId));
  return Object.freeze({
    id,
    name: `Ethereum ${depositToken.symbol}/${tokens[1 - depositTokenIndex].symbol} ICHI atomic review`,
    chainId: ETHEREUM_CHAIN_ID,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    reviewStatus: "fixed-state-ready",
    structuralTvlUsd,
    sourceFeePercent,
    vaultSpec: Object.freeze({
      vaultAddress,
      sourcePoolAddress: sourcePool.poolAddress,
      expectedSourcePoolCodeHash: sourcePool.expectedPoolCodeHash,
      token0Address: sourcePool.token0.address,
      token1Address: sourcePool.token1.address,
      expectedToken0Decimals: sourcePool.token0.decimals,
      expectedToken1Decimals: sourcePool.token1.decimals,
      expectedDepositTokenIndex: depositTokenIndex,
      expectedTwapPeriod: twapPeriod,
      expectedAuxTwapPeriod: 0,
      sourceModel: Object.freeze({
        type: "standard-v3",
        poolStyle: sourceStyle,
        expectedPoolCodeHash: sourcePool.expectedPoolCodeHash,
        hasAuxTwapPeriod: false,
      }),
      feeAccrualModel: Object.freeze({
        type: "standard-v3-address",
        poolStyle: sourceStyle,
        vaultFactoryAddress: factoryAddress,
      }),
    }),
    exitPools: Object.freeze(exitPools),
    auxiliaryPools: Object.freeze(auxiliaryPools),
    routes: Object.freeze([Object.freeze({
      id: routeId,
      poolIds: Object.freeze(exitPools.map(({ id: poolId }) => poolId)),
      tokenPath: Object.freeze(tokenPath),
      boundToLoadedLiquidity: true,
    })]),
    funding: MORPHO_FUNDING,
    ...(nativeGasRoute ? { gasPriceRoute: nativeGasRoute } : {}),
    sizing: Object.freeze({
      minimumDeposit: unitsForUsdCents(100, depositToken),
      maximumDeposit: unitsForUsdCents(Math.ceil(structuralTvlUsd * 1_000), depositToken),
      depositResolution: unitsForUsdCents(1, depositToken),
    }),
  });
}

export const ETHEREUM_REVIEW_MARKETS = Object.freeze([
  market({ id: "ethereum-wnxm-ichi9", vaultAddress: "0xd3fed75d934ab824ff7fecd0f8a70f204e61769b", sourcePool: POOLS.ichi9WnxmSource, depositTokenIndex: 0, twapPeriod: 3_600, structuralTvlUsd: 35_379.07, sourceFeePercent: 0.3, exitPools: [POOLS.ichi9WethSushi, POOLS.wnxmWeth], tokenPath: [ETHEREUM_TOKENS.ICHI9.address, ETHEREUM_TOKENS.WETH.address, ETHEREUM_TOKENS.WNXM.address] }),
  market({ id: "ethereum-weth-sweth", vaultAddress: "0xd0dcef57dd0f196dd549a3c56332166c2f2ded4b", sourcePool: POOLS.wethSwethPancakeSource, factoryAddress: PANCAKE_ICHI_FACTORY, depositTokenIndex: 0, twapPeriod: 3_600, structuralTvlUsd: 34_674.99, sourceFeePercent: 0.05, exitPools: [POOLS.wethSweth], tokenPath: [ETHEREUM_TOKENS.SWETH.address, ETHEREUM_TOKENS.WETH.address] }),
  market({ id: "ethereum-usdt-mpdao", vaultAddress: "0xb8facc364eb27d740e05265b4dbdc62a2bf5c3d6", sourcePool: POOLS.mpdaoUsdtSource, depositTokenIndex: 1, twapPeriod: 600, structuralTvlUsd: 24_641.15, sourceFeePercent: 1, exitPools: [POOLS.mpdaoWethSource, POOLS.wethUsdt], tokenPath: [ETHEREUM_TOKENS.MPDAO.address, ETHEREUM_TOKENS.WETH.address, ETHEREUM_TOKENS.USDT.address] }),
  market({ id: "ethereum-weth-blb", vaultAddress: "0x0414055f84cb5510c3adaff7a9f98e401159e0ab", sourcePool: POOLS.blbWethPancakeSource, factoryAddress: PANCAKE_ICHI_FACTORY, depositTokenIndex: 1, twapPeriod: 1_800, structuralTvlUsd: 23_442.34, sourceFeePercent: 1, exitPools: [POOLS.blbUsdcPancake, POOLS.usdcWeth], tokenPath: [ETHEREUM_TOKENS.BLB.address, ETHEREUM_TOKENS.USDC.address, ETHEREUM_TOKENS.WETH.address] }),
  market({ id: "ethereum-ausd-usdt", vaultAddress: "0x2e39d3dabf280e51a5fb20983ae68884e5ebae2a", sourcePool: POOLS.ausdUsdtSource, depositTokenIndex: 0, twapPeriod: 1_200, structuralTvlUsd: 9_993.58, sourceFeePercent: 0.05, exitPools: [POOLS.ausdUsdt], tokenPath: [ETHEREUM_TOKENS.USDT.address, ETHEREUM_TOKENS.AUSD.address] }),
  market({ id: "ethereum-wbtc-ichi9", vaultAddress: "0xef88913c674a9ca1e79b3986e4b222f3e75c7d05", sourcePool: POOLS.wbtcIchi9Source, depositTokenIndex: 0, twapPeriod: 3_600, structuralTvlUsd: 6_685.81, sourceFeePercent: 0.3, exitPools: [POOLS.ichi9WethSushi, POOLS.wbtcWeth], tokenPath: [ETHEREUM_TOKENS.ICHI9.address, ETHEREUM_TOKENS.WETH.address, ETHEREUM_TOKENS.WBTC.address] }),
  market({ id: "ethereum-usdc-ichi18", vaultAddress: "0x683f081dbc729dbd34abac708fa0b390d49f1c39", sourcePool: POOLS.ichi18UsdcSource, depositTokenIndex: 1, twapPeriod: 3_600, structuralTvlUsd: 5_061.33, sourceFeePercent: 1, exitPools: [POOLS.ichi18Wbtc, POOLS.wbtcUsdc], tokenPath: [ETHEREUM_TOKENS.ICHI18.address, ETHEREUM_TOKENS.WBTC.address, ETHEREUM_TOKENS.USDC.address] }),
  market({ id: "ethereum-weth-mpdao", vaultAddress: "0x9bfe5cd9c421f9fd0dea92ef84406eab2f19f51e", sourcePool: POOLS.mpdaoWethSource, depositTokenIndex: 1, twapPeriod: 600, structuralTvlUsd: 5_004.94, sourceFeePercent: 1, exitPools: [POOLS.mpdaoUsdtSource, POOLS.wethUsdt], tokenPath: [ETHEREUM_TOKENS.MPDAO.address, ETHEREUM_TOKENS.USDT.address, ETHEREUM_TOKENS.WETH.address] }),
  market({ id: "ethereum-weth-usdt", vaultAddress: "0x352984dbf1ef87c0840bd48043021ffec2fcaced", sourcePool: POOLS.wethUsdtPancakeSource, factoryAddress: PANCAKE_ICHI_FACTORY, depositTokenIndex: 0, twapPeriod: 600, structuralTvlUsd: 2_258.54, sourceFeePercent: 0.05, exitPools: [POOLS.wethUsdt], tokenPath: [ETHEREUM_TOKENS.USDT.address, ETHEREUM_TOKENS.WETH.address] }),
  market({ id: "ethereum-weth-dextf", vaultAddress: "0x0c129441c355535ca25da1f427346f78ce700ffa", sourcePool: POOLS.dextfWethSource, depositTokenIndex: 1, twapPeriod: 1_200, structuralTvlUsd: 2_213.84, sourceFeePercent: 0.3, exitPools: [POOLS.dextfWethV2], tokenPath: [ETHEREUM_TOKENS.DEXTF.address, ETHEREUM_TOKENS.WETH.address] }),
]);

export const ETHEREUM_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(ETHEREUM_REVIEW_MARKETS.map((reviewMarket) => [reviewMarket.id, reviewMarket])),
);
