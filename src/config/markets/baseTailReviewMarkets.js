import { BASE_WETH_DEXTF_MARKET } from "./baseWethDextf.js";
import { BASE_CBBTC_GAS_PRICING } from "./baseCbbtcWeth.js";
import {
  BASE_USDC_GAS_PRICING,
  BASE_WETH_USDC_GAS_POOL,
} from "./baseWethUsdc.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";
const LFI = "0x3722264aB15a1dfCe5a5af89e6547F7949A8ABA3";
const WTMSTR = "0xFF05E1bD696900dc6A52CA35Ca61Bb1024eDa8e2";
const ZEN = "0xf43eB8De897Fbc7F2502483B2Bef7Bb9EA179229";
const FRXUSD = "0xe5020A6d073a794B6E7f05678707dE47986Fb0b6";
const BRZ = "0xE9185Ee218cae427aF7B9764A011bb89FeA761B4";
const BRETT = "0x532f27101965dd16442E59d40670FaF5eBB142E4";

const PROVIDERS = Object.freeze({
  rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
  wss: Object.freeze(["BASE_CANONICAL_WSS_URL", "BASE_SIGNAL_WSS_URL"]),
});
const FUNDING = Object.freeze({ protocol: "morpho", expectedPremiumBps: 0 });

function hydrexSource({
  vaultAddress,
  sourcePoolAddress,
  sourcePluginAddress,
  expectedSourcePluginCodeHash,
  token0Address,
  token1Address,
  expectedToken0Decimals,
  expectedToken1Decimals,
  expectedDepositTokenIndex,
}) {
  return Object.freeze({
    vaultAddress,
    sourcePoolAddress,
    sourcePluginAddress,
    expectedSourcePluginCodeHash,
    token0Address,
    token1Address,
    expectedToken0Decimals,
    expectedToken1Decimals,
    expectedDepositTokenIndex,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
  });
}

function entrySwapMarket({
  id,
  name,
  vaultSpec,
  exitPools,
  exitRoutes,
  minimumPrincipal,
  maximumPrincipal,
  principalResolution,
  gasPricing = {},
}) {
  return Object.freeze({
    ...gasPricing,
    id,
    name,
    chainId: 8453,
    providerEnvironment: PROVIDERS,
    strategy: Object.freeze({ kind: "entry-swap" }),
    vaultSpec,
    exitPools,
    ...(exitRoutes === undefined ? {} : { exitRoutes }),
    funding: Object.freeze({
      ...FUNDING,
      tokenIndex: 1 - vaultSpec.expectedDepositTokenIndex,
    }),
    sizing: Object.freeze({
      minimumPrincipal,
      maximumPrincipal,
      principalResolution,
    }),
  });
}

const NEW_AERODROME_ROUTER = "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F";

