const HASH = /^0x[0-9a-fA-F]{64}$/;

function blockIdentity(value, label) {
  const number = Number(value?.number);
  if (
    !Number.isSafeInteger(number) ||
    number < 0 ||
    typeof value?.hash !== "string" ||
    !HASH.test(value.hash)
  ) {
    throw new Error(`${label} has an invalid block identity`);
  }
  return Object.freeze({ number, hash: value.hash.toLowerCase() });
}

function logIdentity(log) {
  return `${String(log.address).toLowerCase()}:${String(log.transactionHash).toLowerCase()}:${Number(log.logIndex ?? log.index)}`;
}

function orderedLogs(logs) {
  return [...logs.values()].sort(
    (left, right) =>
      Number(left.transactionIndex) - Number(right.transactionIndex) ||
      Number(left.logIndex ?? left.index) - Number(right.logIndex ?? right.index),
  );
}

/**
 * Turns canonical head and filtered-log notifications into complete blocks.
 * A block is emitted only after its child head seals the boundary. A bounded
 * missing-head range is retained for verified HTTP backfill; inconsistent or
 * late data still invalidates the anchor.
 */
export class CanonicalBlockAssembler {
  #anchor = null;
  #heads = new Map();
  #logs = new Map();
  #gapCount = 0;
  #committedBlocks = 0;
  #pendingBackfill = null;
  #maximumBufferedBlocks;

  constructor({ maximumBufferedBlocks = 128 } = {}) {
    if (!Number.isInteger(maximumBufferedBlocks) || maximumBufferedBlocks < 2) {
      throw new TypeError("maximumBufferedBlocks must be an integer of at least 2");
    }
    this.#maximumBufferedBlocks = maximumBufferedBlocks;
  }

