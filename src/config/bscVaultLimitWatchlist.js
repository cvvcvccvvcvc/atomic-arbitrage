import { vaultLimitWatchCandidate } from "./vaultLimitWatchCandidate.js";

const CLOSED_ROWS = Object.freeze([
  ["bsc-bdca-usdt-e01f1f", "BDCA→USDT", "0xe01f1fF24e99e5Cb7a0d4455364905dE7d9Ca96b", 0, 23_630, 5],
  ["bsc-btcb-cake-4005a8", "BTCB→Cake", "0x4005A85F68f307cD97e23F7710162E1eBE6139Ac", 1, 4_420, 25],
  ["bsc-btcb-usdt-585374", "BTCB→USDT", "0x585374f0502B8E2814e5A3eB16B06DB964610b77", 1, 28_510, 5],
  ["bsc-cake-mcake-efbdf3", "Cake→mCake", "0xefbdF36DCB0362038B4838B54E52769278A65CC5", 0, 11_230, 25],
  ["bsc-eth-cake-17a394", "ETH→Cake", "0x17A39482e7f42ebB0f65d2978dcB1423E399D07a", 1, 2_000, 25],
  ["bsc-eth-wsteth-04de95", "ETH→wstETH", "0x04dE953421b8c6B627D8787dDEeE433DE3411b71", 0, 3_570, 1],
  ["bsc-usdt-bdca-4c853c", "USDT→BDCA", "0x4c853C7b6a9044bf8AcC039037a033F3b44905d8", 1, 41_920, 5],
  ["bsc-usdt-cake-0def61", "USDT→Cake", "0x0Def612e7a7b51ca7Ee38f7905dA809BD3491268", 1, 10_420, 25],
  ["bsc-usdt-msvp-ab4e3b", "USDT→MSVP", "0xab4e3B7cAC673d42eD235d577fe3f12e7375f389", 0, 1_720, 100],
  ["bsc-usdt-sdm-6a8d03", "USDT→SDM", "0x6a8D03773779cD3eD6fEeC4f0059a76932909Baf", 1, 8_460, 25],
  ["bsc-usdt-wbnb-553a31", "USDT→WBNB", "0x553A31Bb23218a10FF1fFE6492f0D3C71fb88D24", 0, 6_040, 5],
  ["bsc-wbnb-ckp-eb184f", "WBNB→CKP", "0xeB184FD678854dE991FFF9a715A42eB933b9170E", 1, 5_980, 25],
  ["bsc-wbnb-cake-8f22d7", "WBNB→Cake", "0x8f22d7B80446F1dc4C5eb47F2038e17CA0306e0D", 1, 23_220, 25],
  ["bsc-wbnb-mgp-660ee2", "WBNB→MGP", "0x660Ee2c04De3e3B74E7C5a9463fFbDE94b909eAe", 0, 10_140, 25],
  ["bsc-btcb-the-953d0f", "BTCB→THE", "0x953D0f8Cf816368dee0aF1237C90716420c681C7", 0, 54_630, 100],
  ["bsc-eth-the-4fff56", "ETH→THE", "0x4fFF5696F74c85fd617385842C58d3FB4B29654d", 0, 59_740, 100],
  ["bsc-gld-wbnb-9ab842", "GLD→WBNB", "0x9aB8427bA229EcC4C4D945ebe6c51975aFFBE62E", 0, 3_930, 100],
  ["bsc-usdc-the-a84bd0", "USDC→THE", "0xA84Bd0fB53790CbC9Db2C7e44933eD9CeA8836ae", 0, 16_800, 100],
  ["bsc-usdt-the-7fa4ee", "USDT→THE", "0x7FA4ee13f7dCB6BB0DEEa72f24Bb5598AC3f30C5", 0, 39_220, 100],
  ["bsc-wbnb-abond-137df9", "WBNB→ABOND", "0x137Df93A0c22b863C1B335d1b8d389Ea3895BA13", 1, 6_680, 30.01],
  ["bsc-wbnb-gld-e4df44", "WBNB→GLD", "0xe4dF44742b834f738e0561D8BA6fF41aEa66EB04", 1, 10_950, 100],
  ["bsc-wbnb-ichi-92ce63", "WBNB→ICHI", "0x92CE6311d4Df089591A0b438265667c452D23fd0", 1, 2_490, 100.24],
  ["bsc-wbnb-the-cbfb2d", "WBNB→THE", "0xcBFB2D1487a8A69a8b0eE8e7Fb3ca5e0C338B508", 0, 80_470, 100],
  ["bsc-ichi-usdt-80117b", "ICHI→USDT", "0x80117b61d92197492E0D5EA5727E9Fca767333f9", 0, 6_480, 1],
  ["bsc-ichi-wbnb-6fd323", "ICHI→WBNB", "0x6fD323Bdf290Eba58EaaA8E02e70a2a6f1DE0CfC", 0, 6_310, 1],
]);

export const BSC_VAULT_LIMIT_WATCHLIST = Object.freeze(
  CLOSED_ROWS.map(
    ([id, direction, vaultAddress, depositTokenIndex, lastKnownTvlUsd, sourceFeeBps]) =>
      vaultLimitWatchCandidate({
        id,
        direction,
        vaultAddress,
        depositTokenIndex,
        lastKnownTvlUsd,
        sourceFeeBps,
        routeStatus: "route and funding review required after reopen",
      }),
  ),
);

