import { expect } from "chai";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";

const operationId = `0x${"11".repeat(32)}`;

function outcome(overrides = {}) {
  return {
    version: 1,
    kind: "evm-transaction-outcome",
    operationId,
    chainId: "8453",
    marketId: "base-usdc-weth",
    nonce: "1",
    blockNumber: 100,
    status: "succeeded",
    realizedProfitBaseUnits: "120",
    ...overrides,
  };
}

describe("file execution outcome store", function () {
  let directory;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-outcome-"));
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("makes an identical finalized outcome durable and idempotent", async function () {
    const store = new FileExecutionOutcomeStore({ directory });
    const value = outcome();
    await store.recordOutcome(value);
    await store.recordOutcome(value);
    expect(
      JSON.parse(
        await readFile(path.join(directory, `${operationId}.json`), "utf8"),
      ),
    ).to.deep.equal(value);
    expect(await store.readOutcomes()).to.deep.equal([value]);
  });

  it("rejects a conflicting outcome for the same submitted identity", async function () {
    const store = new FileExecutionOutcomeStore({ directory });
    await store.recordOutcome(outcome());
    let failure = null;
    try {
      await store.recordOutcome(outcome({ status: "reverted" }));
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.include("conflicting execution outcome");
  });

  it("derives and resets consecutive market failures from immutable outcomes", async function () {
    const store = new FileExecutionOutcomeStore({ directory });
    expect(await store.readConsecutiveFailures("base-usdc-weth")).to.equal(0);
    await store.recordOutcome(outcome({ status: "reverted" }));
    expect(await store.readConsecutiveFailures("base-usdc-weth")).to.equal(1);
    await store.recordOutcome(
      outcome({
        operationId: `0x${"22".repeat(32)}`,
        nonce: "2",
        blockNumber: 101,
        status: "cancelled",
      }),
    );
    expect(await store.readConsecutiveFailures("base-usdc-weth")).to.equal(1);
    await store.recordOutcome(
      outcome({
        operationId: `0x${"33".repeat(32)}`,
        nonce: "3",
        blockNumber: 102,
        status: "succeeded",
      }),
    );
    expect(await store.readConsecutiveFailures("base-usdc-weth")).to.equal(0);
  });

  it("refreshes a cached failure count written by another process", async function () {
    const first = new FileExecutionOutcomeStore({ directory });
    const second = new FileExecutionOutcomeStore({ directory });
    expect(await first.readConsecutiveFailures("base-usdc-weth")).to.equal(0);
    await second.recordOutcome(outcome({ status: "reverted" }));

    expect((await first.readConsecutiveFailuresSnapshot()).get("base-usdc-weth"))
      .to.equal(1);
  });
});
