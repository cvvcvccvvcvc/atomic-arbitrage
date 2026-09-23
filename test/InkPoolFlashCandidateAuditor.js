import { expect } from "chai";
import { Interface } from "ethers";

import {
  InkPoolFlashCandidateAuditor,
  supportsInkPoolFlashCandidate,
} from "../src/app/services/inkPoolFlashCandidateAuditor.js";
import { INK_REVIEW_MARKETS } from "../src/config/markets/inkReviewMarkets.js";

function selectedFor(spec) {
  const lender = spec.funding.candidates[0];
  return {
    funding: { ...lender, feeBps: lender.expectedFeePips / 100 },
    route: spec.routes[0],
    plan: { strategyKind: "deposit" },
  };
}

describe("Ink pool-flash exact audit binding", function () {
  it("admits all five immutable routes", function () {
    expect(
      INK_REVIEW_MARKETS.filter((spec) =>
        supportsInkPoolFlashCandidate({ spec, selected: selectedFor(spec) }),
      ).map(({ id }) => id),
    ).to.deep.equal([
      "ink-usdce-weth-reservoir",
      "ink-weth-usdce-reservoir",
      "ink-usdt0-kbtc",
      "ink-usdt0-weth",
      "ink-weth-usdt0",
    ]);
  });

  it("prepares the reviewed calldata for a future submission", async function () {
    const spec = INK_REVIEW_MARKETS[0];
    let executionArguments = null;
    const auditor = new InkPoolFlashCandidateAuditor({
      rpcClient: { async request() { throw new Error("unexpected route RPC"); } },
      executorArtifact: { abi: [{}], bytecode: "0x01" },
      async prepare() {
        return {
          mode: "deployed",
          executorAddress: "0x2000000000000000000000000000000000000002",
          operator: "0x4000000000000000000000000000000000000004",
          runtimeHash: `0x${"11".repeat(32)}`,
          executorInterface: {
            encodeFunctionData(_name, args) {
              executionArguments = args;
              return "0x1234";
            },
          },
        };
      },
    });
    const selected = {
      ...selectedFor(spec),
      plan: {
        strategyKind: "deposit",
        locallyProfitable: true,
        candidate: { amount: 1_000n },
        localNetProfitBaseUnits: 100n,
        marketFingerprint: {},
      },
    };
    const result = await auditor.prepareExecution({
      spec,
      block: { number: 100, hash: `0x${"ab".repeat(32)}`, timestamp: 200 },
      selected,
      minimumProfit: 51n,
      gasLimit: 150n,
    });
    expect(result.ready).to.equal(true);
    expect(result.executionCall).to.include({ data: "0x1234", gas: "0x96" });
    expect(executionArguments[0]).to.equal(1_000n);
  });

  it("includes Ink L1 data and operator fees in the exact profit floor", async function () {
    const spec = INK_REVIEW_MARKETS.find(({ id }) => id === "ink-weth-usdt0");
    const block = {
      number: 100,
      hash: `0x${"ab".repeat(32)}`,
      timestamp: 200,
    };
    const oracle = new Interface([
      "function getL1FeeUpperBound(uint256) view returns (uint256)",
      "function getOperatorFee(uint256) view returns (uint256)",
    ]);
    const multicall = new Interface([
      "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
    ]);
    let feeReads = 0;
    const auditor = new InkPoolFlashCandidateAuditor({
      rpcClient: {
        async request(method, params) {
          if (method === "eth_getBlockByNumber") return { hash: block.hash };
          if (method === "eth_gasPrice") return "0xa";
          if (method !== "eth_call") throw new Error(`unexpected ${method}`);
          expect(params[1]).to.equal("0x64");
          const [calls] = multicall.decodeFunctionData("aggregate3", params[0].data);
          expect(oracle.decodeFunctionData("getL1FeeUpperBound", calls[0].callData)[0]).to.equal(512n);
          expect(oracle.decodeFunctionData("getOperatorFee", calls[1].callData)[0]).to.equal(120n);
          feeReads += 1;
          return multicall.encodeFunctionResult("aggregate3", [[
            { success: true, returnData: oracle.encodeFunctionResult("getL1FeeUpperBound", [30n]) },
            { success: true, returnData: oracle.encodeFunctionResult("getOperatorFee", [20n]) },
          ]]);
        },
      },
      executorArtifact: { abi: [{}], bytecode: "0x01" },
      async prepare() { return { mode: "deployed", runtimeHash: `0x${"11".repeat(32)}` }; },
      async estimate() { return { executable: true, executionGas: 100n }; },
      async simulate() { return { executable: true, profit: 2_000n }; },
    });
    const selected = {
      ...selectedFor(spec),
      plan: {
        strategyKind: "deposit",
        locallyProfitable: true,
        candidate: { amount: 1_000n },
        localNetProfitBaseUnits: 2_000n,
        marketFingerprint: {},
      },
    };
    const result = await auditor.audit({ spec, block, marketView: {}, selected });
    expect(feeReads).to.equal(1);
    expect(result).to.include({
      gasProfitable: true,
      maximumGasCostDepositToken: 1_263n,
      exactNetAfterMaximumGas: 737n,
    });
  });
});
