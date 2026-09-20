import { ContractFactory, getAddress, keccak256 } from "ethers";

import { prepareDeployedRestrictedExecutor } from "./prepareDeployedRestrictedExecutor.js";

const HASH = /^0x[0-9a-f]{64}$/iu;

function requiredString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${label} is required`);
  }
  return value;
}

function requiredHash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

export function parseExecutorDeploymentManifest(value, expectedChainId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("executor deployment manifest must be an object");
  }
  if (value.version !== 1) {
    throw new Error("unsupported executor deployment manifest version");
  }
  if (!Number.isSafeInteger(value.chainId) || value.chainId <= 0) {
    throw new TypeError("manifest chainId must be a positive safe integer");
  }
  if (value.chainId !== expectedChainId) {
    throw new Error("executor deployment manifest is for another chain");
  }
  if (!Array.isArray(value.executors) || value.executors.length === 0) {
    throw new TypeError("manifest executors must be a non-empty array");
  }
  const ownerAddress = getAddress(value.ownerAddress);
  const operatorAddress = getAddress(value.operatorAddress);
  // Older version-1 manifests used the current identities as constructor
  // identities. Preserve that input while making new manifests explicit.
  const deploymentOwnerAddress = getAddress(
    value.deploymentOwnerAddress ?? value.ownerAddress,
  );
  const deploymentOperatorAddress = getAddress(
    value.deploymentOperatorAddress ?? value.operatorAddress,
  );
  const seen = new Set();
  const executors = value.executors.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError(`manifest executors[${index}] must be an object`);
    }
    const marketId = requiredString(entry.marketId, `executors[${index}].marketId`);
    if (seen.has(marketId)) {
      throw new Error(`manifest contains duplicate market ${marketId}`);
    }
    seen.add(marketId);
    return Object.freeze({
      marketId,
      artifactName: requiredString(
        entry.artifactName,
        `executors[${index}].artifactName`,
      ),
      executorAddress: getAddress(entry.executorAddress),
      runtimeHash: requiredHash(
        entry.runtimeHash,
        `executors[${index}].runtimeHash`,
      ),
      deploymentDataHash: requiredHash(
        entry.deploymentDataHash,
        `executors[${index}].deploymentDataHash`,
      ),
    });
  });
  return Object.freeze({
    version: 1,
    chainId: value.chainId,
    deploymentOwnerAddress,
    deploymentOperatorAddress,
    ownerAddress,
    operatorAddress,
    executors: Object.freeze(executors),
  });
}

export async function executorDeploymentDataHash({
  executorArtifact,
  ownerAddress,
  operatorAddress,
  configuration,
}) {
  if (
    !executorArtifact ||
    !Array.isArray(executorArtifact.abi) ||
    typeof executorArtifact.bytecode !== "string" ||
    executorArtifact.bytecode === "0x"
  ) {
    throw new TypeError("executorArtifact must contain ABI and creation bytecode");
  }
  const deployment = await new ContractFactory(
    executorArtifact.abi,
    executorArtifact.bytecode,
  ).getDeployTransaction(
    getAddress(ownerAddress),
    getAddress(operatorAddress),
    configuration,
  );
  return keccak256(deployment.data);
}

/** Builds the auditor's prepare callback from one reviewed chain manifest. */
export function createManifestDeployedExecutorPreparer({
  manifest,
  artifactName = null,
  artifactNameForCandidate = null,
  prepareDeployed = prepareDeployedRestrictedExecutor,
}) {
  if (artifactNameForCandidate !== null && typeof artifactNameForCandidate !== "function") {
    throw new TypeError("artifactNameForCandidate must be a function");
  }
  if (artifactNameForCandidate === null) requiredString(artifactName, "artifactName");
  if (!manifest || !Array.isArray(manifest.executors)) {
    throw new TypeError("parsed executor deployment manifest is required");
  }
  if (typeof prepareDeployed !== "function") {
    throw new TypeError("prepareDeployed must be a function");
  }
  const entries = new Map(
    manifest.executors.map((entry) => [entry.marketId, entry]),
  );
  return async function prepareManifestExecutor({
    rpcClient,
    executorArtifact,
    configuration,
    spec,
    selected,
    blockParameter,
  }) {
    const entry = entries.get(spec?.id);
    if (!entry) {
      throw new Error(`deployment manifest has no executor for ${spec?.id ?? "unknown"}`);
    }
    const expectedArtifactName = artifactNameForCandidate === null
      ? artifactName
      : artifactNameForCandidate({ spec, selected });
    if (entry.artifactName !== expectedArtifactName) {
      throw new Error(`deployment manifest artifact mismatch for ${spec.id}`);
    }
    const deploymentDataHash = await executorDeploymentDataHash({
      executorArtifact,
      ownerAddress: manifest.deploymentOwnerAddress,
      operatorAddress: manifest.deploymentOperatorAddress,
      configuration,
    });
    if (deploymentDataHash !== entry.deploymentDataHash) {
      throw new Error(`deployment manifest configuration mismatch for ${spec.id}`);
    }
    const prepared = await prepareDeployed({
      rpcClient,
      executorArtifact,
      executorAddress: entry.executorAddress,
      expectedRuntimeHash: entry.runtimeHash,
      expectedOwnerAddress: manifest.ownerAddress,
      expectedOperatorAddress: manifest.operatorAddress,
      blockParameter,
    });
    return Object.freeze({ ...prepared, deploymentDataHash });
  };
}
