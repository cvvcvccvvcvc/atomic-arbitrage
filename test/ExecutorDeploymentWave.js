import fs from "node:fs";

import { expect } from "chai";
import { getCreateAddress, keccak256 } from "ethers";

import {
  executorDeploymentWaveHash,
  jsonExecutorDeploymentWave,
  parseExecutorDeploymentWave,
} from "../src/app/services/executorDeploymentWave.js";
import { planExecutorDeploymentWave } from "../src/app/services/planExecutorDeploymentWave.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";

const artifactName = "AtomicIchiPoolFlashExecutor";
const artifact = JSON.parse(
  fs.readFileSync(
    `artifacts/contracts/${artifactName}.sol/${artifactName}.json`,
  ),
);
const ownerAddress = "0x3000000000000000000000000000000000000003";
const operatorAddress = "0x4000000000000000000000000000000000000004";
const deployerAddress = "0x5000000000000000000000000000000000000005";
const blockHash = `0x${"11".repeat(32)}`;
const runtimeCode = "0x60006000f3";

function plans() {
  return ["flare-usdt0-wflr", "flare-wflr-usdt0"].map((marketId) => ({
    chainId: 14,
    marketId,
    artifactName,
    configuration: flareExecutorConfiguration(
      FLARE_REVIEW_MARKETS_BY_ID[marketId],
    ),
  }));
}

function rpc({
  occupied = false,
  chainId = "0xe",
  blockGasLimit = "0x1e8480",
  estimatedGas = "0x186a0",
} = {}) {
  const requests = [];
  return {
    requests,
    client: {
      async request(method) {
        requests.push(method);
        if (method === "eth_chainId") return chainId;
        if (method === "eth_getBlockByNumber") {
          return { number: "0x64", hash: blockHash, gasLimit: blockGasLimit };
        }
        if (method === "eth_getTransactionCount") return "0x7";
        if (method === "eth_getCode") return occupied ? "0x6000" : "0x";
        if (method === "eth_call") return runtimeCode;
        if (method === "eth_estimateGas") return estimatedGas;
        throw new Error(`unexpected method ${method}`);
      },
    },
  };
}

describe("executor deployment wave", function () {
  it("freezes sequential unsigned deployments and their exact manifest", async function () {
    const transport = rpc();
    const wave = await planExecutorDeploymentWave({
      rpcClient: transport.client,
      chainId: 14,
      plans: plans(),
      artifacts: { [artifactName]: artifact },
      ownerAddress,
      operatorAddress,
      deployerAddress,
    });

    expect(wave).to.include({
      version: 1,
      chainId: 14,
      blockNumber: 100,
      blockHash,
      ownerAddress,
      operatorAddress,
      deployerAddress,
      startingNonce: 7n,
      blockGasLimit: 2_000_000n,
      totalEstimatedGas: 200_000n,
      totalGasLimit: 240_000n,
    });
    expect(wave.deployments.map(({ nonce }) => nonce)).to.deep.equal([7n, 8n]);
    expect(wave.deployments.map(({ executorAddress }) => executorAddress)).to.deep.equal([
      getCreateAddress({ from: deployerAddress, nonce: 7 }),
      getCreateAddress({ from: deployerAddress, nonce: 8 }),
    ]);
    expect(wave.deployments.every(({ runtimeHash }) => runtimeHash === keccak256(runtimeCode))).to.equal(true);
    expect(wave.manifest.executors).to.have.length(2);
    expect(transport.requests.filter((method) => method === "eth_call")).to.have.length(2);

    const parsed = parseExecutorDeploymentWave(
      jsonExecutorDeploymentWave(wave),
      14,
    );
    expect(parsed.deployments.map(({ nonce }) => nonce)).to.deep.equal([7n, 8n]);
    expect(parsed.manifest).to.deep.equal(wave.manifest);
    expect(executorDeploymentWaveHash(parsed)).to.match(/^0x[0-9a-f]{64}$/u);
  });

  it("rejects a persisted wave whose transaction or manifest changed", async function () {
    const wave = await planExecutorDeploymentWave({
      rpcClient: rpc().client,
      chainId: 14,
      plans: plans(),
      artifacts: { [artifactName]: artifact },
      ownerAddress,
      operatorAddress,
      deployerAddress,
    });
    const encoded = jsonExecutorDeploymentWave(wave);
    const changedTransaction = structuredClone(encoded);
    changedTransaction.deployments[0].transaction.data = "0x6000";
    expect(() => parseExecutorDeploymentWave(changedTransaction, 14)).to.throw(
      "transaction data changed",
    );

    const changedManifest = structuredClone(encoded);
    changedManifest.manifest.executors[0].runtimeHash = `0x${"22".repeat(32)}`;
    expect(() => parseExecutorDeploymentWave(changedManifest, 14)).to.throw(
      "deployment manifest changed",
    );
  });

  it("caps the buffer at the network block gas limit", async function () {
    const wave = await planExecutorDeploymentWave({
      rpcClient: rpc({
        blockGasLimit: "0x1e8480",
        estimatedGas: "0x1d4c00",
      }).client,
      chainId: 14,
      plans: plans().slice(0, 1),
      artifacts: { [artifactName]: artifact },
      ownerAddress,
      operatorAddress,
      deployerAddress,
    });

    expect(wave.deployments[0]).to.include({
      estimatedGas: 1_920_000n,
      gasLimit: 2_000_000n,
    });
  });

  it("fails on a wrong chain or occupied predicted address", async function () {
    for (const [transport, message] of [
      [rpc({ chainId: "0x1" }), "deployment RPC is connected to another chain"],
      [rpc({ occupied: true }), "predicted executor address is occupied"],
    ]) {
      let failure;
      try {
        await planExecutorDeploymentWave({
          rpcClient: transport.client,
          chainId: 14,
          plans: plans(),
          artifacts: { [artifactName]: artifact },
          ownerAddress,
          operatorAddress,
          deployerAddress,
        });
      } catch (error) {
        failure = error;
      }
      expect(failure.message).to.include(message);
    }
  });
});
