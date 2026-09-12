import { formatUnits } from "ethers";

import { simulateTransientMorphoExecutor } from "../../adapters/base/simulateTransientMorphoExecutor.js";
import {
  estimateOpStackFees,
  unsignedEip1559Transaction,
} from "../../adapters/evm/estimateOpStackFees.js";
import { estimateGasCostInQuoteToken } from "../../domain/gasCost.js";

const MARKET_FINGERPRINT_FIELDS = Object.freeze([
  "vaultTotalWETH",
  "vaultTotalUSDC",
  "vaultDepositLimitUSDC",
  "vaultTotalSupply",
  "vaultBaseLiquidity",
  "vaultBaseWETH",
  "vaultBaseUSDC",
  "vaultLimitLiquidity",
  "vaultLimitWETH",
  "vaultLimitUSDC",
  "sourceSqrtPriceX96",
  "sourceTick",
  "vaultFreeWETH",
  "vaultFreeUSDC",
  "pancakeSqrtPriceX96",
  "pancakeTick",
  "pancakeLiquidity",
]);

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
    timestamp: Number(BigInt(block.timestamp)),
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

function expectedPendingMatches(expected, observed) {
  if (expected === null || observed === null) return null;
  return (
    expected.number === observed.number &&
    expected.timestamp === observed.timestamp &&
    expected.transactionCount === observed.transactionCount &&
    expected.lastTransaction === observed.lastTransaction &&
    typeof expected.parentHash === "string" &&
    expected.parentHash.toLowerCase() === observed.parentHash.toLowerCase()
  );
}

function expectedContextsMatch(expected, contexts, resultCount) {
  if (expected === null) return null;
  return (
    contexts.length === resultCount &&
    contexts.every(
      (context) =>
        context.number === expected.number &&
        context.timestamp === expected.timestamp &&
        context.parentHash.toLowerCase() === expected.parentHash.toLowerCase(),
    )
  );
}

function expectedFingerprintMatches(expected, fingerprints, resultCount) {
  if (expected === null) return null;
  return (
    fingerprints.length === resultCount &&
    fingerprints.every((fingerprint) =>
      MARKET_FINGERPRINT_FIELDS.every(
        (field) => fingerprint[field] === expected[field],
      ),
    )
  );
}

export async function evaluatePendingMorphoCandidates({
  rpcClient,
  executorArtifact,
  candidates,
  rpcClass,
  gasMultiplierBps = 12_500n,
  transactionGasOverhead = 30_000n,
  operatorFeeGasUpperBound = 2_000_000n,
  expectedPendingState = null,
  expectedMarketFingerprint = null,
  readPendingFingerprint = true,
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
  requireBigInt("operatorFeeGasUpperBound", operatorFeeGasUpperBound, {
    positive: true,
  });
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds <= 0) {
    throw new TypeError("deadlineSeconds must be a positive integer");
  }
  if (typeof readPendingFingerprint !== "boolean") {
    throw new TypeError("readPendingFingerprint must be a boolean");
  }

  const observedAt = new Date(wallClockMs()).toISOString();
  const stateReadStarted = now();
  const stateRead = Promise.all([
    readPendingFingerprint
      ? rpcClient.request("eth_getBlockByNumber", ["pending", false])
      : Promise.resolve(null),
    rpcClient.request("eth_gasPrice", []),
  ]).then(([beforeBlock, gasPriceHex]) => ({
    before: beforeBlock === null ? null : pendingFingerprint(beforeBlock),
    gasPriceWei: BigInt(gasPriceHex),
    latencyMs: now() - stateReadStarted,
  }));
  const deadline = BigInt(Math.floor(wallClockMs() / 1_000) + deadlineSeconds);
  const simulations = Promise.allSettled(
    candidates.map((candidate) =>
      simulate({
        rpcClient,
        executorArtifact,
        amountInUSDC: candidate.amount,
        deadline,
        operatorFeeGasUpperBound,
        now,
      }),
    ),
  );
  const [{ before, gasPriceWei, latencyMs: stateReadLatencyMs }, settled] =
    await Promise.all([stateRead, simulations]);
  const after = readPendingFingerprint
    ? pendingFingerprint(
        await rpcClient.request("eth_getBlockByNumber", ["pending", false]),
      )
    : null;
  const baseFeePerGas =
    before === null ? gasPriceWei : BigInt(before.baseFeePerGas);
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
      const unsignedTransactionSize = BigInt(
        (unsignedTransaction.length - 2) / 2,
      );
      let opStackFees;
      if (result.feeUpperBounds) {
        if (
          unsignedTransactionSize >
            result.feeUpperBounds.unsignedTransactionSizeUpperBound ||
          estimatedTransactionGas > result.feeUpperBounds.operatorFeeGasUpperBound
        ) {
          throw new Error("simulated fee upper bounds do not cover the transaction");
        }
        opStackFees = {
          unsignedTransactionSize,
          l1DataFeeUpperBoundWei:
            result.feeUpperBounds.l1DataFeeUpperBoundWei,
          operatorFeeWei: result.feeUpperBounds.operatorFeeWei,
        };
      } else {
        opStackFees = await estimateFees({
          rpcClient,
          unsignedSerializedTransaction: unsignedTransaction,
          gasUsed: estimatedTransactionGas,
        });
      }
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
        wethSoldBaseUnits: result.wethSold,
        swapOutputUSDC: formatUnits(result.swapOutputUSDC, 6),
        swapOutputBaseUnits: result.swapOutputUSDC,
        surplusUSDC: formatUnits(result.surplusUSDC, 6),
        surplusBaseUnits: result.surplusUSDC,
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
      before === null || after === null
        ? null
        : before.number !== after.number ||
          before.stateRoot !== after.stateRoot ||
          before.transactionCount !== after.transactionCount,
    candidateContextsShareCanonicalParent:
      contexts.length === results.length && contextKeys.size === 1,
    candidateContextsMatchObservedPending:
      before === null
        ? null
        : contexts.length === results.length &&
          contexts.every(
            (context) =>
              context.number === before.number &&
              context.parentHash.toLowerCase() === before.parentHash.toLowerCase(),
          ),
    candidateMarketFingerprintsMatch:
      fingerprints.length === results.length && fingerprintKeys.size === 1,
    observedPendingMatchesExpected: expectedPendingMatches(
      expectedPendingState,
      before,
    ),
    simulationMarketMatchesExpected: expectedFingerprintMatches(
      expectedMarketFingerprint,
      fingerprints,
      results.length,
    ),
    simulationContextsMatchExpected: expectedContextsMatch(
      expectedPendingState,
      contexts,
      results.length,
    ),
    results,
    sendsTransactions: false,
  };
}
