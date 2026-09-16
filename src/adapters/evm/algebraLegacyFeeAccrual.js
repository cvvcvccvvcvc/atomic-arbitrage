import {
  Interface,
  ZeroAddress,
  getAddress,
  toBeHex,
  zeroPadValue,
} from "ethers";

import { calculateAlgebraNftFeeAccrual } from "../../domain/algebraNftFeeAccrual.js";
import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import { loadAlgebraPoolFeeEvidence } from "./algebraNftFeeAccrual.js";
import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const VAULT_INTERFACE = new Interface([
  "function ichiVaultFactory() view returns(address)",
  "function ammFeeRecipient() view returns(address)",
]);
const FACTORY_INTERFACE = new Interface([
  "function ammFee() view returns(uint256)",
  "function baseFee() view returns(uint256)",
]);
const POOL_INTERFACE = new Interface([
  "function positions(bytes32 key) view returns(uint256 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);

function request(target, interface_, functionName, args = []) {
  return { target, interface: interface_, functionName, args };
}

function normalizedModel(model) {
  if (!model || model.type !== "algebra-integral-address") {
    throw new TypeError(
      "feeAccrualModel.type must be algebra-integral-address",
    );
  }
  return Object.freeze({
    type: model.type,
    vaultFactoryAddress: getAddress(model.vaultFactoryAddress),
  });
}

/** Matches Algebra Integral's packed address/int24/int24 position key. */
export function algebraLegacyPositionKey(owner, tickLower, tickUpper) {
  const address = BigInt(getAddress(owner));
  const lower = BigInt(tickLower) & 0xff_ffffn;
  const upper = BigInt(tickUpper) & 0xff_ffffn;
  return zeroPadValue(toBeHex((address << 48n) | (lower << 24n) | upper), 32);
}

function rawPosition(key, raw, expected) {
  const liquidity = BigInt(raw.liquidity);
  const tokensOwed0 = BigInt(raw.tokensOwed0);
  const tokensOwed1 = BigInt(raw.tokensOwed1);
  if (
    liquidity !== expected.liquidity ||
    tokensOwed0 !== expected.tokensOwed0 ||
    tokensOwed1 !== expected.tokensOwed1
  ) {
    throw new Error(`Algebra position ${key} does not match the ICHI Vault`);
  }
  return Object.freeze({
    id: key,
    tickLower: expected.tickLower,
    tickUpper: expected.tickUpper,
    liquidity,
    feeGrowthInside0LastX128: BigInt(raw.feeGrowthInside0LastX128),
    feeGrowthInside1LastX128: BigInt(raw.feeGrowthInside1LastX128),
    tokensOwed0,
    tokensOwed1,
  });
}

function principal(position, sqrtPriceX96) {
  return amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    position.liquidity,
  );
}

export function applyAlgebraLegacyFeeEvidence(snapshot, feeAccrual, evidence) {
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
  // Legacy address-position Vaults only poke each position with burn(0)
  // before valuing a deposit. The poke crystallizes pending growth into the
  // pool's tokensOwed fields; it neither collects nor distributes those fees.
  // The full gross amount therefore belongs in the share-price denominator,
  // while an immediate withdraw only receives principal from its own burn.
  const withGrossFees = (position, positionFees) =>
    Object.freeze({
      ...position,
      tokensOwed0: positionFees.grossFee0,
      tokensOwed1: positionFees.grossFee1,
    });
  const basePosition = withGrossFees(
    snapshot.basePosition,
    calculation.positionFees[0],
  );
  const limitPosition = withGrossFees(
    snapshot.limitPosition,
    calculation.positionFees[1],
  );
  const base = principal(basePosition, snapshot.sqrtPriceX96);
  const limit = principal(limitPosition, snapshot.sqrtPriceX96);
  const free0 = feeAccrual.rawFree0;
  const free1 = feeAccrual.rawFree1;
  return Object.freeze({
    ...snapshot,
    free0,
    free1,
    total0:
      free0 +
      base.amount0 +
      limit.amount0 +
      basePosition.tokensOwed0 +
      limitPosition.tokensOwed0,
    total1:
      free1 +
      base.amount1 +
      limit.amount1 +
      basePosition.tokensOwed1 +
      limitPosition.tokensOwed1,
    basePosition,
    limitPosition,
    feeAccrual: Object.freeze({
      ...feeAccrual,
      grossFee0: calculation.grossFee0,
      grossFee1: calculation.grossFee1,
      retainedFee0: calculation.retainedFee0,
      retainedFee1: calculation.retainedFee1,
    }),
    feeAccrualDirty: false,
  });
}

export async function loadAlgebraLegacyFeeAccrual({
  provider,
  snapshot,
  feeAccrualModel,
  blockTag,
  quoteOrigin = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const model = normalizedModel(feeAccrualModel);
  const expectedPositions = [snapshot.basePosition, snapshot.limitPosition];
  const keys = expectedPositions.map((position) =>
    algebraLegacyPositionKey(
      snapshot.vaultAddress,
      position.tickLower,
      position.tickUpper,
    ),
  );
  const setup = await readMulticall3({
    provider,
    blockTag,
    from: quoteOrigin,
    multicallAddress,
    requests: [
      request(snapshot.vaultAddress, VAULT_INTERFACE, "ichiVaultFactory"),
      request(snapshot.vaultAddress, VAULT_INTERFACE, "ammFeeRecipient"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "ammFee"),
      request(model.vaultFactoryAddress, FACTORY_INTERFACE, "baseFee"),
      ...keys.map((key) =>
        request(snapshot.sourcePoolAddress, POOL_INTERFACE, "positions", [key]),
      ),
    ],
  });
  if (getAddress(setup[0][0]) !== model.vaultFactoryAddress) {
    throw new Error(
      `ICHI Vault factory mismatch: expected ${model.vaultFactoryAddress}, received ${setup[0][0]}`,
    );
  }
  const positions = expectedPositions.map((position, index) =>
    rawPosition(keys[index], setup[index + 4], position),
  );
  const feeAccrual = Object.freeze({
    ...model,
    rawFree0: snapshot.free0,
    rawFree1: snapshot.free1,
    ammFee: BigInt(setup[2][0]),
    baseFee: BigInt(setup[3][0]),
    hasAmmFeeRecipient: getAddress(setup[1][0]) !== ZeroAddress,
    positions: Object.freeze(positions),
  });
  const evidence = await loadAlgebraPoolFeeEvidence({
    provider,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    positions,
    blockTag,
    quoteOrigin,
    multicallAddress,
  });
  return applyAlgebraLegacyFeeEvidence(snapshot, feeAccrual, evidence);
}

export async function refreshAlgebraLegacyFeeAccrual({
  provider,
  snapshot,
  blockTag,
  quoteOrigin = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  if (snapshot.feeAccrual?.type !== "algebra-integral-address") {
    throw new Error("snapshot has no Algebra address-position fee model");
  }
  const evidence = await loadAlgebraPoolFeeEvidence({
    provider,
    sourcePoolAddress: snapshot.sourcePoolAddress,
    positions: snapshot.feeAccrual.positions,
    blockTag,
    quoteOrigin,
    multicallAddress,
  });
  return applyAlgebraLegacyFeeEvidence(
    snapshot,
    snapshot.feeAccrual,
    evidence,
  );
}
