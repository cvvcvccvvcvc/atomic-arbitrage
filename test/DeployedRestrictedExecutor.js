import fs from "node:fs";

import { expect } from "chai";
import { Interface, keccak256 } from "ethers";

import { JsonRpcError } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  callPreparedTransientExecution,
  estimatePreparedTransientExecution,
} from "../src/adapters/evm/transientRestrictedExecutor.js";
import { prepareDeployedRestrictedExecutor } from "../src/adapters/evm/prepareDeployedRestrictedExecutor.js";

const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);
const iface = new Interface(artifact.abi);
const executorAddress = "0x2000000000000000000000000000000000000002";
const owner = "0x3000000000000000000000000000000000000003";
const operator = "0x4000000000000000000000000000000000000004";
const runtimeCode = "0x60006000f3";
const runtimeHash = keccak256(runtimeCode);
const block = "0x42";

function preparationRpc({ code = runtimeCode, returnedOwner = owner, returnedOperator = operator } = {}) {
  const requests = [];
  return {
    requests,
    client: {
      async request(method, params) {
        requests.push({ method, params });
        if (method === "eth_getCode") return code;
        const parsed = iface.parseTransaction({ data: params[0].data });
        if (parsed.name === "owner") {
          return iface.encodeFunctionResult("owner", [returnedOwner]);
        }
        if (parsed.name === "operator") {
          return iface.encodeFunctionResult("operator", [returnedOperator]);
        }
        throw new Error(`unexpected call ${parsed.name}`);
      },
    },
  };
}

async function prepare(rpc) {
  return prepareDeployedRestrictedExecutor({
    rpcClient: rpc.client,
    executorArtifact: artifact,
    executorAddress,
    expectedRuntimeHash: runtimeHash,
    expectedOwnerAddress: owner,
    expectedOperatorAddress: operator,
    blockParameter: block,
  });
}

async function expectFailure(promise, message) {
  let failure;
  try {
    await promise;
  } catch (error) {
    failure = error;
  }
  expect(failure).to.be.instanceOf(Error);
  expect(failure.message).to.equal(message);
}

describe("deployed restricted executor", function () {
  it("binds reviewed runtime, owner, and operator without state overrides", async function () {
    const rpc = preparationRpc();
    const prepared = await prepare(rpc);

    expect(prepared).to.include({
      mode: "deployed",
      blockParameter: block,
      owner,
      operator,
      executorAddress,
      runtimeCode,
      runtimeHash,
      stateOverrides: null,
    });
    expect(rpc.requests).to.have.length(3);
    expect(rpc.requests.every(({ params }) => params.length === 2)).to.equal(true);
  });

  it("rejects missing or mismatched deployment identity", async function () {
    await expectFailure(
      prepare(preparationRpc({ code: "0x" })),
      "deployed executor address contains no runtime code",
    );
    await expectFailure(
      prepareDeployedRestrictedExecutor({
        rpcClient: preparationRpc().client,
        executorArtifact: artifact,
        executorAddress,
        expectedRuntimeHash: `0x${"11".repeat(32)}`,
        expectedOwnerAddress: owner,
        expectedOperatorAddress: operator,
        blockParameter: block,
      }),
      "deployed executor runtime hash does not match manifest",
    );
    await expectFailure(
      prepare(preparationRpc({ returnedOwner: operator })),
      "deployed executor owner does not match manifest",
    );
    await expectFailure(
      prepare(preparationRpc({ returnedOperator: owner })),
      "deployed executor operator does not match manifest",
    );
  });

  it("estimates and calls the deployed executor without RPC state overrides", async function () {
    const prepared = await prepare(preparationRpc());
    const requests = [];
    const executionCall = {
      from: operator,
      to: executorAddress,
      data: iface.encodeFunctionData("executeFlash", [1_000n, 1_000_000, 1n, 2_000_000_000n]),
    };
    const rpcClient = {
      async request(method, params) {
        requests.push({ method, params });
        if (method === "eth_estimateGas") return "0x5208";
        return iface.encodeFunctionResult("executeFlash", [9n]);
      },
    };

    const estimate = await estimatePreparedTransientExecution({
      rpcClient,
      prepared,
      executionCall,
    });
    const simulation = await callPreparedTransientExecution({
      rpcClient,
      prepared,
      executionCall,
      gasLimit: 25_000n,
    });

    expect(estimate.executionGas).to.equal(21_000n);
    expect(simulation.executable).to.equal(true);
    expect(requests).to.have.length(2);
    expect(requests.every(({ params }) => params.length === 2)).to.equal(true);
  });

  it("treats explicit-cap exhaustion as a rejected call without hiding RPC failures", async function () {
    const prepared = await prepare(preparationRpc());
    const executionCall = {
      from: operator,
      to: executorAddress,
      data: iface.encodeFunctionData("executeFlash", [
        1_000n,
        1_000_000,
        1n,
        2_000_000_000n,
      ]),
    };
    const outOfGas = new JsonRpcError("out of gas", { code: -32000 });
    for (const [failure, gasLimitExhausted] of [
      [outOfGas, true],
      [new JsonRpcError("execution unsuccessful", { code: -32000 }), false],
      [new JsonRpcError("out of gas: gas required exceeds: 22000", { code: -32003 }), true],
    ]) {
      const rejected = await callPreparedTransientExecution({
        rpcClient: { async request() { throw failure; } },
        prepared,
        executionCall,
        gasLimit: 22_000n,
      });
      expect(rejected.executable).to.equal(false);
      expect(rejected.gasLimitExhausted).to.equal(gasLimitExhausted);
      expect(rejected.executionCall.gas).to.equal("0x55f0");
      expect(rejected.revert.message).to.equal(failure.message);
    }

    await expectFailure(
      estimatePreparedTransientExecution({
        rpcClient: { async request() { throw outOfGas; } },
        prepared,
        executionCall,
      }),
      "out of gas",
    );
    await expectFailure(
      callPreparedTransientExecution({
        rpcClient: {
          async request() {
            throw new JsonRpcError("rate limited", { code: -32005 });
          },
        },
        prepared,
        executionCall,
      }),
      "rate limited",
    );
    await expectFailure(
      callPreparedTransientExecution({
        rpcClient: {
          async request() {
            throw new JsonRpcError("server unavailable", { code: -32000 });
          },
        },
        prepared,
        executionCall,
        gasLimit: 22_000n,
      }),
      "server unavailable",
    );
    await expectFailure(
      callPreparedTransientExecution({
        rpcClient: {
          async request() {
            throw new JsonRpcError(
              "out of gas: gas required exceeds: 21000",
              { code: -32003 },
            );
          },
        },
        prepared,
        executionCall,
        gasLimit: 22_000n,
      }),
      "out of gas: gas required exceeds: 21000",
    );
  });
});
