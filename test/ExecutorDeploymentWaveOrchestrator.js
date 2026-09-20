import { expect } from "chai";

import { advanceExecutorDeploymentWave } from "../src/app/services/executorDeploymentWaveOrchestrator.js";

const sender = "0x1000000000000000000000000000000000000001";
const owner = "0x2000000000000000000000000000000000000002";
const operator = "0x3000000000000000000000000000000000000003";
const executorAddress = "0x4000000000000000000000000000000000000004";
const runtimeHash = `0x${"11".repeat(32)}`;
const deploymentDataHash = `0x${"22".repeat(32)}`;

function wave() {
  const deployment = {
    marketId: "market",
    artifactName: "Executor",
    nonce: 7n,
    executorAddress,
    runtimeHash,
    deploymentDataHash,
  };
  return {
    chainId: 14,
    deployerAddress: sender,
    deployments: [deployment],
    manifest: {
      version: 1,
      chainId: 14,
      ownerAddress: owner,
      operatorAddress: operator,
      executors: [
        {
          marketId: deployment.marketId,
          artifactName: deployment.artifactName,
          executorAddress,
          runtimeHash,
          deploymentDataHash,
        },
      ],
    },
  };
}

function outcome() {
  return {
    version: 1,
    kind: "evm-transaction-outcome",
    actionKind: "executor-deployment",
    replacementKind: "original",
    status: "succeeded",
    chainId: "14",
    marketId: "market",
    nonce: "7",
    sender,
    executorAddress,
    runtimeHash,
    deploymentDataHash,
  };
}

describe("executor deployment wave orchestrator", function () {
  it("releases a manifest from a clear, fully successful durable wave", async function () {
    const planned = wave();
    const result = await advanceExecutorDeploymentWave({
      queue: { async entries() { return []; } },
      outcomeStore: { async readOutcomes() { return [outcome()]; } },
      wave: planned,
    });
    expect(result).to.deep.equal({
      phase: "manifest-ready",
      manifest: planned.manifest,
    });
  });

  it("will not start a new wave without an explicit signer and fee policy", async function () {
    let failure = null;
    try {
      await advanceExecutorDeploymentWave({
        queue: { async entries() { return []; } },
        outcomeStore: { async readOutcomes() { return []; } },
        readRpcClient: { async request() {} },
        submitter: { async submitRawTransaction() {} },
        wave: wave(),
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal("signer must implement signTransaction");
  });

  it("resubmits one reconciled uncertain head without rebuilding the wave", async function () {
    const operationId = `0x${"44".repeat(32)}`;
    const queue = { async entries() { return [{ operationId }]; } };
    const submitter = { async submitRawTransaction() {} };
    const result = await advanceExecutorDeploymentWave({
      queue,
      outcomeStore: { async readOutcomes() { return []; } },
      readRpcClient: { async request() {} },
      submitter,
      wave: wave(),
      async reconcileQueue(input) {
        expect(input).to.include({ queue });
        return {
          resolved: false,
          phase: "resubmittable",
          operationId,
          submissionAttempts: 1,
        };
      },
      async resubmitQueueHead(input) {
        expect(input).to.include({
          queue,
          submitter,
          operationId,
          expectedSubmissionAttempts: 1,
        });
        return { transactionHash: operationId };
      },
    });
    expect(result).to.deep.equal({
      phase: "resubmitted",
      resumed: true,
      transactionHashes: [operationId],
    });
  });
});
