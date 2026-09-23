import { expect } from "chai";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Transaction, Wallet, keccak256 } from "ethers";

import { FileActionGuard } from "../src/adapters/persistence/fileActionGuard.js";
import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import {
  executeUnsignedExecutionIntentBatch,
  executeUnsignedExecutionIntent,
  resubmitPersistedExecutionQueueHead,
  validateUnsignedExecutionIntentBatch,
  verifySignedExecutionIntent,
} from "../src/app/services/executionIntentActionService.js";

const PRIVATE_KEY = `0x${"11".repeat(32)}`;
const executorAddress = "0x2000000000000000000000000000000000000002";
const allowSubmission = async () => ({ authorized: true });

function intent(wallet, overrides = {}) {
  const { nonce = 7, marketId = "market", ...rest } = overrides;
  const transaction = Transaction.from({
    type: 0,
    chainId: 1n,
    nonce,
    gasPrice: 10n,
    gasLimit: 120_000n,
    to: executorAddress,
    value: 0n,
    data: "0x1234",
  });
  return {
    marketId,
    chainId: 1n,
    nonce,
    sender: wallet.address,
    executorAddress,
    exactBlockNumber: 123,
    exactBlockHash: `0x${"22".repeat(32)}`,
    gasLimit: 120_000n,
    auditedGasPriceWei: 10n,
    additionalNativeCostWei: 0n,
    transactionMinimumProfit: 5n,
    exactProfit: 7n,
    runtimeHash: `0x${"44".repeat(32)}`,
    unsignedTransactionHash: keccak256(transaction.unsignedSerialized),
    calldataHash: keccak256("0x1234"),
    unsignedSerialized: transaction.unsignedSerialized,
    transaction: transaction.toJSON(),
    ...rest,
  };
}

function authorizedPolicy(marketId = "market") {
  return {
    marketId,
    requiredConfirmations: 2,
    maximumReplacementScanBlocks: 256,
  };
}

