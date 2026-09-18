// Fixed-state reviewed HyperEVM batch. Mutable balances, prices, and dynamic fees remain on-chain.
export const HYPEREVM_CHAIN_ID = 999;

export const HYPEREVM_TOKENS = Object.freeze({
  KNTQ: Object.freeze({ symbol: "KNTQ", address: "0x000000000000780555bd0bca3791f89f9542c2d6", decimals: 18 }),
  LHYPE: Object.freeze({ symbol: "LHYPE", address: "0x5748ae796ae46a4f1348a1693de4b50560485562", decimals: 18 }),
  NEST: Object.freeze({ symbol: "NEST", address: "0x07c57e32a3c29d5659bda1d3efc2e7bf004e3035", decimals: 18 }),
  UBTC: Object.freeze({ symbol: "UBTC", address: "0x9fdbda0a5e284c32744d2f17ee5c74b284993463", decimals: 8 }),
  USDC: Object.freeze({ symbol: "USDC", address: "0xb88339cb7199b77e23db6e890353e22632ba630f", decimals: 6 }),
  USDT0: Object.freeze({ symbol: "USD₮0", address: "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", decimals: 6 }),
  WHYPE: Object.freeze({ symbol: "WHYPE", address: "0x5555555555555555555555555555555555555555", decimals: 18 }),
  KHYPE: Object.freeze({ symbol: "kHYPE", address: "0xfd739d4e423301ce9385c1fb8850539d657c296d", decimals: 18 }),
  WSTHYPE: Object.freeze({ symbol: "wstHYPE", address: "0x94e8396e0869c9f2200760af0621afd240e1cf38", decimals: 18 }),
});

const TOKENS_BY_ADDRESS = Object.freeze(Object.fromEntries(Object.values(HYPEREVM_TOKENS).map((token) => [token.address.toLowerCase(), token])));

const PROVIDER_ENVIRONMENT = Object.freeze({
  rpc: Object.freeze([
    "HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC",
    "HYPEREVM_CHAINSTACK_JSON_RPC_API_with_system_tx_WSS",
  ]),
  wss: Object.freeze(["HYPEREVM_CHAINSTACK_WSS"]),
});

const MORPHO_FUNDING = Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 });
const REVIEW_PRICE_E8 = Object.freeze({
  ["0x000000000000780555bd0bca3791f89f9542c2d6".toLowerCase()]: 19560000n,
  ["0x5748ae796ae46a4f1348a1693de4b50560485562".toLowerCase()]: 8220000000n,
  ["0x07c57e32a3c29d5659bda1d3efc2e7bf004e3035".toLowerCase()]: 1016000n,
  ["0x9fdbda0a5e284c32744d2f17ee5c74b284993463".toLowerCase()]: 7543760000000n,
  ["0xb88339cb7199b77e23db6e890353e22632ba630f".toLowerCase()]: 100270000n,
  ["0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb".toLowerCase()]: 100190000n,
  ["0x5555555555555555555555555555555555555555".toLowerCase()]: 7821372855n,
  ["0xfd739d4e423301ce9385c1fb8850539d657c296d".toLowerCase()]: 8010000000n,
  ["0x94e8396e0869c9f2200760af0621afd240e1cf38".toLowerCase()]: 8154000000n,
});

const PLUGIN_IDENTITIES = Object.freeze({
  ["0xEf1C22bB217A55Fd56661e1418BaC95A0DC3f3C7".toLowerCase()]: Object.freeze({
    expectedSourcePluginCodeHash: "0xa9d8143ca2e0ea85520a6fdd86071c8a79d73d93f710dbbc3ea4fdd9114b056a",
  }),
  ["0x0a4Ca3Ab5BadD0c708058f0928088e7c627d9Ee7".toLowerCase()]: Object.freeze({
    sourcePluginBeaconAddress: "0x9F0B3984cE2496bDf9DB89701dF6BAc425FaAdD8",
    expectedSourcePluginImplementationAddress: "0x974f1Be2b28c455ee29af20152C112fEeE85e3C1",
  }),
  ["0x9fb8DBc1F913dEe0d1aAd7d67EA015daD9E7818D".toLowerCase()]: Object.freeze({
    expectedSourcePluginCodeHash: "0xe0f2d202a860a6fad4964946a1694dce3503c5f8d1c88ba4bc4144da5af3ed5f",
  }),
  ["0x3706Ebb8b5E201b7df05028a610b6e19ee3e8d93".toLowerCase()]: Object.freeze({
    sourcePluginBeaconAddress: "0x9F0B3984cE2496bDf9DB89701dF6BAc425FaAdD8",
    expectedSourcePluginImplementationAddress: "0x974f1Be2b28c455ee29af20152C112fEeE85e3C1",
  }),
  ["0x6cCC2Cc09C9b5c2c8098E34903cF96f99664b0f3".toLowerCase()]: Object.freeze({
    sourcePluginBeaconAddress: "0x9F0B3984cE2496bDf9DB89701dF6BAc425FaAdD8",
    expectedSourcePluginImplementationAddress: "0x974f1Be2b28c455ee29af20152C112fEeE85e3C1",
  }),
  ["0x842EA199BCd3b6351b0c567ECAe2787d69A6B163".toLowerCase()]: Object.freeze({
    expectedSourcePluginCodeHash: "0xd14e887063763744a429bad18466779054a4b3150c0ef45c2c9b2dccb2724a5c",
  }),
  ["0x6f7b09d6d86b736d339e871e79173c3cb30f3411".toLowerCase()]: Object.freeze({
    sourcePluginBeaconAddress: "0x9F0B3984cE2496bDf9DB89701dF6BAc425FaAdD8",
    expectedSourcePluginImplementationAddress: "0x974f1Be2b28c455ee29af20152C112fEeE85e3C1",
  }),
  ["0xA200002f3a77e204ab74B1415F4631b3B3503F07".toLowerCase()]: Object.freeze({
    expectedSourcePluginCodeHash: "0x7bf7dd2125a8bc2659f5bb9a1a98a3abf39377dd8fcd198871f972bbad81a1b2",
  }),
  ["0x743Cf25Aa0F45003E93b1175B02681Ba5404aAca".toLowerCase()]: Object.freeze({
    expectedSourcePluginCodeHash: "0xaf41d7943f29a13797d8e4352f6327a9c4c3f27e6d29832eff054b62c88af9e1",
  }),
});

