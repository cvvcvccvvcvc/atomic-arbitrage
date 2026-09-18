import { expect } from "chai";

import {
  REVIEWED_EXECUTOR_DEPLOYMENT_PLANS,
  reviewedExecutorDeploymentPlans,
} from "../src/app/services/reviewedExecutorDeploymentPlans.js";

describe("reviewed executor deployment plans", function () {
  it("includes only markets with immutable execution and exact gas pricing", function () {
    const counts = Object.fromEntries(
      [1, 14, 56, 146, 999, 4_114, 8453, 57_073].map((chainId) => [
        chainId,
        reviewedExecutorDeploymentPlans(chainId).length,
      ]),
    );
    expect(counts).to.deep.equal({
      1: 10,
      14: 6,
      56: 7,
      146: 24,
      999: 21,
      4114: 7,
      8453: 57,
      57073: 5,
    });
    expect(REVIEWED_EXECUTOR_DEPLOYMENT_PLANS).to.have.length(137);
    expect(
      reviewedExecutorDeploymentPlans(8453).map(({ marketId }) => marketId),
    ).to.include.members([
      "base-usdc-cbbtc",
      "base-cbbtc-usdc",
      "base-usdc-dai",
      "base-usdc-kibble",
      "base-usdc-wtcoin",
      "base-usdc-mrdn",
      "base-vvv-usdc",
      "base-usdc-wtcoin-aerodrome-v2",
      "base-cbbtc-kibble",
      "base-mcade-weth",
      "base-kibble-cbbtc",
      "base-kibble-usdc",
      "base-tibbir-weth",
      "base-wolf-weth",
      "base-wtcoin-usdc",
      "base-wtcoin-usdc-aerodrome-v2",
      "base-lfi-usdc",
      "base-wtmstr-cbbtc",
      "base-zen-usdc",
      "base-dextf-weth",
      "base-brett-weth",
      "base-frxusd-brz",
      "base-brz-frxusd",
      "base-usdc-hydx",
      "base-virtual-ceo",
    ]);
  });

  it("keeps one unique market and one reviewed artifact per plan", function () {
    const ids = REVIEWED_EXECUTOR_DEPLOYMENT_PLANS.map(({ marketId }) => marketId);
    expect(new Set(ids).size).to.equal(ids.length);
    expect(
      REVIEWED_EXECUTOR_DEPLOYMENT_PLANS.every(({ artifactName }) =>
        [
          "AtomicIchiMorphoV3Executor",
          "AtomicIchiMorphoV3HyperRouterExecutor",
          "AtomicIchiMorphoV3HyperSolidlyExecutor",
          "AtomicIchiMorphoV3HyperAlgebraExecutor",
          "AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor",
          "AtomicIchiPoolFlashExecutor",
        ].includes(artifactName),
      ),
    ).to.equal(true);
  });
});
