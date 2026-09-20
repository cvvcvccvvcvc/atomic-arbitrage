import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { applyFileExecutionLaunchActivation } from "../src/adapters/persistence/fileExecutionLaunchPolicy.js";
import { parseExecutionLaunchActivation } from "../src/app/services/executionLaunchActivation.js";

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

function readPrivatePlan(file) {
  const metadata = statSync(file);
  if (!metadata.isFile() || (metadata.mode & 0o077) !== 0) {
    throw new Error("activation plan must be a private mode-0600 file");
  }
  try {
    return parseExecutionLaunchActivation(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    throw new Error("activation plan is invalid", { cause: error });
  }
}

const policyPath = absolutePath("EXECUTION_POLICY_FILE");
const planFile = absolutePath("EXECUTION_ACTIVATION_PLAN_FILE");
const plan = readPrivatePlan(planFile);
const result = await applyFileExecutionLaunchActivation({
  policyPath,
  plan,
  approvedActivationHash: required("EXECUTION_APPROVED_ACTIVATION_HASH"),
});
console.log(JSON.stringify({
  changesExecutionPolicy: true,
  planFile,
  policyFile: policyPath,
  ...result,
}));
