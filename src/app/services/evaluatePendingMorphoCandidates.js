import { formatUnits } from "ethers";

import { simulateTransientMorphoExecutor } from "../../adapters/base/simulateTransientMorphoExecutor.js";
import {
  estimateOpStackFees,
  unsignedEip1559Transaction,
} from "../../adapters/evm/estimateOpStackFees.js";
import { estimateGasCostInQuoteToken } from "../../domain/gasCost.js";

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

function validateCandidates(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0 || candidates.length > 8) {
    throw new TypeError("candidates must contain between 1 and 8 entries");
  }
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.display !== "string") {
      throw new TypeError("every candidate must have a display string");
    }
    requireBigInt("candidate amount", candidate.amount, { positive: true });
  }
}

function pendingFingerprint(block) {
  if (!block || typeof block.number !== "string" || !Array.isArray(block.transactions)) {
    throw new Error("pending block response is incomplete");
  }
  return {
    number: Number(BigInt(block.number)),
    parentHash: block.parentHash,
    stateRoot: block.stateRoot,
    gasUsed: block.gasUsed,
    baseFeePerGas: block.baseFeePerGas,
    transactionCount: block.transactions.length,
    lastTransaction: block.transactions.at(-1) ?? null,
  };
}

function fingerprintKey(fingerprint) {
  return JSON.stringify(fingerprint, (_, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}

export async function evaluatePendingMorphoCandidates({
  rpcClient,
  executorArtifact,
  candidates,
  rpcClass,
  gasMultiplierBps = 12_500n,
  transactionGasOverhead = 30_000n,
  deadlineSeconds = 120,
  now = () => performance.now(),
  wallClockMs = () => Date.now(),
  simulate = simulateTransientMorphoExecutor,
  estimateFees = estimateOpStackFees,
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  validateCandidates(candidates);
  requireBigInt("gasMultiplierBps", gasMultiplierBps, { positive: true });
  requireBigInt("transactionGasOverhead", transactionGasOverhead);
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds <= 0) {
    throw new TypeError("deadlineSeconds must be a positive integer");
  }

  const observedAt = new Date(wallClockMs()).toISOString();
  const stateReadStarted = now();
  const [beforeBlock, gasPriceHex] = await Promise.all([
    rpcClient.request("eth_getBlockByNumber", ["pending", false]),
    rpcClient.request("eth_gasPrice", []),
  ]);
  const before = pendingFingerprint(beforeBlock);
  const gasPriceWei = BigInt(gasPriceHex);
  const stateReadLatencyMs = now() - stateReadStarted;
  const deadline = BigInt(Math.floor(wallClockMs() / 1_000) + deadlineSeconds);
  const settled = await Promise.allSettled(
    candidates.map((candidate) =>
      simulate({
        rpcClient,
        executorArtifact,
        amountInUSDC: candidate.amount,
        deadline,
        now,
      }),
    ),
  );
  const after = pendingFingerprint(
    await rpcClient.request("eth_getBlockByNumber", ["pending", false]),
  );
  const baseFeePerGas = BigInt(before.baseFeePerGas);
  const priorityFeePerGas =
    gasPriceWei > baseFeePerGas ? gasPriceWei - baseFeePerGas : 0n;
  const results = await Promise.all(
    settled.map(async (entry, index) => {
      const candidate = candidates[index];
      if (entry.status === "rejected") {
        return {
          depositUSDC: candidate.display,
          probeError: entry.reason?.message ?? String(entry.reason),
        };
      }
      const result = entry.value;
      if (!result.executable) {
        return {
          depositUSDC: candidate.display,
          executable: false,
          executionGas: result.executionGas,
          rpcLatencyMs: Number(result.rpcLatencyMs.toFixed(3)),
          simulationContext: result.simulationContext,
          marketFingerprint: result.marketFingerprint,
          revert: result.revert,
        };
      }

      const estimatedTransactionGas =
        result.executionGas + transactionGasOverhead;
      const unsignedTransaction = unsignedEip1559Transaction({
        chainId: 8453n,
        to: result.executionCall.to,
        data: result.executionCall.data,
        gasLimit: estimatedTransactionGas,
        maxFeePerGas: gasPriceWei,
        maxPriorityFeePerGas: priorityFeePerGas,
      });
      const opStackFees = await estimateFees({
        rpcClient,
        unsignedSerializedTransaction: unsignedTransaction,
        gasUsed: estimatedTransactionGas,
      });
      const gasCost = estimateGasCostInQuoteToken({
        executionGas: result.executionGas,
        transactionGasOverhead,
        gasPriceWei,
        gasMultiplierBps,
        baseAmountWei: result.wethSold,
        quoteAmount: result.swapOutputUSDC,
        additionalFeeWei:
          opStackFees.l1DataFeeUpperBoundWei + opStackFees.operatorFeeWei,
      });
      const netSurplusUSDC = result.surplusUSDC - gasCost.quoteTokenCost;
      return {
        depositUSDC: candidate.display,
        executable: true,
        wethSold: formatUnits(result.wethSold, 18),
        swapOutputUSDC: formatUnits(result.swapOutputUSDC, 6),
        surplusUSDC: formatUnits(result.surplusUSDC, 6),
        estimatedGasCostUSDC: formatUnits(gasCost.quoteTokenCost, 6),
        estimatedNetSurplusUSDC: formatUnits(netSurplusUSDC, 6),
        estimatedNetSurplusBaseUnits: netSurplusUSDC,
        l1DataFeeUpperBoundWei: opStackFees.l1DataFeeUpperBoundWei,
        operatorFeeWei: opStackFees.operatorFeeWei,
        unsignedTransactionSize: opStackFees.unsignedTransactionSize,
        executionGas: result.executionGas,
        rpcLatencyMs: Number(result.rpcLatencyMs.toFixed(3)),
        simulationContext: result.simulationContext,
        marketFingerprint: result.marketFingerprint,
      };
    }),
  );
  const contexts = results
    .map((result) => result.simulationContext)
    .filter((context) => context !== undefined);
  const contextKeys = new Set(
    contexts.map((context) => `${context.number}:${context.parentHash}`),
  );
  const fingerprints = results
    .map((result) => result.marketFingerprint)
    .filter((fingerprint) => fingerprint !== undefined);
  const fingerprintKeys = new Set(fingerprints.map(fingerprintKey));

  return {
    observedAt,
    chainId: 8453,
    rpcClass,
    stateReadLatencyMs: Number(stateReadLatencyMs.toFixed(3)),
    observedGasPriceWei: gasPriceWei,
    gasMultiplierBps,
    transactionGasOverhead,
    before,
    after,
    stateChangedDuringProbe:
      before.number !== after.number ||
      before.stateRoot !== after.stateRoot ||
      before.transactionCount !== after.transactionCount,
    candidateContextsShareCanonicalParent:
      contexts.length === results.length && contextKeys.size === 1,
    candidateContextsMatchObservedPending:
      contexts.length === results.length &&
      contexts.every(
        (context) =>
          context.number === before.number &&
          context.parentHash.toLowerCase() === before.parentHash.toLowerCase(),
      ),
    candidateMarketFingerprintsMatch:
      fingerprints.length === results.length && fingerprintKeys.size === 1,
    results,
    sendsTransactions: false,
  };
}
