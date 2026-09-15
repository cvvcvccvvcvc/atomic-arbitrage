import { readIchiVaultBlockUpdate } from "../../adapters/evm/advanceIchiVaultSnapshot.js";
import { refreshIchiVaultFeeAccrual } from "../../adapters/evm/ichiVaultFeeAccrual.js";
import { loadIchiVaultSnapshot } from "../../adapters/evm/loadIchiVaultSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../../adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { decodeIchiVaultStateLog } from "../../adapters/evm/ichiVaultLogDecoder.js";
import { quoteIchiImmediateExit } from "../../domain/ichiImmediateExit.js";
import { applyIchiVaultBlock } from "../../domain/ichiVaultState.js";

const REQUIRED_SPEC_FIELDS = [
  "vaultAddress",
  "sourcePoolAddress",
  "token0Address",
  "token1Address",
  "expectedTwapPeriod",
  "expectedAuxTwapPeriod",
];

function requireBlock(block, label) {
  if (!block?.hash || !Number.isInteger(Number(block.number))) {
    throw new Error(`cannot resolve ${label}`);
  }
  return block;
}

function normalizeSpec(spec) {
  if (!spec || typeof spec !== "object") {
    throw new TypeError("vaultSpec must be an object");
  }
  for (const field of REQUIRED_SPEC_FIELDS) {
    if (spec[field] === undefined || spec[field] === null) {
      throw new TypeError(`vaultSpec.${field} is required`);
    }
  }
  const sourceModel = spec.sourceModel?.type ?? "algebra-integral";
  if (sourceModel === "algebra-integral") {
    if (spec.sourcePluginAddress == null) {
      throw new TypeError("vaultSpec.sourcePluginAddress is required");
    }
    const hasBeacon = spec.sourcePluginBeaconAddress != null;
    const hasImplementation =
      spec.expectedSourcePluginImplementationAddress != null;
    const hasDirectCodeHash = spec.expectedSourcePluginCodeHash != null;
    if (hasBeacon !== hasImplementation || hasBeacon === hasDirectCodeHash) {
      throw new TypeError(
        "vaultSpec must define exactly one complete plugin identity",
      );
    }
  } else if (sourceModel !== "standard-v3") {
    throw new TypeError(`unsupported ICHI source model ${sourceModel}`);
  }
  if (spec.includeOracleHistory === false) {
    throw new TypeError("IchiVaultReplica requires raw oracle history");
  }
  return Object.freeze({ ...spec });
}

function publicReadView(snapshot, quote) {
  return Object.freeze({
    blockNumber: snapshot.blockNumber,
    blockHash: snapshot.blockHash,
    snapshot,
    quoteImmediateExit(deposit1) {
      return quote(snapshot, deposit1);
    },
  });
}

function projectedUpdate(snapshot, block, logs) {
  if (!Array.isArray(logs)) throw new TypeError("logs must be an array");
  const ownedAddresses = new Set(
    [
      snapshot.vaultAddress,
      snapshot.sourcePoolAddress,
      snapshot.sourcePluginAddress,
      snapshot.sourcePluginBeaconAddress,
      snapshot.feeAccrual?.vaultFactoryAddress,
      snapshot.token0,
      snapshot.token1,
    ]
      .filter(Boolean)
      .map((value) => value.toLowerCase()),
  );
  const ownedLogs = logs.filter(
    (log) =>
      typeof log?.address === "string" &&
      ownedAddresses.has(log.address.toLowerCase()),
  );
  for (const log of ownedLogs) {
    if (Number(log.blockNumber) !== Number(block.number) || log.removed === true) {
      throw new Error("ICHI projection log has the wrong block identity");
    }
  }
  return {
    number: Number(block.number),
    hash: block.hash,
    parentHash: block.parentHash,
    timestamp: Number(block.timestamp),
    events: ownedLogs
      .map((log) => decodeIchiVaultStateLog(log, snapshot))
      .filter((event) => event !== null),
  };
}

/** Owns one immutable, canonical generation of the ICHI pricing snapshot. */
export class IchiVaultReplica {
  #provider;
  #vaultSpec;
  #snapshot = null;
  #operationQueue = Promise.resolve();
  #loadSnapshot;
  #readBlockUpdate;
  #applyBlock;
  #quote;
  #refreshFeeAccrual;
  #maximumReloadAttempts;

  constructor({
    provider,
    vaultSpec,
    maximumReloadAttempts = 2,
    loadSnapshot,
    readBlockUpdate = readIchiVaultBlockUpdate,
    applyBlock = applyIchiVaultBlock,
    quote = quoteIchiImmediateExit,
    refreshFeeAccrual = refreshIchiVaultFeeAccrual,
  }) {
    if (!provider || typeof provider.getBlock !== "function") {
      throw new TypeError("provider must implement getBlock");
    }
    if (!Number.isInteger(maximumReloadAttempts) || maximumReloadAttempts < 1) {
      throw new TypeError("maximumReloadAttempts must be a positive integer");
    }
    if (typeof refreshFeeAccrual !== "function") {
      throw new TypeError("refreshFeeAccrual must be a function");
    }
    this.#provider = provider;
    this.#vaultSpec = normalizeSpec(vaultSpec);
    this.#maximumReloadAttempts = maximumReloadAttempts;
    this.#loadSnapshot =
      loadSnapshot ??
      (this.#vaultSpec.sourceModel?.type === "standard-v3"
        ? loadStandardV3IchiVaultSnapshot
        : loadIchiVaultSnapshot);
    this.#readBlockUpdate = readBlockUpdate;
    this.#applyBlock = applyBlock;
    this.#quote = quote;
    this.#refreshFeeAccrual = refreshFeeAccrual;
  }

