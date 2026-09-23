import {
  buildDirectUnsignedExecutionIntent,
  buildUnsignedExecutionIntent,
} from "./buildUnsignedExecutionIntent.js";
import { performance } from "node:perf_hooks";
import { requiresAdditionalNativeFee } from "./executionLaunchPolicy.js";

const HASH = /^0x[0-9a-f]{64}$/iu;

function quantity(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a JSON-RPC quantity`, { cause: error });
  }
  if (parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError(`${label} exceeds the safe integer range`);
  }
  return Number(parsed);
}

function blockHeader(value, label) {
  const number = quantity(value?.number, `${label} number`);
  const timestamp = quantity(value?.timestamp, `${label} timestamp`);
  if (typeof value?.hash !== "string" || !HASH.test(value.hash)) {
    throw new TypeError(`${label} hash must be a 32-byte hash`);
  }
  const header = { number, hash: value.hash.toLowerCase(), timestamp };
  if (value.baseFeePerGas !== undefined && value.baseFeePerGas !== null) {
    let baseFeePerGas;
    try {
      baseFeePerGas = BigInt(value.baseFeePerGas);
    } catch (error) {
      throw new TypeError(`${label} baseFeePerGas must be a JSON-RPC quantity`, {
        cause: error,
      });
    }
    if (baseFeePerGas <= 0n) {
      throw new TypeError(`${label} baseFeePerGas must be positive`);
    }
    header.baseFeePerGas = baseFeePerGas;
  }
  return Object.freeze(header);
}

function sameBlock(left, right) {
  return left.number === right.number && left.hash === right.hash;
}

function validateCandidate({
  auditor,
  marketId,
  chainId,
  spec,
  feePolicy,
  reviewedGasLimit,
  preflightMode,
  minimumProfitBaseUnits,
  minimumNetProfitBaseUnits,
  maximumFeePerGasWei,
  additionalNativeFeeUpperBoundWei,
}) {
  if (typeof chainId !== "bigint" || chainId <= 0n) {
    throw new TypeError("chainId must be a positive bigint");
  }
  if (typeof marketId !== "string" || spec?.id !== marketId) {
    throw new Error("marketId must match the audited market descriptor");
  }
  if (typeof feePolicy !== "function") {
    throw new TypeError("feePolicy must be a function");
  }
  if (
    reviewedGasLimit !== null &&
    (typeof reviewedGasLimit !== "bigint" || reviewedGasLimit <= 0n)
  ) {
    throw new TypeError("reviewedGasLimit must be a positive bigint");
  }
  if (preflightMode !== "required" && preflightMode !== "disabled") {
    throw new TypeError("preflightMode must be required or disabled");
  }
  if (preflightMode === "required" && typeof auditor?.audit !== "function") {
    throw new TypeError("preflight auditor must implement audit");
  }
  if (
    preflightMode === "required" &&
    (typeof minimumNetProfitBaseUnits !== "bigint" ||
      minimumNetProfitBaseUnits <= 0n)
  ) {
    throw new TypeError("minimumNetProfitBaseUnits must be positive in preflight mode");
  }
  if (preflightMode === "disabled") {
    if (
      (additionalNativeFeeUpperBoundWei !== null &&
        (typeof additionalNativeFeeUpperBoundWei !== "bigint" ||
          additionalNativeFeeUpperBoundWei < 0n)) ||
      (requiresAdditionalNativeFee(chainId) &&
        (typeof additionalNativeFeeUpperBoundWei !== "bigint" ||
          additionalNativeFeeUpperBoundWei === 0n))
    ) {
      throw new TypeError(
        "direct mode requires a reviewed additional native fee bound on this chain",
      );
    }
    if (typeof auditor?.prepareExecution !== "function") {
      throw new TypeError("direct mode auditor must implement prepareExecution");
    }
    for (const [label, value] of [
      ["reviewedGasLimit", reviewedGasLimit],
      ["minimumProfitBaseUnits", minimumProfitBaseUnits],
      ["maximumFeePerGasWei", maximumFeePerGasWei],
    ]) {
      if (typeof value !== "bigint" || value <= 0n) {
        throw new TypeError(`${label} must be a positive bigint in direct mode`);
      }
    }
  }
}

/** Reads and validates one canonical head for an execution RPC. */
export async function readExecutionChainHead({ rpcClient, chainId }) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  if (typeof chainId !== "bigint" || chainId <= 0n) {
    throw new TypeError("chainId must be a positive bigint");
  }
  const [rpcChainId, rawHeader] = await Promise.all([
    rpcClient.request("eth_chainId", []),
    rpcClient.request("eth_getBlockByNumber", ["latest", false]),
  ]);
  if (BigInt(rpcChainId) !== chainId) {
    throw new Error(`RPC chain id ${BigInt(rpcChainId)} does not match ${chainId}`);
  }
  return blockHeader(rawHeader, "fresh exact block");
}

/**
 * Produces exact or reviewed direct execution evidence for one shared block.
 * It does not read a nonce and does not build a signable transaction.
 */
export async function prepareFreshExecutionEvidence({
  auditor,
  marketId,
  chainId,
  spec,
  marketView,
  selected,
  routePlans = null,
  feePolicy,
  exactBlock,
  reviewedGasLimit = null,
  preflightMode = "required",
  minimumProfitBaseUnits = null,
  minimumNetProfitBaseUnits = 1n,
  maximumFeePerGasWei = null,
  additionalNativeFeeUpperBoundWei = null,
}) {
  validateCandidate({
    auditor,
    marketId,
    chainId,
    spec,
    feePolicy,
    reviewedGasLimit,
    preflightMode,
    minimumProfitBaseUnits,
    minimumNetProfitBaseUnits,
    maximumFeePerGasWei,
    additionalNativeFeeUpperBoundWei,
  });
  blockHeader(
    {
      number: `0x${exactBlock.number.toString(16)}`,
      hash: exactBlock.hash,
      timestamp: `0x${exactBlock.timestamp.toString(16)}`,
      baseFeePerGas:
        exactBlock.baseFeePerGas === undefined
          ? undefined
          : `0x${exactBlock.baseFeePerGas.toString(16)}`,
    },
    "exact block",
  );
  if (preflightMode === "disabled") {
    if (
      typeof selected?.plan?.localNetProfitBaseUnits !== "bigint" ||
      selected.plan.localNetProfitBaseUnits < minimumProfitBaseUnits
    ) {
      return Object.freeze({
        ready: false,
        reason: "local-profit-below-static-minimum",
      });
    }
    const execution = await auditor.prepareExecution({
      spec,
      block: exactBlock,
      marketView,
      selected,
      routePlans,
      minimumProfit: minimumProfitBaseUnits,
      gasLimit: reviewedGasLimit,
    });
    if (execution?.ready !== true) {
      return Object.freeze({
        ready: false,
        reason: execution?.reason ?? "direct-execution-unavailable",
        execution,
      });
    }
    return Object.freeze({
      ready: true,
      mode: "disabled",
      marketId,
      chainId,
      exactBlock,
      execution,
      feePolicy,
      maximumFeePerGasWei,
      additionalNativeFeeUpperBoundWei,
    });
  }
  const auditStartedAt = performance.now();
  const audit = await auditor.audit({
    spec,
    block: exactBlock,
    marketView,
    selected,
    routePlans,
    forceFresh: true,
    reviewedGasLimit,
    minimumNetProfitBaseUnits,
  });
  const auditLatencyMs = performance.now() - auditStartedAt;
  if (audit?.executable !== true || audit?.gasProfitable !== true) {
    return Object.freeze({
      ready: false,
      reason: audit?.reason ?? "fresh-audit-not-gas-profitable",
      audit,
      auditLatencyMs,
    });
  }
  return Object.freeze({
    ready: true,
    mode: "required",
    marketId,
    chainId,
    exactBlock,
    audit,
    auditLatencyMs,
    feePolicy,
    maximumFeePerGasWei,
  });
}

/** Builds one intent from prepared evidence after the final shared-head check. */
export function buildPreparedUnsignedExecutionIntent({
  evidence,
  nonce,
  currentBlock,
}) {
  if (evidence?.ready !== true) {
    throw new Error("ready execution evidence is required");
  }
  if (!sameBlock(evidence.exactBlock, currentBlock)) {
    throw new Error("prepared execution evidence is stale");
  }
  const common = {
    marketId: evidence.marketId,
    chainId: evidence.chainId,
    nonce,
    currentBlockNumber: currentBlock.number,
    currentBlockHash: currentBlock.hash,
  };
  if (evidence.mode === "disabled") {
    const fees = evidence.feePolicy({
      audit: { gasPriceWei: evidence.maximumFeePerGasWei },
      execution: evidence.execution,
      block: currentBlock,
    });
    if (fees === null || typeof fees !== "object" || Array.isArray(fees)) {
      throw new TypeError("feePolicy must return an object");
    }
    return buildDirectUnsignedExecutionIntent({
      ...common,
      execution: evidence.execution,
      maximumFeePerGasWei: evidence.maximumFeePerGasWei,
      additionalNativeFeeUpperBoundWei: evidence.additionalNativeFeeUpperBoundWei,
      ...fees,
    });
  }
  if (evidence.mode !== "required") {
    throw new Error(`unknown execution evidence mode ${evidence.mode}`);
  }
  const fees = evidence.feePolicy({ audit: evidence.audit, block: currentBlock });
  if (fees === null || typeof fees !== "object" || Array.isArray(fees)) {
    throw new TypeError("feePolicy must return an object");
  }
  return buildUnsignedExecutionIntent({
    ...common,
    audit: evidence.audit,
    ...fees,
  });
}

/**
 * Compatibility owner for one market. Multi-market execution reuses the same
 * evidence and intent builders but shares head and nonce reads across a batch.
 */
export async function prepareFreshUnsignedExecutionIntent({
  rpcClient,
  auditor,
  marketId,
  chainId,
  spec,
  marketView,
  selected,
  routePlans = null,
  feePolicy,
  reviewedGasLimit = null,
  preflightMode = "required",
  minimumProfitBaseUnits = null,
  minimumNetProfitBaseUnits = 1n,
  maximumFeePerGasWei = null,
  additionalNativeFeeUpperBoundWei = null,
}) {
  validateCandidate({
    auditor,
    marketId,
    chainId,
    spec,
    feePolicy,
    reviewedGasLimit,
    preflightMode,
    minimumProfitBaseUnits,
    minimumNetProfitBaseUnits,
    maximumFeePerGasWei,
    additionalNativeFeeUpperBoundWei,
  });
  const exactBlock = await readExecutionChainHead({ rpcClient, chainId });
  const evidence = await prepareFreshExecutionEvidence({
    auditor,
    marketId,
    chainId,
    spec,
    marketView,
    selected,
    routePlans,
    feePolicy,
    exactBlock,
    reviewedGasLimit,
    preflightMode,
    minimumProfitBaseUnits,
    minimumNetProfitBaseUnits,
    maximumFeePerGasWei,
    additionalNativeFeeUpperBoundWei,
  });
  if (evidence.ready !== true) return evidence;
  const operator =
    evidence.mode === "required"
      ? evidence.audit.executorOperator
      : evidence.execution.executorOperator;
  const [rawCurrentHeader, nonceHex] = await Promise.all([
    rpcClient.request("eth_getBlockByNumber", ["latest", false]),
    rpcClient.request("eth_getTransactionCount", [operator, "pending"]),
  ]);
  const currentBlock = blockHeader(rawCurrentHeader, "current block");
  if (!sameBlock(currentBlock, exactBlock)) {
    return Object.freeze({
      ready: false,
      reason:
        evidence.mode === "required"
          ? "head-changed-during-fresh-audit"
          : "head-changed-during-direct-preparation",
      ...(evidence.mode === "required"
        ? { audit: evidence.audit }
        : { execution: evidence.execution }),
      exactBlock,
      currentBlock,
    });
  }
  const intent = buildPreparedUnsignedExecutionIntent({
    evidence,
    nonce: quantity(nonceHex, "pending nonce"),
    currentBlock,
  });
  return Object.freeze({
    ready: true,
    ...(evidence.mode === "required"
      ? { audit: evidence.audit }
      : { execution: evidence.execution }),
    exactBlock,
    intent,
  });
}
