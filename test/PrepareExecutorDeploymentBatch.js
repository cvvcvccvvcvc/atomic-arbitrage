import fs from "node:fs";

import { expect } from "chai";
import { Interface, keccak256 } from "ethers";

import { conservativeCitreaL1DiffSize } from "../src/adapters/evm/estimateCitreaTransientPoolFlashExecution.js";
import { parseExecutorDeploymentWave } from "../src/app/services/executorDeploymentWave.js";
import { planExecutorDeploymentWave } from "../src/app/services/planExecutorDeploymentWave.js";
import { prepareExecutorDeploymentBatch } from "../src/app/services/prepareExecutorDeploymentBatch.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";

const artifactName = "AtomicIchiPoolFlashExecutor";
const artifact = JSON.parse(
  fs.readFileSync(`artifacts/contracts/${artifactName}.sol/${artifactName}.json`),
);
const ownerAddress = "0x3000000000000000000000000000000000000003";
const operatorAddress = "0x4000000000000000000000000000000000000004";
const deployerAddress = "0x5000000000000000000000000000000000000005";
const blockHash = `0x${"11".repeat(32)}`;
const runtimeCode = "0x60006000f3";
const oracle = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);
const multicall = new Interface([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
]);

function plans() {
  return ["flare-usdt0-wflr", "flare-wflr-usdt0"].map((marketId) => ({
    chainId: 14,
    marketId,
    artifactName,
    configuration: flareExecutorConfiguration(FLARE_REVIEW_MARKETS_BY_ID[marketId]),
  }));
}

function rpc({
  nonce = "0x7",
  balance = "0x3b9aca00",
  runtime = runtimeCode,
  chainId = "0xe",
  opStackFeeBounds = false,
  citreaFeeRate = null,
  traceRuntime = runtimeCode,
  onRequest = () => {},
} = {}) {
  return {
    async request(method, params = []) {
      onRequest(method, params);
      if (method === "eth_chainId") return chainId;
      if (method === "eth_getBlockByNumber") {
        return {
          number: "0x64",
          hash: blockHash,
          gasLimit: "0x1e8480",
          baseFeePerGas: "0x2",
          ...(citreaFeeRate === null ? {} : { l1FeeRate: citreaFeeRate }),
        };
      }
      if (method === "eth_getTransactionCount") return nonce;
      if (method === "eth_getBalance") return balance;
      if (method === "eth_getCode") return "0x";
      if (method === "eth_call") {
        if (params[0].to?.toLowerCase() ===
            "0xca11bde05977b3631167028862be2a173976ca11") {
          expect(opStackFeeBounds).to.equal(true);
          expect(params[1]).to.equal("0x64");
          const [calls] = multicall.decodeFunctionData("aggregate3", params[0].data);
          expect(calls).to.have.length(2);
          expect(oracle.decodeFunctionData("getL1FeeUpperBound", calls[0].callData)[0]).to.be.greaterThan(0n);
          expect(oracle.decodeFunctionData("getOperatorFee", calls[1].callData)[0]).to.be.greaterThan(0n);
          return multicall.encodeFunctionResult("aggregate3", [[
            { success: true, returnData: oracle.encodeFunctionResult("getL1FeeUpperBound", [100n]) },
            { success: true, returnData: oracle.encodeFunctionResult("getOperatorFee", [20n]) },
          ]]);
        }
        return runtime;
      }
      if (method === "eth_estimateGas") return "0x186a0";
      if (method === "debug_traceCall") {
        return {
          callTracer: { gasUsed: "0x186a0", output: traceRuntime },
          prestateTracer: {
            [deployerAddress]: { storage: {} },
            [ownerAddress]: { storage: { "0x1": "0x2" } },
          },
        };
      }
      throw new Error(`unexpected method ${method}`);
    },
  };
}

async function wave() {
  return planExecutorDeploymentWave({
    rpcClient: rpc(),
    chainId: 14,
    plans: plans(),
    artifacts: { [artifactName]: artifact },
    ownerAddress,
    operatorAddress,
    deployerAddress,
  });
}

async function expectFailure(action, message) {
  let failure = null;
  try {
    await action();
  } catch (error) {
    failure = error;
  }
  expect(failure?.message).to.include(message);
}

