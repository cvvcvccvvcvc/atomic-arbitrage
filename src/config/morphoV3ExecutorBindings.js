import { getAddress } from "ethers";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_HASH = `0x${"00".repeat(32)}`;
const DEFAULT_EXECUTOR_ARTIFACT = "AtomicIchiMorphoV3Executor";
const HYPEREVM_ROUTER_EXECUTOR_ARTIFACT =
  "AtomicIchiMorphoV3HyperRouterExecutor";
const HYPEREVM_SOLIDLY_EXECUTOR_ARTIFACT =
  "AtomicIchiMorphoV3HyperSolidlyExecutor";
const HYPEREVM_ALGEBRA_EXECUTOR_ARTIFACT =
  "AtomicIchiMorphoV3HyperAlgebraExecutor";
const HYPEREVM_ALGEBRA_TWO_HOP_EXECUTOR_ARTIFACT =
  "AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor";

const BASE_DEPLOYMENT = Object.freeze({
  chainId: 8453,
  morphoAddress: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb",
  morphoCodeHash:
    "0xaa76348c0b91e5dfcece228ef6847b0c5081656d2def05c5617bcab659f0b819",
  routerAddress: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
  routerCodeHash:
    "0x2cbdac93453dc8ebb7906446b3af75ada8ff43a6225a08ed2e0ee6eb12057b42",
});

const HYPEREVM_DEPLOYMENT = Object.freeze({
  chainId: 999,
  morphoAddress: "0x68e37dE8d93d3496ae143F2E900490f6280C57cD",
  morphoCodeHash:
    "0xb0849cc0b5a1fc4885b2c52c8796f8caa1c85f36fbc5d6de23269c743b95b891",
  routerAddress: "0x1EbDFC75FfE3ba3de61E7138a3E8706aC841Af9B",
  routerCodeHash:
    "0x7117a6276e5b1203f7796be984d9234cf2af042473ecf80a5bee171692426207",
});

const ETHEREUM_DEPLOYMENT = Object.freeze({
  chainId: 1,
  morphoAddress: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb",
  morphoCodeHash:
    "0xfa259fa317198f88f5fa3c119f06c066295dbcd47d715e0a30e1bcf94c02ef8c",
  routerAddress: "0xE592427A0AEce92De3Edee1F18E0157C05861564",
  routerCodeHash:
    "0xbb90113d2f9a5e9b7feb15a1d1fff06c1ee1575b3f9b1181778ffd0cf633e7ea",
});

const ETHEREUM_UNISWAP_V2_ROUTER = Object.freeze({
  address: "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D",
  codeHash:
    "0xa324bc7db3d091b6f1a2d526e48a9c7039e03b3cc35f7d44b15ac7a1544c11d2",
});

const ETHEREUM_SUSHI_V2_ROUTER = Object.freeze({
  address: "0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F",
  codeHash:
    "0x2cd062d965df55b27a1f2d3c926212a046256dfc4191d9c32c82c5efbf3b231f",
});

const ETHEREUM_PANCAKE_V3_ROUTER = Object.freeze({
  address: "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4",
  codeHash:
    "0xfa83427988025833b0c71629cd232e3e8c7bdcc4fe34a5419ccc79b42aa7a637",
});

const PANCAKE_POOLS = Object.freeze({
  cbbtcWeth: Object.freeze({
    address: "0xc211e1f853a898bd1302385ccde55f33a8c4b3f3",
    codeHash:
      "0xd80f2f761af25253704dcd92ca2bd1e06e6f6b80627715ef6c62f90e9ff6c719",
    fee: 100,
  }),
  wethUsdc: Object.freeze({
    address: "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38",
    codeHash:
      "0xa7148c289366d3a41d1761f623df1fd29d317f03d0377023fd58d49942043e60",
    fee: 100,
  }),
  usdcCbbtc: Object.freeze({
    address: "0xb94b22332abf5f89877a14cc88f2abc48c34b3df",
    codeHash:
      "0x30281e49e2eb42242d01059cf30c2b648d26b86afbf49b0a24db59783c23f09a",
    fee: 100,
  }),
  usdcDai: Object.freeze({
    address: "0x345825A980BD94e1480bC4f20FE4e3DAE2F23Dd3",
    codeHash:
      "0xc85259458226f7f2d9e68ffffb0e483de3821c0689f9f7f1d50757ba63ad99bb",
    fee: 100,
  }),
  wethFacy: Object.freeze({
    address: "0x6678D9C544B34B843fdB92B18054E05288fD42D4",
    codeHash:
      "0xa7b758276c025057af6f27f902e78c4452032184797ee198c125237a5f12a214",
    fee: 2_500,
  }),
  cbdogeWeth: Object.freeze({
    address: "0x28138bFEaDDC0f9Ab6Bb9303e67e2dA17fF2A7E1",
    codeHash:
      "0x5aa7f850c141d1748c22bb637a1c6d0443892d90327686b4bf129b396c6e802c",
    fee: 2_500,
  }),
});

const BASE_SLIPSTREAM_ROUTERS = Object.freeze({
  legacy: Object.freeze({
    address: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5",
    codeHash:
      "0x8ca2876cc2c509da1648ef2ad21a8849c261cf7316b675119b98ba298c8657e7",
  }),
  current: Object.freeze({
    address: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
    codeHash:
      "0xfedc4e21e1097b0ec1b4f1aa901cf645c22f9e5d297727b0f37275ee1d083df4",
  }),
  wtcoin: Object.freeze({
    address: "0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D",
    codeHash:
      "0x116aef8b4b99ede08ea33d1e471630246b502205e94f52539125177a3dc3532c",
  }),
});

function slipstreamPool({ address, codeHash, tickSpacing, router }) {
  return Object.freeze({
    address,
    codeHash,
    exitProtocol: 1,
    routeKey: tickSpacing,
    routerAddress: router.address,
    routerCodeHash: router.codeHash,
  });
}

