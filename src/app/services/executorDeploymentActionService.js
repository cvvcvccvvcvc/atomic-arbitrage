import { Transaction, getAddress, keccak256 } from "ethers";

import {
  MAXIMUM_EXACT_SUBMISSION_ATTEMPTS,
  persistedSubmissionAttempts,
  permitsExactResubmissionPhase,
} from "./exactSubmissionRecovery.js";

const HASH = /^0x[0-9a-f]{64}$/iu;

function requireMethod(owner, method, label) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

function safeErrorCode(error) {
  const value = error?.code;
  return typeof value === "string" || Number.isSafeInteger(value)
    ? String(value)
    : "unknown";
}

function verifySignedDeployment(entry, signedSerialized) {
  let transaction;
  try {
    transaction = Transaction.from(signedSerialized);
  } catch (error) {
    throw new Error("deployment signer returned an invalid transaction", {
      cause: error,
    });
  }
  if (transaction.signature === null || transaction.hash === null) {
    throw new Error("deployment signer returned an unsigned transaction");
  }
  if (transaction.unsignedSerialized !== entry.unsignedSerialized) {
    throw new Error("deployment signer changed the reviewed transaction");
  }
  if (getAddress(transaction.from) !== getAddress(entry.sender)) {
    throw new Error("deployment signer address does not match the deployer");
  }
  const transactionHash = hash(transaction.hash, "signed deployment hash");
  if (keccak256(signedSerialized) !== transactionHash) {
    throw new Error("signed deployment hash does not match its payload");
  }
  return Object.freeze({ transactionHash, signedSerialized });
}

function persistedDetails(entry) {
  if (entry?.kind !== "executor-deployment") {
    throw new TypeError("prepared executor deployment entry is required");
  }
  return Object.freeze({
    actionKind: "executor-deployment",
    chainId: entry.chainId.toString(),
    marketId: entry.marketId,
    artifactName: entry.artifactName,
    nonce: entry.nonce.toString(),
    sender: entry.sender,
    executorAddress: entry.executorAddress,
    runtimeHash: entry.runtimeHash,
    deploymentDataHash: entry.deploymentDataHash,
    preparationBlockNumber: entry.preparationBlockNumber,
    preparationBlockHash: entry.preparationBlockHash,
    gasLimit: entry.gasLimit.toString(),
    requiredConfirmations: entry.requiredConfirmations,
    maximumReplacementScanBlocks: entry.maximumReplacementScanBlocks,
    unsignedTransactionHash: entry.unsignedTransactionHash,
  });
}

function verifiedPersistedDeployment(record) {
  const raw = record.details.signedSerialized;
  let transaction;
  try {
    transaction = Transaction.from(raw);
  } catch (error) {
    throw new Error("deployment queue contains invalid signed bytes", {
      cause: error,
    });
  }
  if (
    transaction.hash === null ||
    hash(transaction.hash, "persisted signed deployment hash") !==
      record.operationId ||
    getAddress(transaction.from) !== getAddress(record.details.sender) ||
    BigInt(transaction.chainId) !== BigInt(record.details.chainId) ||
    BigInt(transaction.nonce) !== BigInt(record.details.nonce) ||
    transaction.to !== null ||
    transaction.value !== 0n ||
    transaction.gasLimit !== BigInt(record.details.gasLimit) ||
    keccak256(transaction.data) !== record.details.deploymentDataHash ||
    keccak256(transaction.unsignedSerialized) !==
      record.details.unsignedTransactionHash
  ) {
    throw new Error("persisted signed deployment identity changed");
  }
  return Object.freeze({
    transactionHash: record.operationId,
    signedSerialized: raw,
  });
}

async function submitPersistedDeployment({
  held,
  submitter,
  signed,
  submissionAttempt,
}) {
  let submitted;
  try {
    submitted = await submitter.submitRawTransaction(signed.signedSerialized);
  } catch (error) {
    await held.observe({
      operationId: signed.transactionHash,
      phase: "submission-unknown",
      details: {
        errorCode: safeErrorCode(error),
        submissionAttempts: submissionAttempt,
      },
    });
    throw error;
  }
  const submittedHash = hash(
    typeof submitted === "string" ? submitted : submitted?.hash,
    "submitted deployment hash",
  );
  if (submittedHash !== signed.transactionHash) {
    await held.observe({
      operationId: signed.transactionHash,
      phase: "submission-hash-mismatch",
      details: { submittedHash, submissionAttempts: submissionAttempt },
    });
    throw new Error("deployment submission returned a different hash");
  }
  await held.observe({
    operationId: signed.transactionHash,
    phase: "submitted",
    details: {
      transactionHash: submittedHash,
      submissionAttempts: submissionAttempt,
    },
  });
  return Object.freeze({ transactionHash: submittedHash });
}

