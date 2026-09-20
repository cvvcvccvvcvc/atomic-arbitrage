import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { parseExecutorDeploymentManifest } from "../src/adapters/evm/manifestDeployedExecutor.js";
import {
  jsonExecutorOwnerActionPlan,
  prepareExecutorOwnerActionPlan,
} from "../src/app/services/prepareExecutorOwnerActionPlan.js";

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

const chainId = Number(required("OWNER_ACTION_CHAIN_ID"));
if (!Number.isSafeInteger(chainId) || chainId <= 0) {
  throw new TypeError("OWNER_ACTION_CHAIN_ID must be a positive safe integer");
}
const manifestInput = readJson("OWNER_ACTION_MANIFEST_FILE");
const manifest = parseExecutorDeploymentManifest(manifestInput.value, chainId);
const action = required("OWNER_ACTION_KIND");
const artifactNames = new Set(
  manifest.executors.map(({ artifactName }) => artifactName),
);
for (const artifactName of artifactNames) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(artifactName)) {
    throw new Error(`manifest contains an unsafe artifact name ${artifactName}`);
  }
}
const artifacts = Object.fromEntries(
  [...artifactNames].map((artifactName) => [
    artifactName,
    JSON.parse(
      readFileSync(
        new URL(
          `../artifacts/contracts/${artifactName}.sol/${artifactName}.json`,
          import.meta.url,
        ),
      ),
    ),
  ]),
);
const plan = prepareExecutorOwnerActionPlan({
  manifest,
  artifacts,
  action,
  replacementOperatorAddress:
    action === "set-operator" ? required("OWNER_ACTION_NEW_OPERATOR") : null,
});
const outputFile = path.resolve(required("OWNER_ACTION_OUTPUT_FILE"));
mkdirSync(path.dirname(outputFile), { recursive: true });
writeFileSync(
  outputFile,
  `${JSON.stringify(jsonExecutorOwnerActionPlan(plan), null, 2)}\n`,
  { flag: "wx", mode: 0o600 },
);
console.log(
  JSON.stringify({
    sendsTransactions: false,
    chainId,
    action,
    callCount: plan.calls.length,
    ownerAddress: plan.ownerAddress,
    planHash: plan.planHash,
    manifestFile: manifestInput.file,
    outputFile,
  }),
);
