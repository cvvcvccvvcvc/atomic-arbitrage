import fs from "node:fs";

import { expect } from "chai";

import {
  createManifestDeployedExecutorPreparer,
  executorDeploymentDataHash,
  parseExecutorDeploymentManifest,
} from "../src/adapters/evm/manifestDeployedExecutor.js";
import {
  FLARE_REVIEW_MARKETS_BY_ID,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";

const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);
const artifactName = "AtomicIchiPoolFlashExecutor";
const spec = FLARE_REVIEW_MARKETS_BY_ID["flare-usdt0-wflr"];
const configuration = flareExecutorConfiguration(spec);
const ownerAddress = "0x3000000000000000000000000000000000000003";
const operatorAddress = "0x4000000000000000000000000000000000000004";
const rotatedOperatorAddress = "0x6000000000000000000000000000000000000006";
const executorAddress = "0x5000000000000000000000000000000000000005";
const runtimeHash = `0x${"11".repeat(32)}`;

async function manifest(overrides = {}) {
  const deploymentDataHash = await executorDeploymentDataHash({
    executorArtifact: artifact,
    ownerAddress,
    operatorAddress,
    configuration,
  });
  return parseExecutorDeploymentManifest(
    {
      version: 1,
      chainId: 14,
      ownerAddress,
      operatorAddress,
      executors: [
        {
          marketId: spec.id,
          artifactName,
          executorAddress,
          runtimeHash,
          deploymentDataHash,
          ...overrides,
        },
      ],
    },
    14,
  );
}

describe("manifest deployed executor", function () {
  it("binds current artifact and configuration before preparing on-chain code", async function () {
    const parsed = await manifest();
    let observed;
    const prepare = createManifestDeployedExecutorPreparer({
      manifest: parsed,
      artifactNameForCandidate({ spec: observedSpec, selected }) {
        expect(observedSpec).to.equal(spec);
        expect(selected).to.deep.equal({ route: "reviewed" });
        return artifactName;
      },
      async prepareDeployed(options) {
        observed = options;
        return { mode: "deployed", runtimeHash };
      },
    });
    const prepared = await prepare({
      rpcClient: { request() {} },
      executorArtifact: artifact,
      configuration,
      spec,
      selected: { route: "reviewed" },
      blockParameter: "0x42",
    });

    expect(observed).to.include({
      executorAddress,
      expectedRuntimeHash: runtimeHash,
      expectedOwnerAddress: ownerAddress,
      expectedOperatorAddress: operatorAddress,
      blockParameter: "0x42",
    });
    expect(prepared).to.include({ mode: "deployed", runtimeHash });
    expect(prepared.deploymentDataHash).to.equal(
      parsed.executors[0].deploymentDataHash,
    );
  });

  it("rejects duplicate markets, wrong chains, and changed constructor data", async function () {
    const parsed = await manifest({ deploymentDataHash: `0x${"22".repeat(32)}` });
    const prepare = createManifestDeployedExecutorPreparer({
      manifest: parsed,
      artifactName,
      async prepareDeployed() {
        throw new Error("must not reach RPC");
      },
    });
    let failure;
    try {
      await prepare({
        rpcClient: { request() {} },
        executorArtifact: artifact,
        configuration,
        spec,
        blockParameter: "0x42",
      });
    } catch (error) {
      failure = error;
    }
    expect(failure.message).to.equal(
      `deployment manifest configuration mismatch for ${spec.id}`,
    );

    const raw = {
      version: 1,
      chainId: 14,
      ownerAddress,
      operatorAddress,
      executors: [parsed.executors[0], parsed.executors[0]],
    };
    expect(() => parseExecutorDeploymentManifest(raw, 14)).to.throw(
      `manifest contains duplicate market ${spec.id}`,
    );
    expect(() =>
      parseExecutorDeploymentManifest({ ...raw, executors: [parsed.executors[0]] }, 8453),
    ).to.throw("executor deployment manifest is for another chain");
  });

  it("keeps immutable constructor identity separate from a rotated operator", async function () {
    const original = await manifest();
    const rotated = parseExecutorDeploymentManifest(
      {
        ...original,
        deploymentOwnerAddress: ownerAddress,
        deploymentOperatorAddress: operatorAddress,
        operatorAddress: rotatedOperatorAddress,
      },
      14,
    );
    let observed;
    const prepare = createManifestDeployedExecutorPreparer({
      manifest: rotated,
      artifactName,
      async prepareDeployed(options) {
        observed = options;
        return { mode: "deployed", runtimeHash };
      },
    });
    await prepare({
      rpcClient: { request() {} },
      executorArtifact: artifact,
      configuration,
      spec,
      blockParameter: "0x42",
    });
    expect(observed).to.include({
      expectedOwnerAddress: ownerAddress,
      expectedOperatorAddress: rotatedOperatorAddress,
    });
  });
});
