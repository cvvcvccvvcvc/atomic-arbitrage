import path from "node:path";
import { pathToFileURL } from "node:url";

import { FileExecutionActivationPolicy } from "../src/adapters/persistence/fileExecutionActivationPolicy.js";
import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import { FilePreparedExecutionIntentLog } from "../src/adapters/persistence/filePreparedExecutionIntentLog.js";
import { auditedTransactionFeePolicyForChain } from "../src/app/services/auditedTransactionFeePolicy.js";
import { createExecutionRehearsalHandler } from "../src/app/services/executionOpportunityOrchestrator.js";
import {
  configureCanonicalExecutionProfile,
  preparePrivateExecutionStateDirectory,
} from "./runCanonicalIchiExecution.js";

function requiredAbsolutePath(environment, name) {
  const value = environment[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  if (!path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

export function configureCanonicalExecutionRehearsal({
  environment = process.env,
} = {}) {
  const profile = configureCanonicalExecutionProfile({ environment });
  requiredAbsolutePath(environment, "EXECUTION_REHEARSAL_STATE_DIRECTORY");
  requiredAbsolutePath(environment, "EXECUTION_ACTIVATION_PLAN_FILE");
  return profile;
}

export async function createFileBackedExecutionRehearsalHandler({
  context,
  environment = process.env,
  executionHandlerFactory = createExecutionRehearsalHandler,
}) {
  if (!context || !Number.isSafeInteger(context.chainId)) {
    throw new TypeError("canonical execution context is required");
  }
  if (context.executorDeploymentManifest?.chainId !== context.chainId) {
    throw new Error("execution context manifest is missing or for another chain");
  }
  const stateDirectory = requiredAbsolutePath(
    environment,
    "EXECUTION_REHEARSAL_STATE_DIRECTORY",
  );
  const activationPlanPath = requiredAbsolutePath(
    environment,
    "EXECUTION_ACTIVATION_PLAN_FILE",
  );
  const outputDirectory = requiredAbsolutePath(
    environment,
    "SHADOW_OUTPUT_DIRECTORY",
  );
  const chainDirectory = await preparePrivateExecutionStateDirectory(
    stateDirectory,
    context.chainId,
  );
  const recorder = new FilePreparedExecutionIntentLog({
    logPath: path.join(outputDirectory, "prepared-intents.jsonl"),
  });
  await recorder.initialize();
  const feePolicy = auditedTransactionFeePolicyForChain(BigInt(context.chainId));
  return executionHandlerFactory({
    chainId: BigInt(context.chainId),
    policyReader: new FileExecutionActivationPolicy({
      planPath: activationPlanPath,
      expectedChainId: context.chainId,
    }),
    failureReader: new FileExecutionOutcomeStore({
      directory: path.join(chainDirectory, "outcomes"),
    }),
    readRpcClient: context.executionRpcClient,
    recorder,
    auditorForMarket: () => context.exactCandidateAuditor,
    feePolicyForMarket: () => feePolicy,
  });
}

export async function main(environment = process.env) {
  configureCanonicalExecutionRehearsal({ environment });
  const { runCanonicalIchiShadow } = await import(
    "./collectCanonicalIchiShadow.js"
  );
  await runCanonicalIchiShadow({
    executionHandlerFactory: (context) =>
      createFileBackedExecutionRehearsalHandler({ context, environment }),
  });
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();