  anchor(block) {
    this.#anchor = blockIdentity(block, "canonical anchor");
    this.#pendingBackfill = null;
    for (const number of this.#heads.keys()) {
      if (number <= this.#anchor.number) this.#heads.delete(number);
    }
    for (const number of this.#logs.keys()) {
      if (number <= this.#anchor.number) this.#logs.delete(number);
    }
    return this.#drain();
  }

  acceptEvent(event) {
    if (event?.kind === "canonical-head") return this.#acceptHead(event.head);
    if (event?.kind === "canonical-log") return this.#acceptLog(event.payload);
    throw new Error(`unsupported canonical stream event ${event?.kind}`);
  }

  status() {
    return Object.freeze({
      ready: this.#anchor !== null,
      anchor: this.#anchor,
      bufferedHeads: this.#heads.size,
      bufferedLogBlocks: this.#logs.size,
      gapCount: this.#gapCount,
      committedBlocks: this.#committedBlocks,
      pendingBackfill: this.#pendingBackfill,
    });
  }

  /**
   * Returns the unsealed direct child of the committed anchor. This is a
   * current-head execution candidate only; the normal drain path remains the
   * sole owner of canonical commits.
   */
  currentProjection() {
    if (this.#anchor === null || this.#pendingBackfill !== null) return null;
    const number = this.#anchor.number + 1;
    const block = this.#heads.get(number);
    if (!block || block.parentHash !== this.#anchor.hash) return null;
    return Object.freeze({
      kind: "canonical-projection",
      block,
      logs: Object.freeze(orderedLogs(this.#logs.get(number) ?? new Map())),
    });
  }

  #acceptHead(head) {
    const normalized = Object.freeze({
      ...head,
      ...blockIdentity(head, "canonical head"),
      parentHash: String(head?.parentHash).toLowerCase(),
      timestamp: Number(head?.timestamp),
    });
    if (!HASH.test(normalized.parentHash)) {
      return this.#invalidate("canonical head has an invalid parent hash");
    }
    if (!Number.isSafeInteger(normalized.timestamp) || normalized.timestamp < 0) {
      return this.#invalidate("canonical head has an invalid timestamp");
    }
    if (this.#anchor && normalized.number <= this.#anchor.number) {
      if (
        normalized.number === this.#anchor.number &&
        normalized.hash !== this.#anchor.hash
      ) {
        return this.#invalidate("canonical anchor changed at the same height");
      }
      return [];
    }
    const existing = this.#heads.get(normalized.number);
    if (existing && existing.hash !== normalized.hash) {
      return this.#invalidate("canonical head changed before commit");
    }
    this.#heads.set(normalized.number, normalized);
    if (this.#heads.size > this.#maximumBufferedBlocks) {
      return this.#invalidate("canonical head buffer exceeded its bound");
    }
    return this.#drain();
  }

  #acceptLog(log) {
    const blockNumber = Number(log?.blockNumber);
    if (!Number.isSafeInteger(blockNumber) || blockNumber < 0) {
      return this.#invalidate("canonical log has an invalid block number");
    }
    if (log.removed === true) {
      return this.#invalidate("canonical stream returned a removed log");
    }
    if (this.#anchor && blockNumber <= this.#anchor.number) {
      return this.#invalidate("canonical log arrived after its block was committed");
    }
    const blockLogs = this.#logs.get(blockNumber) ?? new Map();
    blockLogs.set(logIdentity(log), Object.freeze({ ...log }));
    this.#logs.set(blockNumber, blockLogs);
    const head = this.#heads.get(blockNumber);
    if (
      head &&
      typeof log.blockHash === "string" &&
      log.blockHash.toLowerCase() !== head.hash
    ) {
      return this.#invalidate("canonical log and head hashes do not match");
    }
    if (this.#logs.size > this.#maximumBufferedBlocks) {
      return this.#invalidate("canonical log buffer exceeded its bound");
    }
    return [];
  }

  #drain() {
    if (!this.#anchor) return [];
    const emitted = [];
    while (true) {
      const nextNumber = this.#anchor.number + 1;
      const next = this.#heads.get(nextNumber);
      if (!next) {
        const firstFutureNumber = [...this.#heads.keys()]
          .filter((number) => number > nextNumber)
          .sort((left, right) => left - right)[0];
        if (firstFutureNumber !== undefined && this.#pendingBackfill === null) {
          const nextIdentity = this.#heads.get(firstFutureNumber);
          this.#pendingBackfill = Object.freeze({
            kind: "canonical-backfill",
            reason: "canonical head sequence has a gap",
            requestId: `${this.#anchor.number}:${this.#anchor.hash}:${nextIdentity.number}:${nextIdentity.hash}`,
            previousIdentity: this.#anchor,
            nextIdentity,
            fromBlock: nextNumber,
            toBlock: firstFutureNumber - 1,
          });
          return [...emitted, this.#pendingBackfill];
        }
        break;
      }
      this.#pendingBackfill = null;
      const seal = this.#heads.get(nextNumber + 1);
      if (!seal) break;
      if (next.parentHash !== this.#anchor.hash || seal.parentHash !== next.hash) {
        return [...emitted, ...this.#invalidate("canonical parent hash sequence changed")];
      }
      const logs = orderedLogs(this.#logs.get(nextNumber) ?? new Map());
      if (
        logs.some(
          (log) =>
            typeof log.blockHash === "string" &&
            log.blockHash.toLowerCase() !== next.hash,
        )
      ) {
        return [...emitted, ...this.#invalidate("canonical block contains a foreign log")];
      }
      emitted.push(
        Object.freeze({
          kind: "canonical-block",
          block: next,
          logs: Object.freeze(logs),
        }),
      );
      this.#anchor = blockIdentity(next, "committed canonical block");
      this.#heads.delete(nextNumber);
      this.#logs.delete(nextNumber);
      this.#committedBlocks += 1;
    }
    return emitted;
  }

  #invalidate(reason) {
    this.#anchor = null;
    this.#heads.clear();
    this.#logs.clear();
    this.#pendingBackfill = null;
    this.#gapCount += 1;
    return [Object.freeze({ kind: "gap", reason })];
  }
}
