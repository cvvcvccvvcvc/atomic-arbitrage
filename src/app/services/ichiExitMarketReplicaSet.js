import {
  exactInputRoutes,
  quoteExactInputRoute,
} from "../../domain/exactInputRoute.js";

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

function publicReadView(generation, configuredRoutes, depositTokenIndex) {
  const snapshot = generation.vaultView.snapshot;
  const depositToken =
    depositTokenIndex === 0 ? snapshot.token0 : snapshot.token1;
  const pairedToken =
    depositTokenIndex === 0 ? snapshot.token1 : snapshot.token0;
  const routes = exactInputRoutes({
    routes: configuredRoutes,
    pools: generation.exitPoolsView.pools,
    tokenInAddress: pairedToken,
    tokenOutAddress: depositToken,
  });
  const routesById = new Map(routes.map((route) => [route.id, route]));
  const routeForInput = (route, tokenIn) => {
    const normalized = String(tokenIn).toLowerCase();
    if (normalized === route.tokenPath[0]) return route;
    if (normalized === route.tokenPath.at(-1)) {
      return Object.freeze({
        id: route.id,
        poolIds: Object.freeze([...route.poolIds].reverse()),
        tokenPath: Object.freeze([...route.tokenPath].reverse()),
      });
    }
    throw new Error(`route ${route.id} received a token outside its endpoints`);
  };
  return Object.freeze({
    blockNumber: generation.blockNumber,
    blockHash: generation.blockHash,
    vaultSnapshot: snapshot,
    pools: generation.exitPoolsView.pools,
    exitRoutes: routes,
    quoteImmediateExit(deposit1) {
      return generation.vaultView.quoteImmediateExit(deposit1);
    },
    quoteExactInput(routeId, tokenIn, amountIn) {
      const route = routesById.get(routeId);
      if (!route) throw new Error(`unknown exit route ${routeId}`);
      return quoteExactInputRoute({
        route,
        tokenInAddress: tokenIn,
        amountIn,
        quotePoolExactInput: generation.exitPoolsView.quoteExactInput,
      });
    },
    quotePoolExactInput(poolId, tokenIn, amountIn) {
      return generation.exitPoolsView.quoteExactInput(poolId, tokenIn, amountIn);
    },
    createQuoteSession() {
      if (typeof generation.exitPoolsView.createQuoteSession !== "function") {
        throw new Error("exit pools do not support sequential quote sessions");
      }
      const poolSession = generation.exitPoolsView.createQuoteSession();
      return Object.freeze({
        quoteExactInput(routeId, tokenIn, amountIn) {
          const configured = routesById.get(routeId);
          if (!configured) throw new Error(`unknown exit route ${routeId}`);
          const route = routeForInput(configured, tokenIn);
          return quoteExactInputRoute({
            route,
            tokenInAddress: tokenIn,
            amountIn,
            quotePoolExactInput: poolSession.quoteExactInput,
          });
        },
      });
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
    .map(
      ({ result, label }) =>
        `${label}: ${result.reason?.message ?? result.reason}`,
    );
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
  #exitRoutes;
  #depositTokenIndex;
  #generation = null;
  #operationQueue = Promise.resolve();

  constructor({
    provider,
    vaultReplica,
    exitPoolsReplica,
    exitRoutes = null,
    depositTokenIndex = 1,
  }) {
    if (!provider || typeof provider.getBlock !== "function") {
      throw new TypeError("provider must implement getBlock");
    }
    this.#provider = provider;
    this.#vaultReplica = requireReplica(vaultReplica, "vaultReplica");
    this.#exitPoolsReplica = requireReplica(
      exitPoolsReplica,
      "exitPoolsReplica",
    );
    if (exitRoutes !== null && !Array.isArray(exitRoutes)) {
      throw new TypeError("exitRoutes must be an array or null");
    }
    if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
      throw new TypeError("depositTokenIndex must be 0 or 1");
    }
    this.#exitRoutes = exitRoutes;
    this.#depositTokenIndex = depositTokenIndex;
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#update(blockTag, "bootstrap"));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#update(blockTag, "syncTo"));
  }

  commitBlock({
    block,
    logs,
    feePipsByPool = null,
    balancerTokenRatesByPool = null,
  }) {
    return this.#enqueue(() =>
      this.#commitBlock({
        block,
        logs,
        feePipsByPool,
        balancerTokenRatesByPool,
      }),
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
    return publicReadView(
      this.#generation,
      this.#exitRoutes,
      this.#depositTokenIndex,
    );
  }

  projectBlock({
    block,
    logs,
    feePipsByPool = null,
    balancerTokenRatesByPool = null,
  }) {
    if (!this.#generation) {
      throw new Error("ICHI exit-market replicas are not initialized");
    }
    if (
      Number(block?.number) !== this.#generation.blockNumber + 1 ||
      typeof block?.parentHash !== "string" ||
      block.parentHash.toLowerCase() !==
        this.#generation.blockHash.toLowerCase()
    ) {
      throw new Error(
        "pending block does not extend the published canonical market",
      );
    }
    const vaultView = this.#vaultReplica.projectBlock({ block, logs });
    const exitPoolsView = this.#exitPoolsReplica.projectBlock({
      block,
      logs,
      feePipsByPool,
      balancerTokenRatesByPool,
    });
    const target = requireBlock(block, "pending block identity");
    if (!sameBlock(vaultView, target) || !sameBlock(exitPoolsView, target)) {
      throw new Error(
        "pending market projection has mismatched child identities",
      );
    }
    return publicReadView(
      Object.freeze({
        blockNumber: target.number,
        blockHash: target.hash,
        vaultView,
        exitPoolsView,
      }),
      this.#exitRoutes,
      this.#depositTokenIndex,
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
    return requireBlock(
      await this.#provider.getBlock(blockTag),
      `block ${blockTag}`,
    );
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
      throw new Error(
        "Vault replica is not at the confirmed market block identity",
      );
    }
    if (!sameBlock(exitPoolsView, target)) {
      throw new Error(
        "exit-pool replicas are not at the confirmed market block identity",
      );
    }
    const generation = Object.freeze({
      blockNumber: target.number,
      blockHash: target.hash,
      vaultView,
      exitPoolsView,
    });
    publicReadView(generation, this.#exitRoutes, this.#depositTokenIndex);
    this.#generation = generation;
    return Object.freeze({
      mode: operation,
      blockNumber: target.number,
      blockHash: target.hash,
    });
  }

  async #commitBlock({ block, logs, feePipsByPool, balancerTokenRatesByPool }) {
    if (!this.#generation) {
      throw new Error("ICHI exit-market replicas are not initialized");
    }
    if (!Array.isArray(logs)) throw new TypeError("logs must be an array");
    const target = requireBlock(block, "committed block identity");
    if (
      target.number !== this.#generation.blockNumber + 1 ||
      typeof block.parentHash !== "string" ||
      block.parentHash.toLowerCase() !==
        this.#generation.blockHash.toLowerCase()
    ) {
      throw new Error("committed block does not extend the published market");
    }
    const results = await Promise.allSettled([
      this.#vaultReplica.commitBlock({ block, logs }),
      this.#exitPoolsReplica.commitBlock({
        block,
        logs,
        ...(feePipsByPool === null ? {} : { feePipsByPool }),
        ...(balancerTokenRatesByPool == null
          ? {}
          : { balancerTokenRatesByPool }),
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
      throw new Error(
        "committed market replicas have mismatched block identities",
      );
    }
    const generation = Object.freeze({
      blockNumber: target.number,
      blockHash: target.hash,
      vaultView,
      exitPoolsView,
    });
    publicReadView(generation, this.#exitRoutes, this.#depositTokenIndex);
    this.#generation = generation;
    return Object.freeze({
      mode: "commitBlock",
      blockNumber: target.number,
      blockHash: target.hash,
    });
  }
}
