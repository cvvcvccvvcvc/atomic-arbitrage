import { randomUUID } from "node:crypto";
import { open, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

import { normalizeExecutionLaunchPolicy } from "../../app/services/executionLaunchPolicy.js";
import {
  executionLaunchPolicyHash,
  parseExecutionLaunchActivation,
} from "../../app/services/executionLaunchActivation.js";

const PAUSED = Object.freeze({ version: 1, globalState: "paused", markets: [] });

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function encodedPolicy(policy, globalState = policy.globalState) {
  return `${JSON.stringify({
    version: policy.version,
    globalState,
    markets: policy.markets.map((market) => ({
      ...market,
      chainId: market.chainId.toString(),
      maximumGasLimit: market.maximumGasLimit?.toString() ?? null,
      maximumFeePerGasWei: market.maximumFeePerGasWei?.toString() ?? null,
      minimumProfitBaseUnits:
        market.minimumProfitBaseUnits === null
          ? null
          : market.minimumProfitBaseUnits.toString(),
      minimumNetProfitBaseUnits:
        market.minimumNetProfitBaseUnits === null
          ? null
          : market.minimumNetProfitBaseUnits.toString(),
      additionalNativeFeeUpperBoundWei:
        market.additionalNativeFeeUpperBoundWei === null
          ? null
          : market.additionalNativeFeeUpperBoundWei.toString(),
    })),
  }, null, 2)}\n`;
}

async function replacePrivatePolicy(policyPath, encoded) {
  const directory = path.dirname(policyPath);
  const temporary = path.join(
    directory,
    `.${path.basename(policyPath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let handle = null;
  try {
    handle = await open(temporary, "wx", 0o600);
    await handle.writeFile(encoded, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporary, policyPath);
    await syncDirectory(directory);
  } catch (error) {
    if (handle !== null) await handle.close().catch(() => {});
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function readPrivatePolicy(policyPath) {
  const [metadata, encoded] = await Promise.all([
    stat(policyPath),
    readFile(policyPath, "utf8"),
  ]);
  if (!metadata.isFile()) throw new Error("execution policy path is not a file");
  if ((metadata.mode & 0o077) !== 0) {
    throw new Error("execution policy must not be readable or writable by group/other");
  }
  let value;
  try {
    value = JSON.parse(encoded);
  } catch (error) {
    throw new Error("execution policy contains invalid JSON", { cause: error });
  }
  return normalizeExecutionLaunchPolicy(value);
}

/** Reads operator policy on every opportunity; absence is a global pause. */
export class FileExecutionLaunchPolicy {
  #policyPath;

  constructor({ policyPath }) {
    if (typeof policyPath !== "string" || !path.isAbsolute(policyPath)) {
      throw new TypeError("policyPath must be an absolute path");
    }
    this.#policyPath = policyPath;
  }

  async readPolicy() {
    try {
      return await readPrivatePolicy(this.#policyPath);
    } catch (error) {
      if (error?.code === "ENOENT") return PAUSED;
      throw error;
    }
  }
}

/** Atomically disables every market while preserving the reviewed policy. */
export async function pauseFileExecutionLaunchPolicy({ policyPath }) {
  if (typeof policyPath !== "string" || !path.isAbsolute(policyPath)) {
    throw new TypeError("policyPath must be an absolute path");
  }
  let policy;
  try {
    policy = await readPrivatePolicy(policyPath);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return Object.freeze({ paused: true, changed: false, policyMissing: true });
    }
    throw error;
  }
  if (policy.globalState === "paused") {
    return Object.freeze({ paused: true, changed: false, policyMissing: false });
  }
  await replacePrivatePolicy(policyPath, encodedPolicy(policy, "paused"));
  return Object.freeze({ paused: true, changed: true, policyMissing: false });
}

/**
 * Atomically applies one explicitly approved activation plan. A stale source
 * policy fails closed; retry after a completed replacement is idempotent.
 */
export async function applyFileExecutionLaunchActivation({
  policyPath,
  plan,
  approvedActivationHash,
}) {
  if (typeof policyPath !== "string" || !path.isAbsolute(policyPath)) {
    throw new TypeError("policyPath must be an absolute path");
  }
  const activation = parseExecutionLaunchActivation(plan);
  if (
    typeof approvedActivationHash !== "string" ||
    approvedActivationHash.toLowerCase() !== activation.activationHash
  ) {
    throw new Error("approved activation hash does not match this plan");
  }
  const current = await readPrivatePolicy(policyPath);
  const currentHash = executionLaunchPolicyHash(current);
  if (currentHash === activation.targetPolicyHash) {
    return Object.freeze({
      activated: true,
      changed: false,
      chainId: activation.chainId,
      armedMarketCount: activation.armedMarketIds.length,
      targetPolicyHash: activation.targetPolicyHash,
    });
  }
  if (currentHash !== activation.sourcePolicyHash) {
    throw new Error("execution policy changed after activation planning");
  }
  await replacePrivatePolicy(
    policyPath,
    encodedPolicy(activation.targetPolicy),
  );
  return Object.freeze({
    activated: true,
    changed: true,
    chainId: activation.chainId,
    armedMarketCount: activation.armedMarketIds.length,
    targetPolicyHash: activation.targetPolicyHash,
  });
}