const SOURCE_POOLS = Object.freeze({
  ["0xBE512f5881b85c48D9C17BC5bb2bE047d156D696".toLowerCase()]: Object.freeze({
    address: "0xBE512f5881b85c48D9C17BC5bb2bE047d156D696", dex: "Nest", style: "algebra-integral",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
    expectedPoolCodeHash: "0xf55a9860480770663f6939d73ed0fbcfd1feb8281faaf2f52586f842b936eeea",
    sourcePluginAddress: "0xEf1C22bB217A55Fd56661e1418BaC95A0DC3f3C7",
  }),
  ["0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6".toLowerCase()]: Object.freeze({
    address: "0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6", dex: "Nest", style: "algebra-integral",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0xfD739d4e423301CE9385c1fb8850539D657C296D",
    expectedPoolCodeHash: "0x5bc08d768b4a0e176f3510a8fa32ec5f71952bf96a9fae853bf3d072dcb243bf",
    sourcePluginAddress: "0x0a4Ca3Ab5BadD0c708058f0928088e7c627d9Ee7",
  }),
  ["0xCd238eAfAdB112515910f8D09D94A90AC8C180Fe".toLowerCase()]: Object.freeze({
    address: "0xCd238eAfAdB112515910f8D09D94A90AC8C180Fe", dex: "Nest", style: "algebra-integral",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463",
    expectedPoolCodeHash: "0xef1f8404c9ea429441c22931de214acf0aee85344ba20d5edb782eb6842d82c3",
    sourcePluginAddress: "0x9fb8DBc1F913dEe0d1aAd7d67EA015daD9E7818D",
  }),
  ["0x613bC619741354a6171692B04228C9640373e54b".toLowerCase()]: Object.freeze({
    address: "0x613bC619741354a6171692B04228C9640373e54b", dex: "Nest", style: "algebra-integral",
    token0Address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", token1Address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb",
    expectedPoolCodeHash: "0x006af796e950fd026b2ed3fe01efc498f46ee105aa593d811488b88a5251af5d",
    sourcePluginAddress: "0x3706Ebb8b5E201b7df05028a610b6e19ee3e8d93",
  }),
  ["0x535F30F50eBDa33575242C38B976E681D13db6Fa".toLowerCase()]: Object.freeze({
    address: "0x535F30F50eBDa33575242C38B976E681D13db6Fa", dex: "Nest", style: "algebra-integral",
    token0Address: "0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035", token1Address: "0x5555555555555555555555555555555555555555",
    expectedPoolCodeHash: "0x3c1f7bbb8cb4a27aed338d03640f64f58cbe9895669ce468f2a4a2bc6b5b0eaa",
    sourcePluginAddress: "0x6cCC2Cc09C9b5c2c8098E34903cF96f99664b0f3",
  }),
  ["0x728C8E4E89472B96Bd2B830438E0CB458F141db9".toLowerCase()]: Object.freeze({
    address: "0x728C8E4E89472B96Bd2B830438E0CB458F141db9", dex: "Nest", style: "algebra-integral",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0x94e8396e0869c9F2200760aF0621aFd240E1CF38",
    expectedPoolCodeHash: "0xad2e2815d34df8a577f57fbc9da5f13f8c1f0f1eb3dca0b4c518c602bc30e5d1",
    sourcePluginAddress: "0x842EA199BCd3b6351b0c567ECAe2787d69A6B163",
  }),
  ["0xdb544D63D32D9f3E52FF3A8BfE2A374DF0463F8D".toLowerCase()]: Object.freeze({
    address: "0xdb544D63D32D9f3E52FF3A8BfE2A374DF0463F8D", dex: "Nest", style: "algebra-integral",
    token0Address: "0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035", token1Address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
    expectedPoolCodeHash: "0x28e86b491affe42ae047859fe890d715d7ffa41fccabaffd9dd8b126b348fba4",
    sourcePluginAddress: "0x6f7b09d6d86b736d339e871e79173c3cb30f3411",
  }),
  ["0x20e6E73C91a29d21BdE672562a4B16649D66623E".toLowerCase()]: Object.freeze({
    address: "0x20e6E73C91a29d21BdE672562a4B16649D66623E", dex: "Nest", style: "algebra-integral",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb",
    expectedPoolCodeHash: "0xc5c5eaa616dfa1bb54d5c122fe7eacabfbac20ee2ba9b2059c50f08e277eb592",
    sourcePluginAddress: "0xA200002f3a77e204ab74B1415F4631b3B3503F07",
  }),
  ["0x56aBfaf40F5B7464e9cC8cFF1af13863D6914508".toLowerCase()]: Object.freeze({
    address: "0x56aBfaf40F5B7464e9cC8cFF1af13863D6914508", dex: "HyperSwap", style: "uniswap-v3",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb",
    expectedPoolCodeHash: "0xfcac612b96130de7b538776f3f435dc831e9e2c9287387edb92e46e3d0e9b9b5",
  }),
  ["0x55443b2A8Ee28dc35172d9e7D8982b4282415356".toLowerCase()]: Object.freeze({
    address: "0x55443b2A8Ee28dc35172d9e7D8982b4282415356", dex: "HyperSwap", style: "uniswap-v3",
    token0Address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", token1Address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb",
    expectedPoolCodeHash: "0x56ff8e713af0e61b94e40c189015ad0481f3ae4c9ca202a94952d3ccff9b8d94",
  }),
  ["0xC8e5EE73b80bb3f6c9b5348771De8217aBD412E7".toLowerCase()]: Object.freeze({
    address: "0xC8e5EE73b80bb3f6c9b5348771De8217aBD412E7", dex: "Nest", style: "algebra-integral",
    token0Address: "0x000000000000780555bD0BCA3791f89f9542c2d6", token1Address: "0x5555555555555555555555555555555555555555",
    expectedPoolCodeHash: "0x42eccf339d9aeae10af002adf4a45cee661a4de6a0e1860e744c409c8bc54b4e",
    sourcePluginAddress: "0x743Cf25Aa0F45003E93b1175B02681Ba5404aAca",
  }),
  ["0x5Cbe810071DE393de35e574Fb2830E16dA794bab".toLowerCase()]: Object.freeze({
    address: "0x5Cbe810071DE393de35e574Fb2830E16dA794bab", dex: "HyperSwap", style: "uniswap-v3",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0xfD739d4e423301CE9385c1fb8850539D657C296D",
    expectedPoolCodeHash: "0x62e3360981932b940eb3b0433c5a64548db7ebfe2368ea526aaf3ee85c1b7b71",
  }),
  ["0x7Db294F26c753ce4FA54A1577aeF7f837ea91fDC".toLowerCase()]: Object.freeze({
    address: "0x7Db294F26c753ce4FA54A1577aeF7f837ea91fDC", dex: "HyperSwap", style: "uniswap-v3",
    token0Address: "0x5555555555555555555555555555555555555555", token1Address: "0x5748ae796AE46A4F1348a1693de4b50560485562",
    expectedPoolCodeHash: "0x948019247597bfa7e06072b34911bd91b051d64da349a535ec3213a111b6ab04",
  }),
});

