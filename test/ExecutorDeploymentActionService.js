import { expect } from "chai";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Transaction, Wallet, keccak256 } from "ethers";

import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import {
  executePreparedExecutorDeploymentBatch,
  resubmitPreparedExecutorDeploymentQueueHead,
  resumePreparedExecutorDeploymentQueue,
} from "../src/app/services/executorDeploymentActionService.js";

const wallet = new Wallet(`0x${"11".repeat(32)}`);
const blockHash = `0x${"22".repeat(32)}`;

function entry(nonce, marketId) {
  const data = `0x60${nonce.toString(16).padStart(2, "0")}`;
  const transaction = Transaction.from({
    type: 0,
    chainId: 14n,
    nonce,
    gasPrice: 10n,
    gasLimit: 120_000n,
    to: null,
    value: 0n,
    data,
  });
  return Object.freeze({
    kind: "executor-deployment",
    marketId,
    artifactName: "Executor",
    chainId: 14n,
    nonce: BigInt(nonce),
    sender: wallet.address,
    executorAddress: `0x${(nonce + 1).toString(16).padStart(40, "0")}`,
    runtimeHash: `0x${"33".repeat(32)}`,
    deploymentDataHash: keccak256(data),
    preparationBlockNumber: 100,
    preparationBlockHash: blockHash,
    gasLimit: 120_000n,
    requiredConfirmations: 3,
    maximumReplacementScanBlocks: 128,
    unsignedSerialized: transaction.unsignedSerialized,
    unsignedTransactionHash: keccak256(transaction.unsignedSerialized),
    transaction: transaction.toJSON(),
  });
}

function batch() {
  return Object.freeze({
    chainId: 14n,
    sender: wallet.address,
    entries: Object.freeze([entry(7, "first"), entry(8, "second")]),
  });
}

describe("executor deployment action service", function () {
  let directory;
  let queue;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "executor-deploy-"));
    queue = new FileExecutionQueue({
      statePath: path.join(directory, "deployment-queue.json"),
    });
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("signs the complete wave before persisting and submitting in nonce order", async function () {
    const order = [];
    const result = await executePreparedExecutorDeploymentBatch({
      queue,
      signer: {
        async signTransaction(transaction) {
          order.push(`sign-${transaction.nonce}`);
          return wallet.signTransaction(transaction);
        },
      },
      submitter: {
        async submitRawTransaction(raw) {
          const transaction = Transaction.from(raw);
          const queued = await queue.entries();
          expect(
            queued.find(({ operationId }) => operationId === transaction.hash),
          ).to.include({
            operationId: transaction.hash,
            phase: "signed",
          });
          expect(queued).to.have.length(2);
          order.push(`submit-${transaction.nonce}`);
          return transaction.hash;
        },
      },
      batch: batch(),
    });

    expect(result).to.have.length(2);
    expect(order).to.deep.equal(["sign-7", "sign-8", "submit-7", "submit-8"]);
    const queued = await queue.entries();
    expect(queued.map(({ phase }) => phase)).to.deep.equal([
      "submitted",
      "submitted",
    ]);
    expect(queued[0].details).to.include({
      actionKind: "executor-deployment",
      marketId: "first",
      nonce: "7",
      requiredConfirmations: 3,
    });
  });

  it("stops the nonce tail after an unknown submission", async function () {
    let submissions = 0;
    let failure = null;
    try {
      await executePreparedExecutorDeploymentBatch({
        queue,
        signer: wallet,
        submitter: {
          async submitRawTransaction() {
            submissions += 1;
            throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
          },
        },
        batch: batch(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal("response lost");
    expect(submissions).to.equal(1);
    const queued = await queue.entries();
    expect(queued).to.have.length(2);
    expect(queued[0]).to.include({ phase: "submission-unknown" });
    expect(queued[0].lastObservation).to.deep.equal({
      errorCode: "TIMEOUT",
      submissionAttempts: 1,
    });
    expect(queued[1]).to.include({ phase: "signed" });
    expect(queued[1].details.signedSerialized).to.match(/^0x[0-9a-f]+$/u);
  });

  it("resubmits an uncertain head once with the exact persisted bytes", async function () {
    let firstRaw;
    try {
      await executePreparedExecutorDeploymentBatch({
        queue,
        signer: wallet,
        submitter: {
          async submitRawTransaction(raw) {
            firstRaw = raw;
            throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
          },
        },
        batch: batch(),
      });
    } catch (error) {
      expect(error.message).to.equal("response lost");
    }
    const pending = await queue.pending();
    const result = await resubmitPreparedExecutorDeploymentQueueHead({
      queue,
      operationId: pending.operationId,
      expectedSubmissionAttempts: 1,
      submitter: {
        async submitRawTransaction(raw) {
          expect(raw).to.equal(firstRaw);
          return Transaction.from(raw).hash;
        },
      },
    });
    expect(result).to.deep.equal({ transactionHash: pending.operationId });
    expect((await queue.pending()).lastObservation).to.deep.equal({
      transactionHash: pending.operationId,
      submissionAttempts: 2,
    });
    let failure = null;
    try {
      await resubmitPreparedExecutorDeploymentQueueHead({
        queue,
        operationId: pending.operationId,
        expectedSubmissionAttempts: 2,
        submitter: { async submitRawTransaction() {} },
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "maximum exact deployment submission attempts reached",
    );
  });

  it("rejects a signer mutation before any durable or network effect", async function () {
    let submissions = 0;
    let failure = null;
    try {
      await executePreparedExecutorDeploymentBatch({
        queue,
        signer: {
          signTransaction(transaction) {
            return wallet.signTransaction({ ...transaction, nonce: 99 });
          },
        },
        submitter: {
          async submitRawTransaction() {
            submissions += 1;
          },
        },
        batch: batch(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal(
      "deployment signer changed the reviewed transaction",
    );
    expect(submissions).to.equal(0);
    expect(await queue.entries()).to.deep.equal([]);
  });

  it("persists nothing when signing fails before the complete wave is ready", async function () {
    let signatures = 0;
    let submissions = 0;
    let failure = null;
    try {
      await executePreparedExecutorDeploymentBatch({
        queue,
        signer: {
          async signTransaction(transaction) {
            signatures += 1;
            if (signatures === 2) throw new Error("signer unavailable");
            return wallet.signTransaction(transaction);
          },
        },
        submitter: {
          async submitRawTransaction() {
            submissions += 1;
          },
        },
        batch: batch(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal("signer unavailable");
    expect(signatures).to.equal(2);
    expect(submissions).to.equal(0);
    expect(await queue.entries()).to.deep.equal([]);
  });

  it("resumes the exact persisted signed tail after its prefix is reconciled", async function () {
    await executePreparedExecutorDeploymentBatch({
      queue,
      signer: wallet,
      submitter: {
        async submitRawTransaction(raw) {
          return Transaction.from(raw).hash;
        },
      },
      batch: batch(),
    });
    await queue.withLease(async (held) => {
      const records = await held.entries();
      await held.complete({ operationId: records[0].operationId });
      await held.observe({
        operationId: records[1].operationId,
        phase: "signed",
      });
    });
    const submitted = await resumePreparedExecutorDeploymentQueue({
      queue,
      submitter: {
        async submitRawTransaction(raw) {
          return Transaction.from(raw).hash;
        },
      },
    });

    expect(submitted).to.have.length(1);
    expect((await queue.pending()).phase).to.equal("submitted");
  });
});
