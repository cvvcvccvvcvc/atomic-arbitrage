import fs from "node:fs/promises";

import { formatUnits, parseUnits } from "ethers";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import { simulateTransientMorphoExecutor } from "../src/adapters/base/simulateTransientMorphoExecutor.js";
import { estimateGasCostInQuoteToken } from "../src/domain/gasCost.js";
import {
  estimateOpStackFees,
  unsignedEip1559Transaction,
} from "../src/adapters/evm/estimateOpStackFees.js";

const DEFAULT_RPC_URL = "https://mainnet-preconf.base.org";
const ARTIFACT_URL = new URL(
  "../artifacts/contracts/AtomicIchiPancakeMorphoExecutor.sol/AtomicIchiPancakeMorphoExecutor.json",
  import.meta.url,
);

function positiveInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInteger(name, raw, fallback) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

function candidateDeposits(raw = "2000,3000,5000") {
  const values = raw.split(",").map((value) => value.trim()).filter(Boolean);
  if (values.length === 0 || values.length > 8) {
    throw new Error("SHADOW_DEPOSIT_USDC must contain between 1 and 8 values");
  }
  return values.map((value) => ({ display: value, amount: parseUnits(value, 6) }));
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

const timeoutMs = positiveInteger(
  "SHADOW_RPC_TIMEOUT_MS",
  process.env.SHADOW_RPC_TIMEOUT_MS,
  30_000,
);
const rpcClient = new HttpJsonRpcClient({
  url: process.env.BASE_PRECONF_RPC_URL ?? DEFAULT_RPC_URL,
  timeoutMs,
});
const gasMultiplierBps = BigInt(
  positiveInteger(
    "SHADOW_GAS_MULTIPLIER_BPS",
    process.env.SHADOW_GAS_MULTIPLIER_BPS,
    12_500,
  ),
);
const transactionGasOverhead = BigInt(
  nonNegativeInteger(
    "SHADOW_GAS_OVERHEAD",
    process.env.SHADOW_GAS_OVERHEAD,
    30_000,
  ),
);
const artifact = JSON.parse(await fs.readFile(ARTIFACT_URL, "utf8"));
const candidates = candidateDeposits(process.env.SHADOW_DEPOSIT_USDC);
const observedAt = new Date().toISOString();
const stateReadStarted = performance.now();
const [beforeBlock, gasPriceHex] = await Promise.all([
  rpcClient.request("eth_getBlockByNumber", ["pending", false]),
  rpcClient.request("eth_gasPrice", []),
]);
const before = pendingFingerprint(beforeBlock);
const gasPriceWei = BigInt(gasPriceHex);
const stateReadLatencyMs = performance.now() - stateReadStarted;
const deadline = BigInt(Math.floor(Date.now() / 1_000) + 120);
const settled = await Promise.allSettled(
  candidates.map((candidate) =>
    simulateTransientMorphoExecutor({
      rpcClient,
      executorArtifact: artifact,
      amountInUSDC: candidate.amount,
      deadline,
    }),
  ),
);
const after = pendingFingerprint(
  await rpcClient.request("eth_getBlockByNumber", ["pending", false]),
);
const baseFeePerGas = BigInt(before.baseFeePerGas);
const priorityFeePerGas =
  gasPriceWei > baseFeePerGas ? gasPriceWei - baseFeePerGas : 0n;
const results = await Promise.all(settled.map(async (entry, index) => {
  const candidate = candidates[index];
  if (entry.status === "rejected") {
    return { depositUSDC: candidate.display, probeError: entry.reason.message };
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
  const estimatedTransactionGas = result.executionGas + transactionGasOverhead;
  const unsignedTransaction = unsignedEip1559Transaction({
    chainId: 8453n,
    to: result.executionCall.to,
    data: result.executionCall.data,
    gasLimit: estimatedTransactionGas,
    maxFeePerGas: gasPriceWei,
    maxPriorityFeePerGas: priorityFeePerGas,
  });
  const opStackFees = await estimateOpStackFees({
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
  return {
    depositUSDC: candidate.display,
    executable: true,
    wethSold: formatUnits(result.wethSold, 18),
    swapOutputUSDC: formatUnits(result.swapOutputUSDC, 6),
    surplusUSDC: formatUnits(result.surplusUSDC, 6),
    estimatedGasCostUSDC: formatUnits(gasCost.quoteTokenCost, 6),
    estimatedNetSurplusUSDC: formatUnits(
      result.surplusUSDC - gasCost.quoteTokenCost,
      6,
    ),
    l1DataFeeUpperBoundWei: opStackFees.l1DataFeeUpperBoundWei,
    operatorFeeWei: opStackFees.operatorFeeWei,
    unsignedTransactionSize: opStackFees.unsignedTransactionSize,
    executionGas: result.executionGas,
    rpcLatencyMs: Number(result.rpcLatencyMs.toFixed(3)),
    simulationContext: result.simulationContext,
    marketFingerprint: result.marketFingerprint,
  };
}));
const contexts = results
  .map((result) => result.simulationContext)
  .filter((context) => context !== undefined);
const contextKeys = new Set(
  contexts.map((context) => `${context.number}:${context.parentHash}`),
);
const fingerprints = results
  .map((result) => result.marketFingerprint)
  .filter((fingerprint) => fingerprint !== undefined);
const fingerprintKeys = new Set(
  fingerprints.map((fingerprint) =>
    JSON.stringify(fingerprint, (_, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  ),
);

console.log(
  JSON.stringify(
    {
      observedAt,
      chainId: 8453,
      rpcClass: process.env.BASE_PRECONF_RPC_URL
        ? "configured-preconfirmation-http"
        : "public-base-preconfirmation-http",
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
    },
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  ),
);
