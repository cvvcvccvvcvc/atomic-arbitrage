import { expect } from "chai";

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
});
