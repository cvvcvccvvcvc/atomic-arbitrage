const HASH = /^0x[0-9a-fA-F]{64}$/;

function quantity(value, label) {
  if (
    !(
      (typeof value === "number" && Number.isInteger(value)) ||
      (typeof value === "string" && /^(?:0x[0-9a-fA-F]+|[0-9]+)$/.test(value))
    )
  ) {
    throw new Error(`${label} is not an integer quantity`);
  }
  let parsed;
  try {
    parsed = typeof value === "number" ? BigInt(value) : BigInt(value);
  } catch {
    throw new Error(`${label} is not an integer quantity`);
  }
  if (parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label} is outside the safe integer range`);
  }
  return Number(parsed);
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new Error(`${label} is not a 32-byte hash`);
  }
  return value.toLowerCase();
}

function transactionIdentity(transaction, index) {
  const value = typeof transaction === "string" ? transaction : transaction?.hash;
  return hash(value, `flashblock transaction ${index}`);
}

function identity({ number, blockHash, parentHash, timestamp }) {
  return Object.freeze({
    number: quantity(number, "flashblock number"),
    hash: hash(blockHash, "flashblock hash"),
    parentHash: hash(parentHash, "flashblock parent hash"),
    timestamp: quantity(timestamp, "flashblock timestamp"),
  });
}

function standardPayload(payload) {
  if (!Array.isArray(payload.transactions)) {
    throw new Error("standard flashblock has no transaction array");
  }
  const transactions = payload.transactions.map(transactionIdentity);
  return {
    shape: "accumulated-block",
    identity: identity({
      number: payload.number,
      blockHash: payload.hash,
      parentHash: payload.parentHash,
      timestamp: payload.timestamp,
    }),
    transactions,
    transactionCount: transactions.length,
    index: null,
    payloadId: null,
  };
}

function rawPayload(payload, previous) {
  if (typeof payload.payload_id !== "string" || payload.payload_id.length === 0) {
    throw new Error("raw flashblock has no payload_id");
  }
  const index = quantity(payload.index, "flashblock index");
  if (!payload.diff || !Array.isArray(payload.diff.transactions)) {
    throw new Error("raw flashblock has no transaction diff");
  }
  let base = payload.base;
  if (!base && previous?.shape === "raw-diff" && previous.payloadId === payload.payload_id) {
    base = previous.base;
  }
  if (!base) {
    return {
      shape: "raw-diff",
      unanchored: true,
      index,
      payloadId: payload.payload_id,
    };
  }
  return {
    shape: "raw-diff",
    identity: identity({
      number: base.block_number,
      blockHash: payload.diff.block_hash,
      parentHash: base.parent_hash,
      timestamp: base.timestamp,
    }),
    base,
    transactionCount:
      (previous?.shape === "raw-diff" && previous.payloadId === payload.payload_id
        ? previous.transactionCount
        : 0) + payload.diff.transactions.length,
    transactions: null,
    index,
    payloadId: payload.payload_id,
  };
}

function parsePayload(payload, previous) {
  if (!payload || typeof payload !== "object") {
    throw new Error("flashblock payload must be an object");
  }
  if (payload.payload_id !== undefined || payload.diff !== undefined) {
    return rawPayload(payload, previous);
  }
  return standardPayload(payload);
}

function sameHash(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function hasTransactionPrefix(previous, next) {
  if (next.length < previous.length) return false;
  return previous.every((transaction, index) => transaction === next[index]);
}

function publicFlashblock(candidate, previous, duplicate = false) {
  const startsNewBlock =
    previous !== null && candidate.identity.number === previous.identity.number + 1;
  return Object.freeze({
    identity: candidate.identity,
    providerShape: candidate.shape,
    index: candidate.index,
    payloadId: candidate.payloadId,
    transactionHashes:
      candidate.transactions === null
        ? null
        : Object.freeze([...candidate.transactions]),
    transactionCount: candidate.transactionCount,
    transactionsAdded: duplicate
      ? 0
      : candidate.transactionCount -
        (previous?.identity.number === candidate.identity.number
          ? previous.transactionCount
          : 0),
    requiresCanonicalParentSync: startsNewBlock,
    duplicate,
  });
}

function publicGap(reason, previous, candidate) {
  return Object.freeze({
    reason,
    previousIdentity: previous?.identity ?? null,
    nextIdentity: candidate?.identity ?? null,
  });
}

/**
 * Validates both provider-style accumulated block objects and Base raw diff
 * envelopes. Metadata is deliberately ignored because Base marks it unstable.
 */
export class FlashblockSequenceTracker {
  #current = null;

  reset() {
    this.#current = null;
  }

  accept(payload) {
    const previous = this.#current;
    const candidate = parsePayload(payload, previous);
    if (candidate.unanchored) {
      this.#current = null;
      return Object.freeze({
        gap: publicGap("raw stream started without index 0", previous, null),
        flashblock: null,
      });
    }

    if (!previous) {
      if (candidate.shape === "raw-diff" && candidate.index !== 0) {
        return Object.freeze({
          gap: publicGap("raw stream started without index 0", null, candidate),
          flashblock: null,
        });
      }
      this.#current = candidate;
      return Object.freeze({
        gap: null,
        flashblock: publicFlashblock(candidate, null),
      });
    }

    let gapReason = null;
    let duplicate = false;
    const sameNumber = candidate.identity.number === previous.identity.number;
    const nextNumber = candidate.identity.number === previous.identity.number + 1;
    if (candidate.shape !== previous.shape) {
      gapReason = "flashblock provider shape changed";
    } else if (sameNumber) {
      if (
        !sameHash(candidate.identity.parentHash, previous.identity.parentHash) ||
        candidate.identity.timestamp !== previous.identity.timestamp
      ) {
        gapReason = "same-height flashblock base changed";
      } else if (candidate.shape === "accumulated-block") {
        if (!hasTransactionPrefix(previous.transactions, candidate.transactions)) {
          gapReason = "accumulated transaction prefix changed";
        } else {
          duplicate =
            candidate.transactionCount === previous.transactionCount &&
            sameHash(candidate.identity.hash, previous.identity.hash);
        }
      } else if (
        candidate.payloadId !== previous.payloadId ||
        candidate.index !== previous.index + 1
      ) {
        gapReason = "raw flashblock index is not sequential";
      }
    } else if (!nextNumber) {
      gapReason = "new flashblock is not the next child block";
    } else if (
      candidate.shape === "raw-diff" &&
      (candidate.index !== 0 ||
        !sameHash(candidate.identity.parentHash, previous.identity.hash))
    ) {
      gapReason = "new raw flashblock does not extend the previous payload";
    }

    const canReset =
      candidate.shape === "accumulated-block" ||
      (candidate.shape === "raw-diff" && candidate.index === 0);
    if (gapReason && !canReset) {
      this.#current = null;
      return Object.freeze({
        gap: publicGap(gapReason, previous, candidate),
        flashblock: null,
      });
    }

    this.#current = candidate;
    return Object.freeze({
      gap: gapReason ? publicGap(gapReason, previous, candidate) : null,
      flashblock: publicFlashblock(candidate, previous, duplicate),
    });
  }
}
