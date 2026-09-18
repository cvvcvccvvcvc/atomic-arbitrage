import { expect } from "chai";

import { canonicalShadowMarket } from "../src/config/markets/index.js";
import {
  MORPHO_V3_EXECUTOR_BINDINGS,
  morphoV3ExecutorArtifactName,
  morphoV3ExecutorConfiguration,
  supportsMorphoV3Candidate,
} from "../src/config/morphoV3ExecutorBindings.js";

function selectedFor(binding) {
  return Object.freeze({
    funding: Object.freeze({
      id: "morpho",
      protocol: "morpho",
      lenderAddress: binding.morphoAddress,
      feeBps: 0,
    }),
    route: Object.freeze({
      id: binding.routeId,
      poolIds: binding.poolIds,
    }),
  });
}

describe("Morpho/V3 executor bindings", function () {
  it("matches every reviewed binding to its immutable market descriptor", function () {
    expect(MORPHO_V3_EXECUTOR_BINDINGS).to.have.length(88);
    for (const binding of MORPHO_V3_EXECUTOR_BINDINGS) {
      const spec = canonicalShadowMarket(binding.marketId);
      const selected = selectedFor(binding);
      expect(
        supportsMorphoV3Candidate({ spec, selected }),
        `${binding.marketId}/${binding.routeId}`,
      ).to.equal(true);
      expect(morphoV3ExecutorConfiguration({ spec, selected })).to.include({
        expectedChainId: spec.chainId,
        vaultAddress: spec.vaultSpec.vaultAddress,
        sourcePoolAddress: spec.vaultSpec.sourcePoolAddress,
        depositTokenIndex: spec.vaultSpec.expectedDepositTokenIndex,
        entrySwap: spec.strategy?.kind === "entry-swap",
        exitProtocol: binding.exitProtocol,
        expectedExitRouteKey: binding.expectedExitRouteKey,
      });
      expect(morphoV3ExecutorArtifactName({ spec, selected })).to.be.a("string");
    }
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 1,
      ),
    ).to.have.length(30);
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 2,
      ),
    ).to.have.length(11);
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 3,
      ),
    ).to.have.length(8);
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 4,
      ),
    ).to.have.length(3);
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 5,
      ),
    ).to.have.length(5);
    expect(
      MORPHO_V3_EXECUTOR_BINDINGS.filter(
        ({ exitProtocol }) => exitProtocol === 6,
      ),
    ).to.have.length(1);
    expect(
      new Set(
        MORPHO_V3_EXECUTOR_BINDINGS.filter(({ chainId }) => chainId === 999).map(
          (binding) =>
            morphoV3ExecutorArtifactName({
              spec: canonicalShadowMarket(binding.marketId),
              selected: selectedFor(binding),
            }),
        ),
      ),
    ).to.deep.equal(
      new Set([
        "AtomicIchiMorphoV3HyperRouterExecutor",
        "AtomicIchiMorphoV3HyperSolidlyExecutor",
        "AtomicIchiMorphoV3HyperAlgebraExecutor",
        "AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor",
      ]),
    );
  });

  it("does not infer approval for another route or lender", function () {
    const binding = MORPHO_V3_EXECUTOR_BINDINGS.find(
      ({ marketId }) => marketId === "base-usdc-weth",
    );
    const spec = canonicalShadowMarket(binding.marketId);
    const selected = selectedFor(binding);
    expect(
      supportsMorphoV3Candidate({
        spec,
        selected: { ...selected, route: { id: "other", poolIds: ["other"] } },
      }),
    ).to.equal(false);
    expect(
      supportsMorphoV3Candidate({
        spec,
        selected: {
          ...selected,
          funding: {
            ...selected.funding,
            lenderAddress: "0x1000000000000000000000000000000000000001",
          },
        },
      }),
    ).to.equal(false);
  });
});
