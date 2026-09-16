import { expect } from "chai";

import { evaluatePoolFlashCandidate } from "../src/app/services/evaluatePoolFlashCandidate.js";

describe("pool-flash candidate evaluator", function () {
  it("rejects a micro-profit after one gas estimate without exact simulation", async function () {
    let exactCalls = 0;
    const result = await evaluatePoolFlashCandidate({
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
    const result = await evaluatePoolFlashCandidate({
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

  it("fails closed on an estimate or exact contract rejection", async function () {
    const estimateRejected = await evaluatePoolFlashCandidate({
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
    });

    const exactRejected = await evaluatePoolFlashCandidate({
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