const LFI_USDC_EXIT = Object.freeze([
  Object.freeze({
    id: "aerodrome-new-95bp",
    poolAddress: "0x8343c68279587498526114e6385f0a87f248e0d9",
    routerAddress: NEW_AERODROME_ROUTER,
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
]);

const FRXUSD_BRZ_EXIT = Object.freeze([
  Object.freeze({
    id: "aerodrome-new-5bp",
    poolAddress: "0xa12bbffba09f0fc166b5e3c4c166b2cc136781ca",
    routerAddress: NEW_AERODROME_ROUTER,
    protocol: "aerodrome-slipstream",
    feeMode: "dynamic",
    wordRadius: 2,
    boundToLoadedLiquidity: true,
  }),
]);

const FRXUSD_USDC_GAS_POOL = Object.freeze({
  id: "base-gas-usdc-frxusd-aerodrome-0.1bp",
  poolAddress: "0xD3d9f0f7D0d477e0A19222965B59233Ad7f6Bc6b",
  routerAddress: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
  protocol: "aerodrome-slipstream",
  feeMode: "dynamic",
  wordRadius: 2,
  boundToLoadedLiquidity: true,
});

const BRZ_GAS_PRICING = Object.freeze({
  auxiliaryPools: Object.freeze([
    BASE_WETH_USDC_GAS_POOL,
    FRXUSD_USDC_GAS_POOL,
  ]),
  gasPriceRoute: Object.freeze({
    id: "base-gas-weth-usdc-frxusd-brz",
    poolIds: Object.freeze([
      BASE_WETH_USDC_GAS_POOL.id,
      FRXUSD_USDC_GAS_POOL.id,
      FRXUSD_BRZ_EXIT[0].id,
    ]),
    tokenPath: Object.freeze([WETH, USDC, FRXUSD, BRZ]),
  }),
});

const FRXUSD_BRZ_SOURCE = Object.freeze({
  sourcePoolAddress: "0x29262772a1a99f180aC2e70093954CF4adf3CD85",
  sourcePluginAddress: "0x6D318c76f51fBD27FEe97D115b983bF69912F38b",
  expectedSourcePluginCodeHash:
    "0xc558579551d1cd2dd4bccf766a3a6700d8aa7e6b9b590389ef8bc005eef3bb23",
  token0Address: FRXUSD,
  token1Address: BRZ,
  expectedToken0Decimals: 18,
  expectedToken1Decimals: 18,
  expectedTwapPeriod: 1_200,
  expectedAuxTwapPeriod: 60,
});

const entryMarkets = [
  entrySwapMarket({
    id: "base-lfi-usdc",
    name: "Base LFI/USDC ICHI with USDC entry swap",
    vaultSpec: hydrexSource({
      vaultAddress: "0x4b16ceee075d7e76229480fe7b901e9cdd9035ac",
      sourcePoolAddress: "0x53ab4c60ff04b782F630A8685af95404f099aAFD",
      sourcePluginAddress: "0xeA562b7Fe2BCc1c174FE2cd39209C7feE2642976",
      expectedSourcePluginCodeHash:
        "0xd10c0cb2a26a6ed9c349aadc70cfded7bd55885517799efa36195aba6501e7f0",
      token0Address: LFI,
      token1Address: USDC,
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 6,
      expectedDepositTokenIndex: 0,
    }),
    exitPools: LFI_USDC_EXIT,
    minimumPrincipal: 1_000_000n,
    maximumPrincipal: 100_000_000_000n,
    principalResolution: 100_000n,
    gasPricing: BASE_USDC_GAS_PRICING,
  }),
  entrySwapMarket({
    id: "base-wtmstr-cbbtc",
    name: "Base wtMSTR/cbBTC ICHI with cbBTC entry swap",
    vaultSpec: hydrexSource({
      vaultAddress: "0x47fc06fc7727bd9d9d33241ed49d96fd6f63f7ca",
      sourcePoolAddress: "0x37077D100b369Ab48c9e6B7b21c15eee4fDF9923",
      sourcePluginAddress: "0x56f9846766DdE7be44Ee895679D123fA3E3B3fEF",
      expectedSourcePluginCodeHash:
        "0xf483bfae888bf3ef0028b841c2171559991e6b85746b529c3eaa929578e43d2e",
      token0Address: CBBTC,
      token1Address: WTMSTR,
      expectedToken0Decimals: 8,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
    }),
    exitPools: Object.freeze([
      Object.freeze({
        id: "uniswap-cbbtc-usdc-5bp",
        poolAddress: "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
        protocol: "uniswap-v3",
        wordRadius: 2,
      }),
      Object.freeze({
        id: "hydrex-usdc-wtmstr-30bp",
        poolAddress: "0x9dd227375fbe6beb2b52c75c0ee9d515f4870f80",
        routerAddress: "0x6f4bE24d7dC93b6ffcBAb3Fd0747c5817Cea3F9e",
        protocol: "hydrex-algebra",
        feeMode: "dynamic",
        wordRadius: 2,
        boundToLoadedLiquidity: true,
        expectedPoolCodeHash:
          "0xe9830b3782b000c4e075f79fc58466c240b17d0eef97a022e9e691a92352b31f",
      }),
    ]),
    exitRoutes: Object.freeze([
      Object.freeze({
        id: "cbbtc-usdc-wtmstr",
        poolIds: Object.freeze([
          "uniswap-cbbtc-usdc-5bp",
          "hydrex-usdc-wtmstr-30bp",
        ]),
        tokenPath: Object.freeze([CBBTC, USDC, WTMSTR]),
      }),
    ]),
    minimumPrincipal: 1_000n,
    maximumPrincipal: 100_000_000n,
    principalResolution: 100n,
    gasPricing: BASE_CBBTC_GAS_PRICING,
  }),
  entrySwapMarket({
    id: "base-zen-usdc",
    name: "Base ZEN/USDC ICHI with USDC entry swap",
    vaultSpec: hydrexSource({
      vaultAddress: "0xf69b6d0c9ce3b50e04f82739f9f1ac7c173b318c",
      sourcePoolAddress: "0x415233bF9B9156d4f777d580E67C0a4e398A84C3",
      sourcePluginAddress: "0x913De37F8AB54E15120f58BD346e4883f1ED7bDF",
      expectedSourcePluginCodeHash:
        "0xe71f3f6a79b61309ccf2ea0317587f6f7900d9ee1346e6ee0b26bc53d51264b6",
      token0Address: USDC,
      token1Address: ZEN,
      expectedToken0Decimals: 6,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
    }),
    exitPools: Object.freeze([
      Object.freeze({
        id: "uniswap-30bp",
        poolAddress: "0x91a6e9dc63cab9e52f29f712d688e845dd01a5fe",
        protocol: "uniswap-v3",
        wordRadius: 2,
        boundToLoadedLiquidity: true,
      }),
    ]),
    minimumPrincipal: 1_000_000n,
    maximumPrincipal: 100_000_000_000n,
    principalResolution: 100_000n,
    gasPricing: BASE_USDC_GAS_PRICING,
  }),
  entrySwapMarket({
    id: "base-frxusd-brz",
    name: "Base frxUSD/BRZ ICHI with BRZ entry swap",
    vaultSpec: Object.freeze({
      ...FRXUSD_BRZ_SOURCE,
      vaultAddress: "0x80cbb36f48fad69069a3b93989eee3bad8f3f103",
      expectedDepositTokenIndex: 0,
    }),
    exitPools: FRXUSD_BRZ_EXIT,
    minimumPrincipal: 1_000_000_000_000_000_000n,
    maximumPrincipal: 1_000_000_000_000_000_000_000n,
    principalResolution: 100_000_000_000_000_000n,
    gasPricing: BRZ_GAS_PRICING,
  }),
  entrySwapMarket({
    id: "base-dextf-weth",
    name: "Base DEXTF/WETH ICHI with WETH entry swap",
    vaultSpec: Object.freeze({
      ...BASE_WETH_DEXTF_MARKET.vaultSpec,
      vaultAddress: "0xba1e7e092b6a02d6b0b6ea822b5bd1255f438756",
      expectedDepositTokenIndex: 1,
    }),
    exitPools: BASE_WETH_DEXTF_MARKET.exitPools,
    minimumPrincipal: 1_000_000_000_000_000n,
    maximumPrincipal: 100_000_000_000_000_000_000n,
    principalResolution: 100_000_000_000_000n,
  }),
  entrySwapMarket({
    id: "base-brett-weth",
    name: "Base BRETT/WETH ICHI with WETH entry swap",
    vaultSpec: hydrexSource({
      vaultAddress: "0x65d1ecc41b59f6e3b8952bbb7eb73ae4cd6b0cd4",
      sourcePoolAddress: "0xa4B2401DBBF97E3fbda6fB4eF3F4B7A37069232B",
      sourcePluginAddress: "0x3390De840fF8c82eb38B19c079ce6aA4aFD2dAA0",
      expectedSourcePluginCodeHash:
        "0xeb4b63b2cd2693cc2de0e0276e0f84b03b7ac2b165b86c90e6c16da4f4ae2444",
      token0Address: WETH,
      token1Address: BRETT,
      expectedToken0Decimals: 18,
      expectedToken1Decimals: 18,
      expectedDepositTokenIndex: 1,
    }),
    exitPools: Object.freeze([
      Object.freeze({
        id: "uniswap-100bp",
        poolAddress: "0xba3f945812a83471d709bce9c3ca699a19fb46f7",
        protocol: "uniswap-v3",
        wordRadius: 2,
        boundToLoadedLiquidity: true,
      }),
    ]),
    minimumPrincipal: 1_000_000_000_000_000n,
    maximumPrincipal: 100_000_000_000_000_000_000n,
    principalResolution: 100_000_000_000_000n,
  }),
];

const brzDirectMarket = Object.freeze({
  ...BRZ_GAS_PRICING,
  id: "base-brz-frxusd",
  name: "Base BRZ/frxUSD ICHI to Aerodrome exit",
  chainId: 8453,
  providerEnvironment: PROVIDERS,
  vaultSpec: Object.freeze({
    ...FRXUSD_BRZ_SOURCE,
    vaultAddress: "0xb45923b18b779040998665f504d4d4b7b90b0fdc",
    expectedDepositTokenIndex: 1,
  }),
  exitPools: FRXUSD_BRZ_EXIT,
  funding: FUNDING,
  sizing: Object.freeze({
    minimumDeposit: 1_000_000_000_000_000_000n,
    maximumDeposit: 1_000_000_000_000_000_000_000n,
    depositResolution: 100_000_000_000_000_000n,
  }),
});

export const BASE_TAIL_REVIEW_MARKETS = Object.freeze([
  ...entryMarkets,
  brzDirectMarket,
]);

export const BASE_TAIL_REVIEW_MARKETS_BY_ID = Object.freeze(
  Object.fromEntries(BASE_TAIL_REVIEW_MARKETS.map((market) => [market.id, market])),
);
