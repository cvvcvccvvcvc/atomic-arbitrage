function requireReplica(replica, label) {
  if (
    !replica ||
    typeof replica.bootstrap !== "function" ||
    typeof replica.syncTo !== "function" ||
    typeof replica.commitBlock !== "function" ||
    typeof replica.readView !== "function" ||
    typeof replica.projectBlock !== "function"
  ) {
    throw new TypeError(
      `${label} must implement bootstrap, syncTo, commitBlock, readView, and projectBlock`,
    );
  }
  return replica;
}

function combinedView(entries) {
  if (entries.length === 0) throw new Error("mixed exit-pool replicas are empty");
  const first = entries[0].view;
  const blockNumber = Number(first.blockNumber);
  const blockHash = String(first.blockHash);
  const pools = [];
  const owners = new Map();
  const viewsByModel = new Map();
  for (const { model, view } of entries) {
    if (
      Number(view.blockNumber) !== blockNumber ||
      String(view.blockHash).toLowerCase() !== blockHash.toLowerCase()
    ) {
      throw new Error("mixed exit-pool replicas have mismatched block identities");
    }
    viewsByModel.set(model, view);
    for (const pool of view.pools) {
      if (owners.has(pool.id)) throw new Error(`duplicate pool id ${pool.id}`);
      owners.set(pool.id, model);
      pools.push(Object.freeze({ ...pool, model: pool.model ?? model }));
    }
  }
  return Object.freeze({
    blockNumber,
    blockHash,
    pools: Object.freeze(pools),
    quoteExactInput(poolId, tokenIn, amountIn) {
      const model = owners.get(poolId);
      if (!model) throw new Error(`unknown pool ${poolId}`);
      return viewsByModel.get(model).quoteExactInput(poolId, tokenIn, amountIn);
    },
    createQuoteSession() {
      const sessions = new Map();
      return Object.freeze({
        quoteExactInput(poolId, tokenIn, amountIn) {
          const model = owners.get(poolId);
          if (!model) throw new Error(`unknown pool ${poolId}`);
          if (!sessions.has(model)) {
            const view = viewsByModel.get(model);
            if (typeof view.createQuoteSession !== "function") {
              throw new Error(`${model} does not support sequential quote sessions`);
            }
            sessions.set(model, view.createQuoteSession());
          }
          return sessions
            .get(model)
            .quoteExactInput(poolId, tokenIn, amountIn);
        },
      });
    },
  });
}

function failedUpdateMessage(results, replicas) {
  return results
    .map((result, index) => ({ result, model: replicas[index].model }))
    .filter(({ result }) => result.status === "rejected")
    .map(
      ({ result, model }) =>
        `${model}: ${result.reason?.message ?? result.reason}`,
    )
    .join("; ");
}

/** Publishes one coherent view over exit pools with different curve models. */
export class MixedExitPoolReplicaSet {
  #replicas;
  #generation = null;
  #operationQueue = Promise.resolve();

  constructor({ replicas }) {
    if (!Array.isArray(replicas) || replicas.length < 2) {
      throw new TypeError("replicas must contain at least two model groups");
    }
    const models = new Set();
    this.#replicas = replicas.map(({ model, replica }) => {
      if (typeof model !== "string" || model.length === 0) {
        throw new TypeError("every mixed exit-pool replica must define its model");
      }
      if (models.has(model)) throw new Error(`duplicate exit-pool model ${model}`);
      models.add(model);
      return Object.freeze({ model, replica: requireReplica(replica, model) });
    });
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#update("bootstrap", blockTag));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#update("syncTo", blockTag));
  }

  commitBlock(update) {
    return this.#enqueue(() => this.#update("commitBlock", update));
  }

  projectBlock(update) {
    if (!this.#generation) {
      throw new Error("mixed exit-pool replicas are not initialized");
    }
    return combinedView(
      this.#replicas.map(({ model, replica }) => ({
        model,
        view: replica.projectBlock(update),
      })),
    );
  }

  readView() {
    if (!this.#generation) {
      throw new Error("mixed exit-pool replicas are not initialized");
    }
    return this.#generation;
  }

  status() {
    if (!this.#generation) return Object.freeze({ ready: false });
    return Object.freeze({
      ready: true,
      blockNumber: this.#generation.blockNumber,
      blockHash: this.#generation.blockHash,
      poolCount: this.#generation.pools.length,
    });
  }

  #enqueue(operation) {
    const result = this.#operationQueue.then(operation, operation);
    this.#operationQueue = result.catch(() => undefined);
    return result;
  }

  async #update(method, argument) {
    const results = await Promise.allSettled(
      this.#replicas.map(({ replica }) => replica[method](argument)),
    );
    if (results.some((result) => result.status === "rejected")) {
      throw new Error(
        `failed to update mixed exit-pool replicas: ${failedUpdateMessage(
          results,
          this.#replicas,
        )}`,
      );
    }
    const generation = combinedView(
      this.#replicas.map(({ model, replica }) => ({
        model,
        view: replica.readView(),
      })),
    );
    this.#generation = generation;
    return Object.freeze({
      mode: method,
      blockNumber: generation.blockNumber,
      blockHash: generation.blockHash,
    });
  }
}
