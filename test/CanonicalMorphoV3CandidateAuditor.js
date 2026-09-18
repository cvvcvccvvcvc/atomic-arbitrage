import { expect } from "chai";

import { CanonicalMorphoV3CandidateAuditor } from "../src/app/services/canonicalMorphoV3CandidateAuditor.js";

const artifact = Object.freeze({ abi: [{}], bytecode: "0x01" });
const block = Object.freeze({
  number: 100,
  hash: `0x${"ab".repeat(32)}`,
  timestamp: 2_000_000_000,
});
const spec = Object.freeze({ id: "market" });

function selected(overrides = {}) {
  return {
    funding: { id: "morpho", protocol: "morpho", feeBps: 0 },
    route: { id: "direct", poolIds: ["pool"] },
    plan: {
      locallyProfitable: true,
      candidate: { amount: 1_000n },
      localNetProfitBaseUnits: 1_000n,
      marketFingerprint: { state: 1n },
    },
    ...overrides,
  };
}

function rpcClient() {
  return {
    async request(method) {
      if (method === "eth_getBlockByNumber") return { hash: block.hash };
      if (method === "eth_gasPrice") return "0x1";
      throw new Error(`unexpected RPC method ${method}`);
    },
  };
}

describe("canonical Morpho/V3 candidate auditor", function () {
  it("uses one immutable preparation and the common gas-inclusive exact gate", async function () {
    const observations = { prepared: 0, estimated: [], simulated: [] };
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: rpcClient(),
      executorArtifact: artifact,
      configurationForCandidate({ spec: observedSpec, selected: observed }) {
        expect(observedSpec).to.equal(spec);
        expect(observed.route.id).to.equal("direct");
        return { binding: "fixed" };
      },
      async priceNativeCost({ nativeCostWei, blockParameter }) {
        expect([120n, 150n]).to.include(nativeCostWei);
        expect(blockParameter).to.equal("0x64");
        return 50n;
      },
      async prepare({ configuration, blockParameter }) {
        observations.prepared += 1;
        expect(configuration).to.deep.equal({ binding: "fixed" });
        expect(blockParameter).to.equal("0x64");
        return { mode: "deployed", runtimeHash: "runtime", blockParameter };
      },
      async estimate({ minimumProfit }) {
        observations.estimated.push(minimumProfit);
        return { executable: true, executionGas: 100n };
      },
      async simulate({ minimumProfit, gasLimit }) {
        observations.simulated.push({ minimumProfit, gasLimit });
        return { executable: true, profit: 80n };
      },
    });

    const result = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected: selected(),
    });
    const reused = await auditor.audit({
      spec,
      block: { ...block, number: 101 },
      marketView: {},
      selected: selected(),
    });
    const submissionFresh = await auditor.audit({
      spec,
      block,
      marketView: {},
      selected: selected(),
      forceFresh: true,
      reviewedGasLimit: 150n,
    });

    expect(result).to.include({
      executable: true,
      gasProfitable: true,
      gasLimit: 120n,
      transactionMinimumProfit: 51n,
      exactNetAfterMaximumGas: 30n,
      configuredRouteId: "direct",
      runtimeHash: "runtime",
      reused: false,
    });
    expect(reused.reused).to.equal(true);
    expect(submissionFresh).to.include({
      reused: false,
      submissionFresh: true,
    });
    expect(observations).to.deep.equal({
      prepared: 1,
      estimated: [1n],
      simulated: [
        { minimumProfit: 51n, gasLimit: 120n },
        { minimumProfit: 51n, gasLimit: 150n },
      ],
    });
  });

  it("rejects unsupported routes and nonzero-premium candidates", async function () {
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: rpcClient(),
      executorArtifact: artifact,
      isCandidateSupported: ({ selected: candidate }) =>
        candidate.route.poolIds.length === 1,
      configurationForCandidate() {
        return {};
      },
      async priceNativeCost() {
        return 1n;
      },
    });

    for (const candidate of [
      selected({ route: { id: "multi", poolIds: ["a", "b"] } }),
      selected({
        funding: { id: "morpho", protocol: "morpho", feeBps: 1 },
      }),
    ]) {
      const result = await auditor.audit({ spec, block, selected: candidate });
      expect(result).to.include({
        auditable: false,
        reason: "no-supported-profitable-morpho-route",
      });
    }
  });

  it("uses paired principal for an entry-swap execution", async function () {
    let observedAmount;
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: rpcClient(),
      executorArtifact: artifact,
      configurationForCandidate() { return {}; },
      async priceNativeCost() { return 1n; },
      async prepare() { return { runtimeHash: "runtime" }; },
      async estimate({ amount }) {
        observedAmount = amount;
        return { executable: true, executionGas: 1n };
      },
      async simulate() { return { executable: true, profit: 3n }; },
    });
    const candidate = selected({
      plan: {
        ...selected().plan,
        strategyKind: "entry-swap",
        principal: { amount: 2_000n },
      },
    });

    await auditor.audit({ spec, block, selected: candidate });

    expect(observedAmount).to.equal(2_000n);
  });

  it("resolves the reviewed artifact for the selected market route", async function () {
    const routeArtifact = Object.freeze({ abi: [{}], bytecode: "0x02" });
    let preparedArtifact;
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: rpcClient(),
      executorArtifactForCandidate({ spec: observedSpec, selected: observed }) {
        expect(observedSpec).to.equal(spec);
        expect(observed.route.id).to.equal("direct");
        return routeArtifact;
      },
      configurationForCandidate() { return {}; },
      async priceNativeCost() { return 1n; },
      async prepare({ executorArtifact }) {
        preparedArtifact = executorArtifact;
        return { runtimeHash: "runtime" };
      },
      async estimate() {
        return { executable: true, executionGas: 1n };
      },
      async simulate() {
        return { executable: true, profit: 3n };
      },
    });

    await auditor.audit({ spec, block, selected: selected() });
    expect(preparedArtifact).to.equal(routeArtifact);
  });

  it("audits the best supported route when the local winner is unsupported", async function () {
    const unsupported = selected({ route: { id: "better", poolIds: ["better"] } });
    const supported = selected({
      route: { id: "direct", poolIds: ["pool"] },
      plan: {
        ...selected().plan,
        localNetProfitBaseUnits: 900n,
      },
    });
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: rpcClient(),
      executorArtifact: artifact,
      isCandidateSupported: ({ selected: candidate }) =>
        candidate.route.id === "direct",
      configurationForCandidate() {
        return {};
      },
      async priceNativeCost() {
        return 1n;
      },
      async prepare() {
        return { runtimeHash: "runtime" };
      },
      async estimate() {
        return { executable: true, executionGas: 1n };
      },
      async simulate() {
        return { executable: true, profit: 3n };
      },
    });

    const result = await auditor.audit({
      spec,
      block,
      selected: unsupported,
      routePlans: [unsupported, supported],
    });
    expect(result.configuredRouteId).to.equal("direct");
  });

  it("prepares direct deployed calldata without route simulation", async function () {
    const auditor = new CanonicalMorphoV3CandidateAuditor({
      rpcClient: { async request() { throw new Error("unexpected route RPC"); } },
      executorArtifact: artifact,
      configurationForCandidate() { return {}; },
      async priceNativeCost() { return 1n; },
      async prepare() {
        return {
          mode: "deployed",
          executorAddress: "0x2000000000000000000000000000000000000002",
          operator: "0x4000000000000000000000000000000000000004",
          runtimeHash: `0x${"11".repeat(32)}`,
          executorInterface: {
            encodeFunctionData(_name, args) {
              expect(args).to.deep.equal([1_000n, 51n, 2_000_000_300n]);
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
  });
});
