import { appendFile, writeFile } from "node:fs/promises";
import path from "node:path";

const HASH = /^0x[0-9a-f]{64}$/u;

function selectedForEvidence(entry) {
  const audit = entry.evidence?.audit;
  const candidates = entry.opportunity?.routePlans ?? [entry.opportunity?.selected];
  if (!Array.isArray(candidates)) return null;
  if (audit?.configuredRouteId === undefined || audit?.configuredFundingId === undefined) {
    return entry.opportunity?.selected ?? null;
  }
  return candidates.find((candidate) =>
    candidate?.route?.id === audit.configuredRouteId &&
    candidate?.funding?.id === audit.configuredFundingId) ?? null;
}

function intentEvidence(entry) {
  const intent = entry?.intent;
  if (
    typeof entry?.opportunity?.marketId !== "string" ||
    entry.opportunity.marketId !== intent?.marketId ||
    typeof intent.unsignedTransactionHash !== "string" ||
    !HASH.test(intent.unsignedTransactionHash)
  ) {
    throw new Error("prepared entry does not contain a valid unsigned intent");
  }
  return {
    marketId: intent.marketId,
    nonce: intent.nonce,
    sender: intent.sender,
    executorAddress: intent.executorAddress,
    runtimeHash: intent.runtimeHash,
    exactBlockNumber: intent.exactBlockNumber,
    exactBlockHash: intent.exactBlockHash,
    gasLimit: intent.gasLimit,
    auditedGasPriceWei: intent.auditedGasPriceWei,
    additionalNativeCostWei: intent.additionalNativeCostWei,
    transactionMinimumProfit: intent.transactionMinimumProfit,
    maximumGasCostDepositToken: intent.maximumGasCostDepositToken ?? null,
    minimumNetProfitBaseUnits:
      entry.authorizedPolicy?.minimumNetProfitBaseUnits ?? null,
    exactProfit: intent.exactProfit,
    localProfitBaseUnits:
      selectedForEvidence(entry)?.plan?.localNetProfitBaseUnits ?? null,
    routeId: entry.evidence?.audit?.configuredRouteId ?? null,
    fundingId: entry.evidence?.audit?.configuredFundingId ?? null,
    auditLatencyMs: entry.evidence?.auditLatencyMs ?? null,
    preflightMode: intent.preflightMode,
    calldataHash: intent.calldataHash,
    unsignedTransactionHash: intent.unsignedTransactionHash,
  };
}

function skippedEvidence(entry) {
  const audit = entry.evidence?.audit;
  return {
    marketId: entry.marketId,
    reason: entry.reason,
    conflictsWith: entry.conflictsWith ?? null,
    localProfitBaseUnits:
      selectedForEvidence(entry)?.plan?.localNetProfitBaseUnits ?? null,
    routeId: audit?.configuredRouteId ?? null,
    fundingId: audit?.configuredFundingId ?? null,
    auditLatencyMs: entry.evidence?.auditLatencyMs ?? null,
    reviewedGasLimit: audit?.gasLimit ?? null,
    maximumGasCostDepositToken: audit?.maximumGasCostDepositToken ?? null,
    exactNetAfterMaximumGas: audit?.exactNetAfterMaximumGas ?? null,
  };
}

function encoded(value) {
  return JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

/** Appends compact evidence for prepared transactions without retaining calldata. */
export class FilePreparedExecutionIntentLog {
  #logPath;

  constructor({ logPath }) {
    if (typeof logPath !== "string" || !path.isAbsolute(logPath)) {
      throw new TypeError("prepared intent log path must be absolute");
    }
    this.#logPath = logPath;
  }

  async initialize() {
    await writeFile(this.#logPath, "", { flag: "wx", mode: 0o600 });
  }

  async recordPreparedBatch({ chainId, prepared, preparationLatencyMs = null }) {
    if (typeof chainId !== "bigint" || chainId <= 0n) {
      throw new TypeError("chainId must be a positive bigint");
    }
    if (
      prepared === null ||
      typeof prepared !== "object" ||
      !Array.isArray(prepared.entries) ||
      !Array.isArray(prepared.skipped)
    ) {
      throw new TypeError("prepared batch is required");
    }
    const record = {
      observedAt: new Date().toISOString(),
      kind: "prepared-execution-batch",
      chainId,
      exactBlock: prepared.exactBlock ?? null,
      currentBlock: prepared.currentBlock ?? null,
      availableNativeBalanceWei: prepared.availableNativeBalanceWei,
      preparationLatencyMs,
      entries: prepared.entries.map(intentEvidence),
      skipped: prepared.skipped.map(skippedEvidence),
    };
    await appendFile(this.#logPath, `${encoded(record)}\n`, "utf8");
  }

  async recordExecutionResult({ chainId, prepared, execution }) {
    if (typeof chainId !== "bigint" || chainId <= 0n ||
        !Array.isArray(prepared?.entries) ||
        !Array.isArray(execution?.submitted) ||
        execution.submitted.length > prepared.entries.length) {
      throw new TypeError("execution result requires a chain and prepared batch");
    }
    const record = {
      observedAt: new Date().toISOString(),
      kind: "execution-batch-result",
      chainId,
      preparedIntentHashes: prepared.entries.map(({ intent }) => intent.unsignedTransactionHash),
      submitted: execution.submitted.map((item, index) => ({
        transactionHash: item.transactionHash,
        marketId: prepared.entries[index].opportunity.marketId,
      })),
      stoppedReason: execution.stoppedReason,
    };
    await appendFile(this.#logPath, `${encoded(record)}\n`, "utf8");
  }
}
