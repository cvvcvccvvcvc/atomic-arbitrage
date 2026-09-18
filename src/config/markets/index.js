import {
  BASE_CBBTC_WETH_MARKET,
  BASE_WETH_CBBTC_MARKET,
} from "./baseCbbtcWeth.js";
import { BSC_REVIEW_MARKETS } from "./bscReviewMarkets.js";
import {
  BASE_CBXRP_WETH_MARKET,
  BASE_WETH_CBXRP_MARKET,
} from "./baseWethCbxrp.js";
import {
  BASE_CBETH_WETH_MARKET,
  BASE_WETH_CBETH_MARKET,
} from "./baseWethCbeth.js";
import {
  BASE_CBBTC_USDC_MARKET,
  BASE_USDC_CBBTC_MARKET,
} from "./baseUsdcCbbtc.js";
import {
  BASE_USDC_WETH_MARKET,
  BASE_WETH_USDC_MARKET,
} from "./baseWethUsdc.js";
import { BASE_USDC_HYDX_MARKET } from "./baseUsdcHydx.js";
import { BASE_WETH_MCADE_MARKET } from "./baseWethMcade.js";
import { BASE_USDC_DAI_MARKET } from "./baseUsdcDai.js";
import {
  BASE_BNKR_WETH_MARKET,
  BASE_WETH_BNKR_MARKET,
} from "./baseWethBnkr.js";
import {
  BASE_FACY_WETH_MARKET,
  BASE_WETH_FACY_MARKET,
} from "./baseWethFacy.js";
import { BASE_WETH_WEETH_MARKET } from "./baseWethWeeth.js";
import { BASE_WETH_WOLF_MARKET } from "./baseWethWolf.js";
import { BASE_USDC_KIBBLE_MARKET } from "./baseUsdcKibble.js";
import { BASE_CBBTC_KIBBLE_MARKET } from "./baseCbbtcKibble.js";
import { BASE_USDC_WTCOIN_MARKET } from "./baseUsdcWtcoin.js";
import {
  BASE_CBLTC_WETH_MARKET,
  BASE_WETH_CBLTC_MARKET,
} from "./baseWethCbltc.js";
import { BASE_WETH_TIBBIR_MARKET } from "./baseWethTibbir.js";
import {
  BASE_VIRTUAL_WETH_MARKET,
  BASE_WETH_VIRTUAL_MARKET,
} from "./baseWethVirtual.js";
import { BASE_VIRTUAL_CEO_MARKET } from "./baseVirtualCeo.js";
import { BASE_USDC_MRDN_MARKET } from "./baseUsdcMrdn.js";
import { BASE_WETH_CBADA_MARKET } from "./baseWethCbada.js";
import { BASE_WETH_DEXTF_MARKET } from "./baseWethDextf.js";
import { BASE_VVV_USDC_MARKET } from "./baseUsdcVvv.js";
import { BASE_WMTX_WETH_MARKET } from "./baseWethWmtx.js";
import { BASE_EURC_WETH_MARKET } from "./baseWethEurc.js";
import { BASE_KTA_WETH_MARKET } from "./baseWethKta.js";
import { BASE_WSTETH_WETH_MARKET } from "./baseWethWsteth.js";
import { BASE_CBDOGE_WETH_MARKET } from "./baseWethCbdoge.js";
import {
  BASE_TREBLE_USDC_WETH_MARKET,
  BASE_TREBLE_WETH_USDC_MARKET,
} from "./baseTrebleWethUsdc.js";
import { BASE_WETH_AIXBT_MARKET } from "./baseWethAixbt.js";
import { BASE_WETH_USDC_QUICKSWAP_MARKET } from "./baseWethUsdcQuickswap.js";
import { BASE_WETH_DEGEN_MARKET } from "./baseWethDegen.js";
import { BASE_USDC_WTCOIN_AERODROME_V2_MARKET } from "./baseUsdcWtcoinAerodromeV2.js";
import { SONIC_REVIEW_MARKETS } from "./sonicReviewMarkets.js";
import { FLARE_REVIEW_MARKETS } from "./flareReviewMarkets.js";
import { HYPEREVM_REVIEW_MARKETS } from "./hyperevmReviewMarkets.js";
import { CITREA_REVIEW_MARKETS } from "./citreaReviewMarkets.js";
import {
  ETHEREUM_CHAIN_ID,
  ETHEREUM_REVIEW_MARKETS,
  ETHEREUM_REVIEW_MARKETS_BY_ID,
  ETHEREUM_TOKENS,
} from "./ethereumReviewMarkets.js";
import { INK_REVIEW_MARKETS } from "./inkReviewMarkets.js";
export {
  ETHEREUM_CHAIN_ID,
  ETHEREUM_REVIEW_MARKETS,
  ETHEREUM_REVIEW_MARKETS_BY_ID,
  ETHEREUM_TOKENS,
};
export {
  INK_CHAIN_ID,
  INK_REVIEW_MARKETS,
  INK_REVIEW_MARKETS_BY_ID,
  INK_TOKENS,
} from "./inkReviewMarkets.js";
import { BASE_ENTRY_SWAP_REVIEW_MARKETS } from "./baseEntrySwapReviewMarkets.js";
import { BASE_TAIL_REVIEW_MARKETS } from "./baseTailReviewMarkets.js";
export {
  FLARE_CHAIN_ID,
  FLARE_REVIEW_MARKETS,
  FLARE_REVIEW_MARKETS_BY_ID,
  FLARE_TOKENS,
  flareExecutorConfiguration,
} from "./flareReviewMarkets.js";
export {
  SONIC_CHAIN_ID,
  SONIC_REVIEW_MARKETS,
  SONIC_REVIEW_MARKETS_BY_ID,
  SONIC_TOKENS,
} from "./sonicReviewMarkets.js";
export {
  HYPEREVM_CHAIN_ID,
  HYPEREVM_REVIEW_MARKETS,
  HYPEREVM_REVIEW_MARKETS_BY_ID,
  HYPEREVM_TOKENS,
} from "./hyperevmReviewMarkets.js";
export {
  CITREA_CHAIN_ID,
  CITREA_REVIEW_MARKETS,
  CITREA_REVIEW_MARKETS_BY_ID,
  CITREA_TOKENS,
} from "./citreaReviewMarkets.js";

