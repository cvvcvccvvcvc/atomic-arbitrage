import {
  executeUnsignedExecutionIntentBatch,
  resubmitPersistedExecutionQueueHead,
  validateUnsignedExecutionIntentBatch,
} from "./executionIntentActionService.js";
import { prepareExecutionOpportunityBatch } from "./prepareExecutionOpportunityBatch.js";
import { reconcileExecutionIntentQueue } from "./reconcileExecutionIntentAction.js";

function requireMethod(owner, method, label) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
}

function validateResult(result) {
  if (
    result === null ||
    typeof result !== "object" ||
    !["skipped", "prepared", "submitted", "reconciliation"].includes(
      result.kind,
    )
  ) {
    throw new Error("execution handler returned an invalid result");
  }
}

function preparedResults({ opportunities, prepared }) {
  const byMarket = new Map();
  for (const entry of prepared.skipped) {
    byMarket.set(
      entry.marketId,
      Object.freeze({ kind: "skipped", reason: entry.reason }),
    );
  }
  for (const entry of prepared.entries) {
    byMarket.set(
      entry.opportunity.marketId,
      Object.freeze({
        kind: "prepared",
        unsignedTransactionHash: entry.intent.unsignedTransactionHash,
      }),
    );
  }
  return opportunities.flatMap((opportunity) => {
    if (opportunity === null || opportunity === undefined) return [];
    const result = byMarket.get(opportunity.marketId);
    if (result === undefined) {
      throw new Error(`execution batch omitted market ${opportunity.marketId}`);
    }
    return [Object.freeze({ marketId: opportunity.marketId, result })];
  });
}

/** Offers every opportunity from one canonical block to one chain runtime. */
export async function executeOpportunityBatch({ handler, opportunities }) {
  requireMethod(handler, "executeBatch", "handler");
  requireMethod(handler, "reconcilePending", "handler");
  if (!Array.isArray(opportunities)) {
    throw new TypeError("opportunities must be an array");
  }
  const reconciliation = await handler.reconcilePending();
  if (reconciliation !== null) {
    return Object.freeze([
      Object.freeze({
        marketId: null,
        result: Object.freeze({ kind: "reconciliation", reconciliation }),
      }),
    ]);
  }
  const results = await handler.executeBatch(opportunities);
  if (!Array.isArray(results)) {
    throw new Error("execution batch handler must return an array");
  }
  for (const entry of results) {
    if (typeof entry?.marketId !== "string") {
      throw new Error("execution batch result marketId is required");
    }
    validateResult(entry.result);
    if (entry.result.kind === "reconciliation") {
      throw new Error("batch execution cannot return a reconciliation result");
    }
  }
  return Object.freeze(results.map((entry) => Object.freeze(entry)));
}

/**
 * Composes the production batch boundary while keeping key, policy, transport,
 * and persistence custody injected. No path in this owner submits one market
 * outside the compatible, contiguous-nonce batch.
 */
