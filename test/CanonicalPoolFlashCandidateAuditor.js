import { expect } from "chai";

import { CanonicalPoolFlashCandidateAuditor } from "../src/app/services/canonicalPoolFlashCandidateAuditor.js";

const artifact = Object.freeze({ abi: [{}], bytecode: "0x01" });
const block = Object.freeze({
  number: 100,
  hash: `0x${"ab".repeat(32)}`,
  timestamp: 2_000_000_000,
});
const spec = Object.freeze({
  id: "market",
  exitPools: Object.freeze([{ id: "primary" }, { id: "secondary" }]),
});

function selected(routeId = "primary", overrides = {}) {
  return {
    funding: { id: "lender", protocol: "aave-v3", feeBps: 5 },
    route: { id: routeId, poolIds: [routeId] },
    plan: {
      locallyProfitable: true,
      candidate: { amount: 1_000n },
      localNetProfitBaseUnits: 1_000n,
      marketFingerprint: { state: 1n },
    },
    ...overrides,
  };
}

describe("canonical pool-flash candidate auditor", function () {
  it("selects a supported route and applies the common exact gas gate", async function () {
    const observations = { prepared: 0, estimated: [], simulated: [] };
    const auditor = new CanonicalPoolFlashCandidateAuditor({
      rpcClient: {
        async request(method) {
          if (method === "eth_getBlockByNumber") return { hash: block.hash };
          if (method === "eth_gasPrice") return "0x1";
          throw new Error(`unexpected RPC method ${method}`);
        },
      },
      executorArtifact: artifact,
      configurationForSpec(observed) {
        expect(observed).to.equal(spec);
        return { binding: "fixed" };
      },
      isCandidateSupported: ({ selected: candidate }) =>
        candidate.route.id === "secondary",
      async priceNativeCost({ nativeCostWei }) {
        expect([120n, 150n]).to.include(nativeCostWei);
        return 50n;
      },
      async prepare({ configuration }) {
        observations.prepared += 1;
        expect(configuration).to.deep.equal({ binding: "fixed" });
        return { mode: "deployed", runtimeHash: "runtime" };
      },
      async estimate({ minimumProfit, primarySharePpm }) {
        observations.estimated.push({ minimumProfit, primarySharePpm });
        return { executable: true, executionGas: 100n };
      },
      async simulate({ minimumProfit, gasLimit, primarySharePpm }) {
        observations.simulated.push({ minimumProfit, gasLimit, primarySharePpm });
        return { executable: true, profit: 80n };
      },
    });

    const result = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected: selected("primary"),
      routePlans: [selected("primary"), selected("secondary")],
    });
    const submissionFresh = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected: selected("secondary"),
      forceFresh: true,
      reviewedGasLimit: 150n,
    });

    expect(result).to.include({
      executable: true,
      gasProfitable: true,
      configuredRouteId: "secondary",
      primarySharePpm: 0,
      exactNetAfterMaximumGas: 30n,
    });
    expect(result.submissionFresh).to.equal(false);
    expect(submissionFresh).to.include({
      reused: false,
      submissionFresh: true,
    });
    expect(observations).to.deep.equal({
      prepared: 1,
      estimated: [{ minimumProfit: 1n, primarySharePpm: 0 }],
      simulated: [
        { minimumProfit: 51n, gasLimit: 120n, primarySharePpm: 0 },
        { minimumProfit: 51n, gasLimit: 150n, primarySharePpm: 0 },
      ],
    });
  });

  it("passes a reviewed cap to a network-specific execution estimator", async function () {
    let estimatedGasLimit = null;
    const auditor = new CanonicalPoolFlashCandidateAuditor({
      rpcClient: {
        async request(method) {
          if (method === "eth_getBlockByNumber") {
            return { hash: block.hash, gasLimit: "0x100", l1FeeRate: "0x1" };
          }
          if (method === "eth_gasPrice") return "0x1";
          throw new Error(`unexpected RPC method ${method}`);
        },
      },
      executorArtifact: artifact,
      configurationForSpec() { return {}; },
      isCandidateSupported: () => true,
      estimateReviewedExecution: true,
      async priceNativeCost({ nativeCostWei }) { return nativeCostWei; },
      async prepare() { return { mode: "deployed", runtimeHash: "runtime" }; },
      async estimate({ gasLimit, blockHeader }) {
        estimatedGasLimit = gasLimit;
        expect(blockHeader).to.include({ gasLimit: "0x100", l1FeeRate: "0x1" });
        return { executable: true, executionGas: 100n };
      },
      async simulate() { return { executable: true, profit: 900n }; },
    });

    const result = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected: selected(),
      reviewedGasLimit: 150n,
    });

    expect(estimatedGasLimit).to.equal(150n);
    expect(result).to.include({ gasProfitable: true, gasLimit: 150n });
  });

  it("returns a classified skip without exact RPC when no route is supported", async function () {
    let rpcCalls = 0;
    const auditor = new CanonicalPoolFlashCandidateAuditor({
      rpcClient: { async request() { rpcCalls += 1; } },
      executorArtifact: artifact,
      configurationForSpec() { return {}; },
      isCandidateSupported: () => false,
      async priceNativeCost() { return 1n; },
    });

    const result = await auditor.audit({ spec, block, selected: selected() });
    expect(result).to.include({
      auditable: false,
      reason: "no-supported-profitable-pool-flash-route",
    });
    expect(rpcCalls).to.equal(0);
  });

  it("prepares deployed calldata without estimating or simulating the route", async function () {
    let prepared = 0;
    const auditor = new CanonicalPoolFlashCandidateAuditor({
      rpcClient: { async request() { throw new Error("unexpected route RPC"); } },
      executorArtifact: artifact,
      configurationForSpec() { return {}; },
      isCandidateSupported: () => true,
      async priceNativeCost() { return 1n; },
      async prepare() {
        prepared += 1;
        return {
          mode: "deployed",
          executorAddress: "0x2000000000000000000000000000000000000002",
          operator: "0x4000000000000000000000000000000000000004",
          runtimeHash: `0x${"11".repeat(32)}`,
          executorInterface: {
            encodeFunctionData(_name, args) {
              expect(args).to.deep.equal([1_000n, 1_000_000, 51n, 2_000_000_300n]);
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
      selected: selected(),
      minimumProfit: 51n,
      gasLimit: 150n,
    });
    expect(result).to.include({ ready: true, preflighted: false, gasLimit: 150n });
    expect(result.executionCall).to.include({ data: "0x1234", gas: "0x96" });
    expect(prepared).to.equal(1);
  });
});
