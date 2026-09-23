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

function positiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
  return value;
}

function preflightMode(value) {
  const normalized = value ?? "required";
  if (normalized !== "required" && normalized !== "disabled") {
    throw new TypeError("preflightMode must be required or disabled");
  }
  return normalized;
}

function executionControls(value, intent) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("authorized execution policy is required");
  }
  if (value.marketId !== intent.marketId) {
    throw new Error("execution policy market does not match the intent");
  }
  return Object.freeze({
    requiredConfirmations: positiveSafeInteger(
      value.requiredConfirmations,
      "requiredConfirmations",
    ),
    maximumReplacementScanBlocks: positiveSafeInteger(
      value.maximumReplacementScanBlocks,
      "maximumReplacementScanBlocks",
    ),
  });
}

function transactionFeePerGas(intent) {
  const value = intent?.transaction?.maxFeePerGas ?? intent?.transaction?.gasPrice;
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError("execution intent fee per gas must be a positive integer", {
      cause: error,
    });
  }
  if (parsed <= 0n) {
    throw new TypeError("execution intent fee per gas must be a positive integer");
  }
  return parsed;
}

function persistedDetails(
  intent,
  controls,
  normalizedPreflightMode,
  signedSerialized,
) {
  return {
    chainId: intent.chainId.toString(),
    marketId: intent.marketId,
    nonce: String(intent.nonce),
    sender: intent.sender,
    executorAddress: intent.executorAddress,
    exactBlockNumber: intent.exactBlockNumber,
    exactBlockHash: intent.exactBlockHash,
    gasLimit: intent.gasLimit.toString(),
    auditedGasPriceWei: intent.auditedGasPriceWei.toString(),
    additionalNativeCostWei: intent.additionalNativeCostWei.toString(),
    transactionMinimumProfit: intent.transactionMinimumProfit.toString(),
    maximumGasCostDepositToken:
      intent.maximumGasCostDepositToken == null
        ? null
        : intent.maximumGasCostDepositToken.toString(),
    exactProfit: intent.exactProfit === null ? null : intent.exactProfit.toString(),
    preflightMode: normalizedPreflightMode,
    runtimeHash: intent.runtimeHash,
    unsignedTransactionHash: intent.unsignedTransactionHash,
    calldataHash: intent.calldataHash,
    requiredConfirmations: controls.requiredConfirmations,
    maximumReplacementScanBlocks: controls.maximumReplacementScanBlocks,
    signedSerialized,
  };
}

