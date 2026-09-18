import {
  Interface,
  ZeroAddress,
  getAddress,
  solidityPackedKeccak256,
} from "ethers";

import { calculateAlgebraNftFeeAccrual } from "../../domain/algebraNftFeeAccrual.js";
import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const VAULT_INTERFACE = new Interface([
  "function ichiVaultFactory() view returns(address)",
  "function basePositionId() view returns(uint256)",
  "function limitPositionId() view returns(uint256)",
  "function ammFeeRecipient() view returns(address)",
  "function farmingContract() view returns(address)",
  "function getEffectiveBaseFee() view returns(uint256)",
]);
const FACTORY_INTERFACE = new Interface([
  "function nftManager() view returns(address)",
  "function ammFee() view returns(uint256)",
]);
const ADDRESS_POSITION_INTERFACE = new Interface([
  "function positions(bytes32 key) view returns(uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);
const STANDARD_POOL_INTERFACE = new Interface([
  "function slot0() view returns(uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
  "function feeGrowthGlobal0X128() view returns(uint256)",
  "function feeGrowthGlobal1X128() view returns(uint256)",
  "function ticks(int24 tick) view returns(uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128)",
]);
const VELODROME_POOL_INTERFACE = new Interface([
  "function slot0() view returns(uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, bool unlocked)",
  "function feeGrowthGlobal0X128() view returns(uint256)",
  "function feeGrowthGlobal1X128() view returns(uint256)",
  "function ticks(int24 tick) view returns(uint128 liquidityGross, int128 liquidityNet, int128 stakedLiquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128)",
]);
const VELODROME_MANAGER_INTERFACE = new Interface([
  "function positions(uint256 tokenId) view returns(uint96 nonce, address operator, address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);

function request(target, interface_, functionName, args = []) {
  return { target, interface: interface_, functionName, args };
}

function requireAddress(label, actual, expected) {
  if (getAddress(actual) !== getAddress(expected)) {
    throw new Error(`${label} mismatch: expected ${expected}, received ${actual}`);
  }
}

function poolInterface(poolStyle) {
  if (
    poolStyle === "pancake-v3" ||
    poolStyle === "equalizer-v3" ||
    poolStyle === "uniswap-v3"
  ) {
    return STANDARD_POOL_INTERFACE;
  }
  if (poolStyle === "aerodrome-slipstream") return VELODROME_POOL_INTERFACE;
  throw new TypeError(`unsupported standard V3 pool style ${poolStyle}`);
}

function normalizeModel(model) {
  if (
    !model ||
    (model.type !== "standard-v3-address" &&
      model.type !== "standard-v3-nft")
  ) {
    throw new TypeError("unsupported standard V3 fee-accrual model");
  }
  return Object.freeze({
    ...model,
    vaultFactoryAddress: getAddress(model.vaultFactoryAddress),
    ...(model.nftManagerAddress
      ? { nftManagerAddress: getAddress(model.nftManagerAddress) }
      : {}),
    ...(model.expectedFarmingContract
      ? { expectedFarmingContract: getAddress(model.expectedFarmingContract) }
      : {}),
  });
}

/** Matches Uniswap V3 PositionKey.compute. */
export function standardV3PositionKey(owner, tickLower, tickUpper) {
  return solidityPackedKeccak256(
    ["address", "int24", "int24"],
    [getAddress(owner), tickLower, tickUpper],
  );
}

function principal(position, sqrtPriceX96) {
  return amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    position.liquidity,
  );
}

function uniqueTicks(positions) {
  return [
    ...new Set(
      positions.flatMap(({ tickLower, tickUpper }) => [tickLower, tickUpper]),
    ),
  ];
}

async function loadPoolFeeEvidence({
  provider,
  sourcePoolAddress,
  poolStyle,
  positions,
  blockTag,
  quoteOrigin,
  multicallAddress,
}) {
  const iface = poolInterface(poolStyle);
  const ticks = uniqueTicks(positions);
  const reads = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: [
      request(sourcePoolAddress, iface, "slot0"),
      request(sourcePoolAddress, iface, "feeGrowthGlobal0X128"),
      request(sourcePoolAddress, iface, "feeGrowthGlobal1X128"),
      ...ticks.map((tick) => request(sourcePoolAddress, iface, "ticks", [tick])),
    ],
  });
  const outsideOffset = poolStyle === "aerodrome-slipstream" ? 3 : 2;
  return Object.freeze({
    slot0: reads[0],
    totalFeeGrowth0Token: BigInt(reads[1][0]),
    totalFeeGrowth1Token: BigInt(reads[2][0]),
    ticks: new Map(
      ticks.map((tick, index) => [
        tick,
        Object.freeze({
          outerFeeGrowth0Token: BigInt(reads[index + 3][outsideOffset]),
          outerFeeGrowth1Token: BigInt(reads[index + 3][outsideOffset + 1]),
        }),
      ]),
    ),
  });
}

function requireMatchingPoolState(snapshot, evidence) {
  if (
    BigInt(evidence.slot0.sqrtPriceX96) !== snapshot.sqrtPriceX96 ||
    Number(evidence.slot0.tick) !== snapshot.spotTick
  ) {
    throw new Error("standard V3 fee-growth state has a different pool price");
  }
  if (!evidence.slot0.unlocked) throw new Error("source pool is locked");
}

function calculate(snapshot, feeAccrual, evidence, fees) {
  requireMatchingPoolState(snapshot, evidence);
  return calculateAlgebraNftFeeAccrual({
    currentTick: snapshot.spotTick,
    totalFeeGrowth0Token: evidence.totalFeeGrowth0Token,
    totalFeeGrowth1Token: evidence.totalFeeGrowth1Token,
    ticks: evidence.ticks,
    positions: feeAccrual.positions,
    ...fees,
  });
}

function applyAddressEvidence(snapshot, feeAccrual, evidence) {
  const result = calculate(snapshot, feeAccrual, evidence, {
    ammFee: 0n,
    baseFee: 0n,
    hasAmmFeeRecipient: false,
  });
  const withFees = (position, positionFees) =>
    Object.freeze({
      ...position,
      tokensOwed0: positionFees.grossFee0,
      tokensOwed1: positionFees.grossFee1,
    });
  const basePosition = withFees(snapshot.basePosition, result.positionFees[0]);
  const limitPosition = withFees(snapshot.limitPosition, result.positionFees[1]);
  const base = principal(basePosition, snapshot.sqrtPriceX96);
  const limit = principal(limitPosition, snapshot.sqrtPriceX96);
  return Object.freeze({
    ...snapshot,
    free0: feeAccrual.rawFree0,
    free1: feeAccrual.rawFree1,
    total0:
      feeAccrual.rawFree0 +
      base.amount0 +
      limit.amount0 +
      basePosition.tokensOwed0 +
      limitPosition.tokensOwed0,
    total1:
      feeAccrual.rawFree1 +
      base.amount1 +
      limit.amount1 +
      basePosition.tokensOwed1 +
      limitPosition.tokensOwed1,
    basePosition,
    limitPosition,
    feeAccrual: Object.freeze({
      ...feeAccrual,
      grossFee0: result.grossFee0,
      grossFee1: result.grossFee1,
    }),
    feeAccrualDirty: false,
  });
}

function applyNftEvidence(snapshot, feeAccrual, evidence) {
  const result = calculate(snapshot, feeAccrual, evidence, {
    ammFee: feeAccrual.ammFee,
    baseFee: feeAccrual.baseFee,
    hasAmmFeeRecipient: feeAccrual.hasAmmFeeRecipient,
  });
  const basePosition = Object.freeze({
    ...snapshot.basePosition,
    tokensOwed0: 0n,
    tokensOwed1: 0n,
  });
  const limitPosition = Object.freeze({
    ...snapshot.limitPosition,
    tokensOwed0: 0n,
    tokensOwed1: 0n,
  });
  const free0 = feeAccrual.rawFree0 + result.retainedFee0;
  const free1 = feeAccrual.rawFree1 + result.retainedFee1;
  const base = principal(basePosition, snapshot.sqrtPriceX96);
  const limit = principal(limitPosition, snapshot.sqrtPriceX96);
  return Object.freeze({
    ...snapshot,
    free0,
    free1,
    total0: free0 + base.amount0 + limit.amount0,
    total1: free1 + base.amount1 + limit.amount1,
    basePosition,
    limitPosition,
    feeAccrual: Object.freeze({
      ...feeAccrual,
      grossFee0: result.grossFee0,
      grossFee1: result.grossFee1,
      retainedFee0: result.retainedFee0,
      retainedFee1: result.retainedFee1,
    }),
    feeAccrualDirty: false,
  });
}

function addressPosition(id, raw, expected) {
  if (
    BigInt(raw.liquidity) !== expected.liquidity ||
    BigInt(raw.tokensOwed0) !== expected.tokensOwed0 ||
    BigInt(raw.tokensOwed1) !== expected.tokensOwed1
  ) {
    throw new Error(`standard V3 position ${id} does not match the ICHI Vault`);
  }
  return Object.freeze({
    id,
    tickLower: expected.tickLower,
    tickUpper: expected.tickUpper,
    liquidity: expected.liquidity,
    feeGrowthInside0LastX128: BigInt(raw.feeGrowthInside0LastX128),
    feeGrowthInside1LastX128: BigInt(raw.feeGrowthInside1LastX128),
    tokensOwed0: BigInt(raw.tokensOwed0),
    tokensOwed1: BigInt(raw.tokensOwed1),
  });
}

function nftPosition(id, raw, expected, snapshot) {
  requireAddress(`NFT ${id} token0`, raw.token0, snapshot.token0);
  requireAddress(`NFT ${id} token1`, raw.token1, snapshot.token1);
  if (
    Number(raw.tickLower) !== expected.tickLower ||
    Number(raw.tickUpper) !== expected.tickUpper ||
    BigInt(raw.liquidity) !== expected.liquidity ||
    BigInt(raw.tokensOwed0) !== expected.tokensOwed0 ||
    BigInt(raw.tokensOwed1) !== expected.tokensOwed1
  ) {
    throw new Error(`NFT ${id} does not match the ICHI Vault position`);
  }
  return Object.freeze({
    id: id.toString(),
    tickLower: expected.tickLower,
    tickUpper: expected.tickUpper,
    liquidity: expected.liquidity,
    feeGrowthInside0LastX128: BigInt(raw.feeGrowthInside0LastX128),
    feeGrowthInside1LastX128: BigInt(raw.feeGrowthInside1LastX128),
    tokensOwed0: BigInt(raw.tokensOwed0),
    tokensOwed1: BigInt(raw.tokensOwed1),
  });
}

async function loadAddressFeeAccrual(options, model) {
  const { provider, snapshot, blockTag, quoteOrigin, multicallAddress } = options;
  const expected = [snapshot.basePosition, snapshot.limitPosition];
  const keys = expected.map((position) =>
    standardV3PositionKey(
      snapshot.vaultAddress,
      position.tickLower,
      position.tickUpper,
    ),
  );
  const reads = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: [
      request(snapshot.vaultAddress, VAULT_INTERFACE, "ichiVaultFactory"),
      ...keys.map((key) =>
        request(snapshot.sourcePoolAddress, ADDRESS_POSITION_INTERFACE, "positions", [
          key,
        ]),
      ),
    ],
  });
  requireAddress("ICHI Vault factory", reads[0][0], model.vaultFactoryAddress);
  const positions = expected.map((position, index) =>
    addressPosition(keys[index], reads[index + 1], position),
  );
  const feeAccrual = Object.freeze({
    ...model,
    rawFree0: snapshot.free0,
    rawFree1: snapshot.free1,
    positions: Object.freeze(positions),
  });
  const evidence = await loadPoolFeeEvidence({
    ...options,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    poolStyle: model.poolStyle,
    positions,
  });
  return applyAddressEvidence(snapshot, feeAccrual, evidence);
}

