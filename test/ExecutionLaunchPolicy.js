import { expect } from "chai";

import {
  authorizeExecutionIntent,
  normalizeExecutionLaunchPolicy,
} from "../src/app/services/executionLaunchPolicy.js";

const executor = "0x2000000000000000000000000000000000000002";
const runtimeHash = `0x${"11".repeat(32)}`;

function policy(overrides = {}) {
  return {
    version: 1,
    globalState: "armed",
    markets: [
      {
        marketId: "base-usdc-weth",
        state: "armed",
        chainId: "8453",
        executorAddress: executor,
        runtimeHash,
        maximumGasLimit: "200000",
        maximumFeePerGasWei: "20",
        minimumNetProfitBaseUnits: "5",
        maximumConsecutiveFailures: 2,
        requiredConfirmations: 2,
        maximumReplacementScanBlocks: 256,
      },
    ],
    ...overrides,
  };
}

function intent(overrides = {}) {
  return {
    marketId: "base-usdc-weth",
    chainId: 8453n,
    executorAddress: executor,
    runtimeHash,
    gasLimit: 150000n,
    preflightMode: "required",
    transactionMinimumProfit: 6n,
    maximumGasCostDepositToken: 1n,
    transaction: { gasPrice: "10" },
    ...overrides,
  };
}

