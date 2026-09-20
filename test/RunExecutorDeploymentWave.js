import { expect } from "chai";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { getCreateAddress, keccak256 } from "ethers";

import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import {
  executorDeploymentWaveHash,
  parseExecutorDeploymentWave,
} from "../src/app/services/executorDeploymentWave.js";
import { main } from "../scripts/runExecutorDeploymentWave.js";

const deployerAddress = "0x5000000000000000000000000000000000000005";
const ownerAddress = "0x3000000000000000000000000000000000000003";
const operatorAddress = "0x4000000000000000000000000000000000000004";
const runtimeHash = `0x${"11".repeat(32)}`;
const data = "0x6000";

function encodedWave() {
  const executorAddress = getCreateAddress({ from: deployerAddress, nonce: 7 });
  const deployment = {
    marketId: "market",
    artifactName: "Executor",
    nonce: "7",
    executorAddress,
    runtimeHash,
    deploymentDataHash: keccak256(data),
    estimatedGas: "100000",
    gasLimit: "120000",
    transaction: {
      chainId: "14",
      nonce: 7,
      gasLimit: "120000",
      to: null,
      value: "0",
      data,
    },
  };
  return {
    version: 1,
    chainId: 14,
    blockNumber: 100,
    blockHash: `0x${"22".repeat(32)}`,
    blockGasLimit: "2000000",
    ownerAddress,
    operatorAddress,
    deployerAddress,
    startingNonce: "7",
    totalEstimatedGas: "100000",
    totalGasLimit: "120000",
    deployments: [deployment],
    manifest: {
      version: 1,
      chainId: 14,
      ownerAddress,
      operatorAddress,
      executors: [
        {
          marketId: deployment.marketId,
          artifactName: deployment.artifactName,
          executorAddress,
          runtimeHash,
          deploymentDataHash: deployment.deploymentDataHash,
        },
      ],
    },
  };
}

describe("run executor deployment wave", function () {
  let directory;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "run-deployment-wave-"));
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("releases a finalized manifest without loading a key or requiring RPC", async function () {
    const rawWave = encodedWave();
    const parsed = parseExecutorDeploymentWave(rawWave, 14);
    const waveHash = executorDeploymentWaveHash(parsed);
    const waveFile = path.join(directory, "wave.json");
    const stateRoot = path.join(directory, "state");
    const waveDirectory = path.join(
      stateRoot,
      "chain-14",
      `wave-${waveHash.slice(2)}`,
    );
    const manifestFile = path.join(directory, "release", "manifest.json");
    await writeFile(waveFile, JSON.stringify(rawWave), { mode: 0o600 });
    await mkdir(waveDirectory, { recursive: true, mode: 0o700 });
    const store = new FileExecutionOutcomeStore({
      directory: path.join(waveDirectory, "outcomes"),
    });
    const deployment = parsed.deployments[0];
    await store.recordOutcome({
      version: 1,
      kind: "evm-transaction-outcome",
      operationId: `0x${"33".repeat(32)}`,
      actionKind: "executor-deployment",
      replacementKind: "original",
      status: "succeeded",
      chainId: "14",
      marketId: deployment.marketId,
      nonce: "7",
      blockNumber: 101,
      sender: deployerAddress,
      executorAddress: deployment.executorAddress,
      runtimeHash,
      deploymentDataHash: deployment.deploymentDataHash,
    });

    const summary = await main({
      DEPLOYMENT_CHAIN_ID: "14",
      DEPLOYMENT_WAVE_FILE: waveFile,
      DEPLOYMENT_APPROVED_WAVE_HASH: waveHash,
      DEPLOYMENT_STATE_DIRECTORY: stateRoot,
      DEPLOYMENT_MANIFEST_OUTPUT_FILE: manifestFile,
    });

    expect(summary).to.deep.equal({
      chainId: 14,
      waveHash,
      phase: "manifest-ready",
      transactionCount: 0,
      manifestFile,
    });
    expect(JSON.parse(await readFile(manifestFile, "utf8"))).to.deep.equal(
      rawWave.manifest,
    );
    expect((await stat(manifestFile)).mode & 0o077).to.equal(0);
  });

  it("rejects a changed or exposed wave before deployment state advances", async function () {
    const rawWave = encodedWave();
    const waveFile = path.join(directory, "wave.json");
    await writeFile(waveFile, JSON.stringify(rawWave), { mode: 0o600 });
    const environment = {
      DEPLOYMENT_CHAIN_ID: "14",
      DEPLOYMENT_WAVE_FILE: waveFile,
      DEPLOYMENT_APPROVED_WAVE_HASH: `0x${"44".repeat(32)}`,
      DEPLOYMENT_STATE_DIRECTORY: path.join(directory, "state"),
    };
    let failure = null;
    try {
      await main(environment);
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "DEPLOYMENT_APPROVED_WAVE_HASH does not match this wave",
    );

    await chmod(waveFile, 0o644);
    failure = null;
    try {
      await main({
        ...environment,
        DEPLOYMENT_APPROVED_WAVE_HASH: executorDeploymentWaveHash(
          parseExecutorDeploymentWave(rawWave, 14),
        ),
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "deployment wave must be a private mode-0600 file",
    );
  });
});
