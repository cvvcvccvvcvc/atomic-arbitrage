import { expect } from "chai";

import {
  executionLaunchActivationHash,
  executionLaunchPolicyHash,
  jsonExecutionLaunchActivation,
  parseExecutionLaunchActivation,
  prepareExecutionLaunchActivation,
} from "../src/app/services/executionLaunchActivation.js";

const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;

function policy() {
  return {
    version: 1,
    globalState: "paused",
    markets: ["first", "second", "third"].map((marketId, index) => ({
      marketId,
      state: "paused",
      chainId: "8453",
      executorAddress: address(index + 1),
      runtimeHash: `0x${String(index + 1).repeat(64)}`,
      maximumGasLimit: "200000",
      maximumFeePerGasWei: "20",
      preflightMode: "required",
      minimumProfitBaseUnits: null,
      minimumNetProfitBaseUnits: "50000",
      maximumConsecutiveFailures: 2,
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    })),
  };
}

describe("execution launch activation", function () {
  it("binds an exact market selection and source policy into one review hash", function () {
    const source = policy();
    const plan = prepareExecutionLaunchActivation({
      policy: source,
      armedMarketIds: ["third", "first"],
    });
    expect(plan.chainId).to.equal(8453);
    expect(plan.armedMarketIds).to.deep.equal(["first", "third"]);
    expect(plan.targetPolicy.globalState).to.equal("armed");
    expect(plan.targetPolicy.markets.map(({ state }) => state)).to.deep.equal([
      "armed",
      "paused",
      "armed",
    ]);
    expect(plan.sourcePolicyHash).to.equal(executionLaunchPolicyHash(source));
    expect(plan.activationHash).to.equal(executionLaunchActivationHash(plan));
    expect(parseExecutionLaunchActivation(jsonExecutionLaunchActivation(plan)))
      .to.deep.equal(plan);
  });

  it("arms calibrated markets while keeping uncalibrated markets paused", function () {
    const source = policy();
    source.markets[1].maximumGasLimit = null;
    source.markets[1].maximumFeePerGasWei = null;
    source.markets[1].minimumNetProfitBaseUnits = null;
    const plan = prepareExecutionLaunchActivation({
      policy: source,
      armedMarketIds: ["first", "third"],
    });
    expect(plan.targetPolicy.markets[1]).to.include({
      state: "paused",
      maximumGasLimit: null,
      maximumFeePerGasWei: null,
    });
    expect(parseExecutionLaunchActivation(jsonExecutionLaunchActivation(plan)))
      .to.deep.equal(plan);
    expect(() => prepareExecutionLaunchActivation({
      policy: source,
      armedMarketIds: ["first", "second", "third"],
    })).to.throw("minimumNetProfitBaseUnits is required for armed preflight");
    source.markets[1].minimumNetProfitBaseUnits = "50000";
    expect(() => prepareExecutionLaunchActivation({
      policy: source,
      armedMarketIds: ["first", "second", "third"],
    })).to.throw("requires calibrated gas and fee caps when armed");
  });

  it("rejects unknown, duplicate, empty, and already-active selections", function () {
    expect(() =>
      prepareExecutionLaunchActivation({ policy: policy(), armedMarketIds: [] }),
    ).to.throw("non-empty array");
    expect(() =>
      prepareExecutionLaunchActivation({
        policy: policy(),
        armedMarketIds: ["first", "first"],
      }),
    ).to.throw("must be unique");
    expect(() =>
      prepareExecutionLaunchActivation({
        policy: policy(),
        armedMarketIds: ["unknown"],
      }),
    ).to.throw("unknown market unknown");
    const source = policy();
    source.globalState = "armed";
    source.markets[0].state = "armed";
    expect(() =>
      prepareExecutionLaunchActivation({
        policy: source,
        armedMarketIds: ["first"],
      }),
    ).to.throw("already matches");
  });

  it("rejects target-policy and activation-hash tampering", function () {
    const value = jsonExecutionLaunchActivation(
      prepareExecutionLaunchActivation({
        policy: policy(),
        armedMarketIds: ["second"],
      }),
    );
    value.targetPolicy.markets[0].state = "armed";
    expect(() => parseExecutionLaunchActivation(value)).to.throw(
      "armed markets do not match",
    );
    const fresh = structuredClone(
      jsonExecutionLaunchActivation(
        prepareExecutionLaunchActivation({
          policy: policy(),
          armedMarketIds: ["second"],
        }),
      ),
    );
    fresh.activationHash = `0x${"ff".repeat(32)}`;
    expect(() => parseExecutionLaunchActivation(fresh)).to.throw(
      "activation plan hash changed",
    );
  });
});