describe("execution launch policy", function () {
  it("authorizes only the exact armed market identity inside its fee bounds", function () {
    const result = authorizeExecutionIntent({ policy: policy(), intent: intent() });
    expect(result.authorized).to.equal(true);
    expect(result.market.marketId).to.equal("base-usdc-weth");
  });

  it("keeps the global and per-market switches fail-closed", function () {
    expect(
      authorizeExecutionIntent({
        policy: policy({ globalState: "paused" }),
        intent: intent(),
      }),
    ).to.include({ authorized: false, reason: "global-paused" });
    const marketPaused = policy();
    marketPaused.markets[0].state = "paused";
    expect(
      authorizeExecutionIntent({ policy: marketPaused, intent: intent() }),
    ).to.include({ authorized: false, reason: "market-paused" });
  });

  it("rejects changed executor identity and caps gas, fee, and failures", function () {
    expect(() =>
      authorizeExecutionIntent({
        policy: policy(),
        intent: intent({
          executorAddress: "0x3000000000000000000000000000000000000003",
        }),
      }),
    ).to.throw("executor does not match");
    expect(
      authorizeExecutionIntent({
        policy: policy(),
        intent: intent({ gasLimit: 200001n }),
      }),
    ).to.include({ authorized: false, reason: "gas-limit-cap" });
    expect(
      authorizeExecutionIntent({
        policy: policy(),
        intent: intent({ transaction: { maxFeePerGas: "21" } }),
      }),
    ).to.include({ authorized: false, reason: "fee-cap" });
    expect(
      authorizeExecutionIntent({
        policy: policy(),
        intent: intent(),
        consecutiveFailures: 2,
      }),
    ).to.include({ authorized: false, reason: "failure-circuit-open" });
  });

  it("rejects duplicate and malformed operator policy", function () {
    const duplicate = policy();
    duplicate.markets.push({ ...duplicate.markets[0] });
    expect(() => normalizeExecutionLaunchPolicy(duplicate)).to.throw(
      "duplicate launch market",
    );
    expect(() =>
      normalizeExecutionLaunchPolicy({ ...policy(), globalState: "enabled" }),
    ).to.throw("paused or armed");
  });

  it("keeps explicitly uncalibrated markets paused until both caps are supplied", function () {
    const uncalibrated = policy({ globalState: "paused" });
    uncalibrated.markets[0].state = "paused";
    uncalibrated.markets[0].maximumGasLimit = null;
    uncalibrated.markets[0].maximumFeePerGasWei = null;
    expect(normalizeExecutionLaunchPolicy(uncalibrated).markets[0]).to.include({
      maximumGasLimit: null,
      maximumFeePerGasWei: null,
    });
    uncalibrated.globalState = "armed";
    expect(authorizeExecutionIntent({ policy: uncalibrated, intent: intent() }))
      .to.include({ authorized: false, reason: "market-paused" });
    uncalibrated.markets[0].state = "armed";
    expect(() => normalizeExecutionLaunchPolicy(uncalibrated))
      .to.throw("requires calibrated gas and fee caps when armed");
    uncalibrated.markets[0].state = "paused";
    uncalibrated.markets[0].maximumGasLimit = undefined;
    expect(() => normalizeExecutionLaunchPolicy(uncalibrated))
      .to.throw("maximumGasLimit must be a positive integer");
  });

  it("requires a reviewed net floor and rechecks it against the audited token gas bound", function () {
    const missing = policy();
    delete missing.markets[0].minimumNetProfitBaseUnits;
    expect(() => normalizeExecutionLaunchPolicy(missing)).to.throw(
      "minimumNetProfitBaseUnits is required for armed preflight",
    );
    expect(authorizeExecutionIntent({
      policy: policy(),
      intent: intent({ transactionMinimumProfit: 5n }),
    })).to.include({ authorized: false, reason: "minimum-net-profit-floor" });
    const raised = policy();
    raised.markets[0].minimumNetProfitBaseUnits = "6";
    expect(authorizeExecutionIntent({ policy: raised, intent: intent() }))
      .to.include({ authorized: false, reason: "minimum-net-profit-floor" });
    expect(authorizeExecutionIntent({
      policy: policy(),
      intent: intent({ maximumGasCostDepositToken: null }),
    })).to.include({ authorized: false, reason: "missing-gas-cost-evidence" });
  });

  it("requires an explicit token-profit floor when preflight is disabled", function () {
    const direct = policy();
    direct.markets[0].preflightMode = "disabled";
    direct.markets[0].minimumNetProfitBaseUnits = null;
    expect(() => normalizeExecutionLaunchPolicy(direct)).to.throw(
      "minimumProfitBaseUnits is required",
    );

    direct.markets[0].minimumProfitBaseUnits = "1201";
    expect(() => normalizeExecutionLaunchPolicy(direct)).to.throw(
      "additionalNativeFeeUpperBoundWei is required",
    );
    direct.markets[0].additionalNativeFeeUpperBoundWei = "100";
    const normalized = normalizeExecutionLaunchPolicy(direct);
    expect(normalized.markets[0]).to.include({
      preflightMode: "disabled",
      minimumProfitBaseUnits: 1_201n,
      additionalNativeFeeUpperBoundWei: 100n,
    });

    expect(
      authorizeExecutionIntent({
        policy: direct,
        intent: intent({
          preflightMode: "disabled",
          transactionMinimumProfit: 1_200n,
          additionalNativeCostWei: 100n,
        }),
      }),
    ).to.include({ authorized: false, reason: "minimum-profit-floor" });
    expect(
      authorizeExecutionIntent({
        policy: direct,
        intent: intent({
          preflightMode: "disabled",
          transactionMinimumProfit: 1_201n,
          additionalNativeCostWei: 100n,
        }),
      }).authorized,
    ).to.equal(true);
    expect(
      authorizeExecutionIntent({
        policy: direct,
        intent: intent({
          preflightMode: "disabled",
          transactionMinimumProfit: 1_201n,
          additionalNativeCostWei: 99n,
        }),
      }),
    ).to.include({ authorized: false, reason: "additional-native-fee-bound" });
    const required = policy();
    required.markets[0].additionalNativeFeeUpperBoundWei = "100";
    expect(() => normalizeExecutionLaunchPolicy(required)).to.throw(
      "only used in direct mode",
    );
    expect(
      authorizeExecutionIntent({
        policy: direct,
        intent: intent(),
      }),
    ).to.include({ authorized: false, reason: "preflight-mode-changed" });
  });
});
