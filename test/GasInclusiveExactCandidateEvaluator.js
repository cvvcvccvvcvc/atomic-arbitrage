import { expect } from "chai";

import { evaluateGasInclusiveExactCandidate } from "../src/app/services/evaluateGasInclusiveExactCandidate.js";

describe("gas-inclusive exact candidate evaluator", function () {
  it("rejects a micro-profit after one gas estimate without exact simulation", async function () {
    let exactCalls = 0;
    const result = await evaluateGasInclusiveExactCandidate({
      localProfit: 179n,
      gasPriceWei: 650_000_000_000n,
      gasLimitMultiplierBps: 12_000n,
      async estimateExecution({ minimumProfit }) {
        expect(minimumProfit).to.equal(1n);
        return { executable: true, executionGas: 1_569_801n };
      },
      async simulateExecution() {
        exactCalls += 1;
        throw new Error("must not run");
      },
      async priceNativeCost({ nativeCostWei, gasLimit }) {
        expect(gasLimit).to.equal(1_883_762n);
        expect(nativeCostWei).to.equal(1_224_445_300_000_000_000n);
        return 7_644n;
      },
    });

    expect(exactCalls).to.equal(0);
    expect(result).to.include({
      executable: true,
      gasProfitable: false,
      reason: "local-profit-does-not-cover-gas",
      maximumGasCostDepositToken: 7_644n,
      transactionMinimumProfit: 7_645n,
      localNetAfterMaximumGas: -7_465n,
    });
  });

  it("uses the maximum gas cost as the exact and transaction profit floor", async function () {
    let exactMinimumProfit;
    let exactGasLimit;
    const result = await evaluateGasInclusiveExactCandidate({
      localProfit: 20_000n,
      gasPriceWei: 10n,
      async estimateExecution() {
        return { executable: true, executionGas: 1_000n };
      },
      async simulateExecution({ minimumProfit, gasLimit }) {
        exactMinimumProfit = minimumProfit;
        exactGasLimit = gasLimit;
        return { executable: true, profit: 18_000n };
      },
      async priceNativeCost({ nativeCostWei }) {
        expect(nativeCostWei).to.equal(12_000n);
        return 12_000n;
      },
    });

    expect(exactMinimumProfit).to.equal(12_001n);
    expect(exactGasLimit).to.equal(1_200n);
    expect(result).to.include({
      executable: true,
      gasProfitable: true,
      transactionMinimumProfit: 12_001n,
      exactNetAfterMaximumGas: 6_000n,
    });
  });

  it("uses one final simulation with a reviewed production gas cap", async function () {
    let estimates = 0;
    let simulations = 0;
    const result = await evaluateGasInclusiveExactCandidate({
      localProfit: 20_000n,
      gasPriceWei: 10n,
      reviewedGasLimit: 1_500n,
      async estimateExecution() {
        estimates += 1;
        throw new Error("production cap must skip estimation");
      },
      async simulateExecution({ minimumProfit, gasLimit }) {
        simulations += 1;
        expect(minimumProfit).to.equal(15_001n);
        expect(gasLimit).to.equal(1_500n);
        return { executable: true, profit: 19_000n };
      },
      async priceNativeCost({ nativeCostWei, gasLimit }) {
        expect(nativeCostWei).to.equal(15_000n);
        expect(gasLimit).to.equal(1_500n);
        return 15_000n;
      },
    });

    expect(estimates).to.equal(0);
    expect(simulations).to.equal(1);
    expect(result).to.include({
      executable: true,
      gasProfitable: true,
      gasLimit: 1_500n,
      gasLimitSource: "reviewed-cap",
      exactNetAfterMaximumGas: 4_000n,
    });
    expect(result.estimate).to.equal(null);
  });

  it("fails closed on an estimate or exact contract rejection", async function () {
    const estimateRejected = await evaluateGasInclusiveExactCandidate({
      localProfit: 10n,
      gasPriceWei: 1n,
      async estimateExecution() {
        return { executable: false, revert: { name: "Unprofitable" } };
      },
      async simulateExecution() {
        throw new Error("must not run");
      },
      async priceNativeCost() {
        throw new Error("must not run");
      },
    });
    expect(estimateRejected).to.deep.include({
      executable: false,
      gasProfitable: false,
      reason: "gas-estimation-reverted",
      gasLimitSource: "estimated",
    });

    const exactRejected = await evaluateGasInclusiveExactCandidate({
      localProfit: 10_000n,
      gasPriceWei: 1n,
      async estimateExecution() {
        return { executable: true, executionGas: 100n };
      },
      async simulateExecution() {
        return { executable: false, revert: { name: "Unprofitable" } };
      },
      async priceNativeCost() {
        return 120n;
      },
    });
    expect(exactRejected).to.deep.include({
      executable: false,
      gasProfitable: false,
      reason: "exact-execution-reverted",
      transactionMinimumProfit: 121n,
    });
  });
});
