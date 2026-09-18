import { expect } from "chai";

import {
  BscPoolFlashCandidateAuditor,
  supportsBscPoolFlashCandidate,
} from "../src/app/services/bscPoolFlashCandidateAuditor.js";
import { BSC_REVIEW_MARKETS } from "../src/config/markets/bscReviewMarkets.js";

function candidate(spec) {
  return {
    funding: {
      id: "aave",
      protocol: "aave-v3",
      feeBps: 5,
      lenderAddress: spec.funding.poolAddress,
    },
    route: spec.routes[0],
    plan: { locallyProfitable: true },
  };
}

describe("BSC pool-flash candidate auditor", function () {
  it("admits all seven immutable routes with reviewed native-BNB pricing", function () {
    const supported = BSC_REVIEW_MARKETS.filter((spec) =>
      supportsBscPoolFlashCandidate({ spec, selected: candidate(spec) }),
    );
    expect(supported.map(({ id }) => id)).to.deep.equal([
      "bsc-wbnb-btcb",
      "bsc-wbnb-usdt-a",
      "bsc-usdt-eth",
      "bsc-btcb-wbnb",
      "bsc-wbnb-usdt-b",
      "bsc-usdt-the",
      "bsc-eth-wbnb",
    ]);
  });

  it("rejects a changed lender, premium, or unsupported route before RPC", function () {
    const spec = BSC_REVIEW_MARKETS[0];
    const valid = candidate(spec);
    for (const selected of [
      { ...valid, funding: { ...valid.funding, feeBps: 6 } },
      {
        ...valid,
        funding: {
          ...valid.funding,
          lenderAddress: "0x1000000000000000000000000000000000000001",
        },
      },
      { ...valid, route: { id: "unknown", poolIds: ["unknown"] } },
    ]) {
      expect(supportsBscPoolFlashCandidate({ spec, selected })).to.equal(false);
    }
  });

  it("exposes direct calldata preparation for reviewed BSC markets", async function () {
    const spec = BSC_REVIEW_MARKETS[0];
    const selected = {
      ...candidate(spec),
      plan: {
        locallyProfitable: true,
        candidate: { amount: 1_000n },
        localNetProfitBaseUnits: 100n,
        marketFingerprint: {},
      },
    };
    const auditor = new BscPoolFlashCandidateAuditor({
      rpcClient: { async request() { throw new Error("unexpected route RPC"); } },
      executorArtifact: { abi: [{}], bytecode: "0x01" },
      async prepare() {
        return {
          mode: "deployed",
          executorAddress: "0x2000000000000000000000000000000000000002",
          operator: "0x4000000000000000000000000000000000000004",
          runtimeHash: `0x${"11".repeat(32)}`,
          executorInterface: { encodeFunctionData() { return "0x1234"; } },
        };
      },
    });

    const result = await auditor.prepareExecution({
      spec,
      block: { number: 100, hash: `0x${"ab".repeat(32)}`, timestamp: 200 },
      selected,
      minimumProfit: 51n,
      gasLimit: 150n,
    });
    expect(result.executionCall).to.include({ data: "0x1234", gas: "0x96" });
  });
});
