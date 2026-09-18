import fs from "node:fs";

import { expect } from "chai";
import { Interface, getCreateAddress } from "ethers";

import { JsonRpcError } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  estimateTransientMorphoV3Execution,
  prepareTransientMorphoV3Executor,
  simulateTransientMorphoV3Execution,
} from "../src/adapters/evm/simulateTransientMorphoV3Executor.js";

const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiMorphoV3Executor.sol/AtomicIchiMorphoV3Executor.json",
  ),
);
const iface = new Interface(artifact.abi);
const operator = "0x1000000000000000000000000000000000000001";
const executorAddress = getCreateAddress({ from: operator, nonce: 0 });
const runtimeCode = "0x60006000f3";
const block = "0x42";
const configuration = Object.freeze({
  expectedChainId: 1,
  expectedMorphoCodeHash: `0x${"11".repeat(32)}`,
  expectedExitPoolCodeHash: `0x${"22".repeat(32)}`,
  expectedExitRouterCodeHash: `0x${"33".repeat(32)}`,
  expectedSecondExitPoolCodeHash: `0x${"00".repeat(32)}`,
  expectedSecondExitRouterCodeHash: `0x${"00".repeat(32)}`,
  vaultAddress: "0x2000000000000000000000000000000000000002",
  depositTokenIndex: 1,
  entrySwap: false,
  exitProtocol: 0,
  expectedExitRouteKey: 500,
  exitIntermediateToken: "0x0000000000000000000000000000000000000000",
  secondExitProtocol: 0,
  expectedSecondExitRouteKey: 0,
  sourcePoolAddress: "0x3000000000000000000000000000000000000003",
  morphoAddress: "0x4000000000000000000000000000000000000004",
  exitPoolAddress: "0x5000000000000000000000000000000000000005",
  exitRouterAddress: "0x6000000000000000000000000000000000000006",
  secondExitPoolAddress: "0x0000000000000000000000000000000000000000",
  secondExitRouterAddress: "0x0000000000000000000000000000000000000000",
});

function preparedRpc() {
  return {
    async request(method, params) {
      if (method === "eth_getCode") return "0x";
      if (method === "eth_call" && params[0].to === undefined) return runtimeCode;
      if (method === "eth_call") {
        return iface.encodeFunctionResult("operator", [operator]);
      }
      throw new Error(`unexpected method ${method}`);
    },
  };
}

describe("transient Morpho/V3 simulation", function () {
  it("prepares one immutable runtime and returns estimate plus exact profit", async function () {
    const prepared = await prepareTransientMorphoV3Executor({
      rpcClient: preparedRpc(),
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });
    expect(prepared).to.include({
      blockParameter: block,
      operator,
      executorAddress,
      runtimeCode,
    });

    const methods = [];
    const rpcClient = {
      async request(method) {
        methods.push(method);
        if (method === "eth_estimateGas") return "0x12345";
        if (method === "eth_call") {
          return iface.encodeFunctionResult("executeFlash", [456n]);
        }
        throw new Error(`unexpected method ${method}`);
      },
    };
    const common = {
      rpcClient,
      prepared,
      amount: 1_000n,
      minimumProfit: 10n,
      deadline: 2_000_000_000n,
    };
    const estimate = await estimateTransientMorphoV3Execution(common);
    const exact = await simulateTransientMorphoV3Execution(common);

    expect(estimate).to.include({ executable: true, executionGas: 0x12345n });
    expect(exact).to.include({ executable: true, profit: 456n });
    expect(methods).to.deep.equal(["eth_estimateGas", "eth_call"]);
  });

  it("decodes executor rejection and propagates provider failure", async function () {
    const prepared = await prepareTransientMorphoV3Executor({
      rpcClient: preparedRpc(),
      executorArtifact: artifact,
      configuration,
      blockParameter: block,
    });
    const rejected = await estimateTransientMorphoV3Execution({
      rpcClient: {
        async request() {
          throw new JsonRpcError("execution reverted", {
            code: 3,
            data: iface.encodeErrorResult("Unprofitable", [101n, 99n]),
          });
        },
      },
      prepared,
      amount: 100n,
      deadline: 2_000_000_000n,
    });
    expect(rejected.executable).to.equal(false);
    expect(rejected.revert).to.deep.include({
      name: "Unprofitable",
      args: ["101", "99"],
    });

    let failure;
    try {
      await estimateTransientMorphoV3Execution({
        rpcClient: {
          async request() {
            throw new JsonRpcError("rate limited", { code: -32005 });
          },
        },
        prepared,
        amount: 100n,
        deadline: 2_000_000_000n,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(JsonRpcError);
    expect(failure.message).to.equal("rate limited");
  });
});
