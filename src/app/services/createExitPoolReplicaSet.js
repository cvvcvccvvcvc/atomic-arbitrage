import { ConcentratedLiquidityReplicaSet } from "./concentratedLiquidityReplicaSet.js";
import { ConstantProductReplicaSet } from "./constantProductReplicaSet.js";
import { MixedExitPoolReplicaSet } from "./mixedExitPoolReplicaSet.js";

const CONCENTRATED_LIQUIDITY = "concentrated-liquidity";
const CONSTANT_PRODUCT = "volatile-constant-product";
const SOLIDLY_STABLE = "solidly-stable";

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
  const poolsByModel = new Map();
  const poolIds = new Set();
  for (const pool of pools) {
    if (poolIds.has(pool.id)) throw new Error(`duplicate pool id ${pool.id}`);
    poolIds.add(pool.id);
    const model = pool.model ?? CONCENTRATED_LIQUIDITY;
    if (!poolsByModel.has(model)) poolsByModel.set(model, []);
    poolsByModel.get(model).push(pool);
  }

  const createReplica = (model, modelPools) => {
    if (model === CONCENTRATED_LIQUIDITY) {
      return new ConcentratedLiquidityReplicaSet({
        provider,
        pools: modelPools,
        ...(loadConcentratedLiquiditySnapshot
          ? { loadSnapshot: loadConcentratedLiquiditySnapshot }
          : {}),
      });
    }
    if (model === CONSTANT_PRODUCT || model === SOLIDLY_STABLE) {
      return new ConstantProductReplicaSet({
        provider,
        pools: modelPools,
        ...(loadConstantProductSnapshot
          ? { loadSnapshot: loadConstantProductSnapshot }
          : {}),
      });
    }
    throw new Error(`unsupported exit-pool model ${model}`);
  };

  const replicas = [...poolsByModel].map(([model, modelPools]) => ({
    model,
    replica: createReplica(model, modelPools),
  }));
  return replicas.length === 1
    ? replicas[0].replica
    : new MixedExitPoolReplicaSet({ replicas });
}
