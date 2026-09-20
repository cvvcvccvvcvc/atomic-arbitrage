import { getAddress } from "ethers";

const HASH = /^0x[0-9a-f]{64}$/iu;

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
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

function deploymentOutcome(value, index) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.version !== 1 ||
    value.kind !== "evm-transaction-outcome" ||
    value.actionKind !== "executor-deployment"
  ) {
    throw new TypeError(`outcomes[${index}] must be an executor deployment outcome`);
  }
  if (typeof value.marketId !== "string" || value.marketId.length === 0) {
    throw new TypeError(`outcomes[${index}].marketId is required`);
  }
  if (value.status !== "succeeded") {
    throw new Error(`deployment ${value.marketId} did not succeed`);
  }
  if (
    value.replacementKind !== "original" &&
    value.replacementKind !== "equivalent-replacement"
  ) {
    throw new Error(`deployment ${value.marketId} used an unapproved replacement`);
  }
  return Object.freeze({
    marketId: value.marketId,
    chainId: quantity(value.chainId, `outcomes[${index}].chainId`),
    nonce: quantity(value.nonce, `outcomes[${index}].nonce`),
    sender: getAddress(value.sender),
    executorAddress: getAddress(value.executorAddress),
    runtimeHash: hash(value.runtimeHash, `outcomes[${index}].runtimeHash`),
    deploymentDataHash: hash(
      value.deploymentDataHash,
      `outcomes[${index}].deploymentDataHash`,
    ),
  });
}

/**
 * Releases the reviewed manifest only after every planned deployment has one
 * matching successful finalized outcome and no durable queue entry remains.
 */
export function finalizeExecutorDeploymentManifest({
  wave,
  pendingTransactions,
  outcomes,
}) {
  if (!wave || !Array.isArray(wave.deployments) || !wave.manifest) {
    throw new TypeError("parsed executor deployment wave is required");
  }
  if (!Array.isArray(pendingTransactions)) {
    throw new TypeError("pendingTransactions must be an array");
  }
  if (pendingTransactions.length !== 0) {
    throw new Error("deployment queue is not fully reconciled");
  }
  if (!Array.isArray(outcomes)) {
    throw new TypeError("outcomes must be an array");
  }
  const byMarket = new Map();
  for (const [index, raw] of outcomes.entries()) {
    const outcome = deploymentOutcome(raw, index);
    if (byMarket.has(outcome.marketId)) {
      throw new Error(`duplicate deployment outcome for ${outcome.marketId}`);
    }
    byMarket.set(outcome.marketId, outcome);
  }
  for (const marketId of byMarket.keys()) {
    if (!wave.deployments.some((deployment) => deployment.marketId === marketId)) {
      throw new Error(`unexpected deployment outcome for ${marketId}`);
    }
  }
  for (const deployment of wave.deployments) {
    const outcome = byMarket.get(deployment.marketId);
    if (!outcome) {
      throw new Error(`missing deployment outcome for ${deployment.marketId}`);
    }
    if (
      outcome.chainId !== BigInt(wave.chainId) ||
      outcome.nonce !== deployment.nonce ||
      outcome.sender !== wave.deployerAddress ||
      outcome.executorAddress !== deployment.executorAddress ||
      outcome.runtimeHash !== deployment.runtimeHash ||
      outcome.deploymentDataHash !== deployment.deploymentDataHash
    ) {
      throw new Error(`deployment outcome changed for ${deployment.marketId}`);
    }
  }
  return wave.manifest;
}
