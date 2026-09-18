import { decodeConstantProductLog } from "../../adapters/evm/constantProductLogDecoder.js";
import { loadConstantProductSnapshot } from "../../adapters/evm/loadConstantProductSnapshot.js";
import { readConstantProductBlockUpdate } from "../../adapters/evm/readConstantProductBlockUpdate.js";
import { quoteConstantProductExactInput } from "../../domain/constantProduct.js";
import { quoteSolidlyStableExactInput } from "../../domain/solidlyStable.js";
import { applyConstantProductBlock } from "../../domain/constantProductState.js";

function requireBlock(block, label) {
  if (!block || !Number.isInteger(Number(block.number)) || !block.hash) {
    throw new Error(`cannot resolve ${label}`);
  }
  return block;
}

function normalizePoolSpecs(pools) {
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new TypeError("pools must be a non-empty array");
  }
  const ids = new Set();
  return pools.map((pool) => {
    if (!pool || typeof pool.id !== "string" || pool.id.length === 0) {
      throw new TypeError("every pool must have a non-empty id");
    }
    if (
      typeof pool.poolAddress !== "string" ||
      pool.poolAddress.length === 0 ||
      typeof pool.protocol !== "string" ||
      pool.protocol.length === 0
    ) {
      throw new TypeError(`pool ${pool.id} must define poolAddress and protocol`);
    }
    if (
      pool.model !== "volatile-constant-product" &&
      pool.model !== "solidly-stable"
    ) {
      throw new Error(
        `pool ${pool.id} must use a constant-product or Solidly-stable model`,
      );
    }
    if (ids.has(pool.id)) throw new Error(`duplicate pool id ${pool.id}`);
    ids.add(pool.id);
    return Object.freeze({ ...pool });
  });
}

function assertSynchronized(snapshots, block, poolSpecs) {
  for (const spec of poolSpecs) {
    const snapshot = snapshots.get(spec.id);
    if (!snapshot) throw new Error(`missing snapshot for ${spec.id}`);
    if (
      snapshot.blockNumber !== Number(block.number) ||
      snapshot.blockHash.toLowerCase() !== block.hash.toLowerCase()
    ) {
      throw new Error(`pool ${spec.id} is not at the requested block identity`);
    }
  }
}

function publicPoolState(id, snapshot) {
  return Object.freeze({
    id,
    model: snapshot.model,
    protocol: snapshot.protocol,
    poolAddress: snapshot.poolAddress,
    token0: snapshot.token0,
    token1: snapshot.token1,
    feePips: snapshot.feePips,
    reserve0: snapshot.reserve0,
    reserve1: snapshot.reserve1,
    stable: snapshot.stable,
    inputTransferFeeToken: snapshot.inputTransferFeeToken,
    inputTransferFeePips: snapshot.inputTransferFeePips ?? 0,
  });
}

function publicReadView(poolSpecs, snapshots, quote, identity) {
  return Object.freeze({
    blockNumber: identity.number,
    blockHash: identity.hash,
    pools: poolSpecs.map((spec) => publicPoolState(spec.id, snapshots.get(spec.id))),
    quoteExactInput(poolId, tokenIn, amountIn) {
      const snapshot = snapshots.get(poolId);
      if (!snapshot) throw new Error(`unknown pool ${poolId}`);
      return quote(snapshot, tokenIn, amountIn);
    },
    createQuoteSession() {
      const sessionSnapshots = new Map(snapshots);
      return Object.freeze({
        quoteExactInput(poolId, tokenIn, amountIn) {
          const snapshot = sessionSnapshots.get(poolId);
          if (!snapshot) throw new Error(`unknown pool ${poolId}`);
          const result = quote(snapshot, tokenIn, amountIn);
          sessionSnapshots.set(
            poolId,
            Object.freeze({
              ...snapshot,
              reserve0: result.reserve0After,
              reserve1: result.reserve1After,
            }),
          );
          return result;
        },
      });
    },
  });
}

function feeForPool(feePipsByPool, poolId, fallback) {
  const value =
    feePipsByPool instanceof Map
      ? feePipsByPool.get(poolId)
      : feePipsByPool?.[poolId];
  return value ?? fallback;
}

