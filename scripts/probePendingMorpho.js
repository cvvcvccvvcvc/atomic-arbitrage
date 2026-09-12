import fs from "node:fs/promises";

import { parseUnits } from "ethers";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import { evaluatePendingMorphoCandidates } from "../src/app/services/evaluatePendingMorphoCandidates.js";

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

const timeoutMs = positiveInteger(
  "SHADOW_RPC_TIMEOUT_MS",
  process.env.SHADOW_RPC_TIMEOUT_MS,
  30_000,
);
const configuredRpcUrl =
  process.env.BASE_PRECONF_RPC_URL ?? process.env.BASE_RPC_URL;
const rpcClient = new HttpJsonRpcClient({
  url: configuredRpcUrl ?? DEFAULT_RPC_URL,
  timeoutMs,
});
const artifact = JSON.parse(await fs.readFile(ARTIFACT_URL, "utf8"));
const result = await evaluatePendingMorphoCandidates({
  rpcClient,
  executorArtifact: artifact,
  candidates: candidateDeposits(process.env.SHADOW_DEPOSIT_USDC),
  rpcClass: configuredRpcUrl
    ? "configured-preconfirmation-http"
    : "public-base-preconfirmation-http",
  gasMultiplierBps: BigInt(
    positiveInteger(
      "SHADOW_GAS_MULTIPLIER_BPS",
      process.env.SHADOW_GAS_MULTIPLIER_BPS,
      12_500,
    ),
  ),
  transactionGasOverhead: BigInt(
    nonNegativeInteger(
      "SHADOW_GAS_OVERHEAD",
      process.env.SHADOW_GAS_OVERHEAD,
      30_000,
    ),
  ),
});

console.log(
  JSON.stringify(
    result,
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  ),
);
