import { expect } from "chai";

import { exactAuditProfileBinding } from "../src/app/services/exactAuditProfile.js";

describe("exact audit profile", function () {
  it("binds every launch profile to its reviewed executor artifacts", function () {
    const cases = [
      ["base-morpho-pancake", 8_453, ["AtomicIchiPancakeMorphoExecutor"]],
      ["canonical-morpho-v3", 8_453, ["AtomicIchiMorphoV3Executor"]],
      ["canonical-morpho-v3", 1, ["AtomicIchiMorphoV3Executor"]],
      [
        "canonical-morpho-v3",
        999,
        [
          "AtomicIchiMorphoV3HyperRouterExecutor",
          "AtomicIchiMorphoV3HyperSolidlyExecutor",
          "AtomicIchiMorphoV3HyperAlgebraExecutor",
          "AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor",
        ],
      ],
      ["bsc-aave-pancake", 56, ["AtomicIchiPoolFlashExecutor"]],
      ["sonic-silo-shadow", 146, ["AtomicIchiPoolFlashExecutor"]],
      ["flare-pool-flash", 14, ["AtomicIchiPoolFlashExecutor"]],
      ["citrea-algebra-path", 4_114, ["AtomicIchiPoolFlashExecutor"]],
      ["ink-pool-flash", 57_073, ["AtomicIchiPoolFlashExecutor"]],
    ];
    for (const [profile, chainId, artifactNames] of cases) {
      expect(exactAuditProfileBinding(profile, chainId).artifactNames).to.deep.equal(
        artifactNames,
      );
    }
  });

  it("rejects a profile on a different chain", function () {
    expect(() => exactAuditProfileBinding("ink-pool-flash", 8_453)).to.throw(
      "unsupported exact audit profile ink-pool-flash for chain 8453",
    );
  });
});
