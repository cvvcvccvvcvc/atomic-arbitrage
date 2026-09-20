import { keccak256, toUtf8Bytes } from "ethers";

import { normalizeExecutionLaunchPolicy } from "./executionLaunchPolicy.js";
import { jsonExecutionLaunchPolicy } from "./prepareExecutionLaunchPolicy.js";

const HASH = /^0x[0-9a-f]{64}$/iu;

function hash(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) {
    throw new TypeError(`${label} must be a 32-byte hash`);
  }
  return value.toLowerCase();
}

function policyChainId(policy) {
  if (policy.markets.length === 0) {
    throw new Error("execution policy must contain at least one market");
  }
  const chainIds = new Set(policy.markets.map(({ chainId }) => chainId.toString()));
  if (chainIds.size !== 1) {
    throw new Error("execution policy must contain exactly one chain");
  }
  const value = BigInt([...chainIds][0]);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("execution policy chainId exceeds the safe integer range");
  }
  return Number(value);
}

function selectedMarketIds(values, policy) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError("armedMarketIds must be a non-empty array");
  }
  const result = values.map((value, index) => {
    if (typeof value !== "string" || value.length === 0) {
      throw new TypeError(`armedMarketIds[${index}] is required`);
    }
    return value;
  });
  const selected = new Set(result);
  if (selected.size !== result.length) {
    throw new Error("armedMarketIds must be unique");
  }
  const known = new Set(policy.markets.map(({ marketId }) => marketId));
  for (const marketId of selected) {
    if (!known.has(marketId)) {
      throw new Error(`activation contains unknown market ${marketId}`);
    }
  }
  return Object.freeze(
    policy.markets
      .filter(({ marketId }) => selected.has(marketId))
      .map(({ marketId }) => marketId),
  );
}

function activationPayload(plan) {
  return {
    version: plan.version,
    kind: plan.kind,
    chainId: plan.chainId,
    sourcePolicyHash: plan.sourcePolicyHash,
    targetPolicyHash: plan.targetPolicyHash,
    armedMarketIds: [...plan.armedMarketIds],
    targetPolicy: jsonExecutionLaunchPolicy(plan.targetPolicy),
  };
}

export function executionLaunchPolicyHash(policy) {
  const normalized = normalizeExecutionLaunchPolicy(policy);
  return keccak256(
    toUtf8Bytes(JSON.stringify(jsonExecutionLaunchPolicy(normalized))),
  );
}

export function executionLaunchActivationHash(plan) {
  return keccak256(toUtf8Bytes(JSON.stringify(activationPayload(plan))));
}

/**
 * Builds one exact paused/armed policy transition for operator review. It has
 * no filesystem or network effects and deliberately names every armed market.
 */
export function prepareExecutionLaunchActivation({ policy, armedMarketIds }) {
  const source = normalizeExecutionLaunchPolicy(policy);
  const chainId = policyChainId(source);
  const selected = selectedMarketIds(armedMarketIds, source);
  const selectedSet = new Set(selected);
  const targetPolicy = normalizeExecutionLaunchPolicy({
    ...jsonExecutionLaunchPolicy(source),
    globalState: "armed",
    markets: jsonExecutionLaunchPolicy(source).markets.map((market) => ({
      ...market,
      state: selectedSet.has(market.marketId) ? "armed" : "paused",
    })),
  });
  const plan = Object.freeze({
    version: 1,
    kind: "execution-policy-activation",
    chainId,
    sourcePolicyHash: executionLaunchPolicyHash(source),
    targetPolicyHash: executionLaunchPolicyHash(targetPolicy),
    armedMarketIds: selected,
    targetPolicy,
  });
  if (plan.sourcePolicyHash === plan.targetPolicyHash) {
    throw new Error("execution policy already matches the requested activation");
  }
  return Object.freeze({
    ...plan,
    activationHash: executionLaunchActivationHash(plan),
  });
}

/** Validates a persisted activation plan before it can replace a policy. */
export function parseExecutionLaunchActivation(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.version !== 1 ||
    value.kind !== "execution-policy-activation"
  ) {
    throw new TypeError("activation plan must be a version-1 object");
  }
  if (!Number.isSafeInteger(value.chainId) || value.chainId <= 0) {
    throw new TypeError("activation plan chainId must be a positive safe integer");
  }
  const targetPolicy = normalizeExecutionLaunchPolicy(value.targetPolicy);
  if (policyChainId(targetPolicy) !== value.chainId) {
    throw new Error("activation plan target policy belongs to another chain");
  }
  if (targetPolicy.globalState !== "armed") {
    throw new Error("activation plan target policy must be globally armed");
  }
  const armedMarketIds = selectedMarketIds(value.armedMarketIds, targetPolicy);
  const targetArmed = targetPolicy.markets
    .filter(({ state }) => state === "armed")
    .map(({ marketId }) => marketId);
  if (
    targetArmed.length !== armedMarketIds.length ||
    targetArmed.some((marketId, index) => marketId !== armedMarketIds[index])
  ) {
    throw new Error("activation plan armed markets do not match its target policy");
  }
  const plan = Object.freeze({
    version: 1,
    kind: "execution-policy-activation",
    chainId: value.chainId,
    sourcePolicyHash: hash(value.sourcePolicyHash, "sourcePolicyHash"),
    targetPolicyHash: hash(value.targetPolicyHash, "targetPolicyHash"),
    armedMarketIds,
    targetPolicy,
  });
  if (plan.targetPolicyHash !== executionLaunchPolicyHash(targetPolicy)) {
    throw new Error("activation plan target policy hash changed");
  }
  const activationHash = hash(value.activationHash, "activationHash");
  if (activationHash !== executionLaunchActivationHash(plan)) {
    throw new Error("activation plan hash changed");
  }
  if (plan.sourcePolicyHash === plan.targetPolicyHash) {
    throw new Error("activation plan does not change the execution policy");
  }
  return Object.freeze({ ...plan, activationHash });
}

export function jsonExecutionLaunchActivation(plan) {
  const normalized = parseExecutionLaunchActivation({
    ...activationPayload(plan),
    activationHash: plan.activationHash,
  });
  return Object.freeze({
    ...activationPayload(normalized),
    activationHash: normalized.activationHash,
  });
}
