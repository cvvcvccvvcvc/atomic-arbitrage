import { readFileSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  loadEncryptedJsonExecutionSigner,
  readPrivateExecutionPassword,
} from "../src/adapters/evm/encryptedJsonExecutionSigner.js";
import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import { RawTransactionRpcSubmitter } from "../src/adapters/evm/rawTransactionRpcSubmitter.js";
import { parseExecutorDeploymentManifest } from "../src/adapters/evm/manifestDeployedExecutor.js";
import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import { FileExecutionLaunchPolicy } from "../src/adapters/persistence/fileExecutionLaunchPolicy.js";
import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import { FilePreparedExecutionIntentLog } from "../src/adapters/persistence/filePreparedExecutionIntentLog.js";
import { auditedTransactionFeePolicyForChain } from "../src/app/services/auditedTransactionFeePolicy.js";
import { createExecutionOpportunityHandler } from "../src/app/services/executionOpportunityOrchestrator.js";
import { BSC_REVIEW_MARKETS } from "../src/config/markets/bscReviewMarkets.js";
import {
  CITREA_REVIEW_MARKETS,
  supportsCitreaPoolFlashExecutor,
} from "../src/config/markets/citreaReviewMarkets.js";
import { FLARE_REVIEW_MARKETS } from "../src/config/markets/flareReviewMarkets.js";
import {
  CANONICAL_SHADOW_MARKETS,
  ETHEREUM_REVIEW_MARKETS,
  HYPEREVM_REVIEW_MARKETS,
} from "../src/config/markets/index.js";
import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";
import { INK_REVIEW_MARKETS } from "../src/config/markets/inkReviewMarkets.js";

const NETWORKS = Object.freeze({
  base: Object.freeze({
    chainId: 8_453,
    markets: Object.values(CANONICAL_SHADOW_MARKETS).filter(
      ({ chainId }) => chainId === 8_453,
    ),
    profile: "canonical-morpho-v3",
    exactRpcEnvironment: "BASE_CHAINSTACK_RPC",
    canonicalRpcAlias: "BASE_CANONICAL_RPC_URL",
    canonicalWssAlias: "BASE_CANONICAL_WSS_URL",
    canonicalWssEnvironment: "BASE_CHAINSTACK_WSS",
    headDelayMs: "100",
  }),
  bsc: Object.freeze({
    chainId: 56,
    markets: BSC_REVIEW_MARKETS,
    profile: "bsc-aave-pancake",
    exactRpcEnvironment: "BSC_CHAINSTACK_RPC",
    headDelayMs: "150",
  }),
  sonic: Object.freeze({
    chainId: 146,
    markets: SONIC_REVIEW_MARKETS,
    profile: "sonic-silo-shadow",
    exactRpcEnvironment: "SONIC_CHAINSTACK_RPC",
    headDelayMs: "100",
  }),
  flare: Object.freeze({
    chainId: 14,
    markets: FLARE_REVIEW_MARKETS,
    profile: "flare-pool-flash",
    exactRpcEnvironment: "FLARE_EVM_ANCR_RPC",
    headDelayMs: "150",
  }),
  hyperevm: Object.freeze({
    chainId: 999,
    markets: HYPEREVM_REVIEW_MARKETS,
    profile: "canonical-morpho-v3",
    exactRpcEnvironment: "HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC",
    headDelayMs: "100",
  }),
  citrea: Object.freeze({
    chainId: 4_114,
    markets: CITREA_REVIEW_MARKETS.filter(supportsCitreaPoolFlashExecutor),
    profile: "citrea-algebra-path",
    defaultExactRpc: "https://rpc.mainnet.citrea.xyz",
    canonicalRpcAlias: "CITREA_RPC_URL",
  }),
  ethereum: Object.freeze({
    chainId: 1,
    markets: ETHEREUM_REVIEW_MARKETS,
    profile: "canonical-morpho-v3",
    exactRpcEnvironment: "ETH_CHAINSTACK_RPC",
    headDelayMs: "250",
    maximumHeadSilenceMs: "45000",
  }),
  ink: Object.freeze({
    chainId: 57_073,
    markets: INK_REVIEW_MARKETS,
    profile: "ink-pool-flash",
    defaultExactRpc: "https://rpc-qnd.inkonchain.com",
    canonicalRpcAlias: "INK_RPC_URL",
    canonicalWssAlias: "INK_WSS_URL",
    defaultCanonicalWss: "wss://rpc-qnd.inkonchain.com",
    headDelayMs: "100",
  }),
});

