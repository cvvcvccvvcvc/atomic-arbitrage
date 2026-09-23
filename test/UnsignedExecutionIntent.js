import { expect } from "chai";

import {
  buildDirectUnsignedExecutionIntent,
  buildUnsignedExecutionIntent,
} from "../src/app/services/buildUnsignedExecutionIntent.js";

const executorAddress = "0x2000000000000000000000000000000000000002";
const ownerAddress = "0x3000000000000000000000000000000000000003";
const operator = "0x4000000000000000000000000000000000000004";
const blockHash = `0x${"11".repeat(32)}`;
const runtimeHash = `0x${"22".repeat(32)}`;

function audit(overrides = {}) {
  return {
    executorMode: "deployed",
    executorAddress,
    executorOperator: operator,
    runtimeHash,
    reused: false,
    submissionFresh: true,
    executable: true,
    gasProfitable: true,
    exactBlockNumber: 123,
    exactBlockHash: blockHash,
    gasLimit: 120_000n,
    gasPriceWei: 10n,
    additionalNativeCostWei: 100n,
    unsignedTransactionSizeUpperBound: 512n,
    maximumTotalNativeCost: 1_200_100n,
    transactionMinimumProfit: 1_201n,
    exact: {
      profit: 1_500n,
      executionCall: {
        from: operator,
        to: executorAddress,
        data: "0x1234",
        gas: "0x1d4c0",
      },
    },
    ...overrides,
  };
}

function build(overrides = {}) {
  return buildUnsignedExecutionIntent({
    marketId: "base-usdc-weth",
    chainId: 8_453n,
    nonce: 7,
    audit: audit(),
    currentBlockNumber: 123,
    currentBlockHash: blockHash,
    maxFeePerGasWei: 10n,
    maxPriorityFeePerGasWei: 1n,
    ...overrides,
  });
}

function expectFailure(callback, message) {
  expect(callback).to.throw(message);
}

describe("unsigned execution intent", function () {
  it("freezes the exact deployed call into a typed unsigned transaction", function () {
    const intent = build();

    expect(intent).to.include({
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      nonce: 7,
      sender: operator,
      executorAddress,
      runtimeHash,
      exactBlockNumber: 123,
      exactBlockHash: blockHash,
      gasLimit: 120_000n,
      auditedGasPriceWei: 10n,
      additionalNativeCostWei: 100n,
      transactionMinimumProfit: 1_201n,
      exactProfit: 1_500n,
    });
    expect(intent.transaction).to.deep.include({
      type: 2,
      chainId: "8453",
      nonce: 7,
      gasLimit: "120000",
      maxFeePerGas: "10",
      maxPriorityFeePerGas: "1",
      to: executorAddress,
      data: "0x1234",
    });
    expect(intent.unsignedSerialized).to.match(/^0x[0-9a-f]+$/u);
    expect(intent.unsignedTransactionHash).to.match(/^0x[0-9a-f]{64}$/u);
  });

  it("supports a bounded legacy gas price", function () {
    const intent = build({
      maxFeePerGasWei: undefined,
      maxPriorityFeePerGasWei: undefined,
      gasPriceWei: 9n,
    });
    expect(intent.transaction).to.deep.include({ type: 0, gasPrice: "9" });
  });

  it("rejects transient, reused, stale, or unprofitable evidence", function () {
    for (const changed of [
      { executorMode: "transient" },
      { reused: true },
      { submissionFresh: false },
      { gasProfitable: false },
    ]) {
      expectFailure(() => build({ audit: audit(changed) }), /required|profitable/u);
    }
    expectFailure(
      () => build({ currentBlockNumber: 124 }),
      "exact audit is stale for the current canonical block",
    );
    expectFailure(
      () => build({ audit: audit({ exact: { ...audit().exact, profit: 1_200n } }) }),
      "exact profit is below the transaction minimum",
    );
  });

  it("rejects mutations after exact simulation", function () {
    expectFailure(
      () => build({ audit: audit({ executorAddress: ownerAddress }) }),
      "exact call target does not match deployed executor",
    );
    expectFailure(
      () => build({ audit: audit({ gasLimit: 120_001n }) }),
      "audit total native cost disagrees with its fee bounds",
    );
    expectFailure(
      () => build({ maxFeePerGasWei: 11n }),
      "transaction maximum fee exceeds the audited gas budget",
    );
  });

  it("refuses an OP Stack call larger than its priced L1 size bound", function () {
    expectFailure(
      () => build({ audit: audit({ unsignedTransactionSizeUpperBound: 1n }) }),
      "unsigned transaction exceeds the audited L1 fee size bound",
    );
    expectFailure(
      () => build({ audit: audit({ unsignedTransactionSizeUpperBound: null }) }),
      "audit unsignedTransactionSizeUpperBound must be a positive bigint",
    );
  });

  it("builds direct intent only from current reviewed execution evidence", function () {
    const execution = {
      ready: true,
      preflighted: false,
      executorMode: "deployed",
      executorAddress,
      executorOperator: operator,
      runtimeHash,
      blockNumber: 123,
      blockHash,
      gasLimit: 120_000n,
      transactionMinimumProfit: 1_201n,
      executionCall: {
        from: operator,
        to: executorAddress,
        data: "0x1234",
        gas: "0x1d4c0",
      },
    };
    const intent = buildDirectUnsignedExecutionIntent({
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      nonce: 7,
      execution,
      currentBlockNumber: 123,
      currentBlockHash: blockHash,
      maximumFeePerGasWei: 10n,
      additionalNativeFeeUpperBoundWei: 100n,
      maxFeePerGasWei: 10n,
      maxPriorityFeePerGasWei: 1n,
    });

    expect(intent).to.include({
      preflightMode: "disabled",
      additionalNativeCostWei: 100n,
      exactProfit: null,
      transactionMinimumProfit: 1_201n,
    });
    expect(() =>
      buildDirectUnsignedExecutionIntent({
        marketId: "base-usdc-weth",
        chainId: 8_453n,
        nonce: 7,
        execution,
        currentBlockNumber: 124,
        currentBlockHash: `0x${"33".repeat(32)}`,
        maximumFeePerGasWei: 10n,
        additionalNativeFeeUpperBoundWei: 100n,
        gasPriceWei: 10n,
      }),
    ).to.throw("direct execution evidence is stale");
  });
});