function quotePool(snapshot, tokenIn, amountIn) {
  return snapshot.model === "solidly-stable"
    ? quoteSolidlyStableExactInput(snapshot, tokenIn, amountIn)
    : quoteConstantProductExactInput(snapshot, tokenIn, amountIn);
}

/** Keeps volatile constant-product and Solidly-stable replicas at one block. */
export class ConstantProductReplicaSet {
  #provider;
  #poolSpecs;
  #snapshots = null;
  #identity = null;
  #operationQueue = Promise.resolve();
  #loadSnapshot;
  #readBlockUpdate;
  #applyBlock;
  #quote;
  #maximumReloadAttempts;

  constructor({
    provider,
    pools,
    maximumReloadAttempts = 2,
    loadSnapshot = loadConstantProductSnapshot,
    readBlockUpdate = readConstantProductBlockUpdate,
    applyBlock = applyConstantProductBlock,
    quote = quotePool,
  }) {
    if (!provider || typeof provider.getBlock !== "function") {
      throw new TypeError("provider must implement getBlock");
    }
    if (!Number.isInteger(maximumReloadAttempts) || maximumReloadAttempts < 1) {
      throw new TypeError("maximumReloadAttempts must be a positive integer");
    }
    this.#provider = provider;
    this.#poolSpecs = normalizePoolSpecs(pools);
    this.#maximumReloadAttempts = maximumReloadAttempts;
    this.#loadSnapshot = loadSnapshot;
    this.#readBlockUpdate = readBlockUpdate;
    this.#applyBlock = applyBlock;
    this.#quote = quote;
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#reload(blockTag, "bootstrap"));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#sync(blockTag));
  }

  status() {
    if (!this.#identity) return Object.freeze({ ready: false });
    return Object.freeze({
      ready: true,
      blockNumber: this.#identity.number,
      blockHash: this.#identity.hash,
      pools: this.#poolSpecs.map((spec) =>
        publicPoolState(spec.id, this.#snapshots.get(spec.id)),
      ),
    });
  }

  readView() {
    if (!this.#identity || !this.#snapshots) {
      throw new Error("constant-product replicas are not initialized");
    }
    return publicReadView(this.#poolSpecs, this.#snapshots, this.#quote, this.#identity);
  }

  projectBlock({ block, logs, feePipsByPool = null }) {
    const projected = this.#projectBlock({ block, logs, feePipsByPool });
    return publicReadView(
      this.#poolSpecs,
      projected.snapshots,
      this.#quote,
      projected.identity,
    );
  }

  commitBlock({ block, logs, feePipsByPool = null }) {
    return this.#enqueue(() => {
      const projected = this.#projectBlock({ block, logs, feePipsByPool });
      this.#snapshots = projected.snapshots;
      this.#identity = projected.identity;
      return Object.freeze({
        mode: "commitBlock",
        blockNumber: projected.identity.number,
        blockHash: projected.identity.hash,
      });
    });
  }