describe("prepare executor deployment batch", function () {
  it("revalidates and freezes the whole unsigned deployment wave", async function () {
    const planned = parseExecutorDeploymentWave(await wave(), 14);
    const observed = [];
    const result = await prepareExecutorDeploymentBatch({
      rpcClient: rpc({
        onRequest(method, params) {
          observed.push({ method, params });
        },
      }),
      wave: planned,
      feePolicy: {
        mode: "eip1559",
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      },
      additionalNetworkFeeReserveWei: 20n,
      requiredConfirmations: 3,
      maximumReplacementScanBlocks: 128,
    });

    expect(result).to.include({
      chainId: 14n,
      sender: deployerAddress,
      preparationBlockNumber: 100,
      preparationBlockHash: blockHash,
      maximumGasCostWei: 2_400_020n,
    });
    expect(result.entries).to.have.length(2);
    expect(result.entries[0]).to.include({
      kind: "executor-deployment",
      nonce: 7n,
      requiredConfirmations: 3,
      maximumReplacementScanBlocks: 128,
    });
    expect(result.entries[0].unsignedTransactionHash).to.equal(
      keccak256(result.entries[0].unsignedSerialized),
    );
    expect(
      observed
        .filter(({ method }) =>
          ["eth_getCode", "eth_call", "eth_estimateGas"].includes(method),
        )
        .every(({ params }) => params.at(-1) === "0x64"),
    ).to.equal(true);
  });

  it("fails before signing when nonce, runtime, or balance changed", async function () {
    const planned = parseExecutorDeploymentWave(await wave(), 14);
    const prepare = (client) =>
      prepareExecutorDeploymentBatch({
        rpcClient: client,
        wave: planned,
        feePolicy: {
          mode: "eip1559",
          maxFeePerGasWei: 10n,
          maxPriorityFeePerGasWei: 1n,
        },
        requiredConfirmations: 3,
        maximumReplacementScanBlocks: 128,
      });

    await expectFailure(
      () => prepare(rpc({ nonce: "0x8" })),
      "deployment nonce changed",
    );
    await expectFailure(
      () => prepare(rpc({ runtime: "0x6001" })),
      "deployment runtime changed",
    );
    await expectFailure(
      () => prepare(rpc({ balance: "0x1" })),
      "insufficient deployer balance",
    );
  });

  it("reserves OP Stack L1 and operator fees for every deployment", async function () {
    const planned = parseExecutorDeploymentWave(await wave(), 14);
    const baseWave = {
      ...planned,
      chainId: 8453,
      deployments: planned.deployments.map((deployment) => ({
        ...deployment,
        transaction: { ...deployment.transaction, chainId: 8453n },
      })),
    };
    const prepare = (balance) => prepareExecutorDeploymentBatch({
      rpcClient: rpc({ chainId: "0x2105", balance, opStackFeeBounds: true }),
      wave: baseWave,
      feePolicy: {
        mode: "eip1559",
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      },
      requiredConfirmations: 3,
      maximumReplacementScanBlocks: 128,
    });

    const prepared = await prepare("0x3b9aca00");
    expect(prepared.automaticNetworkFeeReserveWei).to.equal(240n);
    expect(prepared.maximumGasCostWei).to.equal(2_400_240n);
    await expectFailure(
      () => prepare(`0x${2_400_200n.toString(16)}`),
      "insufficient deployer balance",
    );
  });

  it("reserves traced Citrea state-diff fees before a deployment wave", async function () {
    const planned = parseExecutorDeploymentWave(await wave(), 14);
    const citreaWave = {
      ...planned,
      chainId: 4114,
      deployments: planned.deployments.map((deployment) => ({
        ...deployment,
        transaction: { ...deployment.transaction, chainId: 4114n },
      })),
    };
    const observed = [];
    const prepare = (balance, traceRuntime = runtimeCode) =>
      prepareExecutorDeploymentBatch({
        rpcClient: rpc({
          chainId: "0x1012",
          balance,
          citreaFeeRate: "0xa",
          traceRuntime,
          onRequest(method, params) {
            if (method === "debug_traceCall") observed.push(params);
          },
        }),
        wave: citreaWave,
        feePolicy: {
          mode: "eip1559",
          maxFeePerGasWei: 10n,
          maxPriorityFeePerGasWei: 1n,
        },
        requiredConfirmations: 2,
        maximumReplacementScanBlocks: 128,
      });
    const reservePerDeployment = conservativeCitreaL1DiffSize({
      accounts: 5n,
      storageSlots: 1n,
    }) * 10n;
    const maximumCost = 2_400_000n + 2n * reservePerDeployment;
    const prepared = await prepare("0x3b9aca00");
    expect(prepared.automaticNetworkFeeReserveWei).to.equal(2n * reservePerDeployment);
    expect(prepared.maximumGasCostWei).to.equal(maximumCost);
    expect(observed).to.have.length(2);
    expect(observed.every(([call, block, options]) =>
      call.gas === "0x1e8480" && block === "0x64" &&
      options.stateOverrides[deployerAddress].balance.startsWith("0x"),
    )).to.equal(true);
    await expectFailure(
      () => prepare(`0x${(maximumCost - 1n).toString(16)}`),
      "insufficient deployer balance",
    );
    await expectFailure(
      () => prepare("0x3b9aca00", "0x6001"),
      "different runtime code",
    );
  });
});
