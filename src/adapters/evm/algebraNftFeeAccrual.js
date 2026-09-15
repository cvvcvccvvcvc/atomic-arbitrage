import { Interface, ZeroAddress, getAddress } from "ethers";

import { calculateAlgebraNftFeeAccrual } from "../../domain/algebraNftFeeAccrual.js";
import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const VAULT_INTERFACE = new Interface([
  "function ichiVaultFactory() view returns (address)",
  "function basePositionId() view returns (uint256)",
  "function limitPositionId() view returns (uint256)",
  "function ammFeeRecipient() view returns (address)",
  "function farmingContract() view returns (address)",
]);
const FACTORY_INTERFACE = new Interface([
  "function nftManager() view returns (address)",
  "function ammFee() view returns (uint256)",
  "function baseFee() view returns (uint256)",
]);
const NFT_MANAGER_INTERFACE = new Interface([
  "function positions(uint256 tokenId) view returns (uint88 nonce, address operator, address token0, address token1, address deployer, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);
const POOL_INTERFACE = new Interface([
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
  "function totalFeeGrowth0Token() view returns (uint256)",
  "function totalFeeGrowth1Token() view returns (uint256)",
  "function ticks(int24 tick) view returns (uint256 liquidityTotal, int128 liquidityDelta, int24 prevTick, int24 nextTick, uint256 outerFeeGrowth0Token, uint256 outerFeeGrowth1Token)",
]);

function request(target, interface_, functionName, args = []) {
  return { target, interface: interface_, functionName, args };
}

function requireAddress(name, actual, expected) {
  if (getAddress(actual) !== getAddress(expected)) {
    throw new Error(`${name} mismatch: expected ${expected}, received ${actual}`);
  }
}

function normalizedModel(model) {
  if (!model || model.type !== "algebra-integral-nft") {
    throw new TypeError("feeAccrualModel.type must be algebra-integral-nft");
  }
  return Object.freeze({
    type: model.type,
    vaultFactoryAddress: getAddress(model.vaultFactoryAddress),
    nftManagerAddress: getAddress(model.nftManagerAddress),
    poolDeployerAddress: getAddress(model.poolDeployerAddress ?? ZeroAddress),
  });
}

function positionPrincipal(position, sqrtPriceX96) {
  return amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    position.liquidity,
  );
}

function applyEvidence(snapshot, feeAccrual, evidence) {
  if (
    BigInt(evidence.globalState.price) !== snapshot.sqrtPriceX96 ||
    Number(evidence.globalState.tick) !== snapshot.spotTick
  ) {
    throw new Error("Algebra fee-growth state has a different pool price");
  }
  if (!evidence.globalState.unlocked) throw new Error("source pool is locked");
  const calculation = calculateAlgebraNftFeeAccrual({
    currentTick: snapshot.spotTick,
    totalFeeGrowth0Token: evidence.totalFeeGrowth0Token,
    totalFeeGrowth1Token: evidence.totalFeeGrowth1Token,
    ticks: evidence.ticks,
    positions: feeAccrual.positions,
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
  const free0 = feeAccrual.rawFree0 + calculation.retainedFee0;
  const free1 = feeAccrual.rawFree1 + calculation.retainedFee1;
  const basePrincipal = positionPrincipal(basePosition, snapshot.sqrtPriceX96);
  const limitPrincipal = positionPrincipal(limitPosition, snapshot.sqrtPriceX96);
  const currentFeeAccrual = Object.freeze({
    ...feeAccrual,
    retainedFee0: calculation.retainedFee0,
    retainedFee1: calculation.retainedFee1,
    grossFee0: calculation.grossFee0,
    grossFee1: calculation.grossFee1,
    positions: Object.freeze(
      feeAccrual.positions.map((position) => Object.freeze({ ...position })),
    ),
  });
  return Object.freeze({
    ...snapshot,
    free0,
    free1,
    total0: free0 + basePrincipal.amount0 + limitPrincipal.amount0,
    total1: free1 + basePrincipal.amount1 + limitPrincipal.amount1,
    basePosition,
    limitPosition,
    feeAccrual: currentFeeAccrual,
    feeAccrualDirty: false,
  });
}

export async function loadAlgebraPoolFeeEvidence({
  provider,
  sourcePoolAddress,
  positions,
  blockTag,
  quoteOrigin,
  multicallAddress,
}) {
  const ticks = uniquePositionTicks(positions);
  const reads = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: poolFeeEvidenceRequests(sourcePoolAddress, ticks),
  });
  return decodePoolFeeEvidence(reads, ticks);
}

function uniquePositionTicks(positions) {
  return [
    ...new Set(
      positions.flatMap(({ tickLower, tickUpper }) => [tickLower, tickUpper]),
    ),
  ];
}

function poolFeeEvidenceRequests(sourcePoolAddress, ticks) {
  return [
    request(sourcePoolAddress, POOL_INTERFACE, "globalState"),
    request(sourcePoolAddress, POOL_INTERFACE, "totalFeeGrowth0Token"),
    request(sourcePoolAddress, POOL_INTERFACE, "totalFeeGrowth1Token"),
    ...ticks.map((tick) =>
      request(sourcePoolAddress, POOL_INTERFACE, "ticks", [tick]),
    ),
  ];
}

function decodePoolFeeEvidence(reads, ticks) {
  return Object.freeze({
    globalState: reads[0],
    totalFeeGrowth0Token: BigInt(reads[1][0]),
    totalFeeGrowth1Token: BigInt(reads[2][0]),
    ticks: new Map(
      ticks.map((tick, index) => [
        tick,
        Object.freeze({
          outerFeeGrowth0Token: BigInt(reads[index + 3].outerFeeGrowth0Token),
          outerFeeGrowth1Token: BigInt(reads[index + 3].outerFeeGrowth1Token),
        }),
      ]),
    ),
  });
}

function managerPosition(id, raw, expected, model, token0, token1) {
  requireAddress(`NFT ${id} token0`, raw.token0, token0);
  requireAddress(`NFT ${id} token1`, raw.token1, token1);
  requireAddress(`NFT ${id} deployer`, raw.deployer, model.poolDeployerAddress);
  if (
    Number(raw.tickLower) !== expected.tickLower ||
    Number(raw.tickUpper) !== expected.tickUpper ||
    BigInt(raw.liquidity) !== expected.liquidity
  ) {
    throw new Error(`NFT ${id} position does not match the ICHI Vault position`);
  }
  if (
    BigInt(raw.tokensOwed0) !== expected.tokensOwed0 ||
    BigInt(raw.tokensOwed1) !== expected.tokensOwed1
  ) {
    throw new Error(`NFT ${id} owed fees do not match the ICHI Vault position`);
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

export async function loadAlgebraNftFeeAccrual({
  provider,
  snapshot,
  feeAccrualModel,
  blockTag,
  quoteOrigin = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const model = normalizedModel(feeAccrualModel);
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
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "nftManager"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "ammFee"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "baseFee"),
    ],
  });
  requireAddress("ICHI Vault factory", setup[0][0], model.vaultFactoryAddress);
  requireAddress("ICHI NFT manager", setup[5][0], model.nftManagerAddress);
  requireAddress("ICHI farming contract", setup[4][0], ZeroAddress);
  const ids = [BigInt(setup[1][0]), BigInt(setup[2][0])];
  if (ids.some((id) => id === 0n)) {
    throw new Error("Algebra NFT fee model requires both ICHI positions");
  }
  const expectedPositions = [snapshot.basePosition, snapshot.limitPosition];
  const ticks = uniquePositionTicks(expectedPositions);
  const positionAndPoolReads = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: [
      ...ids.map((id) =>
        request(model.nftManagerAddress, NFT_MANAGER_INTERFACE, "positions", [
          id,
        ]),
      ),
      ...poolFeeEvidenceRequests(snapshot.sourcePoolAddress, ticks),
    ],
  });
  const rawPositions = positionAndPoolReads.slice(0, ids.length);
  const positions = [
    managerPosition(
      ids[0],
      rawPositions[0],
      snapshot.basePosition,
      model,
      snapshot.token0,
      snapshot.token1,
    ),
    managerPosition(
      ids[1],
      rawPositions[1],
      snapshot.limitPosition,
      model,
      snapshot.token0,
      snapshot.token1,
    ),
  ];
  const feeAccrual = Object.freeze({
    ...model,
    rawFree0: snapshot.free0,
    rawFree1: snapshot.free1,
    ammFee: BigInt(setup[6][0]),
    baseFee: BigInt(setup[7][0]),
    hasAmmFeeRecipient: getAddress(setup[3][0]) !== ZeroAddress,
    positions: Object.freeze(positions),
  });
  const evidence = decodePoolFeeEvidence(
    positionAndPoolReads.slice(ids.length),
    ticks,
  );
  return applyEvidence(snapshot, feeAccrual, evidence);
}

export async function refreshAlgebraNftFeeAccrual({
  provider,
  snapshot,
  blockTag,
  quoteOrigin = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  if (snapshot.feeAccrual?.type !== "algebra-integral-nft") {
    throw new Error("snapshot has no Algebra NFT fee-accrual model");
  }
  const evidence = await loadAlgebraPoolFeeEvidence({
    provider,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    positions: snapshot.feeAccrual.positions,
    blockTag,
    quoteOrigin,
    multicallAddress,
  });
  return applyEvidence(snapshot, snapshot.feeAccrual, evidence);
}
