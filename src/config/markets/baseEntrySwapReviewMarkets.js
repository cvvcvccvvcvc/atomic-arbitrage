import { BASE_CBBTC_KIBBLE_MARKET } from "./baseCbbtcKibble.js";
import { BASE_USDC_KIBBLE_MARKET } from "./baseUsdcKibble.js";
import { BASE_USDC_WTCOIN_MARKET } from "./baseUsdcWtcoin.js";
import { BASE_USDC_WTCOIN_AERODROME_V2_MARKET } from "./baseUsdcWtcoinAerodromeV2.js";
import { BASE_WETH_MCADE_MARKET } from "./baseWethMcade.js";
import { BASE_WETH_TIBBIR_MARKET } from "./baseWethTibbir.js";
import { BASE_WETH_WOLF_MARKET } from "./baseWethWolf.js";

function reverseRoutes(routes) {
  if (routes === undefined) return undefined;
  return Object.freeze(
    routes.map((route) =>
      Object.freeze({
        ...route,
        poolIds: Object.freeze([...route.poolIds].reverse()),
        tokenPath: Object.freeze([...route.tokenPath].reverse()),
      }),
    ),
  );
}

function entrySwapMarket({
  base,
  id,
  name,
  vaultAddress,
  vaultSpecOverrides = {},
}) {
  const pairedTokenIndex = base.vaultSpec.expectedDepositTokenIndex;
  const depositTokenIndex = 1 - pairedTokenIndex;
  const routes = reverseRoutes(base.exitRoutes);
  return Object.freeze({
    id,
    name,
    chainId: base.chainId,
    providerEnvironment: base.providerEnvironment,
    strategy: Object.freeze({ kind: "entry-swap" }),
    vaultSpec: Object.freeze({
      ...base.vaultSpec,
      vaultAddress,
      expectedDepositTokenIndex: depositTokenIndex,
      ...vaultSpecOverrides,
    }),
    exitPools: base.exitPools,
    ...(base.auxiliaryPools === undefined
      ? {}
      : { auxiliaryPools: base.auxiliaryPools }),
    ...(base.gasPriceRoute === undefined
      ? {}
      : { gasPriceRoute: base.gasPriceRoute }),
    ...(routes === undefined ? {} : { exitRoutes: routes }),
    funding: Object.freeze({
      ...base.funding,
      tokenIndex: pairedTokenIndex,
    }),
    sizing: Object.freeze({
      minimumPrincipal: base.sizing.minimumDeposit,
      maximumPrincipal: base.sizing.maximumDeposit,
      principalResolution: base.sizing.depositResolution,
    }),
  });
}

export const BASE_ENTRY_SWAP_REVIEW_MARKETS = Object.freeze([
  entrySwapMarket({
    base: BASE_WETH_MCADE_MARKET,
    id: "base-mcade-weth",
    name: "Base MCADE/WETH ICHI with WETH entry swap",
    vaultAddress: "0x6cf7164b93b1f99aa2045918fe4f23961ac81a5f",
  }),
  entrySwapMarket({
    base: BASE_CBBTC_KIBBLE_MARKET,
    id: "base-kibble-cbbtc",
    name: "Base KIBBLE/cbBTC ICHI with cbBTC entry swap",
    vaultAddress: "0xc0d1d82ddd6fed7e226f9b6144050a7c67fe6034",
  }),
  entrySwapMarket({
    base: BASE_USDC_KIBBLE_MARKET,
    id: "base-kibble-usdc",
    name: "Base KIBBLE/USDC ICHI with USDC entry swap",
    vaultAddress: "0x63677f49d31f57e171ebc9d68987b45088792615",
  }),
  entrySwapMarket({
    base: BASE_WETH_TIBBIR_MARKET,
    id: "base-tibbir-weth",
    name: "Base TIBBIR/WETH ICHI with WETH entry swap",
    vaultAddress: "0xa8afd87084666453b102811aeefd5600d89b5532",
  }),
  entrySwapMarket({
    base: BASE_WETH_WOLF_MARKET,
    id: "base-wolf-weth",
    name: "Base WOLF/WETH ICHI with WETH entry swap",
    vaultAddress: "0x20b233c5a1290d989765ba1dbde2f73326d6c3d6",
  }),
  entrySwapMarket({
    base: BASE_USDC_WTCOIN_MARKET,
    id: "base-wtcoin-usdc",
    name: "Base wtCOIN/USDC Hydrex ICHI with USDC entry swap",
    vaultAddress: "0x51baea1286621bb7bf90154b28bc594612958524",
  }),
  entrySwapMarket({
    base: BASE_USDC_WTCOIN_AERODROME_V2_MARKET,
    id: "base-wtcoin-usdc-aerodrome-v2",
    name: "Base wtCOIN/USDC Aerodrome V2 ICHI with USDC entry swap",
    vaultAddress: "0x62527caa46e0e781b4ff797cdcb1a08a0e44bf16",
    vaultSpecOverrides: Object.freeze({
      feeAccrualModel: Object.freeze({
        ...BASE_USDC_WTCOIN_AERODROME_V2_MARKET.vaultSpec.feeAccrualModel,
        expectedFarmingContract:
          "0x6E96CdcFdB231F274d32AD95b3317B75e53ECf61",
      }),
    }),
  }),
]);

export const BASE_ENTRY_SWAP_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(
    BASE_ENTRY_SWAP_REVIEW_MARKETS.map((market) => [market.id, market]),
  ),
);
