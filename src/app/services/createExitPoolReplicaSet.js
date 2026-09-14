import { ConcentratedLiquidityReplicaSet } from "./concentratedLiquidityReplicaSet.js";
import { ConstantProductReplicaSet } from "./constantProductReplicaSet.js";

const CONCENTRATED_LIQUIDITY = "concentrated-liquidity";
const CONSTANT_PRODUCT = "volatile-constant-product";

/** Selects the reviewed local state model declared by one market's exit pools. */
export function createExitPoolReplicaSet({
  provider,
  pools,
  loadConcentratedLiquiditySnapshot,
  loadConstantProductSnapshot,
}) {
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new TypeError("pools must be a non-empty array");
  }
  const models = new Set(pools.map((pool) => pool.model ?? CONCENTRATED_LIQUIDITY));
  if (models.size !== 1) {
    throw new Error("one market cannot mix concentrated-liquidity and constant-product exits");
  }
  const [model] = models;
  if (model === CONCENTRATED_LIQUIDITY) {
    return new ConcentratedLiquidityReplicaSet({
      provider,
      pools,
      ...(loadConcentratedLiquiditySnapshot
        ? { loadSnapshot: loadConcentratedLiquiditySnapshot }
        : {}),
    });
  }
  if (model === CONSTANT_PRODUCT) {
    return new ConstantProductReplicaSet({
      provider,
      pools,
      ...(loadConstantProductSnapshot
        ? { loadSnapshot: loadConstantProductSnapshot }
        : {}),
    });
  }
  throw new Error(`unsupported exit-pool model ${model}`);
}
