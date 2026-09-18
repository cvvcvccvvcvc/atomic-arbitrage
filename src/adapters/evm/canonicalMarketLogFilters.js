import { id, zeroPadValue } from "ethers";

import { CONCENTRATED_LIQUIDITY_EVENT_TOPICS } from "./concentratedLiquidityLogDecoder.js";
import {
  CONSTANT_PRODUCT_EVENT_TOPICS,
  CONSTANT_PRODUCT_TRANSFER_FEE_TOPICS,
} from "./constantProductLogDecoder.js";
import {
  BALANCER_V2_POOL_EVENT_TOPICS,
  BALANCER_V2_VAULT_EVENT_TOPICS,
} from "./balancerV2LogDecoder.js";

const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");

function poolsFor(spec) {
  const configured = spec.exitPools ?? (spec.exitPool ? [spec.exitPool] : []);
  const pools = [...configured, ...(spec.auxiliaryPools ?? [])];
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new Error(`market ${spec.id} must define at least one exit pool`);
  }
  return [
    ...new Map(pools.map((pool) => [pool.poolAddress.toLowerCase(), pool])).values(),
  ];
}

function addAddress(addresses, address) {
  if (!address) return;
  addresses.set(address.toLowerCase(), address);
}

/**
 * Keeps state-critical contracts broad while limiting exit-only pools to the
 * Swap/Mint/Burn events understood by the local concentrated-liquidity model.
 */
export function canonicalMarketLogFilters(specs) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new TypeError("market specs must be a non-empty array");
  }
  const critical = new Map();
  const exits = new Map();
  const transferTokens = new Map();
  const transferVaultTopics = new Map();

  for (const spec of specs) {
    for (const address of [
      spec.vaultSpec.vaultAddress,
      spec.vaultSpec.sourcePoolAddress,
      spec.vaultSpec.sourcePluginAddress,
      spec.vaultSpec.sourcePluginBeaconAddress,
      spec.vaultSpec.feeAccrualModel?.vaultFactoryAddress,
    ]) {
      addAddress(critical, address);
    }
    for (const pool of poolsFor(spec)) {
      const key = pool.poolAddress.toLowerCase();
      const model = pool.model ?? "concentrated-liquidity";
      const existing = exits.get(key);
      if (existing && existing.model !== model) {
        throw new Error(
          `exit pool ${pool.poolAddress} has conflicting state models`,
        );
      }
      exits.set(key, {
        address: pool.poolAddress,
        model,
        vaultAddress: pool.vaultAddress ?? null,
        poolId: pool.poolId ?? null,
        inputTransferFeeTokenAddress:
          pool.inputTransferFee?.tokenAddress ?? null,
      });
    }

    const vaultTopic = zeroPadValue(spec.vaultSpec.vaultAddress, 32);
    const tokens = [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address];
    for (const token of tokens) addAddress(transferTokens, token);
    transferVaultTopics.set(vaultTopic.toLowerCase(), vaultTopic);
  }

  const exitOnly = [...exits]
    .filter(([key]) => !critical.has(key))
    .map(([, value]) => value);
  const concentratedLiquidity = exitOnly
    .filter(({ model }) => model === "concentrated-liquidity")
    .map(({ address }) => address);
  const constantProduct = exitOnly
    .filter(
      ({ model }) =>
        model === "volatile-constant-product" || model === "solidly-stable",
    )
    .map(({ address }) => address);
  const constantProductTransferFeeTokens = exitOnly
    .filter(
      ({ model, inputTransferFeeTokenAddress }) =>
        (model === "volatile-constant-product" || model === "solidly-stable") &&
        inputTransferFeeTokenAddress,
    )
    .map(({ inputTransferFeeTokenAddress }) => inputTransferFeeTokenAddress);
  const balancer = exitOnly.filter(
    ({ model }) =>
      model === "balancer-weighted" || model === "balancer-gyro-eclp",
  );
  const balancerVaults = new Map();
  for (const pool of balancer) {
    if (!pool.vaultAddress || !pool.poolId) {
      throw new Error(
        `Balancer exit pool ${pool.address} must define vaultAddress and poolId`,
      );
    }
    const key = pool.vaultAddress.toLowerCase();
    if (!balancerVaults.has(key)) {
      balancerVaults.set(key, {
        address: pool.vaultAddress,
        poolIds: new Map(),
      });
    }
    balancerVaults.get(key).poolIds.set(pool.poolId.toLowerCase(), pool.poolId);
  }
  const unsupported = exitOnly.find(
    ({ model }) =>
      model !== "concentrated-liquidity" &&
      model !== "volatile-constant-product" &&
      model !== "solidly-stable" &&
      model !== "balancer-weighted" &&
      model !== "balancer-gyro-eclp",
  );
  if (unsupported)
    throw new Error(`unsupported exit-pool model ${unsupported.model}`);
  const vaultTopics = [...transferVaultTopics.values()];
  const vaultTopicFilter = vaultTopics.length === 1 ? vaultTopics[0] : vaultTopics;
  return [
    { address: [...critical.values()] },
    ...(concentratedLiquidity.length === 0
      ? []
      : [
          {
            address: concentratedLiquidity,
            topics: [[...CONCENTRATED_LIQUIDITY_EVENT_TOPICS]],
          },
        ]),
    ...(constantProduct.length === 0
      ? []
      : [
          {
            address: constantProduct,
            topics: [[...CONSTANT_PRODUCT_EVENT_TOPICS]],
          },
        ]),
    ...(constantProductTransferFeeTokens.length === 0
      ? []
      : [
          {
            address: constantProductTransferFeeTokens,
            topics: [[...CONSTANT_PRODUCT_TRANSFER_FEE_TOPICS]],
          },
        ]),
    ...[...balancerVaults.values()].map(({ address, poolIds }) => ({
      address: [address],
      topics: [[...BALANCER_V2_VAULT_EVENT_TOPICS], [...poolIds.values()]],
    })),
    ...(balancer.length === 0
      ? []
      : [
          {
            address: balancer.map(({ address }) => address),
            topics: [[...BALANCER_V2_POOL_EVENT_TOPICS]],
          },
        ]),
    {
      address: [...transferTokens.values()],
      topics: [TRANSFER_TOPIC, vaultTopicFilter],
    },
    {
      address: [...transferTokens.values()],
      topics: [TRANSFER_TOPIC, null, vaultTopicFilter],
    },
  ];
}
