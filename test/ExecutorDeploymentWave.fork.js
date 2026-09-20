import fs from "node:fs";

import { expect } from "chai";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Wallet, keccak256 } from "ethers";
import { network } from "hardhat";

import { RawTransactionRpcSubmitter } from "../src/adapters/evm/rawTransactionRpcSubmitter.js";
import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import {
  jsonExecutorDeploymentWave,
  parseExecutorDeploymentWave,
} from "../src/app/services/executorDeploymentWave.js";
import { advanceExecutorDeploymentWave } from "../src/app/services/executorDeploymentWaveOrchestrator.js";
import { planExecutorDeploymentWave } from "../src/app/services/planExecutorDeploymentWave.js";
import { reviewedExecutorDeploymentPlans } from "../src/app/services/reviewedExecutorDeploymentPlans.js";

const { ethers } = await network.create();
const DEPLOYER_PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

describe("executor deployment wave on the Base fork", function () {
  let directory;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "deployment-wave-fork-"));
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("plans, signs, submits, reconciles, and releases one real executor", async function () {
    const deployer = new Wallet(DEPLOYER_PRIVATE_KEY);
    const [, operator] = await ethers.getSigners();
    const plan = reviewedExecutorDeploymentPlans(8_453)[0];
    const artifact = JSON.parse(
      fs.readFileSync(
        `artifacts/contracts/${plan.artifactName}.sol/${plan.artifactName}.json`,
      ),
    );
    const rpcClient = {
      request(method, params = []) {
        return ethers.provider.send(method, params);
      },
    };
    const wave = parseExecutorDeploymentWave(
      jsonExecutorDeploymentWave(
        await planExecutorDeploymentWave({
          rpcClient,
          chainId: 8_453,
          plans: [plan],
          artifacts: { [plan.artifactName]: artifact },
          ownerAddress: deployer.address,
          operatorAddress: operator.address,
          deployerAddress: deployer.address,
        }),
      ),
      8_453,
    );
    const queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    const outcomeStore = new FileExecutionOutcomeStore({
      directory: path.join(directory, "outcomes"),
    });
    const submitter = new RawTransactionRpcSubmitter({ rpcClient });
    const latest = await ethers.provider.getBlock("latest");
    const baseFeePerGas = latest.baseFeePerGas;
    expect(baseFeePerGas === null).to.equal(false);
    const options = {
      queue,
      outcomeStore,
      readRpcClient: rpcClient,
      submitter,
      wave,
      signer: deployer,
      feePolicy: {
        mode: "eip1559",
        maxFeePerGasWei: baseFeePerGas + 1_000_000_000n,
        maxPriorityFeePerGasWei: 1_000_000n,
      },
      additionalNetworkFeeReserveWei: 0n,
      requiredConfirmations: 1,
      maximumReplacementScanBlocks: 32,
      maximumConcurrentChecks: 1,
    };

    const submitted = await advanceExecutorDeploymentWave(options);
    expect(submitted.phase).to.equal("submitted");
    expect(submitted.transactionHashes).to.have.length(1);
    expect((await queue.pending()).phase).to.equal("submitted");

    const finalized = await advanceExecutorDeploymentWave({
      ...options,
      signer: null,
      feePolicy: null,
    });
    expect(finalized).to.deep.equal({
      phase: "manifest-ready",
      manifest: wave.manifest,
    });
    expect(await queue.entries()).to.deep.equal([]);
    expect(await outcomeStore.readOutcomes()).to.have.length(1);
    expect(
      keccak256(await ethers.provider.getCode(wave.deployments[0].executorAddress)),
    ).to.equal(wave.deployments[0].runtimeHash);
  });
});
