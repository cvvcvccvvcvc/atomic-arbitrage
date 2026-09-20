import { expect } from "chai";

import { finalizeExecutorDeploymentManifest } from "../src/app/services/finalizeExecutorDeploymentManifest.js";

const sender = "0x1000000000000000000000000000000000000001";
const owner = "0x2000000000000000000000000000000000000002";
const operator = "0x3000000000000000000000000000000000000003";
const executor = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
const hash = (byte) => `0x${byte.repeat(64)}`;

function wave() {
  const deployments = [
    {
      marketId: "first",
      artifactName: "Executor",
      nonce: 7n,
      executorAddress: executor(4),
      runtimeHash: hash("1"),
      deploymentDataHash: hash("2"),
    },
    {
      marketId: "second",
      artifactName: "Executor",
      nonce: 8n,
      executorAddress: executor(5),
      runtimeHash: hash("3"),
      deploymentDataHash: hash("4"),
    },
  ];
  return {
    chainId: 14,
    deployerAddress: sender,
    deployments,
    manifest: {
      version: 1,
      chainId: 14,
      ownerAddress: owner,
      operatorAddress: operator,
      executors: deployments.map((deployment) => ({
        marketId: deployment.marketId,
        artifactName: deployment.artifactName,
        executorAddress: deployment.executorAddress,
        runtimeHash: deployment.runtimeHash,
        deploymentDataHash: deployment.deploymentDataHash,
      })),
    },
  };
}

function outcomes(status = "succeeded") {
  return wave().deployments.map((deployment) => ({
    version: 1,
    kind: "evm-transaction-outcome",
    actionKind: "executor-deployment",
    replacementKind: "original",
    status,
    chainId: "14",
    marketId: deployment.marketId,
    nonce: deployment.nonce.toString(),
    sender,
    executorAddress: deployment.executorAddress,
    runtimeHash: deployment.runtimeHash,
    deploymentDataHash: deployment.deploymentDataHash,
  }));
}

describe("finalize executor deployment manifest", function () {
  it("releases only the exact fully successful manifest", function () {
    const planned = wave();
    expect(
      finalizeExecutorDeploymentManifest({
        wave: planned,
        pendingTransactions: [],
        outcomes: outcomes().reverse(),
      }),
    ).to.equal(planned.manifest);
  });

  it("rejects pending, missing, reverted, or changed deployment evidence", function () {
    const planned = wave();
    expect(() =>
      finalizeExecutorDeploymentManifest({
        wave: planned,
        pendingTransactions: [{}],
        outcomes: outcomes(),
      }),
    ).to.throw("queue is not fully reconciled");
    expect(() =>
      finalizeExecutorDeploymentManifest({
        wave: planned,
        pendingTransactions: [],
        outcomes: outcomes().slice(0, 1),
      }),
    ).to.throw("missing deployment outcome for second");
    expect(() =>
      finalizeExecutorDeploymentManifest({
        wave: planned,
        pendingTransactions: [],
        outcomes: outcomes("reverted"),
      }),
    ).to.throw("deployment first did not succeed");
    const changed = outcomes();
    changed[0] = { ...changed[0], runtimeHash: hash("9") };
    expect(() =>
      finalizeExecutorDeploymentManifest({
        wave: planned,
        pendingTransactions: [],
        outcomes: changed,
      }),
    ).to.throw("deployment outcome changed for first");
  });
});