function requiredEnvironment(environment, name, { absolute = false } = {}) {
  const value = environment[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  if (absolute && !path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

function positiveInteger(value, label, fallback) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new TypeError(`${label} must be a positive integer`);
  }
  return parsed;
}

function selectedManifestMarketIds({ environment, profile, manifestFile }) {
  const manifest = parseExecutorDeploymentManifest(
    JSON.parse(readFileSync(manifestFile, "utf8")),
    profile.chainId,
  );
  const reviewed = new Set(profile.markets.map(({ id }) => id));
  const deployed = new Set(
    manifest.executors.map(({ marketId }) => {
      if (!reviewed.has(marketId)) {
        throw new Error(`deployment manifest contains unreviewed market ${marketId}`);
      }
      return marketId;
    }),
  );
  const explicit = environment.SHADOW_MARKET_IDS;
  if (explicit === undefined) return [...deployed];
  const selected = explicit.split(",").map((value) => value.trim()).filter(Boolean);
  if (selected.length === 0 || new Set(selected).size !== selected.length) {
    throw new Error("SHADOW_MARKET_IDS must contain unique market ids");
  }
  for (const marketId of selected) {
    if (!deployed.has(marketId)) {
      throw new Error(`execution market ${marketId} is absent from the manifest`);
    }
  }
  return selected;
}

export function configureCanonicalExecutionProfile({
  environment = process.env,
  network = environment.EXECUTION_NETWORK,
} = {}) {
  const profile = NETWORKS[network];
  if (!profile) {
    throw new Error(
      `EXECUTION_NETWORK must be one of ${Object.keys(NETWORKS).join(", ")}`,
    );
  }
  const exactRpc =
    profile.defaultExactRpc ??
    requiredEnvironment(environment, profile.exactRpcEnvironment);
  const manifestFile = requiredEnvironment(
    environment,
    "SHADOW_EXECUTOR_MANIFEST_FILE",
    { absolute: true },
  );
  environment.SHADOW_MARKET_IDS = selectedManifestMarketIds({
    environment,
    profile,
    manifestFile,
  }).join(",");
  environment.SHADOW_EXACT_AUDIT_PROFILE ??= profile.profile;
  environment.SHADOW_EXACT_RPC_URL ??= exactRpc;
  environment.SHADOW_DURATION_SECONDS ??= "0";
  environment.SHADOW_COMPRESS_OBSERVATIONS ??= "1";
  if (profile.headDelayMs !== undefined) {
    environment.SHADOW_CANONICAL_HEAD_DELAY_MS ??= profile.headDelayMs;
  }
  if (profile.maximumHeadSilenceMs !== undefined) {
    environment.SHADOW_MAXIMUM_HEAD_SILENCE_MS ??=
      profile.maximumHeadSilenceMs;
  }
  if (profile.canonicalRpcAlias !== undefined) {
    environment[profile.canonicalRpcAlias] ??= exactRpc;
  }
  if (profile.canonicalWssAlias !== undefined) {
    environment[profile.canonicalWssAlias] ??=
      profile.defaultCanonicalWss ??
      requiredEnvironment(environment, profile.canonicalWssEnvironment);
  }
  requiredEnvironment(environment, "SHADOW_OUTPUT_DIRECTORY", {
    absolute: true,
  });
  return profile;
}

export function configureCanonicalExecutionNetwork({
  environment = process.env,
  network = environment.EXECUTION_NETWORK,
} = {}) {
  const profile = configureCanonicalExecutionProfile({ environment, network });
  for (const name of [
    "EXECUTION_STATE_DIRECTORY",
    "EXECUTION_POLICY_FILE",
    "EXECUTION_KEYSTORE_FILE",
    "EXECUTION_KEYSTORE_PASSWORD_FILE",
  ]) {
    requiredEnvironment(environment, name, { absolute: true });
  }
  const submitRpcUrl = requiredEnvironment(environment, "EXECUTION_SUBMIT_RPC_URL");
  if (!submitRpcUrl.startsWith("http")) {
    throw new Error("EXECUTION_SUBMIT_RPC_URL must use http");
  }
  return profile;
}

export async function preparePrivateExecutionStateDirectory(
  stateDirectory,
  chainId,
) {
  const chainDirectory = path.join(stateDirectory, `chain-${chainId}`);
  await mkdir(chainDirectory, { recursive: true, mode: 0o700 });
  const metadata = await stat(chainDirectory);
  if (!metadata.isDirectory() || (metadata.mode & 0o077) !== 0) {
    throw new Error("execution state directory must have mode 0700");
  }
  return chainDirectory;
}

export async function createFileBackedExecutionHandler({
  context,
  environment = process.env,
  signerLoader = loadEncryptedJsonExecutionSigner,
  executionHandlerFactory = createExecutionOpportunityHandler,
}) {
  if (!context || !Number.isSafeInteger(context.chainId)) {
    throw new TypeError("canonical execution context is required");
  }
  const stateDirectory = requiredEnvironment(
    environment,
    "EXECUTION_STATE_DIRECTORY",
    { absolute: true },
  );
  const launchPolicyPath = requiredEnvironment(
    environment,
    "EXECUTION_POLICY_FILE",
    { absolute: true },
  );
  const keystorePath = requiredEnvironment(
    environment,
    "EXECUTION_KEYSTORE_FILE",
    { absolute: true },
  );
  const passwordPath = requiredEnvironment(
    environment,
    "EXECUTION_KEYSTORE_PASSWORD_FILE",
    { absolute: true },
  );
  const submitRpcUrl = requiredEnvironment(
    environment,
    "EXECUTION_SUBMIT_RPC_URL",
  );
  if (context.executorDeploymentManifest?.chainId !== context.chainId) {
    throw new Error("execution context manifest is missing or for another chain");
  }
  const chainDirectory = await preparePrivateExecutionStateDirectory(
    stateDirectory,
    context.chainId,
  );
  const outputDirectory = requiredEnvironment(
    environment,
    "SHADOW_OUTPUT_DIRECTORY",
    { absolute: true },
  );
  const password = await readPrivateExecutionPassword({ passwordPath });
  const signer = await signerLoader({
    keystorePath,
    password,
    expectedAddress: context.executorDeploymentManifest.operatorAddress,
  });
  const queue = new FileExecutionQueue({
    statePath: path.join(chainDirectory, "pending-transactions.json"),
  });
  const outcomeStore = new FileExecutionOutcomeStore({
    directory: path.join(chainDirectory, "outcomes"),
  });
  const recorder = new FilePreparedExecutionIntentLog({
    logPath: path.join(outputDirectory, "prepared-intents.jsonl"),
  });
  await recorder.initialize();
  const feePolicy = auditedTransactionFeePolicyForChain(BigInt(context.chainId));
  const submitRpcClient = new HttpJsonRpcClient({
    url: submitRpcUrl,
    timeoutMs: positiveInteger(
      environment.EXECUTION_SUBMIT_TIMEOUT_MS,
      "EXECUTION_SUBMIT_TIMEOUT_MS",
      10_000,
    ),
  });
  return executionHandlerFactory({
    chainId: BigInt(context.chainId),
    queue,
    policyReader: new FileExecutionLaunchPolicy({
      policyPath: launchPolicyPath,
    }),
    outcomeStore,
    recorder,
    readRpcClient: context.executionRpcClient,
    signer,
    submitter: new RawTransactionRpcSubmitter({ rpcClient: submitRpcClient }),
    auditorForMarket: () => context.exactCandidateAuditor,
    feePolicyForMarket: () => feePolicy,
  });
}

export async function main(environment = process.env) {
  configureCanonicalExecutionNetwork({ environment });
  const { runCanonicalIchiShadow } = await import(
    "./collectCanonicalIchiShadow.js"
  );
  await runCanonicalIchiShadow({
    executionHandlerFactory: (context) =>
      createFileBackedExecutionHandler({ context, environment }),
  });
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();
