import { expect } from "chai";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  ActionBlockedError,
  ActionBusyError,
  FileActionGuard,
} from "../src/adapters/persistence/fileActionGuard.js";

const HASH_A = `0x${"11".repeat(32)}`;
const HASH_B = `0x${"22".repeat(32)}`;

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

describe("file action guard", function () {
  let directory;
  let statePath;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-action-"));
    statePath = path.join(directory, "pending-action.json");
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("persists the transaction hash before an external effect and blocks restart", async function () {
    const guard = new FileActionGuard({ statePath });
    let externalCalls = 0;

    await expectFailure(
      guard.withLease(async (held) => {
        await held.begin({
          operationId: HASH_A,
          details: { chainId: 8453, marketId: "base-usdc-weth", nonce: "7" },
        });
        externalCalls += 1;
        throw new Error("submission response was lost");
      }),
      Error,
      "submission response was lost",
    );

    expect(externalCalls).to.equal(1);
    const restarted = new FileActionGuard({ statePath });
    await restarted.acquire();
    try {
      await expectFailure(
        restarted.ensureClear(),
        ActionBlockedError,
        HASH_A,
      );
      await expectFailure(
        restarted.begin({ operationId: HASH_B, details: {} }),
        ActionBlockedError,
        HASH_A,
      );
    } finally {
      await restarted.release();
    }
  });

  it("allows only the exact persisted identity to advance and complete", async function () {
    const clock = [
      new Date("2026-09-16T12:00:00.000Z"),
      new Date("2026-09-16T12:00:01.000Z"),
      new Date("2026-09-16T12:00:02.000Z"),
    ];
    const guard = new FileActionGuard({ statePath, now: () => clock.shift() });

    await guard.acquire();
    try {
      await guard.begin({ operationId: HASH_A.toUpperCase(), details: { nonce: "9" } });
      await expectFailure(
        guard.observe({ operationId: HASH_B, phase: "submitted" }),
        ActionBlockedError,
        "identity changed",
      );

      const observed = await guard.observe({
        operationId: HASH_A,
        phase: "submitted",
        details: { endpoint: "base-preconf" },
      });
      expect(observed).to.include({
        operationId: HASH_A,
        phase: "submitted",
        createdAt: "2026-09-16T12:00:01.000Z",
        updatedAt: "2026-09-16T12:00:02.000Z",
      });
      await expectFailure(
        guard.complete({ operationId: HASH_B }),
        ActionBlockedError,
        "identity changed",
      );
      await guard.complete({ operationId: HASH_A });
      expect(await guard.pending()).to.equal(null);
    } finally {
      await guard.release();
    }
  });

  it("prevents two processes from owning the capital boundary", async function () {
    const first = new FileActionGuard({ statePath });
    const second = new FileActionGuard({ statePath });
    await first.acquire();
    try {
      await expectFailure(
        second.acquire(),
        ActionBusyError,
        "another process",
      );
    } finally {
      await first.release();
    }
    await second.acquire();
    await second.release();
  });

  for (const content of ["", "{", "{}", '{"version":2}']) {
    it(`fails closed for corrupt state ${JSON.stringify(content)}`, async function () {
      await writeFile(statePath, content);
      const guard = new FileActionGuard({ statePath });
      await guard.acquire();
      try {
        await expectFailure(
          guard.ensureClear(),
          ActionBlockedError,
          "invalid action state",
        );
        expect(await readFile(statePath, "utf8")).to.equal(content);
      } finally {
        await guard.release();
      }
    });
  }

  it("rejects unsafe paths and non-serializable details before writing", async function () {
    expect(() => new FileActionGuard({ statePath: "pending.json" })).to.throw(
      "absolute path",
    );
    const missingParent = path.join(directory, "missing", "pending.json");
    const missing = new FileActionGuard({ statePath: missingParent });
    await expectFailure(missing.acquire(), ActionBlockedError);

    const guard = new FileActionGuard({ statePath });
    await guard.acquire();
    try {
      await expectFailure(
        guard.begin({ operationId: HASH_A, details: { amount: 1n } }),
        TypeError,
        "only JSON values",
      );
      expect(await guard.pending()).to.equal(null);
    } finally {
      await guard.release();
    }
  });

  it("leaves a crash lease fail-closed instead of guessing that it is stale", async function () {
    await mkdir(`${statePath}.lock`);
    const guard = new FileActionGuard({ statePath });
    await expectFailure(guard.acquire(), ActionBusyError);
  });
});