describe("execution intent action service", function () {
  let directory;
  let guard;
  let wallet;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-submit-"));
    guard = new FileActionGuard({
      statePath: path.join(directory, "pending-action.json"),
    });
    wallet = new Wallet(PRIVATE_KEY);
  });

  it("reserves per-transaction network fees across the full nonce batch", function () {
    const entries = [7, 8].map((nonce) => ({
      intent: intent(wallet, {
        nonce,
        additionalNativeCostWei: 250_000n,
      }),
      authorizedPolicy: authorizedPolicy(),
    }));
    expect(() => validateUnsignedExecutionIntentBatch({
      entries,
      availableNativeBalanceWei: 2_899_999n,
    })).to.throw("insufficient native balance");
    expect(validateUnsignedExecutionIntentBatch({
      entries,
      availableNativeBalanceWei: 2_900_000n,
    })).to.have.length(2);
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("persists the signed identity before the first submit effect", async function () {
    let pendingAtSubmit = null;
    const result = await executeUnsignedExecutionIntent({
      guard,
      signer: wallet,
      submitter: {
        async submitRawTransaction(raw) {
          pendingAtSubmit = await guard.pending();
          return keccak256(raw);
        },
      },
      intent: intent(wallet),
      authorizedPolicy: authorizedPolicy(),
    });

    expect(pendingAtSubmit).to.include({
      operationId: result.transactionHash,
      phase: "signed",
    });
    expect(pendingAtSubmit.details).to.include({
      preflightMode: "required",
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    });
    expect(pendingAtSubmit.details.signedSerialized).to.match(/^0x[0-9a-f]+$/u);
    expect(await guard.pending()).to.include({
      operationId: result.transactionHash,
      phase: "submitted",
    });
  });

  it("keeps an unknown submission durably unresolved", async function () {
    let failure = null;
    try {
      await executeUnsignedExecutionIntent({
        guard,
        signer: wallet,
        submitter: {
          async submitRawTransaction() {
            throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
          },
        },
        intent: intent(wallet),
        authorizedPolicy: authorizedPolicy(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal("response lost");
    const pending = await guard.pending();
    expect(pending.phase).to.equal("submission-unknown");
    expect(pending.lastObservation).to.deep.equal({
      errorCode: "TIMEOUT",
      submissionAttempts: 1,
    });
  });

  it("persists direct-mode evidence without inventing an exact profit", async function () {
    await executeUnsignedExecutionIntent({
      guard,
      signer: wallet,
      submitter: {
        async submitRawTransaction(raw) {
          return keccak256(raw);
        },
      },
      intent: intent(wallet, {
        preflightMode: "disabled",
        exactProfit: null,
      }),
      authorizedPolicy: authorizedPolicy(),
    });

    expect((await guard.pending()).details).to.include({
      preflightMode: "disabled",
      exactProfit: null,
    });
  });

  it("rejects an unknown preflight mode before durable state or submission", async function () {
    let submissions = 0;
    let failure = null;
    try {
      await executeUnsignedExecutionIntent({
        guard,
        signer: wallet,
        submitter: {
          async submitRawTransaction() {
            submissions += 1;
          },
        },
        intent: intent(wallet, { preflightMode: "sometimes" }),
        authorizedPolicy: authorizedPolicy(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal(
      "preflightMode must be required or disabled",
    );
    expect(submissions).to.equal(0);
    expect(await guard.pending()).to.equal(null);
  });

  it("rejects a signer mutation before durable state or submission", async function () {
    let submissions = 0;
    let failure = null;
    try {
      await executeUnsignedExecutionIntent({
        guard,
        signer: {
          signTransaction(transaction) {
            return wallet.signTransaction({ ...transaction, nonce: 8 });
          },
        },
        submitter: {
          async submitRawTransaction() {
            submissions += 1;
          },
        },
        intent: intent(wallet),
        authorizedPolicy: authorizedPolicy(),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal("signer changed the audited unsigned transaction");
    expect(submissions).to.equal(0);
    expect(await guard.pending()).to.equal(null);
  });

  it("verifies sender recovery as part of signed intent identity", async function () {
    const other = new Wallet(`0x${"33".repeat(32)}`);
    const unsigned = intent(wallet);
    const signed = await other.signTransaction(unsigned.transaction);
    expect(() => verifySignedExecutionIntent(unsigned, signed)).to.throw(
      "sender does not match",
    );
  });

  it("submits a contiguous batch in nonce order after signing all intents", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    const order = [];
    const batch = [
      intent(wallet, { nonce: 7, marketId: "first" }),
      intent(wallet, { nonce: 8, marketId: "second" }),
    ];
    const result = await executeUnsignedExecutionIntentBatch({
      queue,
      authorizeBeforeSubmission: allowSubmission,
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
          expect(queued.at(-1)).to.include({
            operationId: transaction.hash,
            phase: "signed",
          });
          order.push(`submit-${transaction.nonce}`);
          return transaction.hash;
        },
      },
      entries: batch.map((entry) => ({
        intent: entry,
        authorizedPolicy: authorizedPolicy(entry.marketId),
      })),
      availableNativeBalanceWei: 3_000_000n,
    });

    expect(result.submitted).to.have.length(2);
    expect(result.stoppedReason).to.equal(null);
    expect(order).to.deep.equal(["sign-7", "sign-8", "submit-7", "submit-8"]);
    expect((await queue.entries()).map(({ phase }) => phase)).to.deep.equal([
      "submitted",
      "submitted",
    ]);
  });

  it("leaves a signed but unauthorized batch tail off-chain", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "paused-tail.json"),
    });
    const sent = [];
    const result = await executeUnsignedExecutionIntentBatch({
      queue,
      signer: wallet,
      submitter: {
        async submitRawTransaction(raw) {
          const transaction = Transaction.from(raw);
          sent.push(transaction.nonce);
          return transaction.hash;
        },
      },
      entries: [
        { intent: intent(wallet, { nonce: 7, marketId: "first" }), authorizedPolicy: authorizedPolicy("first") },
        { intent: intent(wallet, { nonce: 8, marketId: "second" }), authorizedPolicy: authorizedPolicy("second") },
      ],
      availableNativeBalanceWei: 3_000_000n,
      authorizeBeforeSubmission: async ({ marketId }) =>
        marketId === "first"
          ? { authorized: true }
          : { authorized: false, reason: "global-paused" },
    });

    expect(sent).to.deep.equal([7]);
    expect(result.submitted).to.have.length(1);
    expect(result.stoppedReason).to.equal("global-paused");
    expect((await queue.entries()).map(({ details }) => details.nonce)).to.deep.equal(["7"]);
  });

  it("stops the batch after an unknown submission and does not queue a later nonce", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    const batch = [7, 8, 9].map((nonce) =>
      intent(wallet, { nonce, marketId: `market-${nonce}` }),
    );
    const submittedNonces = [];
    let failure = null;
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        authorizeBeforeSubmission: allowSubmission,
        signer: wallet,
        submitter: {
          async submitRawTransaction(raw) {
            const transaction = Transaction.from(raw);
            submittedNonces.push(transaction.nonce);
            if (transaction.nonce === 8) {
              throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
            }
            return transaction.hash;
          },
        },
        entries: batch.map((entry) => ({
          intent: entry,
          authorizedPolicy: authorizedPolicy(entry.marketId),
        })),
        availableNativeBalanceWei: 4_000_000n,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal("response lost");
    expect(submittedNonces).to.deep.equal([7, 8]);
    const queued = await queue.entries();
    expect(queued.map(({ details }) => details.nonce)).to.deep.equal(["7", "8"]);
    expect(queued.map(({ phase }) => phase)).to.deep.equal([
      "submitted",
      "submission-unknown",
    ]);
    expect(queued[1].details.signedSerialized).to.match(/^0x[0-9a-f]+$/u);
  });

  it("resubmits only the same durable bytes and records the bounded attempt", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "resubmit-queue.json"),
    });
    const entry = intent(wallet);
    let firstRaw = null;
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        authorizeBeforeSubmission: allowSubmission,
        signer: wallet,
        submitter: {
          async submitRawTransaction(raw) {
            firstRaw = raw;
            throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
          },
        },
        entries: [
          { intent: entry, authorizedPolicy: authorizedPolicy() },
        ],
        availableNativeBalanceWei: 2_000_000n,
      });
    } catch (error) {
      expect(error.message).to.equal("response lost");
    }
    const operationId = (await queue.pending()).operationId;
    const result = await resubmitPersistedExecutionQueueHead({
      queue,
      authorizeResubmission: allowSubmission,
      operationId,
      expectedSubmissionAttempts: 1,
      submitter: {
        async submitRawTransaction(raw) {
          expect(raw).to.equal(firstRaw);
          return Transaction.from(raw).hash;
        },
      },
    });

    expect(result).to.deep.equal({ transactionHash: operationId });
    expect(await queue.pending()).to.include({ phase: "submitted" });
    expect((await queue.pending()).lastObservation).to.deep.equal({
      transactionHash: operationId,
      submissionAttempts: 2,
    });
    let failure = null;
    try {
      await resubmitPersistedExecutionQueueHead({
        queue,
        authorizeResubmission: allowSubmission,
        operationId,
        expectedSubmissionAttempts: 2,
        submitter: { async submitRawTransaction() {} },
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal("maximum exact submission attempts reached");
  });

  it("keeps an unknown identity pending when recovery authorization is paused", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "paused-resubmission.json"),
    });
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        signer: wallet,
        submitter: {
          async submitRawTransaction() {
            throw Object.assign(new Error("response lost"), { code: "TIMEOUT" });
          },
        },
        entries: [{ intent: intent(wallet), authorizedPolicy: authorizedPolicy() }],
        availableNativeBalanceWei: 2_000_000n,
        authorizeBeforeSubmission: allowSubmission,
      });
    } catch (error) {
      expect(error.message).to.equal("response lost");
    }
    const pending = await queue.pending();
    let sends = 0;
    const result = await resubmitPersistedExecutionQueueHead({
      queue,
      submitter: { async submitRawTransaction() { sends += 1; } },
      operationId: pending.operationId,
      expectedSubmissionAttempts: 1,
      authorizeResubmission: async () => ({ authorized: false, reason: "global-paused" }),
    });

    expect(result).to.deep.equal({ resubmitted: false, reason: "global-paused" });
    expect(sends).to.equal(0);
    expect((await queue.pending()).phase).to.equal("submission-unknown");
  });

  it("does not retry a provider hash mismatch", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "mismatch-queue.json"),
    });
    const entry = intent(wallet);
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        authorizeBeforeSubmission: allowSubmission,
        signer: wallet,
        submitter: {
          async submitRawTransaction() {
            return `0x${"55".repeat(32)}`;
          },
        },
        entries: [{ intent: entry, authorizedPolicy: authorizedPolicy() }],
        availableNativeBalanceWei: 2_000_000n,
      });
    } catch (error) {
      expect(error.message).to.equal("submission returned a different transaction hash");
    }
    const pending = await queue.pending();
    let failure = null;
    try {
      await resubmitPersistedExecutionQueueHead({
        queue,
        authorizeResubmission: allowSubmission,
        operationId: pending.operationId,
        expectedSubmissionAttempts: 1,
        submitter: { async submitRawTransaction() {} },
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "execution queue phase submission-hash-mismatch cannot be resubmitted",
    );
  });

  it("rejects insufficient gas balance before signing or durable state", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    let signed = 0;
    let failure = null;
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        authorizeBeforeSubmission: allowSubmission,
        signer: {
          async signTransaction(transaction) {
            signed += 1;
            return wallet.signTransaction(transaction);
          },
        },
        submitter: { async submitRawTransaction() {} },
        entries: [
          {
            intent: intent(wallet),
            authorizedPolicy: authorizedPolicy(),
          },
        ],
        availableNativeBalanceWei: 1n,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.include("insufficient native balance");
    expect(signed).to.equal(0);
    expect(await queue.entries()).to.deep.equal([]);
  });

  it("rejects a nonce gap before signing", async function () {
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    let signed = 0;
    let failure = null;
    try {
      await executeUnsignedExecutionIntentBatch({
        queue,
        authorizeBeforeSubmission: allowSubmission,
        signer: { async signTransaction() { signed += 1; } },
        submitter: { async submitRawTransaction() {} },
        entries: [
          { intent: intent(wallet), authorizedPolicy: authorizedPolicy() },
          {
            intent: intent(wallet, { nonce: 9, marketId: "second" }),
            authorizedPolicy: authorizedPolicy("second"),
          },
        ],
        availableNativeBalanceWei: 4_000_000n,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.include("nonces must be contiguous");
    expect(signed).to.equal(0);
  });
});
