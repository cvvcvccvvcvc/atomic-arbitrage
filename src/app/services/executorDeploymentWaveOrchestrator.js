import {
  executePreparedExecutorDeploymentBatch,
  resubmitPreparedExecutorDeploymentQueueHead,
  resumePreparedExecutorDeploymentQueue,
} from "./executorDeploymentActionService.js";
import { finalizeExecutorDeploymentManifest } from "./finalizeExecutorDeploymentManifest.js";
import { prepareExecutorDeploymentBatch } from "./prepareExecutorDeploymentBatch.js";
import { reconcileExecutorDeploymentQueue } from "./reconcileExecutorDeploymentAction.js";

function requireMethod(owner, method, label) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
}

/**
 * Advances exactly one reviewed deployment wave. It either starts a clear
 * wave, reconciles/resumes its durable queue, or releases its final manifest.
 */
export async function advanceExecutorDeploymentWave({
  queue,
  outcomeStore,
  readRpcClient,
  submitter,
  wave,
  signer = null,
  feePolicy = null,
  additionalNetworkFeeReserveWei = 0n,
  requiredConfirmations,
  maximumReplacementScanBlocks,
  maximumConcurrentChecks = 4,
  reconcileQueue = reconcileExecutorDeploymentQueue,
  resubmitQueueHead = resubmitPreparedExecutorDeploymentQueueHead,
  resumeQueue = resumePreparedExecutorDeploymentQueue,
}) {
  requireMethod(queue, "entries", "queue");
  requireMethod(outcomeStore, "readOutcomes", "outcomeStore");
  if (!wave || !Array.isArray(wave.deployments)) {
    throw new TypeError("parsed executor deployment wave is required");
  }
  for (const [value, label] of [
    [reconcileQueue, "reconcileQueue"],
    [resubmitQueueHead, "resubmitQueueHead"],
    [resumeQueue, "resumeQueue"],
  ]) {
    if (typeof value !== "function") throw new TypeError(`${label} is required`);
  }

  if ((await queue.entries()).length > 0) {
    requireMethod(readRpcClient, "request", "readRpcClient");
    const reconciliation = await reconcileQueue({
      queue,
      rpcClient: readRpcClient,
      outcomeStore,
    });
    if (reconciliation.resolved !== true) {
      if (reconciliation.phase === "resubmittable") {
        requireMethod(submitter, "submitRawTransaction", "submitter");
        const submitted = await resubmitQueueHead({
          queue,
          submitter,
          operationId: reconciliation.operationId,
          expectedSubmissionAttempts: reconciliation.submissionAttempts,
        });
        return Object.freeze({
          phase: "resubmitted",
          resumed: true,
          transactionHashes: Object.freeze([submitted.transactionHash]),
        });
      }
      if (reconciliation.phase === "signed") {
        requireMethod(submitter, "submitRawTransaction", "submitter");
        const submitted = await resumeQueue({
          queue,
          submitter,
        });
        return Object.freeze({
          phase: "submitted",
          resumed: true,
          transactionHashes: Object.freeze(
            submitted.map(({ transactionHash }) => transactionHash),
          ),
        });
      }
      return Object.freeze({
        phase: reconciliation.phase,
        resumed: false,
        transactionHashes: Object.freeze([]),
      });
    }
  }

  const outcomes = await outcomeStore.readOutcomes();
  if (outcomes.length > 0) {
    return Object.freeze({
      phase: "manifest-ready",
      manifest: finalizeExecutorDeploymentManifest({
        wave,
        pendingTransactions: await queue.entries(),
        outcomes,
      }),
    });
  }
  requireMethod(signer, "signTransaction", "signer");
  if (feePolicy === null) {
    throw new TypeError("deployment fee policy is required for a new wave");
  }
  requireMethod(readRpcClient, "request", "readRpcClient");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  const batch = await prepareExecutorDeploymentBatch({
    rpcClient: readRpcClient,
    wave,
    feePolicy,
    additionalNetworkFeeReserveWei,
    requiredConfirmations,
    maximumReplacementScanBlocks,
    maximumConcurrentChecks,
  });
  const submitted = await executePreparedExecutorDeploymentBatch({
    queue,
    signer,
    submitter,
    batch,
  });
  return Object.freeze({
    phase: "submitted",
    resumed: false,
    transactionHashes: Object.freeze(
      submitted.map(({ transactionHash }) => transactionHash),
    ),
  });
}