export function createExecutionOpportunityHandler({
  chainId,
  queue,
  policyReader,
  outcomeStore,
  readRpcClient,
  signer,
  submitter,
  auditorForMarket,
  feePolicyForMarket,
  prepareBatch = prepareExecutionOpportunityBatch,
  reconcileQueue = reconcileExecutionIntentQueue,
  executeUnsignedBatch = executeUnsignedExecutionIntentBatch,
  resubmitQueueHead = resubmitPersistedExecutionQueueHead,
}) {
  if (typeof chainId !== "bigint" || chainId <= 0n) {
    throw new TypeError("chainId must be a positive bigint");
  }
  requireMethod(queue, "pending", "queue");
  requireMethod(policyReader, "readPolicy", "policyReader");
  requireMethod(outcomeStore, "readConsecutiveFailures", "outcomeStore");
  requireMethod(outcomeStore, "recordOutcome", "outcomeStore");
  requireMethod(readRpcClient, "request", "readRpcClient");
  requireMethod(signer, "signTransaction", "signer");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  for (const [value, label] of [
    [auditorForMarket, "auditorForMarket"],
    [feePolicyForMarket, "feePolicyForMarket"],
    [prepareBatch, "prepareBatch"],
    [reconcileQueue, "reconcileQueue"],
    [executeUnsignedBatch, "executeUnsignedBatch"],
    [resubmitQueueHead, "resubmitQueueHead"],
  ]) {
    if (typeof value !== "function") throw new TypeError(`${label} is required`);
  }

  return Object.freeze({
    sendsTransactions: true,

    async reconcilePending() {
      if ((await queue.pending()) === null) return null;
      const reconciliation = await reconcileQueue({
        queue,
        rpcClient: readRpcClient,
        outcomeStore,
      });
      if (
        reconciliation.resolved !== true &&
        reconciliation.phase === "resubmittable"
      ) {
        const submitted = await resubmitQueueHead({
          queue,
          submitter,
          operationId: reconciliation.operationId,
          expectedSubmissionAttempts: reconciliation.submissionAttempts,
        });
        return Object.freeze({
          resolved: false,
          phase: "resubmitted",
          transactionHash: submitted.transactionHash,
          submissionAttempts: reconciliation.submissionAttempts + 1,
        });
      }
      return reconciliation;
    },

    async executeBatch(opportunities) {
      const prepared = await prepareBatch({
        opportunities,
        chainId,
        readRpcClient,
        policyReader,
        failureReader: outcomeStore,
        auditorForMarket,
        feePolicyForMarket,
      });
      const submitted =
        prepared.entries.length === 0
          ? []
          : await executeUnsignedBatch({
              queue,
              signer,
              submitter,
              entries: prepared.entries.map(({ intent, authorizedPolicy }) => ({
                intent,
                authorizedPolicy,
              })),
              availableNativeBalanceWei: prepared.availableNativeBalanceWei,
            });
      if (submitted.length !== prepared.entries.length) {
        throw new Error("execution submission count does not match prepared batch");
      }
      const results = preparedResults({ opportunities, prepared });
      const byMarket = new Map(
        results.map(({ marketId, result }) => [marketId, result]),
      );
      for (let index = 0; index < prepared.entries.length; index += 1) {
        byMarket.set(
          prepared.entries[index].opportunity.marketId,
          Object.freeze({ kind: "submitted", submitted: submitted[index] }),
        );
      }
      return opportunities.flatMap((opportunity) => {
        if (opportunity === null || opportunity === undefined) return [];
        const result = byMarket.get(opportunity.marketId);
        if (result === undefined) {
          throw new Error(`execution batch omitted market ${opportunity.marketId}`);
        }
        return [Object.freeze({ marketId: opportunity.marketId, result })];
      });
    },
  });
}

/**
 * Runs the production preparation boundary without a signer, submitter, or
 * durable transaction queue. Prepared intent bytes are reduced to immutable
 * evidence by the injected recorder and can never cross a submission adapter.
 */
export function createExecutionRehearsalHandler({
  chainId,
  policyReader,
  failureReader,
  readRpcClient,
  recorder,
  auditorForMarket,
  feePolicyForMarket,
  prepareBatch = prepareExecutionOpportunityBatch,
  validateBatch = validateUnsignedExecutionIntentBatch,
}) {
  if (typeof chainId !== "bigint" || chainId <= 0n) {
    throw new TypeError("chainId must be a positive bigint");
  }
  requireMethod(policyReader, "readPolicy", "policyReader");
  requireMethod(failureReader, "readConsecutiveFailures", "failureReader");
  requireMethod(readRpcClient, "request", "readRpcClient");
  requireMethod(recorder, "recordPreparedBatch", "recorder");
  for (const [value, label] of [
    [auditorForMarket, "auditorForMarket"],
    [feePolicyForMarket, "feePolicyForMarket"],
    [prepareBatch, "prepareBatch"],
    [validateBatch, "validateBatch"],
  ]) {
    if (typeof value !== "function") throw new TypeError(`${label} is required`);
  }

  return Object.freeze({
    sendsTransactions: false,

    async reconcilePending() {
      return null;
    },

    async executeBatch(opportunities) {
      const prepared = await prepareBatch({
        opportunities,
        chainId,
        readRpcClient,
        policyReader,
        failureReader,
        auditorForMarket,
        feePolicyForMarket,
      });
      if (prepared.entries.length > 0) {
        validateBatch({
          entries: prepared.entries.map(({ intent, authorizedPolicy }) => ({
            intent,
            authorizedPolicy,
          })),
          availableNativeBalanceWei: prepared.availableNativeBalanceWei,
        });
      }
      await recorder.recordPreparedBatch({ chainId, prepared });
      return preparedResults({ opportunities, prepared });
    },
  });
}
