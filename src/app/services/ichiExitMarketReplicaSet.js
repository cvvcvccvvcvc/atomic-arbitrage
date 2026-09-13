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

function requireBlock(block, label) {
  if (
    typeof block?.hash !== "string" ||
    block.hash.length === 0 ||
    !Number.isInteger(Number(block.number))
  ) {
    throw new Error(`cannot resolve ${label}`);
  }
  return Object.freeze({
    number: Number(block.number),
    hash: block.hash,
  });
}

function sameBlock(view, block) {
  return (
    view.blockNumber === block.number &&
    view.blockHash.toLowerCase() === block.hash.toLowerCase()
  );
}

function address(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`${label} is not a valid address`);
  }
  return value.toLowerCase();
}

function assertCompatiblePair(vaultView, exitPoolsView) {
  const expected = new Set([
    address(vaultView.snapshot.token0, "vault token0"),
    address(vaultView.snapshot.token1, "vault token1"),
  ]);
  if (expected.size !== 2) throw new Error("vault tokens must be distinct");

  for (const pool of exitPoolsView.pools) {
    const actual = new Set([
      address(pool.token0?.address, `pool ${pool.id} token0`),
      address(pool.token1?.address, `pool ${pool.id} token1`),
    ]);
    if (actual.size !== 2 || [...expected].some((token) => !actual.has(token))) {
      throw new Error(`pool ${pool.id} does not match the Vault token pair`);
    }
  }
}

function publicReadView(generation) {
  return Object.freeze({
    blockNumber: generation.blockNumber,
    blockHash: generation.blockHash,
    vaultSnapshot: generation.vaultView.snapshot,
    pools: generation.exitPoolsView.pools,
    quoteImmediateExit(deposit1) {
      return generation.vaultView.quoteImmediateExit(deposit1);
    },
    quoteExactInput(poolId, tokenIn, amountIn) {
      return generation.exitPoolsView.quoteExactInput(poolId, tokenIn, amountIn);
    },
  });
}

function failedUpdateMessage(results) {
  const failures = results
    .map((result, index) => ({
      result,
      label: index === 0 ? "Vault" : "exit pools",
    }))
    .filter(({ result }) => result.status === "rejected")
    .map(({ result, label }) => `${label}: ${result.reason?.message ?? result.reason}`);
  return failures.join("; ");
}

/**
 * Publishes one immutable Vault + exit-pool generation. Child replicas may
 * advance independently while an update is in progress, but a planner can only
 * observe the last generation whose block number and hash matched everywhere.
 */
export class IchiExitMarketReplicaSet {
  #provider;
  #vaultReplica;
  #exitPoolsReplica;
  #generation = null;
  #operationQueue = Promise.resolve();

  constructor({ provider, vaultReplica, exitPoolsReplica }) {
    if (!provider || typeof provider.getBlock !== "function") {
      throw new TypeError("provider must implement getBlock");
    }
    this.#provider = provider;
    this.#vaultReplica = requireReplica(vaultReplica, "vaultReplica");
    this.#exitPoolsReplica = requireReplica(exitPoolsReplica, "exitPoolsReplica");
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#update(blockTag, "bootstrap"));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#update(blockTag, "syncTo"));
  }

