import { expect } from "chai";

import {
  SonicPoolFlashCandidateAuditor,
  supportsSonicPoolFlashCandidate,
} from "../src/app/services/sonicPoolFlashCandidateAuditor.js";
import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";

function candidate(spec) {
  const lender = spec.funding.candidates.find(
    ({ protocol }) => protocol === "silo-v2-erc3156",
  );
  return {
    funding: {
      id: lender.id,
      protocol: lender.protocol,
      feeBps: lender.expectedFeeBps,
      lenderAddress: lender.lenderAddress,
    },
    route: spec.routes[0],
    plan: { locallyProfitable: true },
  };
}

describe("Sonic pool-flash candidate auditor", function () {
  it("admits every reviewed Silo-funded route with native-gas pricing", function () {
    const supported = SONIC_REVIEW_MARKETS.filter((spec) =>
      supportsSonicPoolFlashCandidate({ spec, selected: candidate(spec) }),
    );
    expect(supported.map(({ id }) => id)).to.deep.equal([
      "sonic-swapx-usdc-weth",
      "sonic-swapx-weth-sceth",
      "sonic-swapx-usdc-ws",
      "sonic-swapx-usdc-sts",
      "sonic-swapx-usdc-usdt",
      "sonic-swapx-weth-wbtc",
      "sonic-swapx-sts-ws",
      "sonic-swapx-weth-ws",
      "sonic-swapx-wbtc-swpx",
      "sonic-swapx-weth-usdc",
      "sonic-swapx-ws-usdc",
      "sonic-swapx-wbtc-weth",
      "sonic-swapx-os-ws",
      "sonic-swapx-wbtc-usdc",
      "sonic-swapx-usdc-scusd",
      "sonic-swapx-ws-sts",
      "sonic-swapx-ws-swpx",
      "sonic-swapx-usdc-swpx",
      "sonic-swapx-weth-swpx",
      "sonic-swapx-scusd-usdc",
      "sonic-swapx-sts-usdc",
      "sonic-swapx-usdc-wbtc",
      "sonic-swapx-ws-weth",
      "sonic-equalizer-ws-usdc",
    ]);
  });

  it("rejects a changed lender, fee, or unsupported route before RPC", function () {
    const spec = SONIC_REVIEW_MARKETS.find(
      ({ id }) => id === "sonic-swapx-usdc-ws",
    );
    const valid = candidate(spec);
    for (const selected of [
      { ...valid, funding: { ...valid.funding, feeBps: 1 } },
      {
        ...valid,
        funding: {
          ...valid.funding,
          lenderAddress: "0x1000000000000000000000000000000000000001",
        },
      },
      { ...valid, route: { id: "unknown", poolIds: ["unknown"] } },
    ]) {
      expect(supportsSonicPoolFlashCandidate({ spec, selected })).to.equal(false);
    }
  });

  it("exposes direct calldata preparation for reviewed Sonic markets", async function () {
    const spec = SONIC_REVIEW_MARKETS.find(
      ({ id }) => id === "sonic-swapx-ws-weth",
    );
    const selected = {
      ...candidate(spec),
      plan: {
        locallyProfitable: true,
        candidate: { amount: 1_000n },
        localNetProfitBaseUnits: 100n,
        marketFingerprint: {},
      },
    };
    const auditor = new SonicPoolFlashCandidateAuditor({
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
