import { Interface, ZeroAddress, getAddress, keccak256, toUtf8Bytes } from "ethers";

const ACTIONS = Object.freeze({
  pause: Object.freeze({ signature: "pause()", method: "pause" }),
  unpause: Object.freeze({ signature: "unpause()", method: "unpause" }),
  "set-operator": Object.freeze({
    signature: "setOperator(address)",
    method: "setOperator",
  }),
});

function requireManifest(manifest) {
  if (
    manifest === null ||
    typeof manifest !== "object" ||
    !Number.isSafeInteger(manifest.chainId) ||
    manifest.chainId <= 0 ||
    !Array.isArray(manifest.executors) ||
    manifest.executors.length === 0
  ) {
    throw new TypeError("parsed executor deployment manifest is required");
  }
}

function interfaceForArtifact(artifacts, artifactName, action) {
  const artifact = artifacts?.[artifactName];
  if (!artifact || !Array.isArray(artifact.abi)) {
    throw new TypeError(`missing executor artifact ${artifactName}`);
  }
  const iface = new Interface(artifact.abi);
  let fragment;
  try {
    fragment = iface.getFunction(ACTIONS[action].signature);
  } catch (error) {
    throw new Error(
      `${artifactName} does not expose ${ACTIONS[action].signature}`,
      { cause: error },
    );
  }
  if (fragment === null) {
    throw new Error(`${artifactName} does not expose ${ACTIONS[action].signature}`);
  }
  if (fragment.stateMutability !== "nonpayable") {
    throw new Error(`${artifactName} has an invalid ${ACTIONS[action].signature}`);
  }
  return iface;
}

function planPayload(plan) {
  return {
    version: plan.version,
    chainId: plan.chainId,
    action: plan.action,
    ownerAddress: plan.ownerAddress,
    currentOperatorAddress: plan.currentOperatorAddress,
    replacementOperatorAddress: plan.replacementOperatorAddress,
    calls: plan.calls.map((call) => ({ ...call })),
    replacementManifest: plan.replacementManifest,
  };
}

export function executorOwnerActionPlanHash(plan) {
  return keccak256(toUtf8Bytes(JSON.stringify(planPayload(plan))));
}

/**
 * Produces wallet-neutral, unsigned owner calls for every executor in one
 * deployed chain manifest. It performs no RPC reads, signing, or submission.
 */
export function prepareExecutorOwnerActionPlan({
  manifest,
  artifacts,
  action,
  replacementOperatorAddress = null,
}) {
  requireManifest(manifest);
  const actionSpec = ACTIONS[action];
  if (actionSpec === undefined) {
    throw new Error("owner action must be pause, set-operator, or unpause");
  }
  const ownerAddress = getAddress(manifest.ownerAddress);
  const currentOperatorAddress = getAddress(manifest.operatorAddress);
  let replacementOperator = null;
  if (action === "set-operator") {
    replacementOperator = getAddress(replacementOperatorAddress);
    if (
      replacementOperator === ZeroAddress ||
      replacementOperator === currentOperatorAddress
    ) {
      throw new Error("replacement operator must be a different non-zero address");
    }
  } else if (replacementOperatorAddress !== null) {
    throw new Error(`replacement operator is not valid for ${action}`);
  }

  const interfaces = new Map();
  const calls = manifest.executors.map((executor) => {
    let iface = interfaces.get(executor.artifactName);
    if (iface === undefined) {
      iface = interfaceForArtifact(artifacts, executor.artifactName, action);
      interfaces.set(executor.artifactName, iface);
    }
    return Object.freeze({
      marketId: executor.marketId,
      artifactName: executor.artifactName,
      to: getAddress(executor.executorAddress),
      value: "0",
      data: iface.encodeFunctionData(
        actionSpec.method,
        action === "set-operator" ? [replacementOperator] : [],
      ),
      runtimeHash: executor.runtimeHash,
    });
  });
  const replacementManifest =
    action === "set-operator"
      ? Object.freeze({
          ...manifest,
          operatorAddress: replacementOperator,
          executors: manifest.executors,
        })
      : null;
  const plan = Object.freeze({
    version: 1,
    chainId: manifest.chainId,
    action,
    ownerAddress,
    currentOperatorAddress,
    replacementOperatorAddress: replacementOperator,
    calls: Object.freeze(calls),
    replacementManifest,
  });
  return Object.freeze({
    ...plan,
    planHash: executorOwnerActionPlanHash(plan),
  });
}

export function jsonExecutorOwnerActionPlan(plan) {
  if (plan.planHash !== executorOwnerActionPlanHash(plan)) {
    throw new Error("executor owner action plan hash changed");
  }
  return { ...planPayload(plan), planHash: plan.planHash };
}
