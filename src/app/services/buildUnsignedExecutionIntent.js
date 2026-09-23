import { Transaction, getAddress, keccak256 } from "ethers";

import { requiresAdditionalNativeFee } from "./executionLaunchPolicy.js";

const HASH = /^0x[0-9a-f]{64}$/iu;
const CALLDATA = /^0x(?:[0-9a-f]{2})*$/iu;

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

function requireHash(name, value) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${name} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

function requireBlockNumber(name, value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative safe integer`);
  }
}

function requireFreshDeployedAudit(audit, currentBlockNumber, currentBlockHash) {
  if (!audit || audit.executorMode !== "deployed") {
    throw new Error("a deployed-executor exact audit is required");
  }
  if (audit.reused !== false) {
    throw new Error("a fresh, non-reused exact audit is required");
  }
  if (audit.submissionFresh !== true) {
    throw new Error("a forced fresh submission audit is required");
  }
  if (audit.executable !== true || audit.gasProfitable !== true) {
    throw new Error("exact audit is not executable and gas-profitable");
  }
  requireBlockNumber("audit exactBlockNumber", audit.exactBlockNumber);
  requireBlockNumber("currentBlockNumber", currentBlockNumber);
  const auditedHash = requireHash("audit exactBlockHash", audit.exactBlockHash);
  const currentHash = requireHash("currentBlockHash", currentBlockHash);
  if (
    currentBlockNumber !== audit.exactBlockNumber ||
    currentHash !== auditedHash
  ) {
    throw new Error("exact audit is stale for the current canonical block");
  }
  requireBigInt("audit gasLimit", audit.gasLimit, { positive: true });
  requireBigInt("audit gasPriceWei", audit.gasPriceWei, { positive: true });
  requireBigInt("audit transactionMinimumProfit", audit.transactionMinimumProfit, {
    positive: true,
  });
  requireBigInt("audit exact profit", audit.exact?.profit, { positive: true });
  if (audit.exact.profit < audit.transactionMinimumProfit) {
    throw new Error("exact profit is below the transaction minimum");
  }
  return auditedHash;
}

function transactionFees({
  auditGasPriceWei,
  gasPriceWei,
  maxFeePerGasWei,
  maxPriorityFeePerGasWei,
}) {
  const legacy = gasPriceWei !== undefined;
  const dynamic =
    maxFeePerGasWei !== undefined || maxPriorityFeePerGasWei !== undefined;
  if (legacy === dynamic) {
    throw new TypeError("provide exactly one legacy or EIP-1559 fee policy");
  }
  if (legacy) {
    requireBigInt("gasPriceWei", gasPriceWei, { positive: true });
    if (gasPriceWei > auditGasPriceWei) {
      throw new Error("transaction gas price exceeds the audited gas budget");
    }
    return Object.freeze({ type: 0, gasPrice: gasPriceWei });
  }
  requireBigInt("maxFeePerGasWei", maxFeePerGasWei, { positive: true });
  requireBigInt("maxPriorityFeePerGasWei", maxPriorityFeePerGasWei);
  if (maxPriorityFeePerGasWei > maxFeePerGasWei) {
    throw new Error("priority fee exceeds maximum fee");
  }
  if (maxFeePerGasWei > auditGasPriceWei) {
    throw new Error("transaction maximum fee exceeds the audited gas budget");
  }
  return Object.freeze({
    type: 2,
    maxFeePerGas: maxFeePerGasWei,
    maxPriorityFeePerGas: maxPriorityFeePerGasWei,
  });
}

function requireExecutionCall({
  call,
  executorAddress,
  operator,
  gasLimit,
  evidenceLabel,
}) {
  if (!call || typeof call !== "object") {
    throw new Error("execution evidence does not contain calldata");
  }
  if (getAddress(call.to) !== executorAddress) {
    throw new Error(`${evidenceLabel} call target does not match deployed executor`);
  }
  if (getAddress(call.from) !== operator) {
    throw new Error(`${evidenceLabel} call sender does not match deployed operator`);
  }
  if (typeof call.data !== "string" || !CALLDATA.test(call.data)) {
    throw new Error("execution call contains invalid calldata");
  }
  if (call.gas !== `0x${gasLimit.toString(16)}`) {
    const gasLimitLabel = evidenceLabel === "exact" ? "audited" : "reviewed";
    throw new Error(
      `${evidenceLabel} call gas does not match the ${gasLimitLabel} gas limit`,
    );
  }
  return call.data;
}

function buildIntent({
  marketId,
  chainId,
  nonce,
  executorAddress,
  operator,
  runtimeHash,
  blockNumber,
  blockHash,
  gasLimit,
  feeCeilingWei,
  additionalNativeCostWei,
  transactionMinimumProfit,
  maximumGasCostDepositToken = null,
  exactProfit,
  preflightMode,
  call,
  gasPriceWei,
  maxFeePerGasWei,
  maxPriorityFeePerGasWei,
  evidenceLabel,
  unsignedTransactionSizeUpperBound = null,
}) {
  const calldata = requireExecutionCall({
    call,
    executorAddress,
    operator,
    gasLimit,
    evidenceLabel,
  });
  requireBigInt("additionalNativeCostWei", additionalNativeCostWei);
  const fees = transactionFees({
    auditGasPriceWei: feeCeilingWei,
    gasPriceWei,
    maxFeePerGasWei,
    maxPriorityFeePerGasWei,
  });
  const transaction = Transaction.from({
    ...fees,
    chainId,
    nonce,
    gasLimit,
    to: executorAddress,
    value: 0n,
    data: calldata,
  });
  const unsignedSerialized = transaction.unsignedSerialized;
  if (
    unsignedTransactionSizeUpperBound !== null &&
    BigInt((unsignedSerialized.length - 2) / 2) >
      unsignedTransactionSizeUpperBound
  ) {
    throw new Error("unsigned transaction exceeds the audited L1 fee size bound");
  }
  return Object.freeze({
    marketId,
    chainId,
    nonce,
    sender: operator,
    executorAddress,
    runtimeHash,
    exactBlockNumber: blockNumber,
    exactBlockHash: blockHash,
    gasLimit,
    auditedGasPriceWei: feeCeilingWei,
    additionalNativeCostWei,
    transactionMinimumProfit,
    maximumGasCostDepositToken,
    exactProfit,
    preflightMode,
    calldataHash: keccak256(calldata),
    unsignedSerialized,
    unsignedTransactionHash: keccak256(unsignedSerialized),
    transaction: Object.freeze(transaction.toJSON()),
  });
}

/**
 * Converts fresh deployed-contract exact evidence into the only transaction
 * shape a later signer may sign. This function neither reads keys nor submits.
 */
export function buildUnsignedExecutionIntent({
  marketId,
  chainId,
  nonce,
  audit,
  currentBlockNumber,
  currentBlockHash,
  gasPriceWei,
  maxFeePerGasWei,
  maxPriorityFeePerGasWei,
}) {
  if (typeof marketId !== "string" || marketId.length === 0) {
    throw new TypeError("marketId is required");
  }
  requireBigInt("chainId", chainId, { positive: true });
  requireBlockNumber("nonce", nonce);
  const exactBlockHash = requireFreshDeployedAudit(
    audit,
    currentBlockNumber,
    currentBlockHash,
  );
  const executorAddress = getAddress(audit.executorAddress);
  const operator = getAddress(audit.executorOperator);
  const runtimeHash = requireHash("audit runtimeHash", audit.runtimeHash);
  const additionalNativeCostWei = audit.additionalNativeCostWei ??
    (requiresAdditionalNativeFee(chainId) ? null : 0n);
  requireBigInt("audit additionalNativeCostWei", additionalNativeCostWei);
  const unsignedTransactionSizeUpperBound =
    audit.unsignedTransactionSizeUpperBound ?? null;
  if (chainId === 8_453n || chainId === 57_073n) {
    requireBigInt(
      "audit unsignedTransactionSizeUpperBound",
      unsignedTransactionSizeUpperBound,
      { positive: true },
    );
  }
  if (
    audit.maximumTotalNativeCost !== undefined &&
    audit.maximumTotalNativeCost !== null &&
    audit.maximumTotalNativeCost !==
      audit.gasLimit * audit.gasPriceWei + additionalNativeCostWei
  ) {
    throw new Error("audit total native cost disagrees with its fee bounds");
  }
  return buildIntent({
    marketId,
    chainId,
    nonce,
    executorAddress,
    operator,
    runtimeHash,
    blockNumber: audit.exactBlockNumber,
    blockHash: exactBlockHash,
    gasLimit: audit.gasLimit,
    feeCeilingWei: audit.gasPriceWei,
    additionalNativeCostWei,
    transactionMinimumProfit: audit.transactionMinimumProfit,
    maximumGasCostDepositToken: audit.maximumGasCostDepositToken,
    exactProfit: audit.exact.profit,
    preflightMode: "required",
    call: audit.exact.executionCall,
    gasPriceWei,
    maxFeePerGasWei,
    maxPriorityFeePerGasWei,
    evidenceLabel: "exact",
    unsignedTransactionSizeUpperBound,
  });
}

/** Builds the same transaction shape from reviewed static policy, without RPC preflight. */
export function buildDirectUnsignedExecutionIntent({
  marketId,
  chainId,
  nonce,
  execution,
  currentBlockNumber,
  currentBlockHash,
  maximumFeePerGasWei,
  additionalNativeFeeUpperBoundWei = null,
  gasPriceWei,
  maxFeePerGasWei,
  maxPriorityFeePerGasWei,
}) {
  if (typeof marketId !== "string" || marketId.length === 0) {
    throw new TypeError("marketId is required");
  }
  requireBigInt("chainId", chainId, { positive: true });
  requireBlockNumber("nonce", nonce);
  requireBlockNumber("currentBlockNumber", currentBlockNumber);
  if (!execution || execution.ready !== true || execution.preflighted !== false) {
    throw new Error("reviewed direct execution evidence is required");
  }
  if (execution.executorMode !== "deployed") {
    throw new Error("direct execution requires a deployed executor");
  }
  requireBlockNumber("execution blockNumber", execution.blockNumber);
  const currentHash = requireHash("currentBlockHash", currentBlockHash);
  const executionHash = requireHash("execution blockHash", execution.blockHash);
  if (
    execution.blockNumber !== currentBlockNumber ||
    executionHash !== currentHash
  ) {
    throw new Error("direct execution evidence is stale for the current block");
  }
  requireBigInt("execution gasLimit", execution.gasLimit, { positive: true });
  requireBigInt("maximumFeePerGasWei", maximumFeePerGasWei, { positive: true });
  const additionalNativeCostWei = additionalNativeFeeUpperBoundWei ??
    (requiresAdditionalNativeFee(chainId) ? null : 0n);
  requireBigInt("additionalNativeFeeUpperBoundWei", additionalNativeCostWei);
  if (requiresAdditionalNativeFee(chainId) && additionalNativeCostWei === 0n) {
    throw new Error("direct execution requires a positive additional native fee bound");
  }
  requireBigInt(
    "execution transactionMinimumProfit",
    execution.transactionMinimumProfit,
    { positive: true },
  );
  return buildIntent({
    marketId,
    chainId,
    nonce,
    executorAddress: getAddress(execution.executorAddress),
    operator: getAddress(execution.executorOperator),
    runtimeHash: requireHash("execution runtimeHash", execution.runtimeHash),
    blockNumber: execution.blockNumber,
    blockHash: executionHash,
    gasLimit: execution.gasLimit,
    feeCeilingWei: maximumFeePerGasWei,
    additionalNativeCostWei,
    transactionMinimumProfit: execution.transactionMinimumProfit,
    exactProfit: null,
    preflightMode: "disabled",
    call: execution.executionCall,
    gasPriceWei,
    maxFeePerGasWei,
    maxPriorityFeePerGasWei,
    evidenceLabel: "direct execution",
  });
}
