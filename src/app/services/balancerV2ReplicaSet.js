import { decodeBalancerV2Log } from "../../adapters/evm/balancerV2LogDecoder.js";
import { loadBalancerGyroEclpSnapshot } from "../../adapters/evm/loadBalancerGyroEclpSnapshot.js";
import { loadBalancerWeightedSnapshot } from "../../adapters/evm/loadBalancerWeightedSnapshot.js";
import { quoteBalancerGyroEclpExactInput } from "../../domain/balancerGyroEclp.js";
import { quoteBalancerWeightedExactInput } from "../../domain/balancerWeighted.js";
import { applyBalancerV2Block } from "../../domain/balancerV2State.js";

const MODELS = new Set(["balancer-weighted", "balancer-gyro-eclp"]);

function requireBlock(block, label) {
  if (!block || !Number.isInteger(Number(block.number)) || !block.hash) {
    throw new Error(`cannot resolve ${label}`);
  }
  return block;
}

function normalizePools(pools) {
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new TypeError("pools must be a non-empty array");
  }
  const ids = new Set();
  return pools.map((pool) => {
    if (!pool?.id || !MODELS.has(pool.model)) {
      throw new Error(`invalid Balancer pool ${pool?.id ?? "unknown"}`);
    }
    if (ids.has(pool.id)) throw new Error(`duplicate pool id ${pool.id}`);
    ids.add(pool.id);
    return Object.freeze({ ...pool });
  });
}

function assertSynchronized(snapshots, block, specs) {
  for (const spec of specs) {
    const snapshot = snapshots.get(spec.id);
    if (
      !snapshot ||
      snapshot.blockNumber !== Number(block.number) ||
      snapshot.blockHash.toLowerCase() !== block.hash.toLowerCase()
    ) {
      throw new Error(`Balancer pool ${spec.id} is not at the requested block`);
    }
  }
}

function feePips(snapshot) {
  const value = BigInt(snapshot.swapFeePercentage);
  if (value % 10n ** 12n !== 0n) {
    throw new Error(
      `Balancer pool ${snapshot.poolAddress} fee is not whole pips`,
    );
  }
  return Number(value / 10n ** 12n);
}

function publicPoolState(id, snapshot) {
  return Object.freeze({
    id,
    model: snapshot.model,
    protocol: snapshot.protocol,
    poolAddress: snapshot.poolAddress,
    vaultAddress: snapshot.vaultAddress,
    poolId: snapshot.poolId,
    token0: snapshot.token0,
    token1: snapshot.token1,
    feePips: feePips(snapshot),
    balance0: snapshot.balance0,
    balance1: snapshot.balance1,
    ...(snapshot.model === "balancer-gyro-eclp"
      ? { tokenRate0: snapshot.tokenRate0, tokenRate1: snapshot.tokenRate1 }
      : {}),
  });
}

function quote(snapshot, tokenIn, amountIn) {
  return snapshot.model === "balancer-gyro-eclp"
    ? quoteBalancerGyroEclpExactInput(snapshot, tokenIn, amountIn)
    : quoteBalancerWeightedExactInput(snapshot, tokenIn, amountIn);
}

function publicView(specs, snapshots, identity) {
  return Object.freeze({
    blockNumber: identity.number,
    blockHash: identity.hash,
    pools: specs.map((spec) =>
      publicPoolState(spec.id, snapshots.get(spec.id)),
    ),
    quoteExactInput(poolId, tokenIn, amountIn) {
      const snapshot = snapshots.get(poolId);
      if (!snapshot) throw new Error(`unknown pool ${poolId}`);
      return quote(snapshot, tokenIn, amountIn);
    },
  });
}

/** Maintains exact two-token Balancer V2 state from canonical Vault logs. */
export class BalancerV2ReplicaSet {
  #provider;
  #specs;
  #snapshots = null;
  #identity = null;
  #queue = Promise.resolve();
  #loadWeighted;
  #loadGyro;

