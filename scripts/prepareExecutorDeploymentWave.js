import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  executorDeploymentWaveHash,
  jsonExecutorDeploymentWave,
} from "../src/app/services/executorDeploymentWave.js";
import { planExecutorDeploymentWave } from "../src/app/services/planExecutorDeploymentWave.js";
import { reviewedExecutorDeploymentPlans } from "../src/app/services/reviewedExecutorDeploymentPlans.js";

function required(name) {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const chainId = Number(required("DEPLOYMENT_CHAIN_ID"));
if (!Number.isSafeInteger(chainId) || chainId <= 0) {
  throw new TypeError("DEPLOYMENT_CHAIN_ID must be a positive safe integer");
}
const plans = reviewedExecutorDeploymentPlans(chainId);
if (plans.length === 0) {
  throw new Error(`chain ${chainId} has no reviewed deployment plans`);
}
const artifactNames = new Set(plans.map(({ artifactName }) => artifactName));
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
const wave = await planExecutorDeploymentWave({
  rpcClient: new HttpJsonRpcClient({
    url: required("DEPLOYMENT_RPC_URL"),
    timeoutMs: 30_000,
  }),
  chainId,
  plans,
  artifacts,
  ownerAddress: required("DEPLOYMENT_OWNER_ADDRESS"),
  operatorAddress: required("DEPLOYMENT_OPERATOR_ADDRESS"),
  deployerAddress: required("DEPLOYMENT_SENDER_ADDRESS"),
});
const outputFile = path.resolve(required("DEPLOYMENT_OUTPUT_FILE"));
mkdirSync(path.dirname(outputFile), { recursive: true });
writeFileSync(
  outputFile,
  `${JSON.stringify(jsonExecutorDeploymentWave(wave), null, 2)}\n`,
  { flag: "wx", mode: 0o600 },
);
console.log(
  JSON.stringify({
    sendsTransactions: false,
    chainId,
    blockNumber: wave.blockNumber,
    executorCount: wave.deployments.length,
    totalEstimatedGas: wave.totalEstimatedGas.toString(),
    totalGasLimit: wave.totalGasLimit.toString(),
    waveHash: executorDeploymentWaveHash(wave),
    outputFile,
  }),
);
