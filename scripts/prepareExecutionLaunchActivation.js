import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { FileExecutionLaunchPolicy } from "../src/adapters/persistence/fileExecutionLaunchPolicy.js";
import {
  jsonExecutionLaunchActivation,
  prepareExecutionLaunchActivation,
} from "../src/app/services/executionLaunchActivation.js";

function required(name) {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function absolutePath(name) {
  const value = required(name);
  if (!path.isAbsolute(value)) throw new Error(`${name} must be an absolute path`);
  return value;
}

const policyPath = absolutePath("EXECUTION_POLICY_FILE");
const policy = await new FileExecutionLaunchPolicy({ policyPath }).readPolicy();
const selection = required("EXECUTION_ACTIVATION_MARKET_IDS");
const armedMarketIds =
  selection === "all"
    ? policy.markets.map(({ marketId }) => marketId)
    : selection.split(",").map((value) => value.trim()).filter(Boolean);
const activation = prepareExecutionLaunchActivation({ policy, armedMarketIds });
const outputFile = absolutePath("EXECUTION_ACTIVATION_PLAN_FILE");
mkdirSync(path.dirname(outputFile), { recursive: true });
writeFileSync(
  outputFile,
  `${JSON.stringify(jsonExecutionLaunchActivation(activation), null, 2)}\n`,
  { flag: "wx", mode: 0o600 },
);
console.log(JSON.stringify({
  sendsTransactions: false,
  changesExecutionPolicy: false,
  chainId: activation.chainId,
  armedMarketCount: activation.armedMarketIds.length,
  activationHash: activation.activationHash,
  sourcePolicyHash: activation.sourcePolicyHash,
  targetPolicyHash: activation.targetPolicyHash,
  policyFile: policyPath,
  outputFile,
}));
