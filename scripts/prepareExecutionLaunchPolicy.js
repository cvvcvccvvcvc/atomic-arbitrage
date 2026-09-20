import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { parseExecutorDeploymentManifest } from "../src/adapters/evm/manifestDeployedExecutor.js";
import {
  jsonExecutionLaunchPolicy,
  prepareExecutionLaunchPolicy,
} from "../src/app/services/prepareExecutionLaunchPolicy.js";

function required(name) {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function readJson(name) {
  const file = path.resolve(required(name));
  try {
    return { file, value: JSON.parse(readFileSync(file, "utf8")) };
  } catch (error) {
    throw new Error(`${name} must contain valid JSON`, { cause: error });
  }
}

const configuredChainId = Number(required("LAUNCH_POLICY_CHAIN_ID"));
if (!Number.isSafeInteger(configuredChainId) || configuredChainId <= 0) {
  throw new TypeError("LAUNCH_POLICY_CHAIN_ID must be a positive safe integer");
}
const manifestInput = readJson("LAUNCH_POLICY_MANIFEST_FILE");
const calibrationInput = readJson("LAUNCH_POLICY_CALIBRATION_FILE");
const manifest = parseExecutorDeploymentManifest(
  manifestInput.value,
  configuredChainId,
);
const policy = prepareExecutionLaunchPolicy({
  manifest,
  calibration: calibrationInput.value,
});
const outputFile = path.resolve(required("LAUNCH_POLICY_OUTPUT_FILE"));
mkdirSync(path.dirname(outputFile), { recursive: true });
writeFileSync(
  outputFile,
  `${JSON.stringify(jsonExecutionLaunchPolicy(policy), null, 2)}\n`,
  { flag: "wx", mode: 0o600 },
);
console.log(
  JSON.stringify({
    sendsTransactions: false,
    globalState: policy.globalState,
    chainId: configuredChainId,
    marketCount: policy.markets.length,
    manifestFile: manifestInput.file,
    calibrationFile: calibrationInput.file,
    outputFile,
  }),
);
