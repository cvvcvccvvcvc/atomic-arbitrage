const S = "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38";
const USDC = "0x29219dd400f2Bf60E5a23d13Be72B486D4038894";
const WETH = "0x50c42dEAcD8Fc9773493ED674b675bE577f2634b";
const STS = "0xE5DA20F15420aD15DE0fa650600aFc998bbE3955";
const WBTC = "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c";
const SCUSD = "0xd3DCe716f3eF535C5Ff8d041c1A41C3bd89b97aE";
const OS = "0xb1e25689D55734FD3ffFc939c4C3Eb52DFf8A794";

const SHARED_SILO_PROXY_HASH =
  "0xc0e25a4c4963d65b42b5431e1ec9f047946dc83d2e19477ee2dbe6fa25eb25d3";
const SHARED_SILO_IMPLEMENTATION =
  "0xcfbebcf6bc36f631cbb1011633ffc014db3db22d";
const SHARED_SILO_IMPLEMENTATION_HASH =
  "0x628c4c9e977e3e07d5a4038c365a3b3faf62f026b10fda1b733adb9223d1af14";

function silo({ id, lenderAddress, assetAddress, proxyCodeHash = SHARED_SILO_PROXY_HASH,
  implementationAddress = SHARED_SILO_IMPLEMENTATION,
  implementationCodeHash = SHARED_SILO_IMPLEMENTATION_HASH }) {
  return Object.freeze({
    id,
    protocol: "silo-v2-erc3156",
    lenderAddress,
    assetAddress,
    expectedFeeBps: 0,
    proxyCodeHash,
    implementationAddress,
    implementationCodeHash,
  });
}

export const SONIC_SILO_LENDERS = Object.freeze([
  silo({ id: "silo-ws", lenderAddress: "0xf55902DE87Bd80c6a35614b48d7f8B612a083C12", assetAddress: S }),
  silo({ id: "silo-usdc", lenderAddress: "0x322e1d5384aa4ED66AeCa770B95686271de61dc3", assetAddress: USDC }),
  silo({ id: "silo-sts", lenderAddress: "0xF03c5b0CCbC4840AA2A0c896DC56ca79E75D1879", assetAddress: STS }),
  silo({
    id: "silo-weth",
    lenderAddress: "0x427514a905fa6bEaed9A36E308Fcfa06cE54e95b",
    assetAddress: WETH,
    proxyCodeHash: "0x2e95eeb1d08f520745559e3d46af54feea9727d221351d29b5af2002dfe41140",
    implementationAddress: "0x85b0273b0b415f9e28b9ce820240f4aa097f2a29",
    implementationCodeHash: "0xa75535506fc1b46fb1156b28186a8ce269dd7ea89b710bb085da87c714524a50",
  }),
  silo({ id: "silo-scusd", lenderAddress: "0xe6605932e4a686534D19005BB9dB0FBA1F101272", assetAddress: SCUSD }),
  silo({
    id: "silo-os",
    lenderAddress: "0x9D89CF7636A11b209865d99792d9e20a5E8BEf21",
    assetAddress: OS,
    proxyCodeHash: "0xb2917db227da2e2885e205f0bb14627e47053f55e7262e4d4e281c9478b2b67a",
    implementationAddress: "0x435ab368f5fcccc71554f4a8ac5f5b922bc4dc06",
    implementationCodeHash: "0x9aeb9384063dde3ae6e324915f0780c385f0df1570a017c94928d10a15a08e11",
  }),
  silo({ id: "silo-wbtc", lenderAddress: "0xB0f7931C300097C462f2C8568750D1C496F62205", assetAddress: WBTC }),
]);

const BALANCER_VAULT = "0xBA12222222228d8Ba445958a75a0704d566BF2C8";
const AAVE_POOL = "0x5362dBb1e601abF3a4c14c22ffEdA64042E5eAA3";

export const SONIC_SHARED_FLASH_LENDERS = Object.freeze([
  ...[USDC, WETH, STS, S, WBTC, SCUSD].map((assetAddress) => Object.freeze({
    id: `balancer-${assetAddress.toLowerCase()}`,
    protocol: "balancer-v2",
    lenderAddress: BALANCER_VAULT,
    assetAddress,
    expectedFeeBps: 3,
  })),
  ...[USDC, WETH, STS, S].map((assetAddress) => Object.freeze({
    id: `aave-${assetAddress.toLowerCase()}`,
    protocol: "aave-v3",
    lenderAddress: AAVE_POOL,
    assetAddress,
    expectedFeeBps: 5,
  })),
]);

export const SONIC_FLASH_LENDERS = Object.freeze([
  ...SONIC_SILO_LENDERS,
  ...SONIC_SHARED_FLASH_LENDERS,
]);