  #projectBlock({ block, logs, feePipsByPool }) {
    if (!this.#identity || !this.#snapshots) {
      throw new Error("constant-product replicas are not initialized");
    }
    if (!Array.isArray(logs)) throw new TypeError("logs must be an array");
    const blockNumber = Number(block?.number);
    const projected = new Map();
    for (const spec of this.#poolSpecs) {
      const snapshot = this.#snapshots.get(spec.id);
      const poolLogs = logs.filter(
        (log) =>
          typeof log?.address === "string" &&
          [snapshot.poolAddress, snapshot.inputTransferFeeToken]
            .filter(Boolean)
            .some(
              (address) =>
                log.address.toLowerCase() === address.toLowerCase(),
            ),
      );
      for (const log of poolLogs) {
        if (Number(log.blockNumber) !== blockNumber || log.removed === true) {
          throw new Error(`pool ${spec.id} projection log has the wrong block identity`);
        }
      }
      projected.set(
        spec.id,
        this.#applyBlock(snapshot, {
          number: blockNumber,
          hash: block.hash,
          parentHash: block.parentHash,
          feePips: feeForPool(feePipsByPool, spec.id, snapshot.feePips),
          events: poolLogs
            .map((log) => decodeConstantProductLog(log, snapshot))
            .filter((event) => event !== null),
        }),
      );
    }
    const identity = Object.freeze({ number: blockNumber, hash: block.hash });
    assertSynchronized(projected, block, this.#poolSpecs);
    return Object.freeze({ snapshots: projected, identity });
  }

  #enqueue(operation) {
    const result = this.#operationQueue.then(operation, operation);
    this.#operationQueue = result.catch(() => undefined);
    return result;
  }

  async #resolveBlock(blockTag) {
    return requireBlock(await this.#provider.getBlock(blockTag), `block ${blockTag}`);
  }

  async #reload(blockTag, reason) {
    let block = await this.#resolveBlock(blockTag);
    let lastError;
    for (let attempt = 1; attempt <= this.#maximumReloadAttempts; attempt += 1) {
      try {
        const loaded = await Promise.all(
          this.#poolSpecs.map(async (spec) => [
            spec.id,
            await this.#loadSnapshot({
              provider: this.#provider,
              ...spec,
              blockTag: Number(block.number),
            }),
          ]),
        );
        const snapshots = new Map(loaded);
        const confirmation = await this.#resolveBlock(Number(block.number));
        assertSynchronized(snapshots, confirmation, this.#poolSpecs);
        this.#snapshots = snapshots;
        this.#identity = Object.freeze({
          number: Number(confirmation.number),
          hash: confirmation.hash,
        });
        return Object.freeze({
          mode: "reload",
          reason,
          attempts: attempt,
          blockNumber: this.#identity.number,
          blockHash: this.#identity.hash,
        });
      } catch (error) {
        lastError = error;
        if (attempt < this.#maximumReloadAttempts) {
          block = await this.#resolveBlock(Number(block.number));
        }
      }
    }
    throw new Error(
      `failed to rebuild constant-product replicas: ${lastError.message}`,
      { cause: lastError },
    );
  }

  async #sync(blockTag) {
    const target = await this.#resolveBlock(blockTag);
    if (!this.#identity || !this.#snapshots) {
      return this.#reload(Number(target.number), "uninitialized");
    }
    if (Number(target.number) < this.#identity.number) {
      throw new Error(
        `target block ${target.number} is behind replica block ${this.#identity.number}`,
      );
    }
    if (Number(target.number) === this.#identity.number) {
      if (target.hash.toLowerCase() !== this.#identity.hash.toLowerCase()) {
        return this.#reload(Number(target.number), "same-height-reorg");
      }
      return Object.freeze({
        mode: "unchanged",
        blockNumber: this.#identity.number,
        blockHash: this.#identity.hash,
      });
    }

    const startingBlockNumber = this.#identity.number;
    let candidateSnapshots = this.#snapshots;
    let candidateIdentity = this.#identity;
    try {
      for (
        let blockNumber = candidateIdentity.number + 1;
        blockNumber <= Number(target.number);
        blockNumber += 1
      ) {
        const block = await this.#resolveBlock(blockNumber);
        if (block.parentHash.toLowerCase() !== candidateIdentity.hash.toLowerCase()) {
          return this.#reload(Number(target.number), "reorg-or-gap");
        }
        const updates = await Promise.all(
          this.#poolSpecs.map((spec) =>
            this.#readBlockUpdate({
              provider: this.#provider,
              snapshot: candidateSnapshots.get(spec.id),
              block,
              quoteOrigin: spec.quoteOrigin,
            }),
          ),
        );
        const confirmation = await this.#resolveBlock(blockNumber);
        if (confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
          return this.#reload(Number(target.number), "block-changed");
        }
        const advanced = new Map();
        for (let index = 0; index < this.#poolSpecs.length; index += 1) {
          const spec = this.#poolSpecs[index];
          advanced.set(
            spec.id,
            this.#applyBlock(candidateSnapshots.get(spec.id), updates[index]),
          );
        }
        assertSynchronized(advanced, confirmation, this.#poolSpecs);
        candidateSnapshots = advanced;
        candidateIdentity = Object.freeze({
          number: Number(confirmation.number),
          hash: confirmation.hash,
        });
      }
    } catch {
      return this.#reload(Number(target.number), "incremental-update-failed");
    }
    this.#snapshots = candidateSnapshots;
    this.#identity = candidateIdentity;
    return Object.freeze({
      mode: "incremental",
      blocksApplied: this.#identity.number - startingBlockNumber,
      blockNumber: this.#identity.number,
      blockHash: this.#identity.hash,
    });
  }
}
