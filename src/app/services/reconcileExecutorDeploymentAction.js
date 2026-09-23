import { getAddress, keccak256 } from "ethers";

import { readRealizedNetworkFee } from "../../adapters/evm/readRealizedNetworkFee.js";
import { receiptQuantity } from "./receiptQuantity.js";

import {
  MAXIMUM_EXACT_SUBMISSION_ATTEMPTS,
  persistedSubmissionAttempts,
  permitsExactResubmissionPhase,
} from "./exactSubmissionRecovery.js";

const HASH = /^0x[0-9a-f]{64}$/iu;
const DATA = /^0x(?:[0-9a-f]{2})*$/iu;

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
    throw new TypeError(`${label} must be a non-negative integer`, { cause: error });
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

function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${label} is required`);
  }
  return value;
}

function transactionData(value) {
  const data = value?.input ?? value?.data;
  if (typeof data !== "string" || !DATA.test(data)) {
    throw new TypeError("deployment transaction input must be hex data");
  }
  return data.toLowerCase();
}

function storedIdentity(record) {
  if (
    record?.kind !== "evm-transaction" ||
    record?.details?.actionKind !== "executor-deployment"
  ) {
    throw new Error("pending action is not an executor deployment");
  }
  const details = record.details;
  const submissionAttempts = persistedSubmissionAttempts(record);
  return Object.freeze({
    operationId: hash(record.operationId, "deployment operation id"),
    chainId: quantity(details.chainId, "stored chain id"),
    marketId: nonEmptyString(details.marketId, "stored deployment market"),
    artifactName: nonEmptyString(
      details.artifactName,
      "stored deployment artifact",
    ),
    nonce: quantity(details.nonce, "stored deployment nonce"),
    sender: address(details.sender, "stored deployer"),
    executorAddress: address(details.executorAddress, "stored executor"),
    runtimeHash: hash(details.runtimeHash, "stored runtime hash"),
    deploymentDataHash: hash(
      details.deploymentDataHash,
      "stored deployment data hash",
    ),
    preparationBlockNumber: safeNumber(
      details.preparationBlockNumber,
      "stored preparation block number",
    ),
    gasLimit: quantity(details.gasLimit, "stored deployment gas limit"),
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

function transactionIdentity(value, label) {
  return Object.freeze({
    hash: hash(value?.hash, `${label} hash`),
    from: address(value?.from, `${label} sender`),
    to: value?.to === null ? null : address(value?.to, `${label} recipient`),
    nonce: quantity(value?.nonce, `${label} nonce`),
    value: quantity(value?.value ?? "0x0", `${label} value`),
    data: transactionData(value),
    blockNumber:
      value?.blockNumber === null || value?.blockNumber === undefined
        ? null
        : safeNumber(value.blockNumber, `${label} block number`),
  });
}

function classifyTransaction(transaction, expected) {
  if (transaction.from !== expected.sender || transaction.nonce !== expected.nonce) {
    throw new Error("reconciled deployment does not consume the expected nonce");
  }
  if (transaction.hash === expected.operationId) return "original";
  if (
    transaction.to === null &&
    transaction.value === 0n &&
    keccak256(transaction.data) === expected.deploymentDataHash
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
    throw new Error("deployment receipt hash does not match its transaction");
  }
  const status = receiptQuantity(receipt?.status, "deployment receipt status");
  if (status !== 0n && status !== 1n) {
    throw new Error("deployment receipt status must be zero or one");
  }
  return Object.freeze({
    transactionHash,
    status,
    contractAddress:
      receipt?.contractAddress === null
        ? null
        : address(receipt?.contractAddress, "receipt contract address"),
    blockNumber: safeNumber(
      receiptQuantity(receipt?.blockNumber, "receipt block number"),
      "receipt block number",
    ),
    blockHash: hash(receipt?.blockHash, "receipt block hash"),
    gasUsed: receiptQuantity(receipt?.gasUsed, "receipt gas used"),
    effectiveGasPrice: receiptQuantity(
      receipt?.effectiveGasPrice,
      "receipt effective gas price",
    ),
    l1Fee:
      receipt?.l1Fee == null
        ? null
        : receiptQuantity(receipt.l1Fee, "receipt L1 fee"),
    l1DiffSize:
      receipt?.l1DiffSize == null
        ? null
        : receiptQuantity(receipt.l1DiffSize, "receipt L1 diff size"),
    l1FeeRate:
      receipt?.l1FeeRate == null
        ? null
        : receiptQuantity(receipt.l1FeeRate, "receipt L1 fee rate"),
  });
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
}) {
  const first = expected.preparationBlockNumber + 1;
  const count = latestBlockNumber - first + 1;
  if (count <= 0) return null;
  if (count > expected.maximumReplacementScanBlocks) return "range-exceeded";
  for (let blockNumber = latestBlockNumber; blockNumber >= first; blockNumber -= 1) {
    const block = await rpcClient.request("eth_getBlockByNumber", [
      `0x${blockNumber.toString(16)}`,
      true,
    ]);
    if (block === null || !Array.isArray(block.transactions)) {
      throw new Error(`replacement scan block ${blockNumber} is unavailable`);
    }
    for (const raw of block.transactions) {
      const transaction = transactionIdentity(raw, "replacement deployment");
      if (transaction.from === expected.sender && transaction.nonce === expected.nonce) {
        return transaction;
      }
    }
  }
  return null;
}

/** Reconciles one deployment queue head without guessing from age. */
export async function reconcileHeldExecutorDeployment({
  held,
  rpcClient,
  outcomeStore,
}) {
  requireMethod(held, "pending", "held deployment queue");
  requireMethod(held, "observe", "held deployment queue");
  requireMethod(held, "complete", "held deployment queue");
  requireMethod(rpcClient, "request", "rpcClient");
  requireMethod(outcomeStore, "recordOutcome", "outcomeStore");
  const record = await held.pending();
  if (record === null) return Object.freeze({ resolved: true, phase: "clear" });
  const expected = storedIdentity(record);
  const rpcChainId = quantity(
    await rpcClient.request("eth_chainId", []),
    "RPC chain id",
  );
  if (rpcChainId !== expected.chainId) {
    throw new Error(`RPC chain id ${rpcChainId} does not match ${expected.chainId}`);
  }

  let transaction = null;
  let replacementKind = null;
  let receipt = await rpcClient.request("eth_getTransactionReceipt", [
    expected.operationId,
  ]);
  if (receipt !== null) {
    const raw = await rpcClient.request("eth_getTransactionByHash", [
      expected.operationId,
    ]);
    if (raw === null) {
      return observe(held, expected, "receipt-transaction-unavailable", {});
    }
    transaction = transactionIdentity(raw, "submitted deployment");
  } else {
    const raw = await rpcClient.request("eth_getTransactionByHash", [
      expected.operationId,
    ]);
    if (raw !== null) {
      transaction = transactionIdentity(raw, "submitted deployment");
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
    const latestNonce = quantity(latestNonceHex, "latest deployer nonce");
    const pendingNonce =
      pendingNonceHex === null
        ? null
        : quantity(pendingNonceHex, "pending deployer nonce");
    const latestBlockNumber = safeNumber(latestBlock?.number, "latest block number");
    if (latestNonce <= expected.nonce) {
      if (
        record.phase === "signed" &&
        (pendingNonce === null || pendingNonce <= expected.nonce)
      ) {
        return Object.freeze({ resolved: false, phase: "signed" });
      }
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
    });
    if (transaction === "range-exceeded") {
      return observe(held, expected, "replacement-scan-range-exceeded", {
        fromBlock: expected.preparationBlockNumber + 1,
        toBlock: latestBlockNumber,
      });
    }
    if (transaction === null) {
      return observe(held, expected, "replacement-unidentified", {
        fromBlock: expected.preparationBlockNumber + 1,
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
  if (included.gasUsed > expected.gasLimit) {
    throw new Error("deployment receipt gas exceeds the persisted gas limit");
  }
  const cancelled = replacementKind === "cancellation";
  const successful = included.status === 1n && !cancelled;
  if (successful) {
    if (included.contractAddress !== expected.executorAddress) {
      throw new Error("deployment receipt created an unexpected contract address");
    }
    const runtime = await rpcClient.request("eth_getCode", [
      expected.executorAddress,
      `0x${included.blockNumber.toString(16)}`,
    ]);
    if (typeof runtime !== "string" || keccak256(runtime) !== expected.runtimeHash) {
      throw new Error("deployed executor runtime does not match the reviewed wave");
    }
  }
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
  const outcome = Object.freeze({
    version: 1,
    kind: "evm-transaction-outcome",
    operationId: expected.operationId,
    transactionHash: transaction.hash,
    replacementKind,
    actionKind: "executor-deployment",
    chainId: expected.chainId.toString(),
    marketId: expected.marketId,
    artifactName: expected.artifactName,
    sender: expected.sender,
    nonce: expected.nonce.toString(),
    executorAddress: expected.executorAddress,
    runtimeHash: expected.runtimeHash,
    deploymentDataHash: expected.deploymentDataHash,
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
  });
  await outcomeStore.recordOutcome(outcome);
  await held.complete({ operationId: expected.operationId });
  return Object.freeze({ resolved: true, phase: "finalized", outcome });
}

/** Reconciles a deployment wave strictly in nonce order. */
export async function reconcileExecutorDeploymentQueue({
  queue,
  rpcClient,
  outcomeStore,
  reconcileHead = reconcileHeldExecutorDeployment,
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
        throw new Error(`deployment head resolved with unexpected phase ${result.phase}`);
      }
    }
    return Object.freeze({
      resolved: true,
      phase: "clear",
      reconciled: Object.freeze(reconciled),
    });
  });
}
