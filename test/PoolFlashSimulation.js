import fs from "node:fs";

import { expect } from "chai";
import { Interface, getCreateAddress, zeroPadValue } from "ethers";

import { JsonRpcError } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  estimateTransientPoolFlashExecution,
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../src/adapters/evm/simulateTransientPoolFlashExecutor.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";

const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);
const iface = new Interface(artifact.abi);
const operator = "0x1000000000000000000000000000000000000001";
const executorAddress = getCreateAddress({ from: operator, nonce: 0 });
const configuration = flareExecutorConfiguration(
  FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"],
);
const runtimeCode = "0x60006000f3";
const block = "0x42";

function preparedRpc() {
  const requests = [];
  return {
    requests,
    client: {
      async request(method, params) {
        requests.push({ method, params });
        if (method === "eth_getCode") return "0x";
        if (method === "eth_call" && params[0].to === undefined) {
          return runtimeCode;
        }
        if (method === "eth_call") {
          return iface.encodeFunctionResult("operator", [operator]);
        }
        throw new Error(`unexpected method ${method}`);
      },
    },
  };
}

describe("transient pool-flash simulation", function () {
  it("prepares immutable runtime and validates the transient operator slot", async function () {
    const rpc = preparedRpc();
    let clock = 10;
    const prepared = await prepareTransientPoolFlashExecutor({
      rpcClient: rpc.client,
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
      now: () => (clock += 5),
    });

    expect(prepared).to.include({
      blockParameter: block,
      operator,
      executorAddress,
      runtimeCode,
      preparationLatencyMs: 5,
    });
    expect(rpc.requests.map(({ method }) => method).sort()).to.deep.equal([
      "eth_call",
      "eth_call",
      "eth_getCode",
    ]);
    const validation = rpc.requests.find(
      ({ method, params }) => method === "eth_call" && params[0].to,
    );
    expect(validation.params[2][executorAddress].code).to.equal(runtimeCode);
    expect(
      validation.params[2][executorAddress].stateDiff[zeroPadValue("0x01", 32)],
    ).to.equal(zeroPadValue(operator, 32));
  });

  it("estimates gas first and then reads exact token profit", async function () {
    const rpc = preparedRpc();
    const prepared = await prepareTransientPoolFlashExecutor({
      rpcClient: rpc.client,
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });
    const requests = [];
    let clock = 100;
    const executionRpc = {
      async request(method, params) {
        requests.push({ method, params });
        clock += 7;
        if (method === "eth_estimateGas") return "0x17f409";
        if (method === "eth_call") {
          return iface.encodeFunctionResult("executeFlash", [179n]);
        }
        throw new Error(`unexpected method ${method}`);
      },
    };
    const common = {
      rpcClient: executionRpc,
      prepared,
      amount: 2_260_000n,
      primarySharePpm: 1_000_000,
      minimumProfit: 1n,
      deadline: 2_000_000_000n,
      now: () => clock,
    };

    const estimate = await estimateTransientPoolFlashExecution(common);
    const simulation = await simulateTransientPoolFlashExecution(common);

    expect(estimate).to.include({
      executable: true,
      executionGas: 1_569_801n,
      rpcLatencyMs: 7,
    });
    expect(simulation).to.include({
      executable: true,
      profit: 179n,
      rpcLatencyMs: 7,
    });
    expect(requests.map(({ method }) => method)).to.deep.equal([
      "eth_estimateGas",
      "eth_call",
    ]);
    expect(requests[0].params[1]).to.equal(block);
    expect(requests[0].params[2]).to.equal(prepared.stateOverrides);
  });

  it("returns a decoded contract rejection but propagates provider failures", async function () {
    const rpc = preparedRpc();
    const prepared = await prepareTransientPoolFlashExecutor({
      rpcClient: rpc.client,
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });
    const revert = iface.encodeErrorResult("Unprofitable", [1_001n, 999n]);
    const rejected = await estimateTransientPoolFlashExecution({
      rpcClient: {
        async request() {
          throw new JsonRpcError("execution reverted", {
            code: 3,
            data: revert,
          });
        },
      },
      prepared,
      amount: 1_000n,
      primarySharePpm: 1_000_000,
      deadline: 2_000_000_000n,
    });
    expect(rejected.executable).to.equal(false);
    expect(rejected.revert).to.deep.include({
      name: "Unprofitable",
      args: ["1001", "999"],
    });

    let failure;
    try {
      await estimateTransientPoolFlashExecution({
        rpcClient: {
          async request() {
            throw new JsonRpcError("rate limited", { code: -32005 });
          },
        },
        prepared,
        amount: 1_000n,
        primarySharePpm: 1_000_000,
        deadline: 2_000_000_000n,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(JsonRpcError);
    expect(failure.message).to.equal("rate limited");
  });

  it("decodes providers that embed revert output only in the error message", async function () {
    const prepared = await prepareTransientPoolFlashExecutor({
      rpcClient: preparedRpc().client,
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });
    const revert = new Interface(["error Error(string)"]).encodeErrorResult(
      "Error",
      ["DTL"],
    );
    const rejected = await estimateTransientPoolFlashExecution({
      rpcClient: {
        async request() {
          throw new JsonRpcError(
            `Failed to estimate gas: RevertError { output: Some(${revert}) }`,
            { code: -32603 },
          );
        },
      },
      prepared,
      amount: 1_000n,
      primarySharePpm: 1_000_000,
      deadline: 2_000_000_000n,
    });

    expect(rejected).to.deep.include({
      executable: false,
      revert: {
        name: "Error",
        selector: revert.slice(0, 10),
        args: ["DTL"],
        message: `Failed to estimate gas: RevertError { output: Some(${revert}) }`,
      },
    });
  });

  it("treats a revert without return data as a classified rejection", async function () {
    const prepared = await prepareTransientPoolFlashExecutor({
      rpcClient: preparedRpc().client,
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });

    // Sonic-style: JSON-RPC code 3, no data field at all
    const noData = await estimateTransientPoolFlashExecution({
      rpcClient: {
        async request() {
          throw new JsonRpcError("execution reverted", { code: 3 });
        },
      },
      prepared,
      amount: 1_000n,
      primarySharePpm: 1_000_000,
      deadline: 2_000_000_000n,
    });
    expect(noData.executable).to.equal(false);
    expect(noData.revert).to.include({ name: null, selector: "0x" });

    // Same behavior for eth_call path
    const noDataCall = await simulateTransientPoolFlashExecution({
      rpcClient: {
        async request() {
          throw new JsonRpcError("execution reverted", { code: 3 });
        },
      },
      prepared,
      amount: 1_000n,
      primarySharePpm: 1_000_000,
      deadline: 2_000_000_000n,
    });
    expect(noDataCall.executable).to.equal(false);
    expect(noDataCall.profit).to.equal(null);
  });

  it("fails closed when the synthetic executor address is occupied", async function () {
    const rpc = preparedRpc();
    rpc.client.request = async (method, params) => {
      rpc.requests.push({ method, params });
      if (method === "eth_getCode") return "0x6000";
      if (method === "eth_call" && params[0].to === undefined) return runtimeCode;
      throw new Error(`unexpected method ${method}`);
    };
    let failure;
    try {
      await prepareTransientPoolFlashExecutor({
        rpcClient: rpc.client,
        executorArtifact: artifact,
        configuration,
        blockParameter: block,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure.message).to.equal(
      "transient executor address already contains code",
    );
  });
});
