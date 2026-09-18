import { expect } from "chai";

import {
  FlarePoolFlashCandidateAuditor,
  flarePrimarySharePpm,
  priceFlareNativeCost,
} from "../src/app/services/flarePoolFlashCandidateAuditor.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  FLARE_TOKENS,
} from "../src/config/markets/flareReviewMarkets.js";

function selection({ route, primarySharePpm = null, fundingId = "unused" }) {
  return {
    funding: { id: fundingId },
    route,
    plan: {
      locallyProfitable: true,
      primarySharePpm,
      candidate: { amount: 1n },
      localNetProfitBaseUnits: 1n,
      marketFingerprint: {},
    },
  };
}

describe("Flare pool-flash candidate auditor", function () {
  it("bypasses the audit cache but reuses a verified deployed binding", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-wflr-usdt0"];
    const block = {
      number: 100,
      hash: `0x${"ab".repeat(32)}`,
      timestamp: 2_000_000_000,
    };
    const selected = {
      ...selection({
        route: spec.routes[0],
        fundingId: spec.funding.candidates[0].id,
      }),
      plan: {
        ...selection({ route: spec.routes[0] }).plan,
        localNetProfitBaseUnits: 1_000n,
      },
    };
    let preparations = 0;
    let estimates = 0;
    const auditor = new FlarePoolFlashCandidateAuditor({
      rpcClient: {
        async request(method) {
          if (method === "eth_getBlockByNumber") return { hash: block.hash };
          if (method === "eth_gasPrice") return "0x1";
          throw new Error(`unexpected RPC method ${method}`);
        },
      },
      executorArtifact: { abi: [{}], bytecode: "0x01" },
      async prepare() {
        preparations += 1;
        return { mode: "deployed", runtimeHash: "runtime" };
      },
      async estimate() {
        estimates += 1;
        return { executable: true, executionGas: 100n };
      },
      async simulate() {
        return { executable: true, profit: 200n };
      },
    });

    const ordinary = await auditor.audit({ spec, block, marketView: {}, selected });
    const submissionFresh = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected,
      forceFresh: true,
      reviewedGasLimit: 150n,
    });

    expect(ordinary.submissionFresh).to.equal(false);
    expect(submissionFresh).to.include({
      reused: false,
      submissionFresh: true,
    });
    expect(preparations).to.equal(1);
    expect(estimates).to.equal(1);
  });

  it("maps direct and split routes to immutable executor shares", function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"];
    const fundingId = spec.funding.candidates[0].id;
    const primary = selection({ route: spec.routes[0], fundingId });
    const secondary = selection({ route: spec.routes[1], fundingId });
    const split = selection({
      route: { ...spec.parallelExits[0], kind: "parallel-split" },
      primarySharePpm: 456_789,
      fundingId,
    });
    expect(flarePrimarySharePpm(spec, primary)).to.equal(1_000_000);
    expect(flarePrimarySharePpm(spec, secondary)).to.equal(0);
    expect(flarePrimarySharePpm(spec, split)).to.equal(456_789);
  });

  it("prices gas directly when the deposit token is WFLR", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-wflr-usdt0"];
    const selected = {
      ...selection({ route: spec.routes[0] }),
      funding: { id: spec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec,
        selected,
        marketView: null,
        nativeCostWei: 123n,
      }),
    ).to.equal(123n);
  });

  it("uses the highest local WFLR exit value for a split gas price", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"];
    const selected = {
      ...selection({
        route: { ...spec.parallelExits[0], kind: "parallel-split" },
        primarySharePpm: 500_000,
      }),
      funding: { id: spec.funding.candidates[0].id },
    };
    const calls = [];
    const result = await priceFlareNativeCost({
      spec,
      selected,
      nativeCostWei: 10n ** 18n,
      marketView: {
        async quoteExactInput(poolId, token, amount) {
          calls.push({ poolId, token, amount });
          return { amountOut: poolId === selected.route.poolIds[0] ? 6_100n : 6_000n };
        },
      },
    });
    expect(result).to.equal(6_100n);
    expect(calls).to.have.length(2);
    expect(calls.every(({ token }) => token === FLARE_TOKENS.WFLR.address)).to.equal(
      true,
    );
  });

  it("prices FXRP directly and stXRP through the reviewed FXRP exit", async function () {
    const fxrpSpec = FLARE_REVIEW_MARKETS_BY_ID["flare-fxrp-stxrp"];
    const fxrpSelected = {
      ...selection({ route: fxrpSpec.routes[0] }),
      funding: { id: fxrpSpec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec: fxrpSpec,
        selected: fxrpSelected,
        marketView: null,
        nativeCostWei: 1n,
        fxrpEquivalent: 4_916n,
      }),
    ).to.equal(4_916n);

    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-stxrp-fxrp"];
    const selected = {
      ...selection({ route: spec.routes[0] }),
      funding: { id: spec.funding.candidates[0].id },
    };
    expect(
      await priceFlareNativeCost({
        spec,
        selected,
        nativeCostWei: 1n,
        fxrpEquivalent: 4_916n,
        marketView: {
          async quoteExactInput(_poolId, token, amount) {
            expect(token).to.equal(FLARE_TOKENS.FXRP.address);
            expect(amount).to.equal(4_916n);
            return { amountOut: 5_100n };
          },
        },
      }),
    ).to.equal(5_100n);
  });

  it("prepares direct deployed calldata without route simulation", async function () {
    const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-wflr-usdt0"];
    const block = {
      number: 100,
      hash: `0x${"ab".repeat(32)}`,
      timestamp: 2_000_000_000,
    };
    const selected = {
      ...selection({
        route: spec.routes[0],
        fundingId: spec.funding.candidates[0].id,
      }),
      plan: {
        ...selection({ route: spec.routes[0] }).plan,
        candidate: { amount: 1_000n },
      },
    };
    const auditor = new FlarePoolFlashCandidateAuditor({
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
              expect(args).to.deep.equal([
                1_000n,
                1_000_000,
                51n,
                2_000_000_300n,
              ]);
              return "0x1234";
            },
          },
        };
      },
      async estimate() { throw new Error("estimate must not run"); },
      async simulate() { throw new Error("simulate must not run"); },
    });

    const result = await auditor.prepareExecution({
      spec,
      block,
      selected,
      minimumProfit: 51n,
      gasLimit: 150n,
    });
    expect(result).to.include({ ready: true, preflighted: false, gasLimit: 150n });
    expect(result.executionCall).to.include({ data: "0x1234", gas: "0x96" });
  });
});
