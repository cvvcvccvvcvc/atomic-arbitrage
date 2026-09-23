import { expect } from "chai";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  applyFileExecutionLaunchActivation,
  FileExecutionLaunchPolicy,
  pauseFileExecutionLaunchPolicy,
} from "../src/adapters/persistence/fileExecutionLaunchPolicy.js";
import {
  jsonExecutionLaunchActivation,
  prepareExecutionLaunchActivation,
} from "../src/app/services/executionLaunchActivation.js";

describe("file execution launch policy", function () {
  let directory;
  let policyPath;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-policy-"));
    policyPath = path.join(directory, "launch-policy.json");
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  async function failureOf(action) {
    try {
      await action();
    } catch (error) {
      return error;
    }
    throw new Error("expected action to fail");
  }

  it("treats a missing policy as a global pause", async function () {
    const reader = new FileExecutionLaunchPolicy({ policyPath });
    expect(await reader.readPolicy()).to.deep.equal({
      version: 1,
      globalState: "paused",
      markets: [],
    });
  });

  it("reads only a private valid policy file", async function () {
    await writeFile(
      policyPath,
      JSON.stringify({ version: 1, globalState: "paused", markets: [] }),
      { mode: 0o600 },
    );
    const reader = new FileExecutionLaunchPolicy({ policyPath });
    expect((await reader.readPolicy()).globalState).to.equal("paused");
    await chmod(policyPath, 0o644);
    let failure = null;
    try {
      await reader.readPolicy();
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.include("group/other");
  });

  it("atomically pauses an armed policy without changing its markets", async function () {
    const market = {
      marketId: "base-usdc-weth",
      state: "armed",
      chainId: "8453",
      executorAddress: "0x2000000000000000000000000000000000000002",
      runtimeHash: `0x${"11".repeat(32)}`,
      maximumGasLimit: "200000",
      maximumFeePerGasWei: "20",
      minimumNetProfitBaseUnits: "50000",
      maximumConsecutiveFailures: 2,
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    };
    await writeFile(
      policyPath,
      `${JSON.stringify({ version: 1, globalState: "armed", markets: [market] })}\n`,
      { mode: 0o600 },
    );

    expect(await pauseFileExecutionLaunchPolicy({ policyPath })).to.deep.equal({
      paused: true,
      changed: true,
      policyMissing: false,
    });
    const paused = await new FileExecutionLaunchPolicy({ policyPath }).readPolicy();
    expect(paused.globalState).to.equal("paused");
    expect(paused.markets).to.have.length(1);
    expect(paused.markets[0]).to.include({
      marketId: market.marketId,
      state: "armed",
      chainId: 8_453n,
    });
    expect(await pauseFileExecutionLaunchPolicy({ policyPath })).to.deep.equal({
      paused: true,
      changed: false,
      policyMissing: false,
    });
  });

  it("preserves an uncalibrated paused market while pausing the shared policy", async function () {
    const market = {
      marketId: "base-uncalibrated",
      state: "paused",
      chainId: "8453",
      executorAddress: "0x2000000000000000000000000000000000000002",
      runtimeHash: `0x${"11".repeat(32)}`,
      maximumGasLimit: null,
      maximumFeePerGasWei: null,
      minimumNetProfitBaseUnits: null,
      maximumConsecutiveFailures: 2,
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    };
    await writeFile(
      policyPath,
      `${JSON.stringify({ version: 1, globalState: "armed", markets: [market] })}\n`,
      { mode: 0o600 },
    );
    expect(await pauseFileExecutionLaunchPolicy({ policyPath }))
      .to.include({ paused: true, changed: true });
    const paused = await new FileExecutionLaunchPolicy({ policyPath }).readPolicy();
    expect(paused.markets[0]).to.include({
      maximumGasLimit: null,
      maximumFeePerGasWei: null,
    });
  });

  it("treats a missing policy as already paused", async function () {
    expect(await pauseFileExecutionLaunchPolicy({ policyPath })).to.deep.equal({
      paused: true,
      changed: false,
      policyMissing: true,
    });
  });

  it("applies only an exact approved activation and is retry-idempotent", async function () {
    const market = {
      marketId: "base-usdc-weth",
      state: "paused",
      chainId: "8453",
      executorAddress: "0x2000000000000000000000000000000000000002",
      runtimeHash: `0x${"11".repeat(32)}`,
      maximumGasLimit: "200000",
      maximumFeePerGasWei: "20",
      preflightMode: "required",
      minimumProfitBaseUnits: null,
      minimumNetProfitBaseUnits: "50000",
      maximumConsecutiveFailures: 2,
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    };
    await writeFile(
      policyPath,
      `${JSON.stringify({ version: 1, globalState: "paused", markets: [market] })}\n`,
      { mode: 0o600 },
    );
    const source = await new FileExecutionLaunchPolicy({ policyPath }).readPolicy();
    const plan = jsonExecutionLaunchActivation(
      prepareExecutionLaunchActivation({
        policy: source,
        armedMarketIds: [market.marketId],
      }),
    );
    expect(
      await failureOf(() => applyFileExecutionLaunchActivation({
        policyPath,
        plan,
        approvedActivationHash: `0x${"ff".repeat(32)}`,
      })),
    ).to.have.property("message").that.includes("approved activation hash");
    const applied = await applyFileExecutionLaunchActivation({
      policyPath,
      plan,
      approvedActivationHash: plan.activationHash,
    });
    expect(applied).to.include({
      activated: true,
      changed: true,
      chainId: 8453,
      armedMarketCount: 1,
    });
    const activated = await new FileExecutionLaunchPolicy({ policyPath }).readPolicy();
    expect(activated.globalState).to.equal("armed");
    expect(activated.markets[0].state).to.equal("armed");
    expect(
      await applyFileExecutionLaunchActivation({
        policyPath,
        plan,
        approvedActivationHash: plan.activationHash,
      }),
    ).to.include({ activated: true, changed: false });
  });

  it("rejects an activation after the source policy changes", async function () {
    const base = {
      version: 1,
      globalState: "paused",
      markets: [{
        marketId: "base-usdc-weth",
        state: "paused",
        chainId: "8453",
        executorAddress: "0x2000000000000000000000000000000000000002",
        runtimeHash: `0x${"11".repeat(32)}`,
        maximumGasLimit: "200000",
        maximumFeePerGasWei: "20",
        preflightMode: "required",
        minimumProfitBaseUnits: null,
        minimumNetProfitBaseUnits: "50000",
        maximumConsecutiveFailures: 2,
        requiredConfirmations: 2,
        maximumReplacementScanBlocks: 256,
      }],
    };
    await writeFile(policyPath, `${JSON.stringify(base)}\n`, { mode: 0o600 });
    const plan = jsonExecutionLaunchActivation(
      prepareExecutionLaunchActivation({
        policy: base,
        armedMarketIds: ["base-usdc-weth"],
      }),
    );
    base.markets[0].maximumGasLimit = "200001";
    await writeFile(policyPath, `${JSON.stringify(base)}\n`, { mode: 0o600 });
    expect(
      await failureOf(() => applyFileExecutionLaunchActivation({
        policyPath,
        plan,
        approvedActivationHash: plan.activationHash,
      })),
    ).to.have.property("message").that.includes(
      "changed after activation planning",
    );
  });
});