const EXIT_POOLS = Object.freeze({
  "prjx-usdc-whype-500p-259285": Object.freeze({
    id: "prjx-usdc-whype-500p-259285", model: "concentrated-liquidity", protocol: "prjx-v3",
    poolAddress: "0x6c9A33E3b592C0d65B3Ba59355d5Be0d38259285", expectedPoolCodeHash: "0xc176d1e7522e245b61f0eb2b654aedc7ad26a6451cc30d93c20fdea027daedd5",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.USDC,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "prjx-khype-whype-100p-facb91": Object.freeze({
    id: "prjx-khype-whype-100p-facb91", model: "concentrated-liquidity", protocol: "prjx-v3",
    poolAddress: "0xbe352daF66af94ccF2012a154a67DAEF95FAcB91", expectedPoolCodeHash: "0x3b57efedea3433df6c6c4e6909b47dc646f4c8d6f8d821bb3c24238b83e0ccd3",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.KHYPE,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "prjx-ubtc-whype-3000p-b92525": Object.freeze({
    id: "prjx-ubtc-whype-3000p-b92525", model: "concentrated-liquidity", protocol: "prjx-v3",
    poolAddress: "0x0D6ECB912b6ee160e95Bc198b618Acc1bCb92525", expectedPoolCodeHash: "0x929e745a564c893a47e0368c69badaf64d1dfe49fea88f49ec938d62f4b4c554",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.UBTC,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "ramses-usdt0-usdc-23p-04e63e": Object.freeze({
    id: "ramses-usdt0-usdc-23p-04e63e", model: "concentrated-liquidity", protocol: "ramses-v3",
    poolAddress: "0x46abBdfC675ffa9dDf032c64FEE363745204E63e", expectedPoolCodeHash: "0xecd76981ac5743f8f174f21aecc91454bcd8acece7f8b5f3c4fe62ba7320b455",
    token0: HYPEREVM_TOKENS.USDC, token1: HYPEREVM_TOKENS.USDT0,
    feeMode: "dynamic", wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "nest-nest-whype-20000p-005538": Object.freeze({
    id: "nest-nest-whype-20000p-005538", model: "volatile-constant-product", protocol: "nest-v2",
    poolAddress: "0x9AA281B23341cE69d4b1500367a43CFc42005538", expectedPoolCodeHash: "0x17c1660615f1076935cb6874da7913e15d9c1063e98531f94850287635fc8d53",
    token0: HYPEREVM_TOKENS.NEST, token1: HYPEREVM_TOKENS.WHYPE,
    poolStyle: "solidly", expectedStable: false, feeMode: "fixed", fixedFeePips: 20000,
  }),
  "kittenswap-wsthype-whype-100p-e9bbe8": Object.freeze({
    id: "kittenswap-wsthype-whype-100p-e9bbe8", model: "solidly-stable", protocol: "kittenswap-v2",
    poolAddress: "0x7F5D1F93232702a951759a47A27dE08D35e9bbe8", expectedPoolCodeHash: "0xc19ba04d3d1fffd77ee03ff763be40615d3ff3dff6b3e09ca3e185b60f7554f0",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.WSTHYPE,
    poolStyle: "solidly", expectedStable: true, feeMode: "fixed", fixedFeePips: 100,
  }),
  "nest-nest-whype-20000p-3db6fa": Object.freeze({
    id: "nest-nest-whype-20000p-3db6fa", model: "concentrated-liquidity", protocol: "algebra-integral",
    poolAddress: "0x535F30F50eBDa33575242C38B976E681D13db6Fa", expectedPoolCodeHash: "0x3c1f7bbb8cb4a27aed338d03640f64f58cbe9895669ce468f2a4a2bc6b5b0eaa",
    token0: HYPEREVM_TOKENS.NEST, token1: HYPEREVM_TOKENS.WHYPE,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "prjx-usdt0-whype-500p-bfb57d": Object.freeze({
    id: "prjx-usdt0-whype-500p-bfb57d", model: "concentrated-liquidity", protocol: "prjx-v3",
    poolAddress: "0xBd19E19E4b70eB7F248695a42208bc1EdBBFb57D", expectedPoolCodeHash: "0x523f5cd69fb4221721f71df7f53fd1a76268936c081b4b4db90d8e769d1275a3",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.USDT0,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "prjx-kntq-whype-10000p-fc12c5": Object.freeze({
    id: "prjx-kntq-whype-10000p-fc12c5", model: "concentrated-liquidity", protocol: "prjx-v3",
    poolAddress: "0xD19A88824A363E9291a6D0fC3baafA93aafC12c5", expectedPoolCodeHash: "0x6d2f324ab92b00cd83994f66f33c8fb165ec94392a85ecd362a5f1f62506a6e9",
    token0: HYPEREVM_TOKENS.KNTQ, token1: HYPEREVM_TOKENS.WHYPE,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "nest-khype-whype-100p-f3a8d6": Object.freeze({
    id: "nest-khype-whype-100p-f3a8d6", model: "concentrated-liquidity", protocol: "algebra-integral",
    poolAddress: "0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6", expectedPoolCodeHash: "0x5bc08d768b4a0e176f3510a8fa32ec5f71952bf96a9fae853bf3d072dcb243bf",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.KHYPE,
    wordRadius: 2, boundToLoadedLiquidity: true,
  }),
  "unknown-lhype-whype-200p-7b67bf": Object.freeze({
    id: "unknown-lhype-whype-200p-7b67bf", model: "solidly-stable", protocol: "unknown-v2",
    poolAddress: "0x3C1F6D843aF17d0d87c6924b633cB500047B67bF", expectedPoolCodeHash: "0x73fd193f27c994857759655bc2c5e8a3035b291135885a7ec94e0088b01bda63",
    token0: HYPEREVM_TOKENS.WHYPE, token1: HYPEREVM_TOKENS.LHYPE,
    poolStyle: "solidly", expectedStable: true, feeMode: "fixed", fixedFeePips: 200,
  }),
});

function unitsForUsdCents(cents, token) {
  const priceE8 = REVIEW_PRICE_E8[token.address.toLowerCase()];
  const numerator = BigInt(cents) * 1_000_000n * 10n ** BigInt(token.decimals);
  return (numerator + priceE8 - 1n) / priceE8;
}

function sourceSpec(row) {
  const source = SOURCE_POOLS[row.sourcePoolAddress.toLowerCase()];
  if (!source) throw new Error(`unknown HyperEVM source ${row.sourcePoolAddress}`);
  const common = { vaultAddress: row.vaultAddress, sourcePoolAddress: source.address, expectedSourcePoolCodeHash: source.expectedPoolCodeHash, token0Address: source.token0Address, token1Address: source.token1Address, expectedToken0Decimals: TOKENS_BY_ADDRESS[source.token0Address.toLowerCase()].decimals, expectedToken1Decimals: TOKENS_BY_ADDRESS[source.token1Address.toLowerCase()].decimals, expectedDepositTokenIndex: row.depositTokenIndex, expectedTwapPeriod: 1_200, expectedAuxTwapPeriod: 60 };
  if (source.style === "uniswap-v3") return Object.freeze({ ...common, sourceModel: Object.freeze({ type: "standard-v3", poolStyle: "uniswap-v3", expectedPoolCodeHash: source.expectedPoolCodeHash }), feeAccrualModel: Object.freeze({ type: "standard-v3-address", poolStyle: "uniswap-v3", vaultFactoryAddress: row.factoryAddress }) });
  return Object.freeze({ ...common, sourcePluginAddress: source.sourcePluginAddress, ...PLUGIN_IDENTITIES[source.sourcePluginAddress.toLowerCase()], feeAccrualModel: Object.freeze({ type: "algebra-integral-address", vaultFactoryAddress: row.factoryAddress }) });
}

function freezeMarket(row) {
  const depositToken = TOKENS_BY_ADDRESS[row.depositTokenAddress.toLowerCase()];
  const maximumByTvl = unitsForUsdCents(Math.ceil(row.structuralTvlUsd * 1_000), depositToken);
  const maximumDeposit = [maximumByTvl, row.depositMax, row.morphoCapacity].reduce((minimum, value) => value < minimum ? value : minimum);
  const poolIds = row.exitPoolAddresses.map((address) => row.exitPoolIds[address.toLowerCase()]);
  const usesRamsesStableExit = poolIds.includes(
    "ramses-usdt0-usdc-23p-04e63e",
  );
  const gasPoolId =
    depositToken.address.toLowerCase() === HYPEREVM_TOKENS.USDC.address.toLowerCase()
      ? "prjx-usdc-whype-500p-259285"
      : "prjx-usdt0-whype-500p-bfb57d";
  const usesReviewedGasRoute =
    usesRamsesStableExit || poolIds.includes(gasPoolId);
  const marketPoolIds = usesRamsesStableExit
    ? [...poolIds, gasPoolId]
    : poolIds;
  return Object.freeze({
    id: row.id,
    name: row.name,
    chainId: HYPEREVM_CHAIN_ID,
    providerEnvironment: PROVIDER_ENVIRONMENT,
    reviewStatus: "descriptor-reviewed",
    structuralTvlUsd: row.structuralTvlUsd,
    sourceFeePercent: row.sourceFeePercent,
    vaultSpec: sourceSpec(row),
    exitPools: Object.freeze(marketPoolIds.map((id) => EXIT_POOLS[id])),
    routes: Object.freeze([
      Object.freeze({
        id: poolIds.join("+"),
        poolIds: Object.freeze(poolIds),
        tokenPath: Object.freeze(row.tokenPath),
      }),
    ]),
    ...(usesReviewedGasRoute
      ? {
          gasPriceRoute: Object.freeze({
            id: `gas-${gasPoolId}`,
            poolIds: Object.freeze([gasPoolId]),
            tokenPath: Object.freeze([
              HYPEREVM_TOKENS.WHYPE.address,
              depositToken.address,
            ]),
          }),
        }
      : {}),
    funding: MORPHO_FUNDING,
    sizing: Object.freeze({
      minimumDeposit: unitsForUsdCents(100, depositToken),
      maximumDeposit,
      depositResolution: unitsForUsdCents(1, depositToken),
    }),
  });
}

const EXIT_POOL_IDS = Object.freeze({
  ["0x6c9A33E3b592C0d65B3Ba59355d5Be0d38259285".toLowerCase()]: "prjx-usdc-whype-500p-259285",
  ["0xbe352daF66af94ccF2012a154a67DAEF95FAcB91".toLowerCase()]: "prjx-khype-whype-100p-facb91",
  ["0x0D6ECB912b6ee160e95Bc198b618Acc1bCb92525".toLowerCase()]: "prjx-ubtc-whype-3000p-b92525",
  ["0x46abBdfC675ffa9dDf032c64FEE363745204E63e".toLowerCase()]: "ramses-usdt0-usdc-23p-04e63e",
  ["0x9AA281B23341cE69d4b1500367a43CFc42005538".toLowerCase()]: "nest-nest-whype-20000p-005538",
  ["0x7F5D1F93232702a951759a47A27dE08D35e9bbe8".toLowerCase()]: "kittenswap-wsthype-whype-100p-e9bbe8",
  ["0x535F30F50eBDa33575242C38B976E681D13db6Fa".toLowerCase()]: "nest-nest-whype-20000p-3db6fa",
  ["0xBd19E19E4b70eB7F248695a42208bc1EdBBFb57D".toLowerCase()]: "prjx-usdt0-whype-500p-bfb57d",
  ["0xD19A88824A363E9291a6D0fC3baafA93aafC12c5".toLowerCase()]: "prjx-kntq-whype-10000p-fc12c5",
  ["0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6".toLowerCase()]: "nest-khype-whype-100p-f3a8d6",
  ["0x3C1F6D843aF17d0d87c6924b633cB500047B67bF".toLowerCase()]: "unknown-lhype-whype-200p-7b67bf",
});

const MARKET_ROWS = Object.freeze([
  Object.freeze({
    id: "hyperevm-usdc-whype-nest-a81d0a", name: "HyperEVM USDC/WHYPE Nest ICHI atomic review",
    structuralTvlUsd: 848284.9505306, sourceFeePercent: "0.1148",
    vaultAddress: "0xb792f94ed56ed0ba163e5ba139e2bd0029a81d0a", sourcePoolAddress: "0xbe512f5881b85c48d9c17bc5bb2be047d156d696", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xb88339cb7199b77e23db6e890353e22632ba630f", depositTokenIndex: 1, depositMax: 10000000000000n, morphoCapacity: 8845386759731n,
    exitPoolAddresses: Object.freeze(["0x6c9a33e3b592c0d65b3ba59355d5be0d38259285"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0xb88339cb7199b77e23db6e890353e22632ba630f"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-usdc-nest-37e02f", name: "HyperEVM WHYPE/USDC Nest ICHI atomic review",
    structuralTvlUsd: 662235.87403161, sourceFeePercent: "0.1148",
    vaultAddress: "0x71b7da3a4f9a5964f34d997faa72eb7ac037e02f", sourcePoolAddress: "0xbe512f5881b85c48d9c17bc5bb2be047d156d696", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 200000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0x6c9a33e3b592c0d65b3ba59355d5be0d38259285"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb88339cb7199b77e23db6e890353e22632ba630f", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-khype-whype-nest-16744d", name: "HyperEVM kHYPE/WHYPE Nest ICHI atomic review",
    structuralTvlUsd: 443501.31779133, sourceFeePercent: "0.01",
    vaultAddress: "0x211cbfbd817c6dc0e7c03429ebb8d8783f16744d", sourcePoolAddress: "0xa83d60b1a9ca6dd1d0d2d9275c700114f2f3a8d6", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xfd739d4e423301ce9385c1fb8850539d657c296d", depositTokenIndex: 1, depositMax: 3000000000000000000000000n, morphoCapacity: 1437140530081339549239596n,
    exitPoolAddresses: Object.freeze(["0xbe352daf66af94ccf2012a154a67daef95facb91"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0xfd739d4e423301ce9385c1fb8850539d657c296d"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-ubtc-nest-04abb4", name: "HyperEVM WHYPE/UBTC Nest ICHI atomic review",
    structuralTvlUsd: 389782.97976243, sourceFeePercent: "0.2168",
    vaultAddress: "0xcde75a121bb461e89eddd05958fc2cd33504abb4", sourcePoolAddress: "0xcd238eafadb112515910f8d09d94a90ac8c180fe", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 3000000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0x0d6ecb912b6ee160e95bc198b618acc1bcb92525"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x9fdbda0a5e284c32744d2f17ee5c74b284993463", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-ubtc-whype-nest-c45824", name: "HyperEVM UBTC/WHYPE Nest ICHI atomic review",
    structuralTvlUsd: 235584.99154315, sourceFeePercent: "0.2168",
    vaultAddress: "0x2153c7eb4717bd2f3a6223c69c7a60cf21c45824", sourcePoolAddress: "0xcd238eafadb112515910f8d09d94a90ac8c180fe", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x9fdbda0a5e284c32744d2f17ee5c74b284993463", depositTokenIndex: 1, depositMax: 12000000000n, morphoCapacity: 5872391733n,
    exitPoolAddresses: Object.freeze(["0x0d6ecb912b6ee160e95bc198b618acc1bcb92525"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0x9fdbda0a5e284c32744d2f17ee5c74b284993463"]),
  }),
  Object.freeze({
    id: "hyperevm-usdc-usdt0-nest-abb150", name: "HyperEVM USDC/USD₮0 Nest ICHI atomic review",
    structuralTvlUsd: 142046.697805, sourceFeePercent: "0.002",
    vaultAddress: "0x211506d0292d9a82123dd012723ac02599abb150", sourcePoolAddress: "0x613bc619741354a6171692b04228c9640373e54b", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xb88339cb7199b77e23db6e890353e22632ba630f", depositTokenIndex: 0, depositMax: 10000000000000n, morphoCapacity: 8845386759731n,
    exitPoolAddresses: Object.freeze(["0x46abbdfc675ffa9ddf032c64fee363745204e63e"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", "0xb88339cb7199b77e23db6e890353e22632ba630f"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-nest-nest-f5b104", name: "HyperEVM WHYPE/NEST Nest ICHI atomic review",
    structuralTvlUsd: 114062.10199868, sourceFeePercent: "2",
    vaultAddress: "0x6bd209f208d58f1db5497ec49d14bf9945f5b104", sourcePoolAddress: "0x535f30f50ebda33575242c38b976e681d13db6fa", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 1, depositMax: 121521448535666535841716n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0x9aa281b23341ce69d4b1500367a43cfc42005538"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x07c57e32a3c29d5659bda1d3efc2e7bf004e3035", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-khype-nest-ee2519", name: "HyperEVM WHYPE/kHYPE Nest ICHI atomic review",
    structuralTvlUsd: 71103.95355513, sourceFeePercent: "0.01",
    vaultAddress: "0x66132f1ca4f4c32d81ff8e9f20fae2d8d2ee2519", sourcePoolAddress: "0xa83d60b1a9ca6dd1d0d2d9275c700114f2f3a8d6", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 3000000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0xbe352daf66af94ccf2012a154a67daef95facb91"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xfd739d4e423301ce9385c1fb8850539d657c296d", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-wsthype-whype-nest-2748c9", name: "HyperEVM wstHYPE/WHYPE Nest ICHI atomic review",
    structuralTvlUsd: 57484.08629452, sourceFeePercent: "0.005",
    vaultAddress: "0xddff622393134b17c3e51c97bfc211e04b2748c9", sourcePoolAddress: "0x728c8e4e89472b96bd2b830438e0cb458f141db9", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x94e8396e0869c9f2200760af0621afd240e1cf38", depositTokenIndex: 1, depositMax: 200000000000000000000000n, morphoCapacity: 21677736353803657769212n,
    exitPoolAddresses: Object.freeze(["0x7f5d1f93232702a951759a47a27de08d35e9bbe8"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0x94e8396e0869c9f2200760af0621afd240e1cf38"]),
  }),
  Object.freeze({
    id: "hyperevm-usdc-nest-nest-c987d1", name: "HyperEVM USDC/NEST Nest ICHI atomic review",
    structuralTvlUsd: 52488.92667543, sourceFeePercent: "2",
    vaultAddress: "0xd7a533a6f10e09548132316de3735b9957c987d1", sourcePoolAddress: "0xdb544d63d32d9f3e52ff3a8bfe2a374df0463f8d", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xb88339cb7199b77e23db6e890353e22632ba630f", depositTokenIndex: 1, depositMax: 10000680046243n, morphoCapacity: 8845386759731n,
    exitPoolAddresses: Object.freeze(["0x535f30f50ebda33575242c38b976e681d13db6fa", "0x6c9a33e3b592c0d65b3ba59355d5be0d38259285"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x07c57e32a3c29d5659bda1d3efc2e7bf004e3035", "0x5555555555555555555555555555555555555555", "0xb88339cb7199b77e23db6e890353e22632ba630f"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-usdt0-nest-3ab52d", name: "HyperEVM WHYPE/USD₮0 Nest ICHI atomic review",
    structuralTvlUsd: 39182.00830381, sourceFeePercent: "0.03",
    vaultAddress: "0xea2287ae6eba2a02230e3c6599c29f06243ab52d", sourcePoolAddress: "0x20e6e73c91a29d21bde672562a4b16649d66623e", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 200000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0xbd19e19e4b70eb7f248695a42208bc1edbbfb57d"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-usdt0-hyperswap-e7165d", name: "HyperEVM WHYPE/USD₮0 HyperSwap ICHI atomic review",
    structuralTvlUsd: 28330.54728197, sourceFeePercent: "0.3",
    vaultAddress: "0xff61bf09b49554b22b254e2105a7b56ff3e7165d", sourcePoolAddress: "0x56abfaf40f5b7464e9cc8cff1af13863d6914508", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 225886000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0xbd19e19e4b70eb7f248695a42208bc1edbbfb57d"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-usdt0-usdc-nest-80cce9", name: "HyperEVM USD₮0/USDC Nest ICHI atomic review",
    structuralTvlUsd: 25312.071454, sourceFeePercent: "0.002",
    vaultAddress: "0x484ca9ea7302e2dd8cf27902d12349575480cce9", sourcePoolAddress: "0x613bc619741354a6171692b04228c9640373e54b", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", depositTokenIndex: 1, depositMax: 10000000000000n, morphoCapacity: 2087803222896n,
    exitPoolAddresses: Object.freeze(["0x46abbdfc675ffa9ddf032c64fee363745204e63e"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb88339cb7199b77e23db6e890353e22632ba630f", "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"]),
  }),
  Object.freeze({
    id: "hyperevm-usdt0-whype-nest-6caf3f", name: "HyperEVM USD₮0/WHYPE Nest ICHI atomic review",
    structuralTvlUsd: 22970.91362925, sourceFeePercent: "0.03",
    vaultAddress: "0x37609fc6580396c4c7d2ff1c5cec8732d56caf3f", sourcePoolAddress: "0x20e6e73c91a29d21bde672562a4b16649d66623e", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", depositTokenIndex: 1, depositMax: 10000000000000n, morphoCapacity: 2087803222896n,
    exitPoolAddresses: Object.freeze(["0xbd19e19e4b70eb7f248695a42208bc1edbbfb57d"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-wsthype-nest-2271c4", name: "HyperEVM WHYPE/wstHYPE Nest ICHI atomic review",
    structuralTvlUsd: 19660.38246956, sourceFeePercent: "0.005",
    vaultAddress: "0x9f45906d230f423d7aa41aab6d80bce06a2271c4", sourcePoolAddress: "0x728c8e4e89472b96bd2b830438e0cb458f141db9", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 200000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0x7f5d1f93232702a951759a47a27de08d35e9bbe8"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x94e8396e0869c9f2200760af0621afd240e1cf38", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-usdc-usdt0-hyperswap-75ab2d", name: "HyperEVM USDC/USD₮0 HyperSwap ICHI atomic review",
    structuralTvlUsd: 17077.928029, sourceFeePercent: "0.01",
    vaultAddress: "0x2b692671db43e7d6d4aa2b520018f5401175ab2d", sourcePoolAddress: "0x55443b2a8ee28dc35172d9e7d8982b4282415356", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0xb88339cb7199b77e23db6e890353e22632ba630f", depositTokenIndex: 0, depositMax: 10000000000000n, morphoCapacity: 8845386759731n,
    exitPoolAddresses: Object.freeze(["0x46abbdfc675ffa9ddf032c64fee363745204e63e"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", "0xb88339cb7199b77e23db6e890353e22632ba630f"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-kntq-nest-0e6058", name: "HyperEVM WHYPE/KNTQ Nest ICHI atomic review",
    structuralTvlUsd: 15798.04265985, sourceFeePercent: "0.25",
    vaultAddress: "0x689efae47b0d7e82b349017ac490a1cbaf0e6058", sourcePoolAddress: "0xc8e5ee73b80bb3f6c9b5348771de8217abd412e7", factoryAddress: "0x2A3EB890dC0902c7Ca6CC71a1E9670463b32a3f0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 1, depositMax: 3000000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0xd19a88824a363e9291a6d0fc3baafa93aafc12c5"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x000000000000780555bd0bca3791f89f9542c2d6", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-usdt0-whype-hyperswap-c7abe9", name: "HyperEVM USD₮0/WHYPE HyperSwap ICHI atomic review",
    structuralTvlUsd: 10562.64072258, sourceFeePercent: "0.3",
    vaultAddress: "0x7bb122c652ff7b9c7c88e447cee91cb4ecc7abe9", sourcePoolAddress: "0x56abfaf40f5b7464e9cc8cff1af13863d6914508", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb", depositTokenIndex: 1, depositMax: 9990009000000n, morphoCapacity: 2087803222896n,
    exitPoolAddresses: Object.freeze(["0xbd19e19e4b70eb7f248695a42208bc1edbbfb57d"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"]),
  }),
  Object.freeze({
    id: "hyperevm-khype-whype-hyperswap-ca90dc", name: "HyperEVM kHYPE/WHYPE HyperSwap ICHI atomic review",
    structuralTvlUsd: 4698.4416784, sourceFeePercent: "0.01",
    vaultAddress: "0x9513659732ee6aa78dfa2e285a3f3c407cca90dc", sourcePoolAddress: "0x5cbe810071de393de35e574fb2830e16da794bab", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0xfd739d4e423301ce9385c1fb8850539d657c296d", depositTokenIndex: 1, depositMax: 225937000000000000000000n, morphoCapacity: 1437140530081339549239596n,
    exitPoolAddresses: Object.freeze(["0xa83d60b1a9ca6dd1d0d2d9275c700114f2f3a8d6"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5555555555555555555555555555555555555555", "0xfd739d4e423301ce9385c1fb8850539d657c296d"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-khype-hyperswap-4a885d", name: "HyperEVM WHYPE/kHYPE HyperSwap ICHI atomic review",
    structuralTvlUsd: 2519.5807969, sourceFeePercent: "0.01",
    vaultAddress: "0x6611f7b027a9855ad7ca7dfad091ea7e684a885d", sourcePoolAddress: "0x5cbe810071de393de35e574fb2830e16da794bab", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 225886000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0xa83d60b1a9ca6dd1d0d2d9275c700114f2f3a8d6"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0xfd739d4e423301ce9385c1fb8850539d657c296d", "0x5555555555555555555555555555555555555555"]),
  }),
  Object.freeze({
    id: "hyperevm-whype-lhype-hyperswap-772c8f", name: "HyperEVM WHYPE/LHYPE HyperSwap ICHI atomic review",
    structuralTvlUsd: 1054.28787145, sourceFeePercent: "0.01",
    vaultAddress: "0x6365b1d514342015ce623e488bf74af4a8772c8f", sourcePoolAddress: "0x7db294f26c753ce4fa54a1577aef7f837ea91fdc", factoryAddress: "0xCd952718e6Ef25ac7DBDDd55E501AAA0177dbfA0",
    depositTokenAddress: "0x5555555555555555555555555555555555555555", depositTokenIndex: 0, depositMax: 1000000000000000000000000000n, morphoCapacity: 1362099661077122275350422n,
    exitPoolAddresses: Object.freeze(["0x3c1f6d843af17d0d87c6924b633cb500047b67bf"]), exitPoolIds: EXIT_POOL_IDS, tokenPath: Object.freeze(["0x5748ae796ae46a4f1348a1693de4b50560485562", "0x5555555555555555555555555555555555555555"]),
  }),
]);

export const HYPEREVM_REVIEW_MARKETS = Object.freeze(MARKET_ROWS.map(freezeMarket));
export const HYPEREVM_REVIEW_MARKETS_BY_ID = Object.freeze(Object.fromEntries(HYPEREVM_REVIEW_MARKETS.map((market) => [market.id, market])));