  constructor({
    provider,
    pools,
    loadBalancerWeightedSnapshot: loadWeighted = loadBalancerWeightedSnapshot,
    loadBalancerGyroEclpSnapshot: loadGyro = loadBalancerGyroEclpSnapshot,
  }) {
    if (!provider || typeof provider.getBlock !== "function") {
      throw new TypeError("provider must implement getBlock");
    }
    this.#provider = provider;
    this.#specs = normalizePools(pools);
    this.#loadWeighted = loadWeighted;
    this.#loadGyro = loadGyro;
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#reload(blockTag, "bootstrap"));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#reload(blockTag, "sync"));
  }

  readView() {
    if (!this.#identity || !this.#snapshots) {
      throw new Error("Balancer replicas are not initialized");
    }
    return publicView(this.#specs, this.#snapshots, this.#identity);
  }

  status() {
    if (!this.#identity) return Object.freeze({ ready: false });
    return Object.freeze({
      ready: true,
      blockNumber: this.#identity.number,
      blockHash: this.#identity.hash,
      pools: this.#specs.map((spec) =>
        publicPoolState(spec.id, this.#snapshots.get(spec.id)),
      ),
    });
  }

  projectBlock(update) {
    const projected = this.#project(update);
    return publicView(this.#specs, projected.snapshots, projected.identity);
  }

  commitBlock(update) {
    return this.#enqueue(() => {
      const projected = this.#project(update);
      this.#snapshots = projected.snapshots;
      this.#identity = projected.identity;
      return Object.freeze({
        mode: "commitBlock",
        blockNumber: projected.identity.number,
        blockHash: projected.identity.hash,
      });
    });
  }

  #project({ block, logs, balancerTokenRatesByPool = null }) {
    if (!this.#identity || !this.#snapshots) {
      throw new Error("Balancer replicas are not initialized");
    }
    if (!Array.isArray(logs)) throw new TypeError("logs must be an array");
    const snapshots = new Map();
    for (const spec of this.#specs) {
      const snapshot = this.#snapshots.get(spec.id);
      const relevant = logs.filter((log) => {
        const address = String(log?.address ?? "").toLowerCase();
        return (
          address === snapshot.poolAddress.toLowerCase() ||
          address === snapshot.vaultAddress.toLowerCase()
        );
      });
      for (const log of relevant) {
        if (
          Number(log.blockNumber) !== Number(block.number) ||
          log.removed === true
        ) {
          throw new Error(
            `Balancer pool ${spec.id} log has the wrong block identity`,
          );
        }
      }
      const tokenRates =
        balancerTokenRatesByPool instanceof Map
          ? balancerTokenRatesByPool.get(spec.id)
          : balancerTokenRatesByPool?.[spec.id];
      snapshots.set(
        spec.id,
        applyBalancerV2Block(snapshot, {
          number: Number(block.number),
          hash: block.hash,
          parentHash: block.parentHash,
          events: relevant
            .map((log) => decodeBalancerV2Log(log, snapshot))
            .filter((event) => event !== null),
          ...(tokenRates ? { tokenRates } : {}),
        }),
      );
    }
    const identity = Object.freeze({
      number: Number(block.number),
      hash: block.hash,
    });
    assertSynchronized(snapshots, block, this.#specs);
    return Object.freeze({ snapshots, identity });
  }

  #enqueue(operation) {
    const result = this.#queue.then(operation, operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  async #reload(blockTag, reason) {
    const block = requireBlock(
      await this.#provider.getBlock(blockTag),
      `block ${blockTag}`,
    );
    const loaded = await Promise.all(
      this.#specs.map(async (spec) => [
        spec.id,
        await (
          spec.model === "balancer-gyro-eclp"
            ? this.#loadGyro
            : this.#loadWeighted
        )({
          provider: this.#provider,
          ...spec,
          blockTag: Number(block.number),
        }),
      ]),
    );
    const confirmation = requireBlock(
      await this.#provider.getBlock(Number(block.number)),
      `block ${block.number}`,
    );
    const snapshots = new Map(loaded);
    assertSynchronized(snapshots, confirmation, this.#specs);
    this.#snapshots = snapshots;
    this.#identity = Object.freeze({
      number: Number(confirmation.number),
      hash: confirmation.hash,
    });
    return Object.freeze({
      mode: "reload",
      reason,
      blockNumber: this.#identity.number,
      blockHash: this.#identity.hash,
    });
  }
}