  commitBlock({ block, logs, feePipsByPool = null }) {
    return this.#enqueue(() =>
      this.#commitBlock({ block, logs, feePipsByPool }),
    );
  }

  status() {
    if (!this.#generation) return Object.freeze({ ready: false });
    return Object.freeze({
      ready: true,
      blockNumber: this.#generation.blockNumber,
      blockHash: this.#generation.blockHash,
      poolCount: this.#generation.exitPoolsView.pools.length,
    });
  }

  readView() {
    if (!this.#generation) {
      throw new Error("ICHI exit-market replicas are not initialized");
    }
    return publicReadView(this.#generation);
  }

  projectBlock({ block, logs, feePipsByPool = null }) {
    if (!this.#generation) {
      throw new Error("ICHI exit-market replicas are not initialized");
    }
    if (
      Number(block?.number) !== this.#generation.blockNumber + 1 ||
      typeof block?.parentHash !== "string" ||
      block.parentHash.toLowerCase() !== this.#generation.blockHash.toLowerCase()
    ) {
      throw new Error("pending block does not extend the published canonical market");
    }
    const vaultView = this.#vaultReplica.projectBlock({ block, logs });
    const exitPoolsView = this.#exitPoolsReplica.projectBlock({
      block,
      logs,
      feePipsByPool,
    });
    const target = requireBlock(block, "pending block identity");
    if (!sameBlock(vaultView, target) || !sameBlock(exitPoolsView, target)) {
      throw new Error("pending market projection has mismatched child identities");
    }
    assertCompatiblePair(vaultView, exitPoolsView);
    return publicReadView(
      Object.freeze({
        blockNumber: target.number,
        blockHash: target.hash,
        vaultView,
        exitPoolsView,
      }),
    );
  }

  #enqueue(operation) {
    const result = this.#operationQueue.then(operation, operation);
    this.#operationQueue = result.catch(() => undefined);
    return result;
  }

  async #resolveBlock(blockTag) {
    if (blockTag && typeof blockTag === "object") {
      return requireBlock(blockTag, "supplied block identity");
    }
    return requireBlock(await this.#provider.getBlock(blockTag), `block ${blockTag}`);
  }

  async #update(blockTag, operation) {
    const target = await this.#resolveBlock(blockTag);
    const method = operation === "bootstrap" ? "bootstrap" : "syncTo";
    const results = await Promise.allSettled([
      this.#vaultReplica[method](target.number),
      this.#exitPoolsReplica[method](target.number),
    ]);
    if (results.some((result) => result.status === "rejected")) {
      throw new Error(
        `failed to update coherent market replicas: ${failedUpdateMessage(results)}`,
      );
    }

    const vaultView = this.#vaultReplica.readView();
    const exitPoolsView = this.#exitPoolsReplica.readView();
    if (!sameBlock(vaultView, target)) {
      throw new Error("Vault replica is not at the confirmed market block identity");
    }
    if (!sameBlock(exitPoolsView, target)) {
      throw new Error("exit-pool replicas are not at the confirmed market block identity");
    }
    assertCompatiblePair(vaultView, exitPoolsView);

    this.#generation = Object.freeze({
      blockNumber: target.number,
      blockHash: target.hash,
      vaultView,
      exitPoolsView,
    });
    return Object.freeze({
      mode: operation,
      blockNumber: target.number,
      blockHash: target.hash,
    });
  }

  async #commitBlock({ block, logs, feePipsByPool }) {
    if (!this.#generation) {
      throw new Error("ICHI exit-market replicas are not initialized");
    }
    if (!Array.isArray(logs)) throw new TypeError("logs must be an array");
    const target = requireBlock(block, "committed block identity");
    if (
      target.number !== this.#generation.blockNumber + 1 ||
      typeof block.parentHash !== "string" ||
      block.parentHash.toLowerCase() !== this.#generation.blockHash.toLowerCase()
    ) {
      throw new Error("committed block does not extend the published market");
    }
    const results = await Promise.allSettled([
      this.#vaultReplica.commitBlock({ block, logs }),
      this.#exitPoolsReplica.commitBlock({
        block,
        logs,
        ...(feePipsByPool === null ? {} : { feePipsByPool }),
      }),
    ]);
    if (results.some((result) => result.status === "rejected")) {
      throw new Error(
        `failed to commit coherent market replicas: ${failedUpdateMessage(results)}`,
      );
    }
    const vaultView = this.#vaultReplica.readView();
    const exitPoolsView = this.#exitPoolsReplica.readView();
    if (!sameBlock(vaultView, target) || !sameBlock(exitPoolsView, target)) {
      throw new Error("committed market replicas have mismatched block identities");
    }
    assertCompatiblePair(vaultView, exitPoolsView);
    this.#generation = Object.freeze({
      blockNumber: target.number,
      blockHash: target.hash,
      vaultView,
      exitPoolsView,
    });
    return Object.freeze({
      mode: "commitBlock",
      blockNumber: target.number,
      blockHash: target.hash,
    });
  }
}