  bootstrap(blockTag = "latest") {
    return this.#enqueue(() => this.#reload(blockTag, "bootstrap"));
  }

  syncTo(blockTag = "latest") {
    return this.#enqueue(() => this.#sync(blockTag));
  }

  status() {
    if (!this.#snapshot) return Object.freeze({ ready: false });
    return Object.freeze({
      ready: true,
      blockNumber: this.#snapshot.blockNumber,
      blockHash: this.#snapshot.blockHash,
      spotTick: this.#snapshot.spotTick,
      twapTick: this.#snapshot.twapTick,
      auxTwapTick: this.#snapshot.auxTwapTick,
    });
  }

  readView() {
    if (!this.#snapshot) throw new Error("ICHI Vault replica is not initialized");
    return publicReadView(this.#snapshot, this.#quote);
  }

  projectBlock({ block, logs }) {
    if (!this.#snapshot) throw new Error("ICHI Vault replica is not initialized");
    const projected = this.#applyBlock(
      this.#snapshot,
      projectedUpdate(this.#snapshot, block, logs),
    );
    return publicReadView(projected, this.#quote);
  }

  commitBlock({ block, logs }) {
    return this.#enqueue(async () => {
      if (!this.#snapshot) throw new Error("ICHI Vault replica is not initialized");
      const update = projectedUpdate(this.#snapshot, block, logs);
      const committed = await this.#applyCanonicalUpdate(
        this.#snapshot,
        update,
      );
      this.#snapshot = committed;
      return Object.freeze({
        mode: "commitBlock",
        blockNumber: committed.blockNumber,
        blockHash: committed.blockHash,
      });
    });
  }

  #enqueue(operation) {
    const result = this.#operationQueue.then(operation, operation);
    this.#operationQueue = result.catch(() => undefined);
    return result;
  }

  async #resolveBlock(blockTag) {
    return requireBlock(await this.#provider.getBlock(blockTag), `block ${blockTag}`);
  }

  async #applyCanonicalUpdate(snapshot, update) {
    let committed = this.#applyBlock(snapshot, update);
    if (committed.feeAccrualDirty === true) {
      committed = await this.#refreshFeeAccrual({
        provider: this.#provider,
        snapshot: committed,
        blockTag: Number(update.number),
        quoteOrigin: this.#vaultSpec.quoteOrigin,
        multicallAddress: this.#vaultSpec.multicallAddress,
      });
    }
    return committed;
  }

  async #reload(blockTag, reason) {
    let block = await this.#resolveBlock(blockTag);
    let lastError;
    for (let attempt = 1; attempt <= this.#maximumReloadAttempts; attempt += 1) {
      try {
        const snapshot = await this.#loadSnapshot({
          provider: this.#provider,
          ...this.#vaultSpec,
          blockTag: Number(block.number),
        });
        const confirmation = await this.#resolveBlock(Number(block.number));
        if (
          snapshot.blockNumber !== Number(confirmation.number) ||
          snapshot.blockHash.toLowerCase() !== confirmation.hash.toLowerCase()
        ) {
          throw new Error("loaded ICHI snapshot has the wrong block identity");
        }
        this.#snapshot = snapshot;
        return Object.freeze({
          mode: "reload",
          reason,
          attempts: attempt,
          blockNumber: snapshot.blockNumber,
          blockHash: snapshot.blockHash,
        });
      } catch (error) {
        lastError = error;
        if (attempt < this.#maximumReloadAttempts) {
          block = await this.#resolveBlock(Number(block.number));
        }
      }
    }
    throw new Error(`failed to rebuild ICHI Vault replica: ${lastError.message}`, {
      cause: lastError,
    });
  }

  async #sync(blockTag) {
    const target = await this.#resolveBlock(blockTag);
    if (!this.#snapshot) {
      return this.#reload(Number(target.number), "uninitialized");
    }
    if (Number(target.number) < this.#snapshot.blockNumber) {
      throw new Error(
        `target block ${target.number} is behind replica block ${this.#snapshot.blockNumber}`,
      );
    }
    if (Number(target.number) === this.#snapshot.blockNumber) {
      if (target.hash.toLowerCase() !== this.#snapshot.blockHash.toLowerCase()) {
        return this.#reload(Number(target.number), "same-height-reorg");
      }
      return Object.freeze({
        mode: "unchanged",
        blockNumber: this.#snapshot.blockNumber,
        blockHash: this.#snapshot.blockHash,
      });
    }

    const startingBlockNumber = this.#snapshot.blockNumber;
    let candidate = this.#snapshot;
    try {
      for (
        let blockNumber = candidate.blockNumber + 1;
        blockNumber <= Number(target.number);
        blockNumber += 1
      ) {
        const block = await this.#resolveBlock(blockNumber);
        if (block.parentHash.toLowerCase() !== candidate.blockHash.toLowerCase()) {
          return this.#reload(Number(target.number), "reorg-or-gap");
        }
        const update = await this.#readBlockUpdate({
          provider: this.#provider,
          snapshot: candidate,
          block,
        });
        const confirmation = await this.#resolveBlock(blockNumber);
        if (confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
          return this.#reload(Number(target.number), "block-changed");
        }
        candidate = await this.#applyCanonicalUpdate(candidate, update);
      }
    } catch {
      return this.#reload(Number(target.number), "incremental-update-failed");
    }

    this.#snapshot = candidate;
    return Object.freeze({
      mode: "incremental",
      blocksApplied: candidate.blockNumber - startingBlockNumber,
      blockNumber: candidate.blockNumber,
      blockHash: candidate.blockHash,
    });
  }
}