/**
 * Signs a complete prepared wave before its first effect, then persists and
 * submits each contiguous nonce in order. An unknown result blocks the tail.
 */
export async function executePreparedExecutorDeploymentBatch({
  queue,
  signer,
  submitter,
  batch,
}) {
  requireMethod(queue, "withLease", "queue");
  requireMethod(queue, "appendBatch", "queue");
  requireMethod(signer, "signTransaction", "signer");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  if (!batch || !Array.isArray(batch.entries) || batch.entries.length === 0) {
    throw new TypeError("prepared executor deployment batch is required");
  }
  const entries = batch.entries.map((entry) => ({
    entry,
    details: persistedDetails(entry),
  }));
  const first = entries[0].entry;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index].entry;
    if (
      entry.chainId !== batch.chainId ||
      getAddress(entry.sender) !== getAddress(batch.sender)
    ) {
      throw new Error("deployment batch mixes chains or senders");
    }
    if (entry.nonce !== first.nonce + BigInt(index)) {
      throw new Error("deployment batch nonces must be contiguous and ordered");
    }
  }

  return queue.withLease(async (held) => {
    await held.ensureClear();
    const signedEntries = [];
    for (const { entry, details } of entries) {
      const signedSerialized = await signer.signTransaction(entry.transaction);
      signedEntries.push({
        details,
        signed: verifySignedDeployment(entry, signedSerialized),
      });
    }
    await held.appendBatch(
      signedEntries.map(({ details, signed }) => ({
        operationId: signed.transactionHash,
        details: {
          ...details,
          signedSerialized: signed.signedSerialized,
        },
      })),
    );
    const submitted = [];
    for (const { signed } of signedEntries) {
      submitted.push(
        await submitPersistedDeployment({
          held,
          submitter,
          signed,
          submissionAttempt: 1,
        }),
      );
    }
    return Object.freeze(submitted);
  });
}

/**
 * Resubmits only the untouched signed tail after earlier nonces were
 * reconciled. Unknown or submitted heads must be reconciled first.
 */
export async function resumePreparedExecutorDeploymentQueue({ queue, submitter }) {
  requireMethod(queue, "withLease", "queue");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  return queue.withLease(async (held) => {
    const entries = await held.entries();
    if (entries.length === 0) {
      return Object.freeze([]);
    }
    if (entries[0].phase !== "signed") {
      throw new Error(
        `deployment queue head is ${entries[0].phase}; reconcile it before resume`,
      );
    }
    const submitted = [];
    for (const record of entries) {
      if (record.phase !== "signed") {
        throw new Error("deployment queue contains a non-signed tail entry");
      }
      const signed = verifiedPersistedDeployment(record);
      submitted.push(
        await submitPersistedDeployment({
          held,
          submitter,
          signed,
          submissionAttempt: 1,
        }),
      );
    }
    return Object.freeze(submitted);
  });
}

/** Resends one uncertain deployment as the exact same signed transaction. */
export async function resubmitPreparedExecutorDeploymentQueueHead({
  queue,
  submitter,
  operationId,
  expectedSubmissionAttempts,
}) {
  requireMethod(queue, "withLease", "queue");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  const expectedHash = hash(operationId, "deployment resubmission operation id");
  if (
    !Number.isSafeInteger(expectedSubmissionAttempts) ||
    expectedSubmissionAttempts < 0
  ) {
    throw new TypeError("expectedSubmissionAttempts must be non-negative");
  }
  return queue.withLease(async (held) => {
    const record = await held.pending();
    if (record === null || record.operationId !== expectedHash) {
      throw new Error("deployment queue changed before exact resubmission");
    }
    const attempts = persistedSubmissionAttempts(record);
    if (attempts !== expectedSubmissionAttempts) {
      throw new Error(
        "deployment submission attempt count changed before exact resubmission",
      );
    }
    if (!permitsExactResubmissionPhase(record.phase) || record.phase === "signed") {
      throw new Error(
        `deployment queue phase ${record.phase} cannot be resubmitted as uncertain`,
      );
    }
    if (attempts >= MAXIMUM_EXACT_SUBMISSION_ATTEMPTS) {
      throw new Error("maximum exact deployment submission attempts reached");
    }
    const signed = verifiedPersistedDeployment(record);
    return submitPersistedDeployment({
      held,
      submitter,
      signed,
      submissionAttempt: attempts + 1,
    });
  });
}
