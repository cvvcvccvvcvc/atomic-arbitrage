import { expect } from "chai";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  ExecutionQueueBlockedError,
  ExecutionQueueBusyError,
  FileExecutionQueue,
} from "../src/adapters/persistence/fileExecutionQueue.js";

const HASH_A = `0x${"11".repeat(32)}`;
const HASH_B = `0x${"22".repeat(32)}`;
const SENDER = `0x${"44".repeat(20)}`;

function details(nonce, overrides = {}) {
  return {
    chainId: "8453",
    marketId: `market-${nonce}`,
    nonce: String(nonce),
    sender: SENDER,
    ...overrides,
  };
}

async function expectFailure(promise, ErrorClass, message) {
  let failure = null;
  try {
    await promise;
  } catch (error) {
    failure = error;
  }
  expect(failure).to.be.instanceOf(ErrorClass);
  if (message !== undefined) expect(failure.message).to.include(message);
  return failure;
}

describe("file execution queue", function () {
  let directory;
  let statePath;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-queue-"));
    statePath = path.join(directory, "pending-transactions.json");
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("persists acknowledged contiguous nonces and survives restart", async function () {
    const queue = new FileExecutionQueue({ statePath });
    await queue.withLease(async (held) => {
      await held.append({ operationId: HASH_A, details: details(7) });
      await held.observe({ operationId: HASH_A, phase: "submitted" });
      await held.append({ operationId: HASH_B, details: details(8) });
    });

    const restarted = new FileExecutionQueue({ statePath });
    expect((await restarted.entries()).map(({ operationId }) => operationId)).to.deep.equal([
      HASH_A,
      HASH_B,
    ]);
    expect((await restarted.pending()).operationId).to.equal(HASH_A);
  });

  it("will not append after an unacknowledged submission", async function () {
    const queue = new FileExecutionQueue({ statePath });
    await queue.acquire();
    try {
      await queue.append({ operationId: HASH_A, details: details(7) });
      await expectFailure(
        queue.append({ operationId: HASH_B, details: details(8) }),
        ExecutionQueueBlockedError,
        "was not acknowledged",
      );
      expect((await queue.entries()).map(({ operationId }) => operationId)).to.deep.equal([
        HASH_A,
      ]);
    } finally {
      await queue.release();
    }
  });

  it("persists a complete signed batch in one queue write", async function () {
    const queue = new FileExecutionQueue({ statePath });
    await queue.withLease(async (held) => {
      const records = await held.appendBatch([
        { operationId: HASH_A, details: details(7) },
        { operationId: HASH_B, details: details(8) },
      ]);
      expect(records.map(({ phase }) => phase)).to.deep.equal(["signed", "signed"]);
    });
    const restarted = new FileExecutionQueue({ statePath });
    expect((await restarted.entries()).map(({ operationId }) => operationId)).to.deep.equal([
      HASH_A,
      HASH_B,
    ]);
  });

  it("rejects a gap, mixed identity, and duplicate hash", async function () {
    const queue = new FileExecutionQueue({ statePath });
    await queue.acquire();
    try {
      await queue.append({ operationId: HASH_A, details: details(7) });
      await queue.observe({ operationId: HASH_A, phase: "submitted" });
      await expectFailure(
        queue.append({ operationId: HASH_B, details: details(9) }),
        ExecutionQueueBlockedError,
        "must follow 7",
      );
      await expectFailure(
        queue.append({
          operationId: HASH_B,
          details: details(8, { sender: `0x${"55".repeat(20)}` }),
        }),
        ExecutionQueueBlockedError,
        "existing chain and sender",
      );
      await expectFailure(
        queue.append({
          operationId: HASH_B,
          details: details(8, { chainId: "1" }),
        }),
        ExecutionQueueBlockedError,
        "existing chain and sender",
      );
      await expectFailure(
        queue.append({ operationId: HASH_A, details: details(8) }),
        ExecutionQueueBlockedError,
        "duplicate queued transaction",
      );
    } finally {
      await queue.release();
    }
  });

  it("only completes the confirmed head and preserves higher nonces", async function () {
    const queue = new FileExecutionQueue({ statePath });
    await queue.acquire();
    try {
      await queue.append({ operationId: HASH_A, details: details(7) });
      await queue.observe({ operationId: HASH_A, phase: "submitted" });
      await queue.append({ operationId: HASH_B, details: details(8) });
      await expectFailure(
        queue.complete({ operationId: HASH_B }),
        ExecutionQueueBlockedError,
        "only the execution queue head",
      );
      await queue.complete({ operationId: HASH_A });
      expect((await queue.pending()).operationId).to.equal(HASH_B);
      await queue.complete({ operationId: HASH_B });
      expect(await queue.entries()).to.deep.equal([]);
    } finally {
      await queue.release();
    }
  });

  it("fails closed for a non-contiguous durable queue", async function () {
    const encoded = `${JSON.stringify({
      version: 1,
      kind: "evm-transaction-queue",
      entries: [
        {
          version: 1,
          kind: "evm-transaction",
          operationId: HASH_A,
          phase: "submitted",
          createdAt: "2026-09-17T00:00:00.000Z",
          updatedAt: "2026-09-17T00:00:00.000Z",
          details: details(7),
          lastObservation: null,
        },
        {
          version: 1,
          kind: "evm-transaction",
          operationId: HASH_B,
          phase: "submitted",
          createdAt: "2026-09-17T00:00:00.000Z",
          updatedAt: "2026-09-17T00:00:00.000Z",
          details: details(9),
          lastObservation: null,
        },
      ],
    })}\n`;
    await writeFile(statePath, encoded);
    const queue = new FileExecutionQueue({ statePath });
    await expectFailure(
      queue.entries(),
      ExecutionQueueBlockedError,
      "invalid execution queue",
    );
    expect(await readFile(statePath, "utf8")).to.equal(encoded);
  });

  it("keeps lease ownership fail-closed", async function () {
    const first = new FileExecutionQueue({ statePath });
    const second = new FileExecutionQueue({ statePath });
    await first.acquire();
    try {
      await expectFailure(
        second.acquire(),
        ExecutionQueueBusyError,
        "another process",
      );
    } finally {
      await first.release();
    }
    await mkdir(`${statePath}.lock`);
    await expectFailure(second.acquire(), ExecutionQueueBusyError);
  });

  it("rejects unsafe paths and JSON-unsafe details before writing", async function () {
    expect(() => new FileExecutionQueue({ statePath: "queue.json" })).to.throw(
      "absolute path",
    );
    const queue = new FileExecutionQueue({ statePath });
    await queue.acquire();
    try {
      await expectFailure(
        queue.append({
          operationId: HASH_A,
          details: { ...details(7), amount: 1n },
        }),
        TypeError,
        "only JSON values",
      );
      expect(await queue.entries()).to.deep.equal([]);
    } finally {
      await queue.release();
    }
  });
});
