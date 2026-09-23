import {
  executeUnsignedExecutionIntentBatch,
  resubmitPersistedExecutionQueueHead,
  validateUnsignedExecutionIntentBatch,
} from "./executionIntentActionService.js";
import { prepareExecutionOpportunityBatch } from "./prepareExecutionOpportunityBatch.js";
import { authorizeExecutionIntent } from "./executionLaunchPolicy.js";
import { readExecutionChainHead } from "./prepareFreshUnsignedExecutionIntent.js";
import { reconcileExecutionIntentQueue } from "./reconcileExecutionIntentAction.js";
import { performance } from "node:perf_hooks";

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
  recorder = null,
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
  requireMethod(outcomeStore, "readConsecutiveFailuresSnapshot", "outcomeStore");
  requireMethod(outcomeStore, "recordOutcome", "outcomeStore");
  requireMethod(readRpcClient, "request", "readRpcClient");
  requireMethod(signer, "signTransaction", "signer");
  requireMethod(submitter, "submitRawTransaction", "submitter");
  if (recorder !== null) {
    requireMethod(recorder, "recordPreparedBatch", "recorder");
    requireMethod(recorder, "recordExecutionResult", "recorder");
  }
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
          async authorizeResubmission({ record, transaction }) {
            const failures = await outcomeStore.readConsecutiveFailuresSnapshot();
            const policy = await policyReader.readPolicy();
            const details = record.details;
            return authorizeExecutionIntent({
              policy,
              intent: {
                marketId: details.marketId,
                chainId: BigInt(details.chainId),
                executorAddress: details.executorAddress,
                runtimeHash: details.runtimeHash,
                preflightMode: details.preflightMode,
                transactionMinimumProfit: BigInt(details.transactionMinimumProfit),
                maximumGasCostDepositToken:
                  details.maximumGasCostDepositToken == null
                    ? null
                    : BigInt(details.maximumGasCostDepositToken),
                gasLimit: BigInt(details.gasLimit),
                transaction: transaction.toJSON(),
              },
              consecutiveFailures: failures.get(details.marketId) ?? 0,
            });
          },
        });
        if (submitted.resubmitted === false) {
          return Object.freeze({
            resolved: false,
            phase: "resubmission-blocked",
            reason: submitted.reason,
            operationId: reconciliation.operationId,
          });
        }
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
      const preparationStartedAt = performance.now();
      const prepared = await prepareBatch({
        opportunities,
        chainId,
        readRpcClient,
        policyReader,
        failureReader: outcomeStore,
        auditorForMarket,
        feePolicyForMarket,
      });
      if (recorder !== null &&
          (prepared.entries.length > 0 || prepared.skipped.length > 0)) {
        await recorder.recordPreparedBatch({
          chainId,
          prepared,
          preparationLatencyMs: performance.now() - preparationStartedAt,
        });
      }
      let failureSnapshot = null;
      const execution =
        prepared.entries.length === 0
          ? { submitted: [], stoppedReason: null }
          : await executeUnsignedBatch({
              queue,
              signer,
              submitter,
              entries: prepared.entries.map(({ intent, authorizedPolicy }) => ({
                intent,
                authorizedPolicy,
              })),
              availableNativeBalanceWei: prepared.availableNativeBalanceWei,
              async authorizeBeforeSubmission(intent, controls) {
                const head = await readExecutionChainHead({
                  rpcClient: readRpcClient,
                  chainId,
                });
                if (
                  head.number !== prepared.currentBlock?.number ||
                  head.hash !== prepared.currentBlock?.hash ||
                  intent.exactBlockNumber !== head.number ||
                  intent.exactBlockHash !== head.hash
                ) {
                  return { authorized: false, reason: "head-changed-before-submission" };
                }
                if (failureSnapshot === null) {
                  failureSnapshot = await outcomeStore.readConsecutiveFailuresSnapshot();
                }
                const policy = await policyReader.readPolicy();
                const authorization = authorizeExecutionIntent({
                  policy,
                  intent,
                  consecutiveFailures: failureSnapshot.get(intent.marketId) ?? 0,
                });
                if (
                  authorization.authorized &&
                  (authorization.market.requiredConfirmations !== controls?.requiredConfirmations ||
                    authorization.market.maximumReplacementScanBlocks !==
                      controls?.maximumReplacementScanBlocks)
                ) {
                  return { authorized: false, reason: "reconciliation-policy-changed" };
                }
                return authorization;
              },
            });
      if (
        !Array.isArray(execution?.submitted) ||
        execution.submitted.length > prepared.entries.length ||
        (execution.submitted.length < prepared.entries.length &&
          typeof execution.stoppedReason !== "string")
      ) {
        throw new Error("execution submission result does not match prepared batch");
      }
      if (recorder !== null && prepared.entries.length > 0) {
        await recorder.recordExecutionResult({ chainId, prepared, execution });
      }
      const results = preparedResults({ opportunities, prepared });
      const byMarket = new Map(
        results.map(({ marketId, result }) => [marketId, result]),
      );
      for (let index = 0; index < prepared.entries.length; index += 1) {
        byMarket.set(
          prepared.entries[index].opportunity.marketId,
          index < execution.submitted.length
            ? Object.freeze({ kind: "submitted", submitted: execution.submitted[index] })
            : Object.freeze({ kind: "skipped", reason: execution.stoppedReason }),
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
