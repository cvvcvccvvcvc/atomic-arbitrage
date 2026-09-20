import { expect } from "chai";

import {
  CitreaPoolFlashCandidateAuditor,
  supportsCitreaPoolFlashCandidate,
} from "../src/app/services/citreaPoolFlashCandidateAuditor.js";
import { CITREA_REVIEW_MARKETS } from "../src/config/markets/citreaReviewMarkets.js";
import {
  conservativeCitreaL1DiffSize,
  estimateCitreaTransientPoolFlashExecution,
} from "../src/adapters/evm/estimateCitreaTransientPoolFlashExecution.js";

describe("Citrea pool-flash exact audit binding", function () {
  it("upper-bounds Citrea state-diff bytes from all trace touches", function () {
    expect(
      conservativeCitreaL1DiffSize({ accounts: 2n, storageSlots: 3n }),
    ).to.equal(122n);
  });

  it("gets gas and a conservative L1 fee from one Citrea mux trace", async function () {
    let request;
    const prepared = {
      mode: "transient",
      blockParameter: "0x64",
      operator: "0x1000000000000000000000000000000000000001",
      executorAddress: "0x2000000000000000000000000000000000000002",
      stateOverrides: {
        "0x2000000000000000000000000000000000000002": { code: "0x01" },
      },
      executorInterface: {
        encodeFunctionData() { return "0x1234"; },
        decodeFunctionResult() { return [500n]; },
      },
    };
    const estimate = await estimateCitreaTransientPoolFlashExecution({
      rpcClient: {
        async request(method, params) {
          request = { method, params };
          return {
            callTracer: { gasUsed: "0x64", output: "0xabcd" },
            prestateTracer: {
              "0x1000000000000000000000000000000000000001": {},
              "0x2000000000000000000000000000000000000002": {
                storage: { "0x01": "0x00", "0x02": "0x00", "0x03": "0x00" },
              },
            },
          };
        },
      },
      prepared,
      amount: 1_000n,
      primarySharePpm: 1_000_000,
      minimumProfit: 1n,
      deadline: 200n,
      blockHeader: { gasLimit: "0x3e8", l1FeeRate: "0x0a" },
      now: () => 1,
    });

    expect(request.method).to.equal("debug_traceCall");
    expect(request.params[2]).to.deep.include({ tracer: "muxTracer" });
    expect(estimate).to.include({
      executable: true,
      executionGas: 100n,
      l1DiffSizeUpperBound: 122n,
      additionalNativeCostWei: 1_220n,
      traceProfit: 500n,
    });
  });

  it("admits all seven immutable two-hop routes", function () {
    const supported = CITREA_REVIEW_MARKETS.filter((spec) =>
      supportsCitreaPoolFlashCandidate({
        spec,
        selected: {
          funding: { ...spec.funding.candidates[0], feeBps: 1 },
          route: spec.routes[0],
          plan:
            spec.strategy?.kind === undefined
              ? {}
              : { strategyKind: spec.strategy.kind },
        },
      }),
    );
    expect(supported.map(({ id }) => id)).to.deep.equal([
      "citrea-ctr-ctusd",
      "citrea-ctusd-ctr",
      "citrea-ctr-suma",
      "citrea-ctusd-suma",
      "citrea-wcbtc-ctusd",
      "citrea-usdc-wcbtc-entry",
      "citrea-suma-ctr-entry",
    ]);
  });

  it("rejects a strategy label that cannot be executed by the immutable binding", function () {
    const spec = CITREA_REVIEW_MARKETS[0];
    expect(
      supportsCitreaPoolFlashCandidate({
        spec,
        selected: {
          funding: { ...spec.funding.candidates[0], feeBps: 1 },
          route: spec.routes[0],
          plan: { strategyKind: "entry-swap" },
        },
      }),
    ).to.equal(false);
  });

  it("exposes direct calldata preparation for reviewed Citrea markets", async function () {
    const spec = CITREA_REVIEW_MARKETS.find(
      ({ id }) => id === "citrea-wcbtc-ctusd",
    );
    const selected = {
      funding: { ...spec.funding.candidates[0], feeBps: 1 },
      route: spec.routes[0],
      plan: {
        strategyKind: "direct-deposit",
        locallyProfitable: true,
        candidate: { amount: 1_000n },
        localNetProfitBaseUnits: 100n,
        marketFingerprint: {},
      },
    };
    const auditor = new CitreaPoolFlashCandidateAuditor({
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

  it("uses paired principal as the entry-swap flash amount", async function () {
    const spec = CITREA_REVIEW_MARKETS.find(
      ({ id }) => id === "citrea-usdc-wcbtc-entry",
    );
    let executionArguments = null;
    const auditor = new CitreaPoolFlashCandidateAuditor({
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
    const result = await auditor.prepareExecution({
      spec,
      block: { number: 100, hash: `0x${"ab".repeat(32)}`, timestamp: 200 },
      selected: {
        funding: { ...spec.funding.candidates[0], feeBps: 1 },
        route: spec.routes[0],
        plan: {
          strategyKind: "entry-swap",
          locallyProfitable: true,
          candidate: { amount: 1_000n },
          principal: { amount: 2_000n },
          localNetProfitBaseUnits: 100n,
          marketFingerprint: {},
        },
      },
      minimumProfit: 51n,
      gasLimit: 150n,
    });
    expect(result.ready).to.equal(true);
    expect(executionArguments[0]).to.equal(2_000n);
  });
});