async function loadNftFeeAccrual(options, model) {
  const { provider, snapshot, blockTag, quoteOrigin, multicallAddress } = options;
  const setup = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: [
      request(snapshot.vaultAddress, VAULT_INTERFACE, "ichiVaultFactory"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "basePositionId"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "limitPositionId"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "ammFeeRecipient"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "farmingContract"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "getEffectiveBaseFee"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "nftManager"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "ammFee"),
    ],
  });
  requireAddress("ICHI Vault factory", setup[0][0], model.vaultFactoryAddress);
  requireAddress("ICHI NFT manager", setup[6][0], model.nftManagerAddress);
  if (model.expectedFarmingContract) {
    requireAddress(
      "ICHI farming contract",
      setup[4][0],
      model.expectedFarmingContract,
    );
  }
  const ids = [BigInt(setup[1][0]), BigInt(setup[2][0])];
  if (ids.some((id) => id === 0n)) {
    throw new Error("standard V3 NFT fee model requires both positions");
  }
  const raws = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: ids.map((id) =>
      request(model.nftManagerAddress, VELODROME_MANAGER_INTERFACE, "positions", [
        id,
      ]),
    ),
  });
  const expected = [snapshot.basePosition, snapshot.limitPosition];
  const positions = ids.map((id, index) =>
    nftPosition(id, raws[index], expected[index], snapshot),
  );
  const feeAccrual = Object.freeze({
    ...model,
    rawFree0: snapshot.free0,
    rawFree1: snapshot.free1,
    ammFee: BigInt(setup[7][0]),
    baseFee: BigInt(setup[5][0]),
    hasAmmFeeRecipient: getAddress(setup[3][0]) !== ZeroAddress,
    farmingContract: getAddress(setup[4][0]),
    positions: Object.freeze(positions),
  });
  const evidence = await loadPoolFeeEvidence({
    ...options,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    poolStyle: model.poolStyle,
    positions,
  });
  return applyNftEvidence(snapshot, feeAccrual, evidence);
}

export function loadStandardV3FeeAccrual(options) {
  const model = normalizeModel(options.feeAccrualModel);
  return model.type === "standard-v3-address"
    ? loadAddressFeeAccrual(options, model)
    : loadNftFeeAccrual(options, model);
}

export async function refreshStandardV3FeeAccrual({
  provider,
  snapshot,
  blockTag,
  quoteOrigin = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const feeAccrual = snapshot.feeAccrual;
  if (
    feeAccrual?.type !== "standard-v3-address" &&
    feeAccrual?.type !== "standard-v3-nft"
  ) {
    throw new Error("snapshot has no standard V3 fee-accrual model");
  }
  const evidence = await loadPoolFeeEvidence({
    provider,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    poolStyle: feeAccrual.poolStyle,
    positions: feeAccrual.positions,
    blockTag,
    quoteOrigin,
    multicallAddress,
  });
  return feeAccrual.type === "standard-v3-address"
    ? applyAddressEvidence(snapshot, feeAccrual, evidence)
    : applyNftEvidence(snapshot, feeAccrual, evidence);
}
