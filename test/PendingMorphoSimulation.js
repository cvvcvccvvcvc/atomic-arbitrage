import fs from "node:fs";

import { expect } from "chai";
import { AbiCoder, Interface, parseUnits } from "ethers";

import { HttpJsonRpcClient, JsonRpcError } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  buildTransientMorphoSimulation,
  simulateTransientMorphoExecutor,
} from "../src/adapters/base/simulateTransientMorphoExecutor.js";
import { estimateGasCostInQuoteToken } from "../src/domain/gasCost.js";
import {
  estimateOpStackFees,
  unsignedEip1559Transaction,
} from "../src/adapters/evm/estimateOpStackFees.js";

const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPancakeMorphoExecutor.sol/AtomicIchiPancakeMorphoExecutor.json",
  ),
);
const iface = new Interface(artifact.abi);
const amount = parseUnits("2000", 6);
const deadline = 2_000_000_000n;
const vaultInterface = new Interface([
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
  "function deposit1Max() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
]);
const pancakeInterface = new Interface([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
  "function liquidity() view returns (uint128)",
]);
const sourcePoolInterface = new Interface([
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
]);
const tokenInterface = new Interface([
  "function balanceOf(address account) view returns (uint256)",
]);
const extendedVaultInterface = new Interface([
  "function getBasePosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function getLimitPosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const gasPriceOracleInterface = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);

function marketReadResults() {
  return [
    vaultInterface.encodeFunctionResult("getTotalAmounts", [100n, 200n]),
    vaultInterface.encodeFunctionResult("deposit1Max", [5_000_000_000n]),
    vaultInterface.encodeFunctionResult("totalSupply", [300n]),
    extendedVaultInterface.encodeFunctionResult("getBasePosition", [31n, 32n, 33n]),
    extendedVaultInterface.encodeFunctionResult("getLimitPosition", [41n, 42n, 43n]),
    sourcePoolInterface.encodeFunctionResult("globalState", [44n, -45, 0, 0, 1_000, true]),
    tokenInterface.encodeFunctionResult("balanceOf", [46n]),
    tokenInterface.encodeFunctionResult("balanceOf", [47n]),
    pancakeInterface.encodeFunctionResult("slot0", [400n, -5, 0, 1, 1, 0, true]),
    pancakeInterface.encodeFunctionResult("liquidity", [500n]),
  ].map((returnData) => ({ status: "0x1", gasUsed: "0x10", returnData }));
}

function feeReadResults() {
  return [
    gasPriceOracleInterface.encodeFunctionResult("getL1FeeUpperBound", [600n]),
    gasPriceOracleInterface.encodeFunctionResult("getOperatorFee", [700n]),
  ].map((returnData) => ({ status: "0x1", gasUsed: "0x10", returnData }));
}

function executedLog(surplus) {
  const encoded = iface.encodeEventLog(iface.getEvent("Executed"), [
    "0x1000000000000000000000000000000000000001",
    amount,
    10n,
    20n,
    amount + surplus,
    surplus,
  ]);
  return { topics: encoded.topics, data: encoded.data };
}

describe("pending Morpho simulation", function () {
  it("keeps transient deployment gas independent from the bounded execution gas", async function () {
    const built = await buildTransientMorphoSimulation({
      executorArtifact: artifact,
      amountInUSDC: amount,
      deadline,
      gasLimit: 1_200_000n,
      deploymentGasLimit: 12_000_000n,
    });
    const calls = built.payload.blockStateCalls[0].calls;
    expect(BigInt(calls.at(-2).gas)).to.equal(12_000_000n);
    expect(BigInt(calls.at(-1).gas)).to.equal(1_200_000n);
  });

  it("builds a transient deployment and validates a successful exact result", async function () {
    let request;
    let clock = 10;
    const surplus = 123_456n;
    const rpcClient = {
      async request(method, params) {
        request = { method, params };
        clock = 25;
        return [
          {
            number: "0x65",
            parentHash: "0xparent",
            timestamp: "0x100",
            calls: [
              ...marketReadResults(),
              ...feeReadResults(),
              { status: "0x1", gasUsed: "0x100", returnData: "0x", logs: [] },
              {
                status: "0x1",
                gasUsed: "0x200",
                returnData: iface.encodeFunctionResult("executeFlash", [surplus]),
                logs: [executedLog(surplus)],
              },
            ],
          },
        ];
      },
    };

    const result = await simulateTransientMorphoExecutor({
      rpcClient,
      executorArtifact: artifact,
      amountInUSDC: amount,
      deadline,
      now: () => clock,
    });

    expect(request.method).to.equal("eth_simulateV1");
    expect(request.params[1]).to.equal("pending");
    const calls = request.params[0].blockStateCalls[0].calls;
    expect(calls).to.have.length(14);
    expect(
      calls.slice(0, 12).every(
        (call) => call.from === "0x3000000000000000000000000000000000000003",
      ),
    ).to.equal(true);
    expect(calls.at(-2).from).to.equal(
      "0x1000000000000000000000000000000000000001",
    );
    expect(calls.at(-1).to).to.equal(result.executionCall.to);
    expect(result).to.include({
      executable: true,
      surplusUSDC: surplus,
      executionGas: 512n,
      rpcLatencyMs: 15,
    });
    expect(result.simulationContext).to.deep.equal({
      number: 101,
      parentHash: "0xparent",
      timestamp: 256,
    });
    expect(result.marketFingerprint).to.deep.equal({
      vaultTotalWETH: 100n,
      vaultTotalUSDC: 200n,
      vaultDepositLimitUSDC: 5_000_000_000n,
      vaultTotalSupply: 300n,
      vaultBaseLiquidity: 31n,
      vaultBaseWETH: 32n,
      vaultBaseUSDC: 33n,
      vaultLimitLiquidity: 41n,
      vaultLimitWETH: 42n,
      vaultLimitUSDC: 43n,
      sourceSqrtPriceX96: 44n,
      sourceTick: -45,
      vaultFreeWETH: 46n,
      vaultFreeUSDC: 47n,
      pancakeSqrtPriceX96: 400n,
      pancakeTick: -5,
      pancakeLiquidity: 500n,
    });
    expect(result.feeUpperBounds).to.deep.equal({
      unsignedTransactionSizeUpperBound: 256n,
      operatorFeeGasUpperBound: 2_000_000n,
      l1DataFeeUpperBoundWei: 600n,
      operatorFeeWei: 700n,
    });
  });

  it("returns a decoded revert as a normal negative quote", async function () {
    const revertData = `0x08c379a0${AbiCoder.defaultAbiCoder()
      .encode(["string"], ["Too little received"])
      .slice(2)}`;
    const rpcClient = {
      async request() {
        return [
          {
            number: "0x65",
            parentHash: "0xparent",
            timestamp: "0x100",
            calls: [
              ...marketReadResults(),
              ...feeReadResults(),
              { status: "0x1", gasUsed: "0x100", returnData: "0x" },
              {
                status: "0x0",
                gasUsed: "0x300",
                returnData: "0x",
                error: { data: revertData, message: "execution reverted" },
              },
            ],
          },
        ];
      },
    };

    const result = await simulateTransientMorphoExecutor({
      rpcClient,
      executorArtifact: artifact,
      amountInUSDC: amount,
      deadline,
    });

    expect(result.executable).to.equal(false);
    expect(result.executionGas).to.equal(768n);
    expect(result.revert).to.include({ name: "Error" });
    expect(result.revert.args).to.deep.equal(["Too little received"]);
  });

  it("rounds a buffered receipt-compatible gas estimate upward", function () {
    const cost = estimateGasCostInQuoteToken({
      executionGas: 800_000n,
      transactionGasOverhead: 30_000n,
      gasPriceWei: 6_000_000n,
      gasMultiplierBps: 12_500n,
      baseAmountWei: 300_000_000_000_000_000n,
      quoteAmount: 750_000_000n,
      additionalFeeWei: 1_000_000_000_000n,
    });
    expect(cost.rawGasWei).to.equal(4_980_000_000_000n);
    expect(cost.bufferedGasWei).to.equal(6_225_000_000_000n);
    expect(cost.totalFeeWei).to.equal(7_225_000_000_000n);
    expect(cost.quoteTokenCost).to.equal(18_063n);
  });

  it("reads OP Stack L1 and operator fee estimates for an unsigned transaction", async function () {
    const oracle = new Interface([
      "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
      "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
    ]);
    const requests = [];
    const rpcClient = {
      async request(method, params) {
        requests.push({ method, params });
        const selector = params[0].data.slice(0, 10);
        if (selector === oracle.getFunction("getL1FeeUpperBound").selector) {
          return oracle.encodeFunctionResult("getL1FeeUpperBound", [600n]);
        }
        return oracle.encodeFunctionResult("getOperatorFee", [700n]);
      },
    };
    const serialized = unsignedEip1559Transaction({
      chainId: 8453n,
      to: "0x2000000000000000000000000000000000000002",
      data: "0x12345678",
      gasLimit: 900_000n,
      maxFeePerGas: 6_000_000n,
      maxPriorityFeePerGas: 1_000_000n,
    });

    const fees = await estimateOpStackFees({
      rpcClient,
      unsignedSerializedTransaction: serialized,
      gasUsed: 800_000n,
    });

    expect(requests).to.have.length(2);
    expect(requests.every((request) => request.method === "eth_call")).to.equal(true);
    expect(fees).to.deep.equal({
      unsignedTransactionSize: BigInt((serialized.length - 2) / 2),
      l1DataFeeUpperBoundWei: 600n,
      operatorFeeWei: 700n,
    });
  });

  it("rejects malformed RPC responses and exposes bounded JSON-RPC errors", async function () {
    const built = await buildTransientMorphoSimulation({
      executorArtifact: artifact,
      amountInUSDC: amount,
      deadline,
    });
    expect(built.payload.blockStateCalls[0].stateOverrides).to.have.keys([
      "0x1000000000000000000000000000000000000001",
      built.executorAddress,
      "0x3000000000000000000000000000000000000003",
    ]);

    const client = new HttpJsonRpcClient({
      url: "https://unused.invalid",
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return { error: { code: -32000, message: "node failed", data: "0x01" } };
        },
      }),
    });
    let error;
    try {
      await client.request("eth_call", []);
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(JsonRpcError);
    expect(error).to.include({ code: -32000, data: "0x01" });
  });

  it("requests an identity-encoded response for portable JSON parsing", async function () {
    let requestOptions;
    const client = new HttpJsonRpcClient({
      url: "https://unused.invalid",
      fetchImpl: async (_url, options) => {
        requestOptions = options;
        return {
          ok: true,
          async json() {
            return { result: "0x1" };
          },
        };
      },
    });

    expect(await client.request("eth_chainId")).to.equal("0x1");
    expect(requestOptions.headers).to.deep.equal({
      "content-type": "application/json",
      "accept-encoding": "identity",
    });
  });
});
