import {
  getAddress,
  getCreateAddress,
  keccak256,
  toUtf8Bytes,
} from "ethers";

import { parseExecutorDeploymentManifest } from "../../adapters/evm/manifestDeployedExecutor.js";

const HASH = /^0x[0-9a-f]{64}$/iu;
const DATA = /^0x(?:[0-9a-f]{2})+$/iu;

function object(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  return value;
}

function positiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
  return value;
}

function nonNegativeSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
  return value;
}

function unsignedBigInt(value, label, { positive = false } = {}) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be an unsigned integer`, { cause: error });
  }
  if (parsed < 0n || (positive && parsed === 0n)) {
    throw new TypeError(`${label} must be ${positive ? "positive" : "non-negative"}`);
  }
  return parsed;
}

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

function string(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${label} is required`);
  }
  return value;
}

function transaction(entry, index, chainId, nonce, gasLimit, deploymentDataHash) {
  const value = object(entry.transaction, `deployments[${index}].transaction`);
  const transactionChainId = unsignedBigInt(
    value.chainId,
    `deployments[${index}].transaction.chainId`,
    { positive: true },
  );
  if (transactionChainId !== BigInt(chainId)) {
    throw new Error(`deployment ${entry.marketId} transaction is for another chain`);
  }
  if (unsignedBigInt(value.nonce, `deployments[${index}].transaction.nonce`) !== nonce) {
    throw new Error(`deployment ${entry.marketId} transaction nonce changed`);
  }
  if (
    unsignedBigInt(
      value.gasLimit,
      `deployments[${index}].transaction.gasLimit`,
      { positive: true },
    ) !== gasLimit
  ) {
    throw new Error(`deployment ${entry.marketId} transaction gas limit changed`);
  }
  if (value.to !== null) {
    throw new Error(`deployment ${entry.marketId} transaction must create a contract`);
  }
  if (unsignedBigInt(value.value, `deployments[${index}].transaction.value`) !== 0n) {
    throw new Error(`deployment ${entry.marketId} transaction value must be zero`);
  }
  if (typeof value.data !== "string" || !DATA.test(value.data)) {
    throw new TypeError(`deployments[${index}].transaction.data must be bytecode`);
  }
  if (keccak256(value.data) !== deploymentDataHash) {
    throw new Error(`deployment ${entry.marketId} transaction data changed`);
  }
  return Object.freeze({
    chainId: BigInt(chainId),
    nonce,
    gasLimit,
    to: null,
    value: 0n,
    data: value.data,
  });
}

/**
 * Validates a persisted unsigned deployment wave before any signing boundary.
 * Derived addresses, hashes, totals, transactions, and manifest must still be
 * one coherent value.
 */
