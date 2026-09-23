import { AbiCoder, getAddress, id, keccak256, zeroPadValue } from "ethers";

import { readRealizedNetworkFee } from "../../adapters/evm/readRealizedNetworkFee.js";
import { receiptQuantity } from "./receiptQuantity.js";

import {
  MAXIMUM_EXACT_SUBMISSION_ATTEMPTS,
  persistedSubmissionAttempts,
  permitsExactResubmissionPhase,
} from "./exactSubmissionRecovery.js";

const HASH = /^0x[0-9a-f]{64}$/iu;
const DATA = /^0x(?:[0-9a-f]{2})*$/iu;
const EXECUTED_TOPICS = new Map([
  [id("Executed(address,uint256,uint256,uint256,uint256,uint256)"), 5],
  [id("Executed(address,uint256,uint256,uint256,uint256,uint256,uint256)"), 6],
]);
const abiCoder = AbiCoder.defaultAbiCoder();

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

function address(value, label) {
  try {
    return getAddress(value);
  } catch (error) {
    throw new TypeError(`${label} must be an address`, { cause: error });
  }
}

function quantity(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a JSON-RPC quantity`, { cause: error });
  }
  if (parsed < 0n) throw new TypeError(`${label} must be non-negative`);
  return parsed;
}

function safeNumber(value, label) {
  const parsed = quantity(value, label);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError(`${label} exceeds the safe integer range`);
  }
  return Number(parsed);
}

function transactionData(value) {
  const data = value?.input ?? value?.data;
  if (typeof data !== "string" || !DATA.test(data)) {
    throw new TypeError("transaction input must be hex calldata");
  }
  return data.toLowerCase();
}

function storedIdentity(record) {
  if (record?.kind !== "evm-transaction") {
    throw new Error("pending action is not an EVM transaction");
  }
  const details = record.details;
  const exactProfit =
    details.exactProfit === null
      ? null
      : quantity(details.exactProfit, "stored exact profit");
  const preflightMode =
    details.preflightMode ?? (exactProfit === null ? "disabled" : "required");
  if (preflightMode !== "required" && preflightMode !== "disabled") {
    throw new Error("stored preflight mode is invalid");
  }
  const submissionAttempts = persistedSubmissionAttempts(record);
  return Object.freeze({
    operationId: hash(record.operationId, "operation id"),
    chainId: quantity(details.chainId, "stored chain id"),
    nonce: quantity(details.nonce, "stored nonce"),
    sender: address(details.sender, "stored sender"),
    executorAddress: address(details.executorAddress, "stored executor"),
    exactBlockNumber: safeNumber(
      details.exactBlockNumber,
      "stored exact block number",
    ),
    calldataHash: hash(details.calldataHash, "stored calldata hash"),
    minimumProfit: quantity(
      details.transactionMinimumProfit,
      "stored minimum profit",
    ),
    exactProfit,
    gasLimit: quantity(details.gasLimit, "stored gas limit"),
    preflightMode,
    requiredConfirmations: safeNumber(
      details.requiredConfirmations,
      "stored required confirmations",
    ),
    maximumReplacementScanBlocks: safeNumber(
      details.maximumReplacementScanBlocks,
      "stored maximum replacement scan blocks",
    ),
    hasSignedSerialized:
      typeof details.signedSerialized === "string" &&
      /^0x[0-9a-f]+$/iu.test(details.signedSerialized),
    submissionAttempts,
  });
}

function transactionIdentity(transaction, label) {
  return Object.freeze({
    hash: hash(transaction?.hash, `${label} hash`),
    from: address(transaction?.from, `${label} sender`),
    to:
      transaction?.to === null
        ? null
        : address(transaction?.to, `${label} recipient`),
    nonce: quantity(transaction?.nonce, `${label} nonce`),
    value: quantity(transaction?.value ?? "0x0", `${label} value`),
    data: transactionData(transaction),
    blockNumber:
      transaction?.blockNumber === null || transaction?.blockNumber === undefined
        ? null
        : safeNumber(transaction.blockNumber, `${label} block number`),
  });
}

function classifyTransaction(transaction, expected) {
  if (transaction.from !== expected.sender || transaction.nonce !== expected.nonce) {
    throw new Error("reconciled transaction does not consume the expected nonce");
  }
  if (transaction.hash === expected.operationId) return "original";
  if (
    transaction.to === expected.executorAddress &&
    transaction.value === 0n &&
    keccak256(transaction.data) === expected.calldataHash
  ) {
    return "equivalent-replacement";
  }
  if (
    transaction.to === expected.sender &&
    transaction.value === 0n &&
    transaction.data === "0x"
  ) {
    return "cancellation";
  }
  return "unreviewed-replacement";
}

function receiptIdentity(receipt, expectedHash) {
  const transactionHash = hash(receipt?.transactionHash, "receipt transaction hash");
  if (transactionHash !== expectedHash) {
    throw new Error("receipt transaction hash does not match reconciled transaction");
  }
  const status = receiptQuantity(receipt?.status, "receipt status");
  if (status !== 0n && status !== 1n) {
    throw new Error("receipt status must be zero or one");
  }
  if (!Array.isArray(receipt?.logs)) throw new Error("receipt logs are missing");
  return Object.freeze({
    transactionHash,
    status,
    blockNumber: safeNumber(
      receiptQuantity(receipt.blockNumber, "receipt block number"),
      "receipt block number",
    ),
    blockHash: hash(receipt.blockHash, "receipt block hash"),
    gasUsed: receiptQuantity(receipt.gasUsed, "receipt gas used"),
    effectiveGasPrice: receiptQuantity(
      receipt.effectiveGasPrice,
      "receipt effective gas price",
    ),
    l1Fee:
      receipt.l1Fee == null
        ? null
        : receiptQuantity(receipt.l1Fee, "receipt L1 fee"),
    l1DiffSize:
      receipt.l1DiffSize == null
        ? null
        : receiptQuantity(receipt.l1DiffSize, "receipt L1 diff size"),
    l1FeeRate:
      receipt.l1FeeRate == null
        ? null
        : receiptQuantity(receipt.l1FeeRate, "receipt L1 fee rate"),
    logs: receipt.logs,
  });
}

function executedProfit(receipt, expected) {
  const operatorTopic = zeroPadValue(expected.sender, 32).toLowerCase();
  const matches = receipt.logs.filter((log) => {
    const topic = typeof log?.topics?.[0] === "string" ? log.topics[0].toLowerCase() : "";
    return (
      address(log?.address, "receipt log address") === expected.executorAddress &&
      EXECUTED_TOPICS.has(topic) &&
      String(log.topics[1]).toLowerCase() === operatorTopic
    );
  });
  if (matches.length !== 1) {
    throw new Error("successful execution must emit exactly one reviewed Executed event");
  }
  const topic = matches[0].topics[0].toLowerCase();
  const count = EXECUTED_TOPICS.get(topic);
  const values = abiCoder.decode(Array(count).fill("uint256"), matches[0].data);
  const profit = BigInt(values[count - 1]);
  if (profit < expected.minimumProfit) {
    throw new Error("realized profit is below the persisted minimum profit");
  }
  return profit;
}

async function observe(held, expected, phase, details) {
  const observation = {
    ...details,
    submissionAttempts: expected.submissionAttempts,
  };
  await held.observe({
    operationId: expected.operationId,
    phase,
    details: observation,
  });
  return Object.freeze({ resolved: false, phase, ...observation });
}

async function findConfirmedNonceTransaction({
  rpcClient,
  expected,
  latestBlockNumber,
  maximumReplacementScanBlocks,
}) {
  const first = expected.exactBlockNumber + 1;
  const count = latestBlockNumber - first + 1;
  if (count <= 0) return null;
  if (count > maximumReplacementScanBlocks) return "range-exceeded";
  for (let blockNumber = latestBlockNumber; blockNumber >= first; blockNumber -= 1) {
    const block = await rpcClient.request("eth_getBlockByNumber", [
      `0x${blockNumber.toString(16)}`,
      true,
    ]);
    if (block === null || !Array.isArray(block.transactions)) {
      throw new Error(`replacement scan block ${blockNumber} is unavailable`);
    }
    for (const raw of block.transactions) {
      const transaction = transactionIdentity(raw, "replacement transaction");
      if (transaction.from === expected.sender && transaction.nonce === expected.nonce) {
        return transaction;
      }
    }
  }
  return null;
}

/**
 * Reconciles the durable queue head while its caller holds the chain lease.
 * It never guesses from age: only a canonical finalized receipt for the
 * original, an equivalent replacement, or an explicit self-cancellation may
 * remove the head.
 */
export async function reconcileHeldExecutionIntentAction({
  held,
  rpcClient,
  outcomeStore,
}) {
  requireMethod(held, "pending", "held execution state");
  requireMethod(held, "observe", "held execution state");
  requireMethod(held, "complete", "held execution state");
  requireMethod(rpcClient, "request", "rpcClient");
  requireMethod(outcomeStore, "recordOutcome", "outcomeStore");
  const record = await held.pending();
  if (record === null) return Object.freeze({ resolved: true, phase: "clear" });
  const expected = storedIdentity(record);
    const rpcChainId = quantity(await rpcClient.request("eth_chainId", []), "RPC chain id");
    if (rpcChainId !== expected.chainId) {
      throw new Error(`RPC chain id ${rpcChainId} does not match ${expected.chainId}`);
    }

    let transaction = null;
    let replacementKind = null;
    let receipt = await rpcClient.request("eth_getTransactionReceipt", [
      expected.operationId,
    ]);
    if (receipt !== null) {
      const rawTransaction = await rpcClient.request("eth_getTransactionByHash", [
        expected.operationId,
      ]);
      if (rawTransaction === null) {
        return observe(held, expected, "receipt-transaction-unavailable", {});
      }
      transaction = transactionIdentity(rawTransaction, "submitted transaction");
    } else {
      const rawTransaction = await rpcClient.request("eth_getTransactionByHash", [
        expected.operationId,
      ]);
      if (rawTransaction !== null) {
        transaction = transactionIdentity(rawTransaction, "submitted transaction");
        if (transaction.blockNumber === null) {
          return observe(held, expected, "submitted-pending", {});
        }
        return observe(held, expected, "included-receipt-unavailable", {
          blockNumber: transaction.blockNumber,
        });
      }
      const [latestNonceHex, latestBlock, pendingNonceHex] = await Promise.all([
        rpcClient.request("eth_getTransactionCount", [expected.sender, "latest"]),
        rpcClient.request("eth_getBlockByNumber", ["latest", false]),
        rpcClient
          .request("eth_getTransactionCount", [expected.sender, "pending"])
          .catch(() => null),
      ]);
      const latestNonce = quantity(latestNonceHex, "latest account nonce");
      const pendingNonce =
        pendingNonceHex === null
          ? null
          : quantity(pendingNonceHex, "pending account nonce");
      const latestBlockNumber = safeNumber(latestBlock?.number, "latest block number");
      if (latestNonce <= expected.nonce) {
        if (!permitsExactResubmissionPhase(record.phase)) {
          return Object.freeze({
            resolved: false,
            phase: record.phase,
            operationId: expected.operationId,
            submissionAttempts: expected.submissionAttempts,
          });
        }
        if (
          expected.hasSignedSerialized &&
          expected.submissionAttempts < MAXIMUM_EXACT_SUBMISSION_ATTEMPTS &&
          pendingNonce !== null &&
          pendingNonce <= expected.nonce
        ) {
          return Object.freeze({
            resolved: false,
            phase: "resubmittable",
            operationId: expected.operationId,
            submissionAttempts: expected.submissionAttempts,
          });
        }
        return observe(
          held,
          expected,
          pendingNonce !== null && pendingNonce > expected.nonce
            ? "replacement-pending-unidentified"
            : "submitted-not-seen",
          {
            latestNonce: latestNonce.toString(),
            pendingNonce: pendingNonce?.toString() ?? null,
          },
        );
      }
      transaction = await findConfirmedNonceTransaction({
        rpcClient,
        expected,
        latestBlockNumber,
        maximumReplacementScanBlocks: expected.maximumReplacementScanBlocks,
      });
      if (transaction === "range-exceeded") {
        return observe(held, expected, "replacement-scan-range-exceeded", {
          fromBlock: expected.exactBlockNumber + 1,
          toBlock: latestBlockNumber,
        });
      }
      if (transaction === null) {
        return observe(held, expected, "replacement-unidentified", {
          fromBlock: expected.exactBlockNumber + 1,
          toBlock: latestBlockNumber,
        });
      }
      replacementKind = classifyTransaction(transaction, expected);
      if (replacementKind === "unreviewed-replacement") {
        return observe(held, expected, replacementKind, {
          replacementHash: transaction.hash,
        });
      }
      receipt = await rpcClient.request("eth_getTransactionReceipt", [transaction.hash]);
      if (receipt === null) {
        return observe(held, expected, "replacement-receipt-unavailable", {
          replacementHash: transaction.hash,
        });
      }
    }

    replacementKind ??= classifyTransaction(transaction, expected);
    if (replacementKind === "unreviewed-replacement") {
      return observe(held, expected, replacementKind, {
        replacementHash: transaction.hash,
      });
    }
    const included = receiptIdentity(receipt, transaction.hash);
    const [canonicalBlock, latestBlock] = await Promise.all([
      rpcClient.request("eth_getBlockByNumber", [
        `0x${included.blockNumber.toString(16)}`,
        false,
      ]),
      rpcClient.request("eth_getBlockByNumber", ["latest", false]),
    ]);
    if (hash(canonicalBlock?.hash, "canonical block hash") !== included.blockHash) {
      return observe(held, expected, "receipt-reorged", {
        receiptBlockNumber: included.blockNumber,
        receiptBlockHash: included.blockHash,
      });
    }
    const latestBlockNumber = safeNumber(latestBlock?.number, "latest block number");
    const confirmations = latestBlockNumber - included.blockNumber + 1;
    if (confirmations < expected.requiredConfirmations) {
      return observe(held, expected, "receipt-awaiting-confirmations", {
        transactionHash: transaction.hash,
        receiptBlockNumber: included.blockNumber,
        confirmations,
        requiredConfirmations: expected.requiredConfirmations,
      });
    }

    const successful = included.status === 1n;
    const cancelled = replacementKind === "cancellation";
    const profit = successful && !cancelled ? executedProfit(included, expected) : null;
    const networkFee = await readRealizedNetworkFee({
      rpcClient,
      chainId: expected.chainId,
      blockNumber: included.blockNumber,
      gasUsed: included.gasUsed,
      l1Fee: included.l1Fee,
      l1DiffSize: included.l1DiffSize,
      l1FeeRate: included.l1FeeRate,
    });
    const nativeGasCost =
      included.gasUsed * included.effectiveGasPrice +
      networkFee.l1Fee + networkFee.operatorFee;
    if (included.gasUsed > expected.gasLimit) {
      throw new Error("receipt gas exceeds the persisted gas limit");
    }
    const outcome = Object.freeze({
      version: 1,
      kind: "evm-transaction-outcome",
      operationId: expected.operationId,
      transactionHash: transaction.hash,
      replacementKind,
      chainId: expected.chainId.toString(),
      marketId: record.details.marketId,
      sender: expected.sender,
      nonce: expected.nonce.toString(),
      executorAddress: expected.executorAddress,
      blockNumber: included.blockNumber,
      blockHash: included.blockHash,
      confirmations,
      status: cancelled ? "cancelled" : successful ? "succeeded" : "reverted",
      gasUsed: included.gasUsed.toString(),
      effectiveGasPrice: included.effectiveGasPrice.toString(),
      l1Fee: networkFee.l1Fee.toString(),
      l1DiffSize: included.l1DiffSize?.toString() ?? null,
      l1FeeRate: included.l1FeeRate?.toString() ?? null,
      operatorFee: networkFee.operatorFee.toString(),
      nativeGasCost: nativeGasCost.toString(),
      gasLimit: expected.gasLimit.toString(),
      gasHeadroom: (expected.gasLimit - included.gasUsed).toString(),
      preflightMode: expected.preflightMode,
      minimumProfitBaseUnits: expected.minimumProfit.toString(),
      predictedProfitBaseUnits:
        expected.exactProfit === null ? null : expected.exactProfit.toString(),
      realizedProfitBaseUnits: profit === null ? null : profit.toString(),
      profitDeltaBaseUnits:
        profit === null || expected.exactProfit === null
          ? null
          : (profit - expected.exactProfit).toString(),
    });
    await outcomeStore.recordOutcome(outcome);
    await held.complete({ operationId: expected.operationId });
  return Object.freeze({ resolved: true, phase: "finalized", outcome });
}

/** Preserves the original single-action API for focused callers and tests. */
export async function reconcileExecutionIntentAction({
  guard,
  rpcClient,
  outcomeStore,
}) {
  requireMethod(guard, "withLease", "guard");
  return guard.withLease((held) =>
    reconcileHeldExecutionIntentAction({ held, rpcClient, outcomeStore }),
  );
}

/**
 * Reconciles a transaction queue in nonce order. Only a continuous finalized
 * prefix is removed; the first unresolved head blocks every higher nonce.
 */
export async function reconcileExecutionIntentQueue({
  queue,
  rpcClient,
  outcomeStore,
  reconcileHead = reconcileHeldExecutionIntentAction,
}) {
  requireMethod(queue, "withLease", "queue");
  if (typeof reconcileHead !== "function") {
    throw new TypeError("reconcileHead must be a function");
  }
  return queue.withLease(async (held) => {
    const reconciled = [];
    while ((await held.pending()) !== null) {
      const result = await reconcileHead({ held, rpcClient, outcomeStore });
      reconciled.push(result);
      if (result?.resolved !== true) {
        return Object.freeze({
          ...result,
          resolved: false,
          phase: result?.phase ?? "unresolved",
          reconciled: Object.freeze(reconciled),
        });
      }
      if (result.phase !== "finalized") {
        throw new Error(`queue head resolved with unexpected phase ${result.phase}`);
      }
    }
    return Object.freeze({
      resolved: true,
      phase: "clear",
      reconciled: Object.freeze(reconciled),
    });
  });
}
