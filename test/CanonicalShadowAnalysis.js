import { expect } from "chai";

import { CanonicalShadowAnalysis } from "../src/domain/canonicalShadowAnalysis.js";

function observation({
  blockNumber,
  local = true,
  gasProfitable = true,
  reused = false,
  profit = "100",
  gas = "1000",
  gasLimit = "1200",
  reason = null,
} = {}) {
  return {
    observedAt: `2026-09-20T00:00:${String(blockNumber).padStart(2, "0")}.000Z`,
    marketId: "base-usdc-weth",
    blockNumber,
    locallyProfitable: local,
    evaluationLatencyMs: 10 + blockNumber,
    exactAudit: local
      ? {
          executable: true,
          gasProfitable,
          reused,
          reason,
          estimatedExecutionGas: gas,
          gasLimit,
          exactNetAfterMaximumGas: gasProfitable ? profit : null,
          preparationLatencyMs: reused ? 1 : 20 + blockNumber,
          estimateRpcLatencyMs: reused ? 1 : 5 + blockNumber,
          exactRpcLatencyMs: gasProfitable ? 7 + blockNumber : null,
        }
      : null,
  };
}

describe("canonical shadow analysis", function () {
  it("uses fresh audits for gas evidence and collapses contiguous profit into episodes", function () {
    const analysis = new CanonicalShadowAnalysis();
    const source = "/runs/base/shadow.jsonl.gz";
    for (const value of [
      observation({ blockNumber: 1, gas: "1000", profit: "100" }),
      observation({ blockNumber: 2, reused: true, gas: "1000", profit: "120" }),
      observation({ blockNumber: 3, gasProfitable: false, reason: "gas" }),
      observation({ blockNumber: 4, gas: "1100", gasLimit: "1320", profit: "80" }),
      observation({ blockNumber: 5, local: false }),
    ]) {
      analysis.addObservation(value, { source });
    }

    const result = analysis.summary();
    expect(result).to.include({ marketCount: 1, observationCount: 5 });
    expect(result.markets[0]).to.include({
      observations: 5,
      locallyProfitableObservations: 4,
      exactAuditObservations: 4,
      freshExactAudits: 3,
      reusedExactAudits: 1,
      gasProfitableObservations: 3,
    });
    expect(result.markets[0].freshEstimatedExecutionGas).to.include({
      count: 3,
      minimum: 1000,
      maximum: 1100,
    });
    expect(result.markets[0].freshAuditReasons).to.deep.equal({
      accepted: 2,
      gas: 1,
    });
    expect(result.markets[0].opportunityEpisodes).to.deep.include({
      count: 2,
      firstNetProfitTotalBaseUnits: "180",
      peakNetProfitTotalBaseUnits: "200",
      longestBlocks: 2,
    });
    expect(result.markets[0].opportunityEpisodes.episodes[0]).to.include({
      startBlock: 1,
      endBlock: 2,
      blocks: 2,
      firstNetProfitBaseUnits: "100",
      peakNetProfitBaseUnits: "120",
    });
  });

  it("rejects overlapping runs and out-of-order market observations", function () {
    const analysis = new CanonicalShadowAnalysis();
    analysis.addObservation(observation({ blockNumber: 2 }), { source: "first" });
    expect(() =>
      analysis.addObservation(observation({ blockNumber: 3 }), { source: "second" }),
    ).to.throw("appears in multiple inputs");
    expect(() =>
      analysis.addObservation(observation({ blockNumber: 2 }), { source: "first" }),
    ).to.throw("block order is not strictly increasing");
  });

  it("fails closed when a gas-profitable audit omits net profit", function () {
    const analysis = new CanonicalShadowAnalysis();
    const value = observation({ blockNumber: 1 });
    value.exactAudit.exactNetAfterMaximumGas = null;
    expect(() => analysis.addObservation(value, { source: "first" })).to.throw(
      "exactAudit.exactNetAfterMaximumGas must be an unsigned integer",
    );
  });
});