export function parseExecutorDeploymentWave(value, expectedChainId) {
  object(value, "executor deployment wave");
  if (value.version !== 1) {
    throw new Error("unsupported executor deployment wave version");
  }
  const chainId = positiveSafeInteger(value.chainId, "deployment wave chainId");
  if (chainId !== expectedChainId) {
    throw new Error("executor deployment wave is for another chain");
  }
  const blockNumber = nonNegativeSafeInteger(
    value.blockNumber,
    "deployment wave blockNumber",
  );
  const blockHash = hash(value.blockHash, "deployment wave blockHash");
  const blockGasLimit = unsignedBigInt(
    value.blockGasLimit,
    "deployment wave blockGasLimit",
    { positive: true },
  );
  const ownerAddress = getAddress(value.ownerAddress);
  const operatorAddress = getAddress(value.operatorAddress);
  const deployerAddress = getAddress(value.deployerAddress);
  const startingNonce = unsignedBigInt(
    value.startingNonce,
    "deployment wave startingNonce",
  );
  if (startingNonce > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("deployment wave startingNonce exceeds the safe integer range");
  }
  if (!Array.isArray(value.deployments) || value.deployments.length === 0) {
    throw new TypeError("deployment wave deployments must be a non-empty array");
  }
  const deployments = value.deployments.map((raw, index) => {
    const entry = object(raw, `deployments[${index}]`);
    const marketId = string(entry.marketId, `deployments[${index}].marketId`);
    const artifactName = string(
      entry.artifactName,
      `deployments[${index}].artifactName`,
    );
    const nonce = unsignedBigInt(entry.nonce, `deployments[${index}].nonce`);
    if (nonce !== startingNonce + BigInt(index)) {
      throw new Error(`deployment ${marketId} nonce is not contiguous`);
    }
    const executorAddress = getAddress(entry.executorAddress);
    if (executorAddress !== getCreateAddress({ from: deployerAddress, nonce })) {
      throw new Error(`deployment ${marketId} predicted address changed`);
    }
    const runtimeHash = hash(
      entry.runtimeHash,
      `deployments[${index}].runtimeHash`,
    );
    const deploymentDataHash = hash(
      entry.deploymentDataHash,
      `deployments[${index}].deploymentDataHash`,
    );
    const estimatedGas = unsignedBigInt(
      entry.estimatedGas,
      `deployments[${index}].estimatedGas`,
      { positive: true },
    );
    const gasLimit = unsignedBigInt(
      entry.gasLimit,
      `deployments[${index}].gasLimit`,
      { positive: true },
    );
    if (estimatedGas > gasLimit || gasLimit > blockGasLimit) {
      throw new Error(`deployment ${marketId} has incoherent gas bounds`);
    }
    return Object.freeze({
      marketId,
      artifactName,
      nonce,
      executorAddress,
      runtimeHash,
      deploymentDataHash,
      estimatedGas,
      gasLimit,
      transaction: transaction(
        entry,
        index,
        chainId,
        nonce,
        gasLimit,
        deploymentDataHash,
      ),
    });
  });
  const ids = new Set(deployments.map(({ marketId }) => marketId));
  if (ids.size !== deployments.length) {
    throw new Error("deployment wave contains duplicate markets");
  }
  const totalEstimatedGas = deployments.reduce(
    (sum, deployment) => sum + deployment.estimatedGas,
    0n,
  );
  const totalGasLimit = deployments.reduce(
    (sum, deployment) => sum + deployment.gasLimit,
    0n,
  );
  if (
    unsignedBigInt(value.totalEstimatedGas, "deployment wave totalEstimatedGas") !==
    totalEstimatedGas
  ) {
    throw new Error("deployment wave total estimated gas changed");
  }
  if (
    unsignedBigInt(value.totalGasLimit, "deployment wave totalGasLimit") !==
    totalGasLimit
  ) {
    throw new Error("deployment wave total gas limit changed");
  }
  const manifest = parseExecutorDeploymentManifest(value.manifest, chainId);
  if (
    manifest.deploymentOwnerAddress !== ownerAddress ||
    manifest.deploymentOperatorAddress !== operatorAddress ||
    manifest.ownerAddress !== ownerAddress ||
    manifest.operatorAddress !== operatorAddress ||
    manifest.executors.length !== deployments.length
  ) {
    throw new Error("deployment manifest does not match the deployment wave");
  }
  for (let index = 0; index < deployments.length; index += 1) {
    const deployment = deployments[index];
    const executor = manifest.executors[index];
    if (
      executor.marketId !== deployment.marketId ||
      executor.artifactName !== deployment.artifactName ||
      executor.executorAddress !== deployment.executorAddress ||
      executor.runtimeHash !== deployment.runtimeHash ||
      executor.deploymentDataHash !== deployment.deploymentDataHash
    ) {
      throw new Error(`deployment manifest changed for ${deployment.marketId}`);
    }
  }
  return Object.freeze({
    version: 1,
    chainId,
    blockNumber,
    blockHash,
    blockGasLimit,
    ownerAddress,
    operatorAddress,
    deployerAddress,
    startingNonce,
    totalEstimatedGas,
    totalGasLimit,
    deployments: Object.freeze(deployments),
    manifest,
  });
}

export function jsonExecutorDeploymentWave(value) {
  const wave = parseExecutorDeploymentWave(value, value.chainId);
  return JSON.parse(
    JSON.stringify(wave, (_, entry) =>
      typeof entry === "bigint" ? entry.toString() : entry,
    ),
  );
}

export function executorDeploymentWaveHash(value) {
  return keccak256(
    toUtf8Bytes(JSON.stringify(jsonExecutorDeploymentWave(value))),
  );
}