async function submitPersistedTransaction({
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
    "submitted transaction hash",
  );
  if (submittedHash !== signed.transactionHash) {
    await held.observe({
      operationId: signed.transactionHash,
      phase: "submission-hash-mismatch",
      details: {
        submittedHash,
        submissionAttempts: submissionAttempt,
      },
    });
    throw new Error("submission returned a different transaction hash");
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

/** Verifies that a signer changed only signature fields. */
export function verifySignedExecutionIntent(intent, signedSerialized) {
  if (!intent || typeof intent.unsignedSerialized !== "string") {
    throw new TypeError("unsigned execution intent is required");
  }
  let transaction;
  try {
    transaction = Transaction.from(signedSerialized);
  } catch (error) {
    throw new Error("signer returned an invalid serialized transaction", {
      cause: error,
    });
  }
  if (transaction.signature === null || transaction.hash === null) {
    throw new Error("signer returned an unsigned transaction");
  }
  if (transaction.unsignedSerialized !== intent.unsignedSerialized) {
    throw new Error("signer changed the audited unsigned transaction");
  }
  if (getAddress(transaction.from) !== getAddress(intent.sender)) {
    throw new Error("signed transaction sender does not match the operator");
  }
  const transactionHash = hash(transaction.hash, "signed transaction hash");
  if (keccak256(signedSerialized) !== transactionHash) {
    throw new Error("signed transaction hash does not match its payload");
  }
  return Object.freeze({ transactionHash, signedSerialized });
}

/**
 * The only future sign-and-submit action boundary. The exact signed bytes are
 * durable before submit; any unknown or mismatched response remains unresolved.
 */
export async function executeUnsignedExecutionIntent({
  guard,
  signer,
  submitter,
  intent,
  authorizedPolicy,
}) {
  requireMethod(guard, "withLease", "guard");
  requireMethod(signer, "signTransaction", "signer");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  const controls = executionControls(authorizedPolicy, intent);
  const normalizedPreflightMode = preflightMode(intent.preflightMode);
  return guard.withLease(async (held) => {
    await held.ensureClear();
    const signedSerialized = await signer.signTransaction(intent.transaction);
    const signed = verifySignedExecutionIntent(intent, signedSerialized);
    await held.begin({
      operationId: signed.transactionHash,
      details: persistedDetails(
        intent,
        controls,
        normalizedPreflightMode,
        signed.signedSerialized,
      ),
    });
    return submitPersistedTransaction({
      held,
      submitter,
      signed,
      submissionAttempt: 1,
    });
  });
}

/** Performs every deterministic batch check before any signature or effect. */
export function validateUnsignedExecutionIntentBatch({
  entries,
  availableNativeBalanceWei,
}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new TypeError("execution batch entries must be a non-empty array");
  }
  if (
    typeof availableNativeBalanceWei !== "bigint" ||
    availableNativeBalanceWei < 0n
  ) {
    throw new TypeError("availableNativeBalanceWei must be a non-negative bigint");
  }
  const prepared = entries.map((entry, index) => {
    const intent = entry?.intent;
    const controls = executionControls(entry?.authorizedPolicy, intent);
    const normalizedPreflightMode = preflightMode(intent?.preflightMode);
    if (typeof intent?.chainId !== "bigint" || intent.chainId <= 0n) {
      throw new TypeError(`entries[${index}] intent chainId must be positive`);
    }
    if (!Number.isSafeInteger(intent.nonce) || intent.nonce < 0) {
      throw new TypeError(`entries[${index}] intent nonce must be non-negative`);
    }
    if (typeof intent.gasLimit !== "bigint" || intent.gasLimit <= 0n) {
      throw new TypeError(`entries[${index}] intent gasLimit must be positive`);
    }
    if (
      typeof intent.additionalNativeCostWei !== "bigint" ||
      intent.additionalNativeCostWei < 0n
    ) {
      throw new TypeError(`entries[${index}] additionalNativeCostWei must be non-negative`);
    }
    return Object.freeze({
      intent,
      controls,
      normalizedPreflightMode,
      maximumGasCost:
        intent.gasLimit * transactionFeePerGas(intent) +
        intent.additionalNativeCostWei,
    });
  });
  const first = prepared[0].intent;
  for (let index = 1; index < prepared.length; index += 1) {
    const current = prepared[index].intent;
    if (
      current.chainId !== first.chainId ||
      getAddress(current.sender) !== getAddress(first.sender)
    ) {
      throw new Error("execution batch must use one chain and sender");
    }
    if (current.nonce !== first.nonce + index) {
      throw new Error("execution batch nonces must be contiguous and ordered");
    }
  }
  const maximumGasCost = prepared.reduce(
    (sum, entry) => sum + entry.maximumGasCost,
    0n,
  );
  if (maximumGasCost > availableNativeBalanceWei) {
    throw new Error(
      `insufficient native balance for worst-case batch gas: ` +
        `${availableNativeBalanceWei} < ${maximumGasCost}`,
    );
  }
  return Object.freeze(prepared);
}

/**
 * Signs and submits one reviewed, contiguous nonce batch through a durable
 * queue. All deterministic checks and signatures finish before the first
 * external effect. Fresh authorization runs under the queue lease immediately
 * before each intent becomes durable and is sent.
 * Submission stays sequential and stops at the first unknown result, so a
 * later nonce is never sent across an uncertain gap.
 */
export async function executeUnsignedExecutionIntentBatch({
  queue,
  signer,
  submitter,
  entries,
  availableNativeBalanceWei,
  authorizeBeforeSubmission,
}) {
  requireMethod(queue, "withLease", "queue");
  requireMethod(signer, "signTransaction", "signer");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  if (typeof authorizeBeforeSubmission !== "function") {
    throw new TypeError("authorizeBeforeSubmission must be a function");
  }
  const prepared = validateUnsignedExecutionIntentBatch({
    entries,
    availableNativeBalanceWei,
  });

  return queue.withLease(async (held) => {
    await held.ensureClear();
    const signedEntries = [];
    for (const entry of prepared) {
      const signedSerialized = await signer.signTransaction(entry.intent.transaction);
      signedEntries.push({
        ...entry,
        signed: verifySignedExecutionIntent(entry.intent, signedSerialized),
      });
    }
    const submitted = [];
    let stoppedReason = null;
    for (const entry of signedEntries) {
      const authorization = await authorizeBeforeSubmission(entry.intent, entry.controls);
      if (authorization?.authorized !== true) {
        stoppedReason = authorization?.reason ?? "submission-authorization-denied";
        break;
      }
      await held.append({
        operationId: entry.signed.transactionHash,
        details: persistedDetails(
          entry.intent,
          entry.controls,
          entry.normalizedPreflightMode,
          entry.signed.signedSerialized,
        ),
      });
      submitted.push(
        await submitPersistedTransaction({
          held,
          submitter,
          signed: entry.signed,
          submissionAttempt: 1,
        }),
      );
    }
    return Object.freeze({
      submitted: Object.freeze(submitted),
      stoppedReason,
    });
  });
}

/** Resubmits the exact durable bytes once; it never rebuilds or reprices. */
export async function resubmitPersistedExecutionQueueHead({
  queue,
  submitter,
  operationId,
  expectedSubmissionAttempts,
  authorizeResubmission,
}) {
  requireMethod(queue, "withLease", "queue");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  if (typeof authorizeResubmission !== "function") {
    throw new TypeError("authorizeResubmission must be a function");
  }
  const expectedHash = hash(operationId, "resubmission operation id");
  if (
    !Number.isSafeInteger(expectedSubmissionAttempts) ||
    expectedSubmissionAttempts < 0
  ) {
    throw new TypeError("expectedSubmissionAttempts must be non-negative");
  }
  return queue.withLease(async (held) => {
    const record = await held.pending();
    if (record === null || record.operationId !== expectedHash) {
      throw new Error("execution queue changed before exact resubmission");
    }
    const attempts = persistedSubmissionAttempts(record);
    if (attempts !== expectedSubmissionAttempts) {
      throw new Error("submission attempt count changed before exact resubmission");
    }
    if (!permitsExactResubmissionPhase(record.phase)) {
      throw new Error(`execution queue phase ${record.phase} cannot be resubmitted`);
    }
    if (attempts >= MAXIMUM_EXACT_SUBMISSION_ATTEMPTS) {
      throw new Error("maximum exact submission attempts reached");
    }
    const raw = record.details.signedSerialized;
    let transaction;
    try {
      transaction = Transaction.from(raw);
    } catch (error) {
      throw new Error("execution queue contains invalid signed bytes", {
        cause: error,
      });
    }
    if (
      transaction.hash === null ||
      hash(transaction.hash, "persisted signed intent hash") !== expectedHash ||
      getAddress(transaction.from) !== getAddress(record.details.sender) ||
      BigInt(transaction.chainId) !== BigInt(record.details.chainId) ||
      BigInt(transaction.nonce) !== BigInt(record.details.nonce) ||
      getAddress(transaction.to) !== getAddress(record.details.executorAddress) ||
      transaction.value !== 0n ||
      transaction.gasLimit !== BigInt(record.details.gasLimit) ||
      keccak256(transaction.data) !== record.details.calldataHash ||
      keccak256(transaction.unsignedSerialized) !==
        record.details.unsignedTransactionHash
    ) {
      throw new Error("persisted signed execution intent changed");
    }
    const authorization = await authorizeResubmission({ record, transaction });
    if (authorization?.authorized !== true) {
      return Object.freeze({
        resubmitted: false,
        reason: authorization?.reason ?? "resubmission-authorization-denied",
      });
    }
    return submitPersistedTransaction({
      held,
      submitter,
      signed: Object.freeze({
        transactionHash: expectedHash,
        signedSerialized: raw,
      }),
      submissionAttempt: attempts + 1,
    });
  });
}
