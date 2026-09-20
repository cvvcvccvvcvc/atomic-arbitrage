import fs from "node:fs";

import { expect } from "chai";
import { Interface } from "ethers";

import { parseExecutorDeploymentManifest } from "../src/adapters/evm/manifestDeployedExecutor.js";
import {
  executorOwnerActionPlanHash,
  jsonExecutorOwnerActionPlan,
  prepareExecutorOwnerActionPlan,
} from "../src/app/services/prepareExecutorOwnerActionPlan.js";
import { REVIEWED_EXECUTOR_DEPLOYMENT_PLANS } from "../src/app/services/reviewedExecutorDeploymentPlans.js";

const owner = "0x1000000000000000000000000000000000000001";
const initialOperator = "0x2000000000000000000000000000000000000002";
const currentOperator = "0x3000000000000000000000000000000000000003";
const replacementOperator = "0x4000000000000000000000000000000000000004";
const hash = (byte) => `0x${byte.repeat(64)}`;
const artifactNames = [
  ...new Set(
    REVIEWED_EXECUTOR_DEPLOYMENT_PLANS.map(({ artifactName }) => artifactName),
  ),
];
const artifacts = Object.fromEntries(
  artifactNames.map((name) => [
    name,
    JSON.parse(
      fs.readFileSync(`artifacts/contracts/${name}.sol/${name}.json`, "utf8"),
    ),
  ]),
);

function manifest() {
  return parseExecutorDeploymentManifest(
    {
      version: 1,
      chainId: 8453,
      deploymentOwnerAddress: owner,
      deploymentOperatorAddress: initialOperator,
      ownerAddress: owner,
      operatorAddress: currentOperator,
      executors: artifactNames.map((artifactName, index) => ({
        marketId: `market-${index}`,
        artifactName,
        executorAddress: `0x${(index + 10).toString(16).padStart(40, "0")}`,
        runtimeHash: hash(String(index + 1)),
        deploymentDataHash: hash(String(index + 3)),
      })),
    },
    8453,
  );
}

describe("prepare executor owner action plan", function () {
  it("prepares one portable pause call per deployed executor", function () {
    const plan = prepareExecutorOwnerActionPlan({
      manifest: manifest(),
      artifacts,
      action: "pause",
    });
    expect(plan).to.include({
      version: 1,
      chainId: 8453,
      action: "pause",
      ownerAddress: owner,
      currentOperatorAddress: currentOperator,
      replacementOperatorAddress: null,
    });
    expect(plan.calls).to.have.length(artifactNames.length);
    expect(plan.calls.every(({ value }) => value === "0")).to.equal(true);
    const iface = new Interface(["function pause()"]);
    expect(
      plan.calls.every(({ data }) => data === iface.encodeFunctionData("pause")),
    ).to.equal(true);
    expect(plan.planHash).to.equal(executorOwnerActionPlanHash(plan));
    expect(jsonExecutorOwnerActionPlan(plan).planHash).to.equal(plan.planHash);
    const unpause = prepareExecutorOwnerActionPlan({
      manifest: manifest(),
      artifacts,
      action: "unpause",
    });
    const unpauseInterface = new Interface(["function unpause()"]);
    expect(
      unpause.calls.every(
        ({ data }) => data === unpauseInterface.encodeFunctionData("unpause"),
      ),
    ).to.equal(true);
  });

  it("rotates the current identity without changing constructor identity", function () {
    const plan = prepareExecutorOwnerActionPlan({
      manifest: manifest(),
      artifacts,
      action: "set-operator",
      replacementOperatorAddress: replacementOperator,
    });
    const iface = new Interface(["function setOperator(address)"]);
    expect(
      plan.calls.every(
        ({ data }) =>
          iface.decodeFunctionData("setOperator", data)[0] === replacementOperator,
      ),
    ).to.equal(true);
    expect(plan.replacementManifest).to.include({
      deploymentOwnerAddress: owner,
      deploymentOperatorAddress: initialOperator,
      ownerAddress: owner,
      operatorAddress: replacementOperator,
    });
  });

  it("rejects unsafe or unsupported owner actions before producing calls", function () {
    expect(() =>
      prepareExecutorOwnerActionPlan({
        manifest: manifest(),
        artifacts,
        action: "set-operator",
        replacementOperatorAddress: currentOperator,
      }),
    ).to.throw("replacement operator must be a different non-zero address");
    expect(() =>
      prepareExecutorOwnerActionPlan({
        manifest: manifest(),
        artifacts: {
          ...artifacts,
          AtomicIchiPoolFlashExecutor: { abi: [] },
        },
        action: "pause",
      }),
    ).to.throw("does not expose pause()");
  });
});