export const CANONICAL_SHADOW_MARKETS = Object.freeze(
  Object.fromEntries(
    [
      BASE_CBBTC_WETH_MARKET,
      BASE_WETH_CBBTC_MARKET,
      BASE_WETH_USDC_MARKET,
      BASE_USDC_WETH_MARKET,
      BASE_WETH_CBXRP_MARKET,
      BASE_CBXRP_WETH_MARKET,
      BASE_WETH_CBETH_MARKET,
      BASE_CBETH_WETH_MARKET,
      BASE_USDC_CBBTC_MARKET,
      BASE_CBBTC_USDC_MARKET,
      BASE_USDC_HYDX_MARKET,
      BASE_WETH_MCADE_MARKET,
      BASE_USDC_DAI_MARKET,
      BASE_WETH_BNKR_MARKET,
      BASE_BNKR_WETH_MARKET,
      BASE_WETH_FACY_MARKET,
      BASE_FACY_WETH_MARKET,
      BASE_WETH_WEETH_MARKET,
      BASE_WETH_WOLF_MARKET,
      BASE_USDC_KIBBLE_MARKET,
      BASE_CBBTC_KIBBLE_MARKET,
      BASE_USDC_WTCOIN_MARKET,
      BASE_WETH_VIRTUAL_MARKET,
      BASE_WETH_TIBBIR_MARKET,
      BASE_WETH_CBLTC_MARKET,
      BASE_WETH_DEXTF_MARKET,
      BASE_WETH_CBADA_MARKET,
      BASE_USDC_MRDN_MARKET,
      BASE_VVV_USDC_MARKET,
      BASE_VIRTUAL_WETH_MARKET,
      BASE_VIRTUAL_CEO_MARKET,
      BASE_WMTX_WETH_MARKET,
      BASE_EURC_WETH_MARKET,
      BASE_KTA_WETH_MARKET,
      BASE_WSTETH_WETH_MARKET,
      BASE_CBDOGE_WETH_MARKET,
      BASE_CBLTC_WETH_MARKET,
      BASE_TREBLE_USDC_WETH_MARKET,
      BASE_TREBLE_WETH_USDC_MARKET,
      BASE_WETH_AIXBT_MARKET,
      BASE_WETH_USDC_QUICKSWAP_MARKET,
      BASE_WETH_DEGEN_MARKET,
      BASE_USDC_WTCOIN_AERODROME_V2_MARKET,
      ...BASE_ENTRY_SWAP_REVIEW_MARKETS,
      ...BASE_TAIL_REVIEW_MARKETS,
      ...BSC_REVIEW_MARKETS,
      ...SONIC_REVIEW_MARKETS,
      ...FLARE_REVIEW_MARKETS,
      ...HYPEREVM_REVIEW_MARKETS,
      ...CITREA_REVIEW_MARKETS,
      ...ETHEREUM_REVIEW_MARKETS,
      ...INK_REVIEW_MARKETS,
    ].map((market) => [market.id, market]),
  ),
);

export function canonicalShadowMarket(marketId) {
  const market = CANONICAL_SHADOW_MARKETS[marketId];
  if (!market) {
    throw new Error(
      `unknown canonical shadow market ${marketId}; expected one of ${[
        ...Object.keys(CANONICAL_SHADOW_MARKETS),
      ].join(", ")}`,
    );
  }
  return market;
}
