import { expect } from "chai";

import {
  jsonExecutionLaunchPolicy,
  prepareExecutionLaunchPolicy,
} from "../src/app/services/prepareExecutionLaunchPolicy.js";

const hash = (byte) => `0x${byte.repeat(64)}`;
const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;

function manifest() {
  return {
    version: 1,
    chainId: 8453,
    executors: [
      { marketId: "first", executorAddress: address(1), runtimeHash: hash("1") },
      { marketId: "second", executorAddress: address(2), runtimeHash: hash("2") },
    ],
  };
}

function market(marketId) {
  return {
    marketId,
    maximumGasLimit: "2000000",
    maximumFeePerGasWei: "10000000",
    preflightMode: "required",
    minimumProfitBaseUnits: null,
    minimumNetProfitBaseUnits: "50000",
    additionalNativeFeeUpperBoundWei: null,
    maximumConsecutiveFailures: 2,
    requiredConfirmations: 2,
    maximumReplacementScanBlocks: 256,
  };
}

function calibration(ids = ["first", "second"]) {
  return { version: 1, chainId: 8453, markets: ids.map(market) };
}

describe("prepare execution launch policy", function () {
  it("binds every calibration to its deployed identity and stays fully paused", function () {
    const policy = prepareExecutionLaunchPolicy({
      manifest: manifest(),
      calibration: calibration(["second", "first"]),
    });
    expect(policy.globalState).to.equal("paused");
    expect(policy.markets.map(({ marketId }) => marketId)).to.deep.equal([
      "first",
      "second",
    ]);
    expect(policy.markets.every(({ state }) => state === "paused")).to.equal(true);
    expect(policy.markets[0]).to.include({
      chainId: 8453n,
      executorAddress: address(1),
      runtimeHash: hash("1"),
      maximumGasLimit: 2_000_000n,
    });
    expect(jsonExecutionLaunchPolicy(policy).markets[0]).to.include({
      chainId: "8453",
      maximumGasLimit: "2000000",
      minimumProfitBaseUnits: null,
      minimumNetProfitBaseUnits: "50000",
      additionalNativeFeeUpperBoundWei: null,
    });
  });

  it("preserves explicit missing caps for a deployed but uncalibrated market", function () {
    const input = calibration();
    input.markets[1].maximumGasLimit = null;
    input.markets[1].maximumFeePerGasWei = null;
    input.markets[1].minimumNetProfitBaseUnits = null;
    const prepared = prepareExecutionLaunchPolicy({ manifest: manifest(), calibration: input });
    expect(jsonExecutionLaunchPolicy(prepared).markets[1]).to.include({
      marketId: "second",
      state: "paused",
      maximumGasLimit: null,
      maximumFeePerGasWei: null,
      minimumNetProfitBaseUnits: null,
    });
  });

  it("rejects missing, extra, duplicate, and cross-chain calibration", function () {
    expect(() =>
      prepareExecutionLaunchPolicy({ manifest: manifest(), calibration: calibration(["first"]) }),
    ).to.throw("deployment market second has no calibration");
    expect(() =>
      prepareExecutionLaunchPolicy({
        manifest: manifest(),
        calibration: calibration(["first", "second", "extra"]),
      }),
    ).to.throw("calibration contains undeployed market extra");
    expect(() =>
      prepareExecutionLaunchPolicy({
        manifest: manifest(),
        calibration: calibration(["first", "first"]),
      }),
    ).to.throw("duplicate calibrated market first");
    expect(() =>
      prepareExecutionLaunchPolicy({
        manifest: manifest(),
        calibration: { ...calibration(), chainId: 1 },
      }),
    ).to.throw("launch calibration belongs to another chain");
  });

  it("rejects identity and activation fields in the calibration input", function () {
    const value = calibration();
    value.markets[0] = { ...value.markets[0], state: "armed" };
    expect(() =>
      prepareExecutionLaunchPolicy({ manifest: manifest(), calibration: value }),
    ).to.throw("markets[0] has unknown field state");
  });
});