const BASE_SLIPSTREAM_POOLS = Object.freeze({
  "0xb90fe999be6869af0afc557dccfbe169ea3403d6": slipstreamPool({ address: "0xb90fe999be6869af0afc557dccfbe169ea3403d6", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 100, router: BASE_SLIPSTREAM_ROUTERS.current }),
  "0x47ca96ea59c13f72745928887f84c9f52c3d7348": slipstreamPool({ address: "0x47ca96ea59c13f72745928887f84c9f52c3d7348", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 1, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0xcdd442e2de893c07146b2f1072f8e077559f9aa4": slipstreamPool({ address: "0xCDD442e2De893c07146B2F1072f8e077559f9aa4", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0xbd3cd0d9d429b41f0a2e1c026552bd598294d5e0": slipstreamPool({ address: "0xbD3cd0D9d429b41F0a2e1C026552Bd598294d5E0", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 1, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x9520e1a3bfd86da6c1e9e5ee4b9c2f11c413358f": slipstreamPool({ address: "0x9520E1a3BFd86DA6c1E9e5Ee4B9c2F11c413358F", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 50, router: BASE_SLIPSTREAM_ROUTERS.current }),
  "0x0e4409f7a8eba3213f336daf608985302e79328c": slipstreamPool({ address: "0x0e4409f7a8eba3213f336daf608985302e79328c", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.current }),
  "0x200681425b0c8d78c6a467512c5d49fa56bac88a": slipstreamPool({ address: "0x200681425b0c8d78c6a467512c5d49fa56bac88a", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x5f198375776642b495af7c4cef69b9b6e9246f8a": slipstreamPool({ address: "0x5f198375776642b495af7c4cef69b9b6e9246f8a", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0xb862f23ba38c8c65e256782b31e8c08c9aefd612": slipstreamPool({ address: "0xb862f23ba38c8c65e256782b31e8c08c9aefd612", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0xaa5fe7dcc07dcb8b7afcd1b93874e7cb1e0ab50b": slipstreamPool({ address: "0xaa5fe7dcc07dcb8b7afcd1b93874e7cb1e0ab50b", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 100, router: BASE_SLIPSTREAM_ROUTERS.current }),
  "0x46d710c35bdfb800a18a820712310048ef8b5256": slipstreamPool({ address: "0x46D710c35BdfB800a18A820712310048Ef8B5256", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x861a2922be165a5bd41b1e482b49216b465e1b5f": slipstreamPool({ address: "0x861a2922be165a5bd41b1e482b49216b465e1b5f", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 1, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x22a52bb644f855ebd5ca2edb643ff70222d70c31": slipstreamPool({ address: "0x22a52bb644f855ebd5ca2edb643ff70222d70c31", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x4618dfcbc52d9fbcd45ec4a65fc61b5da57ad205": slipstreamPool({ address: "0x4618dfcbc52d9fbcd45ec4a65fc61b5da57ad205", codeHash: "0x18308290b554b22918ea53c7e4e49eb871181d182749bf9e3a65ef949d3be808", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.wtcoin }),
  "0x99d9b916f55883a88713287677b05a31e436e086": slipstreamPool({ address: "0x99d9b916f55883a88713287677b05a31e436e086", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 2_000, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x70acdf2ad0bf2402c957154f944c19ef4e1cbae1": slipstreamPool({ address: "0x70aCDF2Ad0bf2402C957154f944c19Ef4e1cbAE1", codeHash: "0xacd6710f7037ad095b1e4d5f8ee5b2681069cb4dd316e77e4e0cb8f85716a2a1", tickSpacing: 100, router: BASE_SLIPSTREAM_ROUTERS.legacy }),
  "0x8343c68279587498526114e6385f0a87f248e0d9": slipstreamPool({ address: "0x8343c68279587498526114e6385f0a87f248e0d9", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 200, router: BASE_SLIPSTREAM_ROUTERS.current }),
  "0xa12bbffba09f0fc166b5e3c4c166b2cc136781ca": slipstreamPool({ address: "0xa12bbffba09f0fc166b5e3c4c166b2cc136781ca", codeHash: "0xad8972486d67a48db1f32f254a4c2f4be28df0b5f399559d1e7cd8fbcfbedc96", tickSpacing: 10, router: BASE_SLIPSTREAM_ROUTERS.current }),
});

const BASE_UNISWAP_ROUTER02 = Object.freeze({
  address: "0x2626664c2603336E57B271c5C0b26F421741e481",
  codeHash:
    "0x38bd640f47df62b2fd5a6755a63f4976ad847dc9b946ae0d145d21d16bb124e4",
});

const BASE_UNISWAP_V2_ROUTER = Object.freeze({
  address: "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24",
  codeHash:
    "0xec2a9bc649a4a1f23eee18c570628b28c03c665cdd7ebbdb3c46a6c4007959c1",
});

const BASE_UNISWAP_ROUTER02_POOLS = Object.freeze({
  wolfWeth: Object.freeze({
    address: "0x62952aA2b466017eaabE06420c672eB3E152Df58",
    codeHash:
      "0x275eb290e8cffdcb96c7bb937dbad38e80be73dac9113055149834785f65cf7d",
    exitProtocol: 2,
    routeKey: 100,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  degenWeth: Object.freeze({
    address: "0x0ca6485b7e9cf814a3fd09d81672b07323535b64",
    codeHash:
      "0xad0071ec8029a543ff008be635cb7667e85bd6719912bf7eacb9d68b089b4452",
    exitProtocol: 2,
    routeKey: 10_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  usdcKibble: Object.freeze({
    address: "0x7c8dF6593A45A6EDB133467c2D88F693f3003089",
    codeHash:
      "0x143c0cf05111d2a1729e8dac8677cc86d14307c0c119d436c05a9e93820ba901",
    exitProtocol: 2,
    routeKey: 10_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  vvvUsdc: Object.freeze({
    address: "0x67a11022b7b6ed66f81233f6c8ed6e48f7826530",
    codeHash:
      "0x30ac37072a6d95a22a2ada7db4588fde9f6162d0572a6094b9cce18e6c871786",
    exitProtocol: 2,
    routeKey: 3_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  kibbleWeth: Object.freeze({
    address: "0x8c686cfA6b5c79D921F70FF05Bc142bFF37d78eB",
    codeHash:
      "0xe00f6a3f4076474c2cbde3166c972e8511653c1c7d7a0cc921da9fb40728b860",
    exitProtocol: 2,
    routeKey: 3_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  cbbtcUsdc: Object.freeze({
    address: "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
    codeHash:
      "0xee6005c7a98b2bd04deb07f8283a90f61e225b3f005d3014e07f30ba5d14cd78",
    exitProtocol: 2,
    routeKey: 500,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  zenUsdc: Object.freeze({
    address: "0x91a6e9dc63cab9e52f29f712d688e845dd01a5fe",
    codeHash:
      "0x4de7d27b8446d2eccd5f47a5848a6263550ce2ca939ad053a49bbf3f6a00b412",
    exitProtocol: 2,
    routeKey: 3_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
  brettWeth: Object.freeze({
    address: "0xba3f945812a83471d709bce9c3ca699a19fb46f7",
    codeHash:
      "0x1e99c4d31ff50b71002e10dc6a4fac38387c5cff131f9e06623352a0b5ca3b37",
    exitProtocol: 2,
    routeKey: 10_000,
    routerAddress: BASE_UNISWAP_ROUTER02.address,
    routerCodeHash: BASE_UNISWAP_ROUTER02.codeHash,
  }),
});

const BASE_ALGEBRA_POOLS = Object.freeze({
  wtcoinUsdc: algebraIntegralPool({
    address: "0xab5d32ff95b58bd5e77de08738a391973ee88c81",
    codeHash:
      "0x9aae178e8cdf0408ef2b8ac0915fc1f72185f17a9103940b4d70f543ab1549b3",
  }),
  usdcWtmstr: algebraIntegralPool({
    address: "0x9dd227375fbe6beb2b52c75c0ee9d515f4870f80",
    codeHash:
      "0xe9830b3782b000c4e075f79fc58466c240b17d0eef97a022e9e691a92352b31f",
  }),
});

const BASE_TAXED_UNISWAP_V2_PAIRS = Object.freeze({
  virtualCeo: Object.freeze({
    address: "0x376875233c50F3f62Eb1e052F0D7aCdbbdb36a9d",
    codeHash:
      "0x5b83bdbcc56b2e630f2807bbadd2b0c21619108066b92a58de081261089e9ce5",
    exitProtocol: 6,
    routeKey: 3_000,
    routerAddress: BASE_UNISWAP_V2_ROUTER.address,
    routerCodeHash: BASE_UNISWAP_V2_ROUTER.codeHash,
  }),
});

function solidlyPair({ address, codeHash, stable }) {
  return Object.freeze({
    address,
    codeHash,
    exitProtocol: 3,
    routeKey: stable ? 1 : 0,
    routerAddress: address,
    routerCodeHash: codeHash,
  });
}

function algebraIntegralPool({ address, codeHash }) {
  return Object.freeze({
    address,
    codeHash,
    exitProtocol: 5,
    routeKey: 0,
    routerAddress: address,
    routerCodeHash: codeHash,
  });
}

const BASE_SOLIDLY_PAIRS = Object.freeze({
  hydxUsdc: solidlyPair({
    address: "0x605abD1873737CA9a9Ec1CFa52CDfc8ef62c2E1d",
    codeHash:
      "0x6b37c59693d77c2eff7e3d9e7b0c8455dfdc717348fdc5784b9f874e315d7c74",
    stable: false,
  }),
  mcadeWeth: solidlyPair({
    address: "0x2b4a56fc7f4b78b7e27801df979d350afdfa26b5",
    codeHash:
      "0x7dd6ffe6daf4e82054c91becd71b8c9ba0a135f0f403da1ef7b0f81bb8ba4408",
    stable: false,
  }),
  wmtxWeth: solidlyPair({
    address: "0x1dda8b6469df243971381f1f3f4137814ca68722",
    codeHash:
      "0x7dd6ffe6daf4e82054c91becd71b8c9ba0a135f0f403da1ef7b0f81bb8ba4408",
    stable: false,
  }),
});

const PRJX_POOLS = Object.freeze({
  usdcWhype: Object.freeze({
    address: "0x6c9A33E3b592C0d65B3Ba59355d5Be0d38259285",
    codeHash:
      "0xc176d1e7522e245b61f0eb2b654aedc7ad26a6451cc30d93c20fdea027daedd5",
    fee: 500,
  }),
  khypeWhype: Object.freeze({
    address: "0xbe352daF66af94ccF2012a154a67DAEF95FAcB91",
    codeHash:
      "0x3b57efedea3433df6c6c4e6909b47dc646f4c8d6f8d821bb3c24238b83e0ccd3",
    fee: 100,
  }),
  ubtcWhype: Object.freeze({
    address: "0x0D6ECB912b6ee160e95Bc198b618Acc1bCb92525",
    codeHash:
      "0x929e745a564c893a47e0368c69badaf64d1dfe49fea88f49ec938d62f4b4c554",
    fee: 3_000,
  }),
  usdt0Whype: Object.freeze({
    address: "0xBd19E19E4b70eB7F248695a42208bc1EdBBFb57D",
    codeHash:
      "0x523f5cd69fb4221721f71df7f53fd1a76268936c081b4b4db90d8e769d1275a3",
    fee: 500,
  }),
  kntqWhype: Object.freeze({
    address: "0xD19A88824A363E9291a6D0fC3baafA93aafC12c5",
    codeHash:
      "0x6d2f324ab92b00cd83994f66f33c8fb165ec94392a85ecd362a5f1f62506a6e9",
    fee: 10_000,
  }),
});

const HYPEREVM_SOLIDLY_PAIRS = Object.freeze({
  nestWhype: solidlyPair({
    address: "0x9AA281B23341cE69d4b1500367a43CFc42005538",
    codeHash:
      "0x17c1660615f1076935cb6874da7913e15d9c1063e98531f94850287635fc8d53",
    stable: false,
  }),
  wstHypeWhype: solidlyPair({
    address: "0x7F5D1F93232702a951759a47A27dE08D35e9bbe8",
    codeHash:
      "0xc19ba04d3d1fffd77ee03ff763be40615d3ff3dff6b3e09ca3e185b60f7554f0",
    stable: true,
  }),
  lHypeWhype: solidlyPair({
    address: "0x3C1F6D843aF17d0d87c6924b633cB500047B67bF",
    codeHash:
      "0x73fd193f27c994857759655bc2c5e8a3035b291135885a7ec94e0088b01bda63",
    stable: true,
  }),
});

const HYPEREVM_ALGEBRA_POOLS = Object.freeze({
  nestWhype: algebraIntegralPool({
    address: "0x535F30F50eBDa33575242C38B976E681D13db6Fa",
    codeHash:
      "0x3c1f7bbb8cb4a27aed338d03640f64f58cbe9895669ce468f2a4a2bc6b5b0eaa",
  }),
  kHypeWhype: algebraIntegralPool({
    address: "0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6",
    codeHash:
      "0x5bc08d768b4a0e176f3510a8fa32ec5f71952bf96a9fae853bf3d072dcb243bf",
  }),
});

const HYPEREVM_RAMSES_POOL = Object.freeze({
  address: "0x46abBdfC675ffa9dDf032c64FEE363745204E63e",
  codeHash:
    "0xecd76981ac5743f8f174f21aecc91454bcd8acece7f8b5f3c4fe62ba7320b455",
  exitProtocol: 1,
  routeKey: 1,
  routerAddress: "0x76D91074B46fF76E04FE59a90526a40009943fd2",
  routerCodeHash:
    "0x39c597fcb13f2f3479cf71b7f7708460ca35e5a6aa29241c91f4b0b59e7f86d0",
});

const UNISWAP_ETHEREUM_POOLS = Object.freeze({
  sushiIchi9Weth: Object.freeze({
    address: "0x9cd028b1287803250b1e226f0180eb725428d069",
    codeHash:
      "0xcd82e2d9daddbf51cbce8d5429a0996e16fc670c4056566f19cf8864ad45a746",
    exitProtocol: 4,
    routeKey: 3_000,
    routerAddress: ETHEREUM_SUSHI_V2_ROUTER.address,
    routerCodeHash: ETHEREUM_SUSHI_V2_ROUTER.codeHash,
  }),
  wnxmWeth: Object.freeze({
    address: "0xc02d0fa00c0bec48186026c71da2e54ebf680139",
    codeHash:
      "0x1a9bfbfa28babe5a4abf42539406c132d66b97214d8016504a42fe4f8341fce6",
    fee: 3_000,
  }),
  mpdaoWeth: Object.freeze({
    address: "0xc526429c000df97ac0782384b90698b352d13d20",
    codeHash:
      "0xad063b63fc1f824ef07d981486f09a8c330b393ec1061b50914d925d33b05732",
    fee: 10_000,
  }),
  pancakeBlbUsdc: Object.freeze({
    address: "0x1e631d6e251a72582797f092a8e0732e9a2733c3",
    codeHash:
      "0xb03fa083bb007aedd34416e6efa9e3b611962af368fccb3a3059e710a61c1656",
    fee: 10_000,
    exitProtocol: 2,
    routerAddress: ETHEREUM_PANCAKE_V3_ROUTER.address,
    routerCodeHash: ETHEREUM_PANCAKE_V3_ROUTER.codeHash,
  }),
  usdcWeth: Object.freeze({
    address: "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640",
    codeHash:
      "0xa981b66c747a3d9fa29d7e200d5faaa2826960523d0e5a0df8148e8868c480b4",
    fee: 500,
  }),
  wbtcWeth: Object.freeze({
    address: "0xcbcdf9626bc03e24f779434178a73a0b4bad62ed",
    codeHash:
      "0x385084b66be309c0ba96c1488cf8999e306533675a3826b64bf5b3c8f4949ae1",
    fee: 3_000,
  }),
  ichi18Wbtc: Object.freeze({
    address: "0x1622f1bef90233a6993f3bc85759adf5b9d9d7b9",
    codeHash:
      "0x02b20cb885fae78ceba201cba41aaa6d7a30ffa9d53e4278bd06c7341aa745e8",
    fee: 3_000,
  }),
  wbtcUsdc: Object.freeze({
    address: "0x99ac8ca7087fa4a2a1fb6357269965a2014abc35",
    codeHash:
      "0x05a61f398aa6975df5ff334201bf14fd9833804d5ac23813b83500e493c85e6c",
    fee: 3_000,
  }),
  mpdaoUsdt: Object.freeze({
    address: "0x31861636f7eaf26c639c7e2fbfed258e760f0f2a",
    codeHash:
      "0xd9363a0af0a1bf56abb65ae824fc27a4f3f31d6b3fa8ff90aad7fc6a0735673c",
    fee: 10_000,
  }),
  wethSweth: Object.freeze({
    address: "0x30ea22c879628514f1494d4bbfef79d21a6b49a2",
    codeHash:
      "0xab2df67233c729ed8375cdc84a5ce43f69be110865a6635e992f45d6af804efb",
    fee: 500,
  }),
  ausdUsdt: Object.freeze({
    address: "0x84f0bde4a5e023b022f2d2c1ae5b5b7884a4bb7e",
    codeHash:
      "0xec9caa53d9a29a355937a567bd85071cdae0671fa185fbb799066e30ec0f3309",
    fee: 100,
  }),
  wethUsdt: Object.freeze({
    address: "0x4e68ccd3e89f51c3074ca5072bbac773960dfa36",
    codeHash:
      "0x97fa75f9d265c8e1eaa82fb01cbeb07677e39d709937493d728b0bf6d5e8a3a2",
    fee: 3_000,
  }),
  dextfWethV2: Object.freeze({
    address: "0xa1444ac5b8ac4f20f748558fe4e848087f528e00",
    codeHash:
      "0x5b83bdbcc56b2e630f2807bbadd2b0c21619108066b92a58de081261089e9ce5",
    exitProtocol: 4,
    routeKey: 3_000,
    routerAddress: ETHEREUM_UNISWAP_V2_ROUTER.address,
    routerCodeHash: ETHEREUM_UNISWAP_V2_ROUTER.codeHash,
  }),
});

function binding({
  deployment = BASE_DEPLOYMENT,
  marketId,
  routeId,
  vaultAddress,
  sourcePoolAddress,
  depositTokenIndex,
  pool,
  poolIds = Object.freeze([routeId]),
  intermediateToken = ZERO_ADDRESS,
  secondPool = null,
  entrySwap = false,
}) {
  return Object.freeze({
    marketId,
    chainId: deployment.chainId,
    routeId,
    poolId: poolIds[0],
    poolIds,
    vaultAddress,
    sourcePoolAddress,
    depositTokenIndex,
    entrySwap,
    morphoAddress: deployment.morphoAddress,
    expectedMorphoCodeHash: deployment.morphoCodeHash,
    exitPoolAddress: pool.address,
    expectedExitPoolCodeHash: pool.codeHash,
    exitRouterAddress: pool.routerAddress ?? deployment.routerAddress,
    expectedExitRouterCodeHash:
      pool.routerCodeHash ?? deployment.routerCodeHash,
    exitProtocol: pool.exitProtocol ?? 0,
    expectedExitRouteKey: pool.routeKey ?? pool.fee,
    exitIntermediateToken: intermediateToken,
    secondExitPoolAddress: secondPool?.address ?? ZERO_ADDRESS,
    expectedSecondExitPoolCodeHash: secondPool?.codeHash ?? ZERO_HASH,
    secondExitRouterAddress:
      secondPool?.routerAddress ?? (secondPool ? deployment.routerAddress : ZERO_ADDRESS),
    expectedSecondExitRouterCodeHash:
      secondPool?.routerCodeHash ?? (secondPool ? deployment.routerCodeHash : ZERO_HASH),
    secondExitProtocol: secondPool?.exitProtocol ?? 0,
    expectedSecondExitRouteKey: secondPool?.routeKey ?? secondPool?.fee ?? 0,
  });
}

const BASE_BINDINGS = Object.freeze([
  binding({ marketId: "base-cbbtc-weth", routeId: "pancake-1bp", vaultAddress: "0x558684fDAd1D3b69f920b0C8E5Ae9ff797e3f045", sourcePoolAddress: "0x3f9b863EF4B295d6Ba370215bcCa3785FCC44f44", depositTokenIndex: 1, pool: PANCAKE_POOLS.cbbtcWeth }),
  binding({ marketId: "base-weth-cbbtc", routeId: "pancake-1bp", vaultAddress: "0xCf27Dd90878Dd88FD58bFfFCBDfBC7E0Cf7cd779", sourcePoolAddress: "0x3f9b863EF4B295d6Ba370215bcCa3785FCC44f44", depositTokenIndex: 0, pool: PANCAKE_POOLS.cbbtcWeth }),
  binding({ marketId: "base-weth-usdc", routeId: "pancake-1bp", vaultAddress: "0x07e72e46c319a6d5aca28ad52f5c41a7821989ad", sourcePoolAddress: "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29", depositTokenIndex: 0, pool: PANCAKE_POOLS.wethUsdc }),
  binding({ marketId: "base-usdc-weth", routeId: "pancake-1bp", vaultAddress: "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6", sourcePoolAddress: "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29", depositTokenIndex: 1, pool: PANCAKE_POOLS.wethUsdc }),
  binding({ marketId: "base-usdc-cbbtc", routeId: "pancake-1bp", vaultAddress: "0x5febc3c9c1ce9f8e506963c498cda2cf92eedd27", sourcePoolAddress: "0x0BA69825c4C033e72309F6AC0Bde0023b15Cc97c", depositTokenIndex: 0, pool: PANCAKE_POOLS.usdcCbbtc }),
  binding({ marketId: "base-cbbtc-usdc", routeId: "pancake-1bp", vaultAddress: "0x25154C35b24aF82196bAc0D143dD973335201b6a", sourcePoolAddress: "0x0BA69825c4C033e72309F6AC0Bde0023b15Cc97c", depositTokenIndex: 1, pool: PANCAKE_POOLS.usdcCbbtc }),
  binding({ marketId: "base-usdc-dai", routeId: "pancake-1bp", vaultAddress: "0x91EB3c5928A08B9aDa859C447F7cc0fFDd7ef097", sourcePoolAddress: "0xd604cf300A4aE4345426dF42FFb296aa35b4bef2", depositTokenIndex: 1, pool: PANCAKE_POOLS.usdcDai }),
  binding({ marketId: "base-weth-facy", routeId: "pancake-25bp", vaultAddress: "0x167EbB31851509Fb7C5Ba719F9a6285F98A30329", sourcePoolAddress: "0xF19787f048b3401546aa7A979afa79D555C114Dd", depositTokenIndex: 0, pool: PANCAKE_POOLS.wethFacy }),
  binding({ marketId: "base-facy-weth", routeId: "pancake-25bp", vaultAddress: "0x7dc7c66a8316f2389fea294e55cc2bc20f7314e5", sourcePoolAddress: "0xF19787f048b3401546aa7A979afa79D555C114Dd", depositTokenIndex: 1, pool: PANCAKE_POOLS.wethFacy }),
  binding({ marketId: "base-cbdoge-weth", routeId: "pancake-25bp", vaultAddress: "0x1877087D654ddE334e116283892782135b4764Ee", sourcePoolAddress: "0x8772C46a7d10d7189d21Eb635A9D271c83F66263", depositTokenIndex: 1, pool: PANCAKE_POOLS.cbdogeWeth }),
  binding({ marketId: "base-treble-usdc-weth", routeId: "pancake-1bp", vaultAddress: "0xa0cabee4d9f5beb83aaca2e030436d3c514d4fb4", sourcePoolAddress: "0x82E4c6Da2d953F074329481CA3c770bA74A8961A", depositTokenIndex: 1, pool: PANCAKE_POOLS.wethUsdc }),
  binding({ marketId: "base-treble-weth-usdc", routeId: "pancake-1bp", vaultAddress: "0x669505c9126b5ac9f7ca2bf701f6221bab92d244", sourcePoolAddress: "0x82E4c6Da2d953F074329481CA3c770bA74A8961A", depositTokenIndex: 0, pool: PANCAKE_POOLS.wethUsdc }),
  binding({ marketId: "base-weth-usdc-quickswap", routeId: "pancake-1bp", vaultAddress: "0x136798cF528Dd92429966E0d1D1A441d4fFE4EfB", sourcePoolAddress: "0x5a9Ad2BB92B0B3E5C571FDD5125114E04E02be1a", depositTokenIndex: 0, pool: PANCAKE_POOLS.wethUsdc }),
  binding({ marketId: "base-weth-cbxrp", routeId: "aerodrome-5bp", vaultAddress: "0xb50e046c23ab67101bfdacac5d9e14217d95b8fc", sourcePoolAddress: "0xEE58348059c9AD6aC345be79C399da0c200627eD", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0xb90fe999be6869af0afc557dccfbe169ea3403d6"] }),
  binding({ marketId: "base-cbxrp-weth", routeId: "aerodrome-5bp", vaultAddress: "0xc3518c97375bc2fba44de018da20a95dd12caeee", sourcePoolAddress: "0xEE58348059c9AD6aC345be79C399da0c200627eD", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0xb90fe999be6869af0afc557dccfbe169ea3403d6"] }),
  binding({ marketId: "base-weth-cbeth", routeId: "aerodrome-0.65bp", vaultAddress: "0x8a81412aef2deb9b4bf713f67b2f648af3cdf05a", sourcePoolAddress: "0xB1383DC47D9971Fc999C3A9088F79E744b376e97", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x47ca96ea59c13f72745928887f84c9f52c3d7348"] }),
  binding({ marketId: "base-cbeth-weth", routeId: "aerodrome-0.65bp", vaultAddress: "0x50572147b065cf490d4a3e6278bde3957df29060", sourcePoolAddress: "0xB1383DC47D9971Fc999C3A9088F79E744b376e97", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x47ca96ea59c13f72745928887f84c9f52c3d7348"] }),
  binding({ marketId: "base-weth-bnkr", routeId: "aerodrome-dynamic", vaultAddress: "0x0f0824706b8daa0096377054D3f942ccb0d5E3D4", sourcePoolAddress: "0x680581725840958141Bb328666D8Fc185aC4FA49", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0xcdd442e2de893c07146b2f1072f8e077559f9aa4"] }),
  binding({ marketId: "base-bnkr-weth", routeId: "aerodrome-dynamic", vaultAddress: "0xed14cc089c687695565079e816fbad4132bcacce", sourcePoolAddress: "0x680581725840958141Bb328666D8Fc185aC4FA49", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0xcdd442e2de893c07146b2f1072f8e077559f9aa4"] }),
  binding({ marketId: "base-weth-weeth", routeId: "aerodrome-0.85bp", vaultAddress: "0x124D94Caa5523ebdC9EC8C20A1Ea54a587aAe6A0", sourcePoolAddress: "0x1c419ac8FBaf8082Eb7276fC2f243A74daf1c927", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0xbd3cd0d9d429b41f0a2e1c026552bd598294d5e0"] }),
  binding({ marketId: "base-weth-virtual", routeId: "aerodrome-new-5bp", vaultAddress: "0xBC8F518DF711D98771076180014C2DE5d245B55C", sourcePoolAddress: "0xc142affc7191aa77eF644A790da10A9AA8B01F7E", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x9520e1a3bfd86da6c1e9e5ee4b9c2f11c413358f"] }),
  binding({ marketId: "base-weth-tibbir", routeId: "aerodrome-25bp", vaultAddress: "0x5c95bb22f83400efbebdf9215a5b2670335cff1a", sourcePoolAddress: "0xB3f0828eB3375B609b49E9Fb959472a29cD6E49a", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x0e4409f7a8eba3213f336daf608985302e79328c"] }),
  binding({ marketId: "base-weth-cbltc", routeId: "aerodrome-25bp", vaultAddress: "0xdd007099dba63deb59837e56534467759bd80637", sourcePoolAddress: "0x8C8063a449Eb9F020449Fec4D9F0Bca845188929", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x200681425b0c8d78c6a467512c5d49fa56bac88a"] }),
  binding({ marketId: "base-weth-dextf", routeId: "aerodrome-30bp", vaultAddress: "0xed485e9e60d0e1085eb159d15455a16ed56abeda", sourcePoolAddress: "0xc3f617c8a3da6d286c8f97af946a8f293632c852", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x5f198375776642b495af7c4cef69b9b6e9246f8a"] }),
  binding({ marketId: "base-weth-cbada", routeId: "aerodrome-25bp", vaultAddress: "0x129ade4112d36353397d6184bd9c55ebe864ec7c", sourcePoolAddress: "0x034196aee7968d4c85b00b40c4e88ef706577cfa", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0xb862f23ba38c8c65e256782b31e8c08c9aefd612"] }),
  binding({ marketId: "base-virtual-weth", routeId: "aerodrome-new-5bp", vaultAddress: "0x64ED1Ed19A2c007f5c60C79c2C28694f3fD8d4E8", sourcePoolAddress: "0xc142affc7191aa77eF644A790da10A9AA8B01F7E", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x9520e1a3bfd86da6c1e9e5ee4b9c2f11c413358f"] }),
  binding({ marketId: "base-eurc-weth", routeId: "aerodrome-5bp", vaultAddress: "0xE72258d2844Dcd3092825D51bF3C380424723B2d", sourcePoolAddress: "0xB20f018Dde5A6FE7F93c31Da05a5Da9EfBc52772", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0xaa5fe7dcc07dcb8b7afcd1b93874e7cb1e0ab50b"] }),
  binding({ marketId: "base-kta-weth", routeId: "aerodrome-25bp", vaultAddress: "0x3D1ca7E78AD41b0d47d5743e39d818A81A8D1AE7", sourcePoolAddress: "0xC874416E1FDEE2dc291Fe1a4B7b91FB4c5875fc2", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x46d710c35bdfb800a18a820712310048ef8b5256"] }),
  binding({ marketId: "base-wsteth-weth", routeId: "aerodrome-0.9bp", vaultAddress: "0x8eaE89Ac0902f03258B3077cf3E58D153C57C278", sourcePoolAddress: "0x19398851F424e03eED4b09A47f3bf5b0Dd85805b", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x861a2922be165a5bd41b1e482b49216b465e1b5f"] }),
  binding({ marketId: "base-cbltc-weth", routeId: "aerodrome-25bp", vaultAddress: "0xC903a361F76dcDB3A85f0884d114fE1662B63cDe", sourcePoolAddress: "0x8C8063a449Eb9F020449Fec4D9F0Bca845188929", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x200681425b0c8d78c6a467512c5d49fa56bac88a"] }),
  binding({ marketId: "base-weth-aixbt", routeId: "aerodrome-dynamic", vaultAddress: "0x0313Ef85a9a7C0C540450A83cc23B2342e91E126", sourcePoolAddress: "0xe3AD77aD97576358741BE55Ee4a0e6E8F32DaC27", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x22a52bb644f855ebd5ca2edb643ff70222d70c31"] }),
  binding({ marketId: "base-weth-wolf", routeId: "uniswap-1bp", vaultAddress: "0x13b4AB6b3D78487F5511cA98d08C6722223eB9c4", sourcePoolAddress: "0x363D5FAaEA0cdd277f8F7E6578dcEfbFB4A17520", depositTokenIndex: 0, pool: BASE_UNISWAP_ROUTER02_POOLS.wolfWeth }),
  binding({ marketId: "base-weth-degen", routeId: "uniswap-100bp", vaultAddress: "0x5308a901E12995f9ebbD76A82712FD4AF97325BF", sourcePoolAddress: "0x54D281c7cc029a9Dd71F9ACb7487dd95B1EecF5a", depositTokenIndex: 0, pool: BASE_UNISWAP_ROUTER02_POOLS.degenWeth }),
  binding({ marketId: "base-weth-mcade", routeId: "aerodrome-classic-30bp", vaultAddress: "0x07d39186f4fb67e6ac856133b9149403e4769fc5", sourcePoolAddress: "0x6fae4c404be7bdd12492385498f8c6e5177e4532", depositTokenIndex: 0, pool: BASE_SOLIDLY_PAIRS.mcadeWeth }),
  binding({ marketId: "base-wmtx-weth", routeId: "aerodrome-classic-30bp", vaultAddress: "0xAC309f40A33618F4C056C2D92e46a054EBc45DE1", sourcePoolAddress: "0x18c772b1e324256d4eAe3D444AeD7E856a6D86e2", depositTokenIndex: 0, pool: BASE_SOLIDLY_PAIRS.wmtxWeth }),
  binding({ marketId: "base-usdc-kibble", routeId: "uniswap-100bp", vaultAddress: "0x62bFE37646F8D914787E01ed0Ea44e9FF518DE24", sourcePoolAddress: "0xCd280042F629FA2384179911f9Cb1F932b9F26C8", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.usdcKibble }),
  binding({ marketId: "base-usdc-wtcoin", routeId: "aerodrome-30bp", vaultAddress: "0x5DF66A84A4fDE518FB6F1c20880f556b612a3275", sourcePoolAddress: "0xab5d32fF95b58bD5e77De08738a391973eE88C81", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x4618dfcbc52d9fbcd45ec4a65fc61b5da57ad205"] }),
  binding({ marketId: "base-usdc-mrdn", routeId: "aerodrome-100bp", vaultAddress: "0xf1b9d70e54d01e10433a7d9a17361555e1e819ac", sourcePoolAddress: "0xcecf4d16114e601276ba7e8c39a309fbfc605f0e", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x99d9b916f55883a88713287677b05a31e436e086"] }),
  binding({ marketId: "base-vvv-usdc", routeId: "uniswap-30bp", vaultAddress: "0x79314ccc98CBc74826Df59c336BA8Ad01f301D2d", sourcePoolAddress: "0x02107bAb40bBA06AE979A15f67B5AD3853c5E116", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.vvvUsdc }),
  binding({ marketId: "base-usdc-wtcoin-aerodrome-v2", routeId: "hydrex-dynamic", vaultAddress: "0x7e90E63EA54115f19C11015B84DCe52D823eFB2C", sourcePoolAddress: "0x4618dFcbC52d9fbCd45Ec4A65fc61B5DA57Ad205", depositTokenIndex: 1, pool: BASE_ALGEBRA_POOLS.wtcoinUsdc }),
  binding({ marketId: "base-cbbtc-kibble", routeId: "kibble-weth-cbbtc", poolIds: Object.freeze(["uniswap-kibble-weth-30bp", "aerodrome-weth-cbbtc-dynamic"]), vaultAddress: "0x11455f9Fdc04f8E311F80Ca5512aa639864fbB32", sourcePoolAddress: "0x57a7A9A089Ad233001B8956b64De8E8D302E4Efa", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.kibbleWeth, intermediateToken: "0x4200000000000000000000000000000000000006", secondPool: BASE_SLIPSTREAM_POOLS["0x70acdf2ad0bf2402c957154f944c19ef4e1cbae1"] }),
  binding({ marketId: "base-mcade-weth", routeId: "aerodrome-classic-30bp", vaultAddress: "0x6cf7164b93b1f99aa2045918fe4f23961ac81a5f", sourcePoolAddress: "0x6fae4c404be7bdd12492385498f8c6e5177e4532", depositTokenIndex: 1, pool: BASE_SOLIDLY_PAIRS.mcadeWeth, entrySwap: true }),
  binding({ marketId: "base-kibble-cbbtc", routeId: "kibble-weth-cbbtc", poolIds: Object.freeze(["aerodrome-weth-cbbtc-dynamic", "uniswap-kibble-weth-30bp"]), vaultAddress: "0xc0d1d82ddd6fed7e226f9b6144050a7c67fe6034", sourcePoolAddress: "0x57a7A9A089Ad233001B8956b64De8E8D302E4Efa", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x70acdf2ad0bf2402c957154f944c19ef4e1cbae1"], intermediateToken: "0x4200000000000000000000000000000000000006", secondPool: BASE_UNISWAP_ROUTER02_POOLS.kibbleWeth, entrySwap: true }),
  binding({ marketId: "base-kibble-usdc", routeId: "uniswap-100bp", vaultAddress: "0x63677f49d31f57e171ebc9d68987b45088792615", sourcePoolAddress: "0xCd280042F629FA2384179911f9Cb1F932b9F26C8", depositTokenIndex: 0, pool: BASE_UNISWAP_ROUTER02_POOLS.usdcKibble, entrySwap: true }),
  binding({ marketId: "base-tibbir-weth", routeId: "aerodrome-25bp", vaultAddress: "0xa8afd87084666453b102811aeefd5600d89b5532", sourcePoolAddress: "0xB3f0828eB3375B609b49E9Fb959472a29cD6E49a", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x0e4409f7a8eba3213f336daf608985302e79328c"], entrySwap: true }),
  binding({ marketId: "base-wolf-weth", routeId: "uniswap-1bp", vaultAddress: "0x20b233c5a1290d989765ba1dbde2f73326d6c3d6", sourcePoolAddress: "0x363D5FAaEA0cdd277f8F7E6578dcEfbFB4A17520", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.wolfWeth, entrySwap: true }),
  binding({ marketId: "base-wtcoin-usdc", routeId: "aerodrome-30bp", vaultAddress: "0x51baea1286621bb7bf90154b28bc594612958524", sourcePoolAddress: "0xab5d32fF95b58bD5e77De08738a391973eE88C81", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x4618dfcbc52d9fbcd45ec4a65fc61b5da57ad205"], entrySwap: true }),
  binding({ marketId: "base-wtcoin-usdc-aerodrome-v2", routeId: "hydrex-dynamic", vaultAddress: "0x62527caa46e0e781b4ff797cdcb1a08a0e44bf16", sourcePoolAddress: "0x4618dFcbC52d9fbCd45Ec4A65fc61B5DA57Ad205", depositTokenIndex: 0, pool: BASE_ALGEBRA_POOLS.wtcoinUsdc, entrySwap: true }),
  binding({ marketId: "base-lfi-usdc", routeId: "aerodrome-new-95bp", vaultAddress: "0x4b16ceee075d7e76229480fe7b901e9cdd9035ac", sourcePoolAddress: "0x53ab4c60ff04b782F630A8685af95404f099aAFD", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0x8343c68279587498526114e6385f0a87f248e0d9"], entrySwap: true }),
  binding({ marketId: "base-wtmstr-cbbtc", routeId: "cbbtc-usdc-wtmstr", poolIds: Object.freeze(["uniswap-cbbtc-usdc-5bp", "hydrex-usdc-wtmstr-30bp"]), vaultAddress: "0x47fc06fc7727bd9d9d33241ed49d96fd6f63f7ca", sourcePoolAddress: "0x37077D100b369Ab48c9e6B7b21c15eee4fDF9923", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.cbbtcUsdc, intermediateToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", secondPool: BASE_ALGEBRA_POOLS.usdcWtmstr, entrySwap: true }),
  binding({ marketId: "base-zen-usdc", routeId: "uniswap-30bp", vaultAddress: "0xf69b6d0c9ce3b50e04f82739f9f1ac7c173b318c", sourcePoolAddress: "0x415233bF9B9156d4f777d580E67C0a4e398A84C3", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.zenUsdc, entrySwap: true }),
  binding({ marketId: "base-dextf-weth", routeId: "aerodrome-30bp", vaultAddress: "0xba1e7e092b6a02d6b0b6ea822b5bd1255f438756", sourcePoolAddress: "0xc3f617c8a3da6d286c8f97af946a8f293632c852", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0x5f198375776642b495af7c4cef69b9b6e9246f8a"], entrySwap: true }),
  binding({ marketId: "base-brett-weth", routeId: "uniswap-100bp", vaultAddress: "0x65d1ecc41b59f6e3b8952bbb7eb73ae4cd6b0cd4", sourcePoolAddress: "0xa4B2401DBBF97E3fbda6fB4eF3F4B7A37069232B", depositTokenIndex: 1, pool: BASE_UNISWAP_ROUTER02_POOLS.brettWeth, entrySwap: true }),
  binding({ marketId: "base-frxusd-brz", routeId: "aerodrome-new-5bp", vaultAddress: "0x80cbb36f48fad69069a3b93989eee3bad8f3f103", sourcePoolAddress: "0x29262772a1a99f180aC2e70093954CF4adf3CD85", depositTokenIndex: 0, pool: BASE_SLIPSTREAM_POOLS["0xa12bbffba09f0fc166b5e3c4c166b2cc136781ca"], entrySwap: true }),
  binding({ marketId: "base-brz-frxusd", routeId: "aerodrome-new-5bp", vaultAddress: "0xb45923b18b779040998665f504d4d4b7b90b0fdc", sourcePoolAddress: "0x29262772a1a99f180aC2e70093954CF4adf3CD85", depositTokenIndex: 1, pool: BASE_SLIPSTREAM_POOLS["0xa12bbffba09f0fc166b5e3c4c166b2cc136781ca"] }),
  binding({ marketId: "base-usdc-hydx", routeId: "hydrex-classic-18bp", vaultAddress: "0xff8b29e9f536f9a43da7868011b7b667fa8d73f7", sourcePoolAddress: "0x51f0B932855986B0E621c9D4DB6Eee1f4644D3D2", depositTokenIndex: 1, pool: BASE_SOLIDLY_PAIRS.hydxUsdc }),
  binding({ marketId: "base-virtual-ceo", routeId: "uniswap-v2-30bp-taxed", vaultAddress: "0x26d48a1695c7e23b68798f086c93fb5431deaeaf", sourcePoolAddress: "0x0829f78f95f593d1fce6318e3f038fa27e13a920", depositTokenIndex: 0, pool: BASE_TAXED_UNISWAP_V2_PAIRS.virtualCeo }),
]);

const HYPEREVM_BINDINGS = Object.freeze([
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdc-whype-nest-a81d0a", routeId: "prjx-usdc-whype-500p-259285", vaultAddress: "0xb792f94ed56ed0ba163e5ba139e2bd0029a81d0a", sourcePoolAddress: "0xBE512f5881b85c48D9C17BC5bb2bE047d156D696", depositTokenIndex: 1, pool: PRJX_POOLS.usdcWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-usdc-nest-37e02f", routeId: "prjx-usdc-whype-500p-259285", vaultAddress: "0x71b7da3a4f9a5964f34d997faa72eb7ac037e02f", sourcePoolAddress: "0xBE512f5881b85c48D9C17BC5bb2bE047d156D696", depositTokenIndex: 0, pool: PRJX_POOLS.usdcWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-khype-whype-nest-16744d", routeId: "prjx-khype-whype-100p-facb91", vaultAddress: "0x211cbfbd817c6dc0e7c03429ebb8d8783f16744d", sourcePoolAddress: "0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6", depositTokenIndex: 1, pool: PRJX_POOLS.khypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-ubtc-nest-04abb4", routeId: "prjx-ubtc-whype-3000p-b92525", vaultAddress: "0xcde75a121bb461e89eddd05958fc2cd33504abb4", sourcePoolAddress: "0xCd238eAfAdB112515910f8D09D94A90AC8C180Fe", depositTokenIndex: 0, pool: PRJX_POOLS.ubtcWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-ubtc-whype-nest-c45824", routeId: "prjx-ubtc-whype-3000p-b92525", vaultAddress: "0x2153c7eb4717bd2f3a6223c69c7a60cf21c45824", sourcePoolAddress: "0xCd238eAfAdB112515910f8D09D94A90AC8C180Fe", depositTokenIndex: 1, pool: PRJX_POOLS.ubtcWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-khype-nest-ee2519", routeId: "prjx-khype-whype-100p-facb91", vaultAddress: "0x66132f1ca4f4c32d81ff8e9f20fae2d8d2ee2519", sourcePoolAddress: "0xA83D60b1a9CA6Dd1d0D2d9275c700114F2F3a8d6", depositTokenIndex: 0, pool: PRJX_POOLS.khypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-usdt0-nest-3ab52d", routeId: "prjx-usdt0-whype-500p-bfb57d", vaultAddress: "0xea2287ae6eba2a02230e3c6599c29f06243ab52d", sourcePoolAddress: "0x20e6E73C91a29d21BdE672562a4B16649D66623E", depositTokenIndex: 0, pool: PRJX_POOLS.usdt0Whype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-usdt0-hyperswap-e7165d", routeId: "prjx-usdt0-whype-500p-bfb57d", vaultAddress: "0xff61bf09b49554b22b254e2105a7b56ff3e7165d", sourcePoolAddress: "0x56aBfaf40F5B7464e9cC8cFF1af13863D6914508", depositTokenIndex: 0, pool: PRJX_POOLS.usdt0Whype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdt0-whype-nest-6caf3f", routeId: "prjx-usdt0-whype-500p-bfb57d", vaultAddress: "0x37609fc6580396c4c7d2ff1c5cec8732d56caf3f", sourcePoolAddress: "0x20e6E73C91a29d21BdE672562a4B16649D66623E", depositTokenIndex: 1, pool: PRJX_POOLS.usdt0Whype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-kntq-nest-0e6058", routeId: "prjx-kntq-whype-10000p-fc12c5", vaultAddress: "0x689efae47b0d7e82b349017ac490a1cbaf0e6058", sourcePoolAddress: "0xC8e5EE73b80bb3f6c9b5348771De8217aBD412E7", depositTokenIndex: 1, pool: PRJX_POOLS.kntqWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdt0-whype-hyperswap-c7abe9", routeId: "prjx-usdt0-whype-500p-bfb57d", vaultAddress: "0x7bb122c652ff7b9c7c88e447cee91cb4ecc7abe9", sourcePoolAddress: "0x56aBfaf40F5B7464e9cC8cFF1af13863D6914508", depositTokenIndex: 1, pool: PRJX_POOLS.usdt0Whype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-nest-nest-f5b104", routeId: "nest-nest-whype-20000p-005538", vaultAddress: "0x6bd209f208d58f1db5497ec49d14bf9945f5b104", sourcePoolAddress: "0x535F30F50eBDa33575242C38B976E681D13db6Fa", depositTokenIndex: 1, pool: HYPEREVM_SOLIDLY_PAIRS.nestWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-wsthype-whype-nest-2748c9", routeId: "kittenswap-wsthype-whype-100p-e9bbe8", vaultAddress: "0xddff622393134b17c3e51c97bfc211e04b2748c9", sourcePoolAddress: "0x728C8E4E89472B96Bd2B830438E0CB458F141db9", depositTokenIndex: 1, pool: HYPEREVM_SOLIDLY_PAIRS.wstHypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-wsthype-nest-2271c4", routeId: "kittenswap-wsthype-whype-100p-e9bbe8", vaultAddress: "0x9f45906d230f423d7aa41aab6d80bce06a2271c4", sourcePoolAddress: "0x728C8E4E89472B96Bd2B830438E0CB458F141db9", depositTokenIndex: 0, pool: HYPEREVM_SOLIDLY_PAIRS.wstHypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-lhype-hyperswap-772c8f", routeId: "unknown-lhype-whype-200p-7b67bf", vaultAddress: "0x6365b1d514342015ce623e488bf74af4a8772c8f", sourcePoolAddress: "0x7Db294F26c753ce4FA54A1577aeF7f837ea91fDC", depositTokenIndex: 0, pool: HYPEREVM_SOLIDLY_PAIRS.lHypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdc-usdt0-nest-abb150", routeId: "ramses-usdt0-usdc-23p-04e63e", vaultAddress: "0x211506d0292d9a82123dd012723ac02599abb150", sourcePoolAddress: "0x613bC619741354a6171692B04228C9640373e54b", depositTokenIndex: 0, pool: HYPEREVM_RAMSES_POOL }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdt0-usdc-nest-80cce9", routeId: "ramses-usdt0-usdc-23p-04e63e", vaultAddress: "0x484ca9ea7302e2dd8cf27902d12349575480cce9", sourcePoolAddress: "0x613bC619741354a6171692B04228C9640373e54b", depositTokenIndex: 1, pool: HYPEREVM_RAMSES_POOL }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdc-usdt0-hyperswap-75ab2d", routeId: "ramses-usdt0-usdc-23p-04e63e", vaultAddress: "0x2b692671db43e7d6d4aa2b520018f5401175ab2d", sourcePoolAddress: "0x55443b2A8Ee28dc35172d9e7D8982b4282415356", depositTokenIndex: 0, pool: HYPEREVM_RAMSES_POOL }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-khype-whype-hyperswap-ca90dc", routeId: "nest-khype-whype-100p-f3a8d6", vaultAddress: "0x9513659732ee6aa78dfa2e285a3f3c407cca90dc", sourcePoolAddress: "0x5Cbe810071DE393de35e574Fb2830E16dA794bab", depositTokenIndex: 1, pool: HYPEREVM_ALGEBRA_POOLS.kHypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-whype-khype-hyperswap-4a885d", routeId: "nest-khype-whype-100p-f3a8d6", vaultAddress: "0x6611f7b027a9855ad7ca7dfad091ea7e684a885d", sourcePoolAddress: "0x5Cbe810071DE393de35e574Fb2830E16dA794bab", depositTokenIndex: 0, pool: HYPEREVM_ALGEBRA_POOLS.kHypeWhype }),
  binding({ deployment: HYPEREVM_DEPLOYMENT, marketId: "hyperevm-usdc-nest-nest-c987d1", routeId: "nest-nest-whype-20000p-3db6fa+prjx-usdc-whype-500p-259285", poolIds: Object.freeze(["nest-nest-whype-20000p-3db6fa", "prjx-usdc-whype-500p-259285"]), vaultAddress: "0xd7a533a6f10e09548132316de3735b9957c987d1", sourcePoolAddress: "0xdb544D63D32D9f3E52FF3A8BfE2A374DF0463F8D", depositTokenIndex: 1, pool: HYPEREVM_ALGEBRA_POOLS.nestWhype, intermediateToken: "0x5555555555555555555555555555555555555555", secondPool: PRJX_POOLS.usdcWhype }),
]);

const ETHEREUM_BINDINGS = Object.freeze([
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-wnxm-ichi9", routeId: "sushi-ichi9-weth-30bp+uniswap-wnxm-weth-30bp", poolIds: Object.freeze(["sushi-ichi9-weth-30bp", "uniswap-wnxm-weth-30bp"]), vaultAddress: "0xd3fed75d934ab824ff7fecd0f8a70f204e61769b", sourcePoolAddress: "0x0002e63328169d7feea121f1e32e4f620abf0352", depositTokenIndex: 0, pool: UNISWAP_ETHEREUM_POOLS.sushiIchi9Weth, intermediateToken: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", secondPool: UNISWAP_ETHEREUM_POOLS.wnxmWeth }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-weth-sweth", routeId: "uniswap-weth-sweth-5bp", vaultAddress: "0xd0dcef57dd0f196dd549a3c56332166c2f2ded4b", sourcePoolAddress: "0x6db0f81db2c3b2a85a802d511577d8522d0d8c14", depositTokenIndex: 0, pool: UNISWAP_ETHEREUM_POOLS.wethSweth }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-usdt-mpdao", routeId: "uniswap-mpdao-weth-100bp-source+uniswap-weth-usdt-30bp", poolIds: Object.freeze(["uniswap-mpdao-weth-100bp-source", "uniswap-weth-usdt-30bp"]), vaultAddress: "0xb8facc364eb27d740e05265b4dbdc62a2bf5c3d6", sourcePoolAddress: "0x31861636f7eaf26c639c7e2fbfed258e760f0f2a", depositTokenIndex: 1, pool: UNISWAP_ETHEREUM_POOLS.mpdaoWeth, intermediateToken: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", secondPool: UNISWAP_ETHEREUM_POOLS.wethUsdt }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-weth-blb", routeId: "pancake-blb-usdc-100bp+uniswap-usdc-weth-5bp", poolIds: Object.freeze(["pancake-blb-usdc-100bp", "uniswap-usdc-weth-5bp"]), vaultAddress: "0x0414055f84cb5510c3adaff7a9f98e401159e0ab", sourcePoolAddress: "0x6fd5029ba47ba8dbee130da71e2546b5c96b4b12", depositTokenIndex: 1, pool: UNISWAP_ETHEREUM_POOLS.pancakeBlbUsdc, intermediateToken: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", secondPool: UNISWAP_ETHEREUM_POOLS.usdcWeth }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-ausd-usdt", routeId: "uniswap-ausd-usdt-1bp", vaultAddress: "0x2e39d3dabf280e51a5fb20983ae68884e5ebae2a", sourcePoolAddress: "0xe56f322182834d4b9bc7e39d4e0f2863c19d07c6", depositTokenIndex: 0, pool: UNISWAP_ETHEREUM_POOLS.ausdUsdt }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-wbtc-ichi9", routeId: "sushi-ichi9-weth-30bp+uniswap-wbtc-weth-30bp", poolIds: Object.freeze(["sushi-ichi9-weth-30bp", "uniswap-wbtc-weth-30bp"]), vaultAddress: "0xef88913c674a9ca1e79b3986e4b222f3e75c7d05", sourcePoolAddress: "0x6800c4e46091f9f3a100d1a97a892ef3db61954c", depositTokenIndex: 0, pool: UNISWAP_ETHEREUM_POOLS.sushiIchi9Weth, intermediateToken: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", secondPool: UNISWAP_ETHEREUM_POOLS.wbtcWeth }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-usdc-ichi18", routeId: "uniswap-ichi18-wbtc-30bp+uniswap-wbtc-usdc-30bp", poolIds: Object.freeze(["uniswap-ichi18-wbtc-30bp", "uniswap-wbtc-usdc-30bp"]), vaultAddress: "0x683f081dbc729dbd34abac708fa0b390d49f1c39", sourcePoolAddress: "0x8f0350c8be74b4cb0458cbf04d16753000fda9d0", depositTokenIndex: 1, pool: UNISWAP_ETHEREUM_POOLS.ichi18Wbtc, intermediateToken: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", secondPool: UNISWAP_ETHEREUM_POOLS.wbtcUsdc }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-weth-mpdao", routeId: "uniswap-mpdao-usdt-100bp-source+uniswap-weth-usdt-30bp", poolIds: Object.freeze(["uniswap-mpdao-usdt-100bp-source", "uniswap-weth-usdt-30bp"]), vaultAddress: "0x9bfe5cd9c421f9fd0dea92ef84406eab2f19f51e", sourcePoolAddress: "0xc526429c000df97ac0782384b90698b352d13d20", depositTokenIndex: 1, pool: UNISWAP_ETHEREUM_POOLS.mpdaoUsdt, intermediateToken: "0xdAC17F958D2ee523a2206206994597C13D831ec7", secondPool: UNISWAP_ETHEREUM_POOLS.wethUsdt }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-weth-usdt", routeId: "uniswap-weth-usdt-30bp", vaultAddress: "0x352984dbf1ef87c0840bd48043021ffec2fcaced", sourcePoolAddress: "0x6ca298d2983ab03aa1da7679389d955a4efee15c", depositTokenIndex: 0, pool: UNISWAP_ETHEREUM_POOLS.wethUsdt }),
  binding({ deployment: ETHEREUM_DEPLOYMENT, marketId: "ethereum-weth-dextf", routeId: "uniswap-v2-dextf-weth-30bp", vaultAddress: "0x0c129441c355535ca25da1f427346f78ce700ffa", sourcePoolAddress: "0xe9c761b372a9e98c966baac334a05fc8c12771b3", depositTokenIndex: 1, pool: UNISWAP_ETHEREUM_POOLS.dextfWethV2 }),
]);

const BINDINGS = Object.freeze([
  ...BASE_BINDINGS,
  ...HYPEREVM_BINDINGS,
  ...ETHEREUM_BINDINGS,
]);

const BINDINGS_BY_KEY = new Map(
  BINDINGS.map((entry) => [
    `${entry.marketId}:${entry.routeId}:morpho`,
    entry,
  ]),
);

function sameAddress(left, right) {
  return getAddress(left) === getAddress(right);
}

function bindingFor({ spec, selected }) {
  return BINDINGS_BY_KEY.get(
    `${spec?.id}:${selected?.route?.id}:${selected?.funding?.id}`,
  );
}

function samePoolIds(actual, expected) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    actual.every((poolId, index) => poolId === expected[index])
  );
}

export function supportsMorphoV3Candidate({ spec, selected }) {
  const reviewed = bindingFor({ spec, selected });
  if (!reviewed) return false;
  return (
    spec.chainId === reviewed.chainId &&
    (spec.strategy?.kind === "entry-swap") === reviewed.entrySwap &&
    spec.vaultSpec?.expectedDepositTokenIndex === reviewed.depositTokenIndex &&
    sameAddress(spec.vaultSpec?.vaultAddress, reviewed.vaultAddress) &&
    sameAddress(spec.vaultSpec?.sourcePoolAddress, reviewed.sourcePoolAddress) &&
    selected.funding?.protocol === "morpho" &&
    selected.funding?.feeBps === 0 &&
    sameAddress(selected.funding?.lenderAddress, reviewed.morphoAddress) &&
    samePoolIds(selected.route?.poolIds, reviewed.poolIds) &&
    reviewed.poolIds.every((poolId, index) =>
      spec.exitPools?.some(
        (pool) =>
          pool.id === poolId &&
          sameAddress(
            pool.poolAddress,
            index === 0
              ? reviewed.exitPoolAddress
              : reviewed.secondExitPoolAddress,
          ),
      ),
    )
  );
}

export function morphoV3ExecutorConfiguration({ spec, selected }) {
  const reviewed = bindingFor({ spec, selected });
  if (!reviewed || !supportsMorphoV3Candidate({ spec, selected })) {
    throw new Error(
      `no reviewed Morpho/V3 executor binding for ${spec?.id ?? "unknown"}/${selected?.route?.id ?? "unknown"}`,
    );
  }
  return Object.freeze({
    expectedChainId: reviewed.chainId,
    expectedMorphoCodeHash: reviewed.expectedMorphoCodeHash,
    expectedExitPoolCodeHash: reviewed.expectedExitPoolCodeHash,
    expectedExitRouterCodeHash: reviewed.expectedExitRouterCodeHash,
    expectedSecondExitPoolCodeHash: reviewed.expectedSecondExitPoolCodeHash,
    expectedSecondExitRouterCodeHash:
      reviewed.expectedSecondExitRouterCodeHash,
    vaultAddress: reviewed.vaultAddress,
    depositTokenIndex: reviewed.depositTokenIndex,
    entrySwap: reviewed.entrySwap,
    exitProtocol: reviewed.exitProtocol,
    expectedExitRouteKey: reviewed.expectedExitRouteKey,
    exitIntermediateToken: reviewed.exitIntermediateToken,
    secondExitProtocol: reviewed.secondExitProtocol,
    expectedSecondExitRouteKey: reviewed.expectedSecondExitRouteKey,
    sourcePoolAddress: reviewed.sourcePoolAddress,
    morphoAddress: reviewed.morphoAddress,
    exitPoolAddress: reviewed.exitPoolAddress,
    exitRouterAddress: reviewed.exitRouterAddress,
    secondExitPoolAddress: reviewed.secondExitPoolAddress,
    secondExitRouterAddress: reviewed.secondExitRouterAddress,
  });
}

export function morphoV3ExecutorArtifactName({ spec, selected }) {
  const reviewed = bindingFor({ spec, selected });
  if (!reviewed || !supportsMorphoV3Candidate({ spec, selected })) {
    throw new Error(
      `no reviewed Morpho/V3 executor binding for ${spec?.id ?? "unknown"}/${selected?.route?.id ?? "unknown"}`,
    );
  }
  if (reviewed.chainId !== 999) return DEFAULT_EXECUTOR_ARTIFACT;
  if (reviewed.exitProtocol === 0 || reviewed.exitProtocol === 1) {
    return HYPEREVM_ROUTER_EXECUTOR_ARTIFACT;
  }
  if (reviewed.exitProtocol === 3) {
    return HYPEREVM_SOLIDLY_EXECUTOR_ARTIFACT;
  }
  if (reviewed.exitProtocol === 5) {
    return reviewed.secondExitPoolAddress === ZERO_ADDRESS
      ? HYPEREVM_ALGEBRA_EXECUTOR_ARTIFACT
      : HYPEREVM_ALGEBRA_TWO_HOP_EXECUTOR_ARTIFACT;
  }
  throw new Error(`unsupported HyperEVM exit protocol ${reviewed.exitProtocol}`);
}

export const MORPHO_V3_EXECUTOR_BINDINGS = BINDINGS;
