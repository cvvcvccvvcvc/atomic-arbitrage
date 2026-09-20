import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  loadEncryptedJsonExecutionSigner,
  readPrivateExecutionPassword,
} from "../src/adapters/evm/encryptedJsonExecutionSigner.js";
import { RawTransactionRpcSubmitter } from "../src/adapters/evm/rawTransactionRpcSubmitter.js";
import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import {
  executorDeploymentWaveHash,
  parseExecutorDeploymentWave,
} from "../src/app/services/executorDeploymentWave.js";
import { advanceExecutorDeploymentWave } from "../src/app/services/executorDeploymentWaveOrchestrator.js";

const HASH = /^0x[0-9a-f]{64}$/iu;

function required(environment, name, { absolute = false } = {}) {
  const value = environment[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  if (absolute && !path.isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

function positiveInteger(environment, name, fallback = undefined) {
  const raw = environment[name] ?? fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function unsignedBigInt(environment, name) {
  let value;
  try {
    value = BigInt(required(environment, name));
  } catch (error) {
    throw new TypeError(`${name} must be a non-negative integer`, { cause: error });
  }
  if (value < 0n) throw new TypeError(`${name} must be non-negative`);
  return value;
}

function positiveBigInt(environment, name) {
  const value = unsignedBigInt(environment, name);
  if (value === 0n) throw new TypeError(`${name} must be positive`);
  return value;
}

export function deploymentFeePolicyFromEnvironment(environment) {
  const mode = required(environment, "DEPLOYMENT_FEE_MODE");
  if (mode === "legacy") {
    return Object.freeze({
      mode,
      gasPriceWei: positiveBigInt(environment, "DEPLOYMENT_GAS_PRICE_WEI"),
    });
  }
  if (mode !== "eip1559") {
    throw new Error("DEPLOYMENT_FEE_MODE must be legacy or eip1559");
  }
  return Object.freeze({
    mode,
    maxFeePerGasWei: positiveBigInt(
      environment,
      "DEPLOYMENT_MAX_FEE_PER_GAS_WEI",
    ),
    maxPriorityFeePerGasWei: unsignedBigInt(
      environment,
      "DEPLOYMENT_MAX_PRIORITY_FEE_PER_GAS_WEI",
    ),
  });
}

async function privateDirectory(directory) {
  if (!path.isAbsolute(directory)) {
    throw new TypeError("deployment state directory must be absolute");
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const metadata = await stat(directory);
  if (!metadata.isDirectory() || (metadata.mode & 0o077) !== 0) {
    throw new Error("deployment state directory must have mode 0700");
  }
  return directory;
}

async function readPrivateJson(file, label) {
  const [encoded, metadata] = await Promise.all([readFile(file, "utf8"), stat(file)]);
  if (!metadata.isFile() || (metadata.mode & 0o077) !== 0) {
    throw new Error(`${label} must be a private mode-0600 file`);
  }
  return JSON.parse(encoded);
}

async function writeManifest(file, manifest) {
  const parent = await privateDirectory(path.dirname(file));
  const encoded = `${JSON.stringify(manifest, null, 2)}\n`;
  try {
    await writeFile(file, encoded, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const [existing, metadata] = await Promise.all([readFile(file, "utf8"), stat(file)]);
    if (!metadata.isFile() || (metadata.mode & 0o077) !== 0 || existing !== encoded) {
      throw new Error("existing deployment manifest differs or is exposed");
    }
  }
  return parent;
}

export async function main(
  environment = process.env,
  {
    rpcClientFactory = (url, timeoutMs) =>
      new HttpJsonRpcClient({ url, timeoutMs }),
    signerLoader = loadEncryptedJsonExecutionSigner,
    advance = advanceExecutorDeploymentWave,
  } = {},
) {
  const chainId = positiveInteger(environment, "DEPLOYMENT_CHAIN_ID");
  const waveFile = required(environment, "DEPLOYMENT_WAVE_FILE", {
    absolute: true,
  });
  const wave = parseExecutorDeploymentWave(
    await readPrivateJson(waveFile, "deployment wave"),
    chainId,
  );
  const waveHash = executorDeploymentWaveHash(wave);
  const approvedHash = required(environment, "DEPLOYMENT_APPROVED_WAVE_HASH");
  if (!HASH.test(approvedHash) || approvedHash.toLowerCase() !== waveHash) {
    throw new Error("DEPLOYMENT_APPROVED_WAVE_HASH does not match this wave");
  }
  const stateRoot = required(environment, "DEPLOYMENT_STATE_DIRECTORY", {
    absolute: true,
  });
  const waveDirectory = await privateDirectory(
    path.join(stateRoot, `chain-${chainId}`, `wave-${waveHash.slice(2)}`),
  );
  const queue = new FileExecutionQueue({
    statePath: path.join(waveDirectory, "pending-transactions.json"),
  });
  const outcomeStore = new FileExecutionOutcomeStore({
    directory: path.join(waveDirectory, "outcomes"),
  });
  const existingQueue = await queue.entries();
  const existingOutcomes = await outcomeStore.readOutcomes();
  const needsNetwork = existingQueue.length > 0 || existingOutcomes.length === 0;
  let readRpcClient = null;
  let submitter = null;
  if (needsNetwork) {
    const timeoutMs = positiveInteger(
      environment,
      "DEPLOYMENT_RPC_TIMEOUT_MS",
      "30000",
    );
    readRpcClient = rpcClientFactory(
      required(environment, "DEPLOYMENT_READ_RPC_URL"),
      timeoutMs,
    );
    const submitRpcClient = rpcClientFactory(
      required(environment, "DEPLOYMENT_SUBMIT_RPC_URL"),
      timeoutMs,
    );
    submitter = new RawTransactionRpcSubmitter({ rpcClient: submitRpcClient });
  }
  let signer = null;
  let feePolicy = null;
  const isNewWave = existingQueue.length === 0 && existingOutcomes.length === 0;
  if (isNewWave) {
    const password = await readPrivateExecutionPassword({
      passwordPath: required(environment, "DEPLOYMENT_KEYSTORE_PASSWORD_FILE", {
        absolute: true,
      }),
    });
    signer = await signerLoader({
      keystorePath: required(environment, "DEPLOYMENT_KEYSTORE_FILE", {
        absolute: true,
      }),
      password,
      expectedAddress: wave.deployerAddress,
    });
    feePolicy = deploymentFeePolicyFromEnvironment(environment);
  }
  const result = await advance({
    queue,
    outcomeStore,
    readRpcClient,
    submitter,
    wave,
    signer,
    feePolicy,
    additionalNetworkFeeReserveWei: isNewWave
      ? unsignedBigInt(
          environment,
          "DEPLOYMENT_ADDITIONAL_NETWORK_FEE_RESERVE_WEI",
        )
      : 0n,
    requiredConfirmations: isNewWave
      ? positiveInteger(environment, "DEPLOYMENT_REQUIRED_CONFIRMATIONS")
      : undefined,
    maximumReplacementScanBlocks: isNewWave
      ? positiveInteger(
          environment,
          "DEPLOYMENT_MAXIMUM_REPLACEMENT_SCAN_BLOCKS",
        )
      : undefined,
    maximumConcurrentChecks: isNewWave
      ? positiveInteger(
          environment,
          "DEPLOYMENT_MAXIMUM_CONCURRENT_CHECKS",
          "4",
        )
      : 4,
  });
  let manifestFile = null;
  if (result.phase === "manifest-ready") {
    manifestFile = required(environment, "DEPLOYMENT_MANIFEST_OUTPUT_FILE", {
      absolute: true,
    });
    await writeManifest(manifestFile, result.manifest);
  }
  const summary = Object.freeze({
    chainId,
    waveHash,
    phase: result.phase,
    transactionCount: result.transactionHashes?.length ?? 0,
    manifestFile,
  });
  console.log(JSON.stringify(summary));
  return summary;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();
