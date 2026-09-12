import { expect } from "chai";

import { evaluatePendingMorphoCandidates } from "../src/app/services/evaluatePendingMorphoCandidates.js";

const context = Object.freeze({
  number: 100,
  parentHash: "0xparent",
  timestamp: 1_000,
});
const marketFingerprint = Object.freeze({
  vaultTotalWETH: 1n,
  vaultTotalUSDC: 2n,
  vaultDepositLimitUSDC: 3n,
  vaultTotalSupply: 4n,
  vaultBaseLiquidity: 5n,
  vaultBaseWETH: 6n,
  vaultBaseUSDC: 7n,
  vaultLimitLiquidity: 8n,
  vaultLimitWETH: 9n,
  vaultLimitUSDC: 10n,
  sourceSqrtPriceX96: 11n,
  sourceTick: -2,
  vaultFreeWETH: 12n,
  vaultFreeUSDC: 13n,
  pancakeSqrtPriceX96: 14n,
  pancakeTick: -1,
  pancakeLiquidity: 15n,
});

function pendingBlock() {
  return {
    number: "0x64",
    parentHash: "0xparent",
    timestamp: "0x3e8",
    stateRoot: "0xstate",
    gasUsed: "0x100",
    baseFeePerGas: "0x50",
    transactions: ["0xtx"],
  };
}

describe("pending Morpho candidate evaluator", function () {
  it("keeps candidate comparison and post-fee net in one pending evaluation", async function () {
    const rpcClient = {
      async request(method) {
        if (method === "eth_getBlockByNumber") return pendingBlock();
        if (method === "eth_gasPrice") return "0x64";
        throw new Error(`unexpected RPC method ${method}`);
      },
    };
    const candidates = [
      { display: "100", amount: 100_000_000n },
      { display: "200", amount: 200_000_000n },
    ];
    const result = await evaluatePendingMorphoCandidates({
      rpcClient,
      executorArtifact: { unused: true },
      candidates,
      rpcClass: "test",
      gasMultiplierBps: 10_000n,
      transactionGasOverhead: 0n,
      expectedPendingState: {
        number: 100,
        parentHash: "0xparent",
        timestamp: 1_000,
        transactionCount: 1,
        lastTransaction: "0xtx",
      },
      expectedMarketFingerprint: marketFingerprint,
      now: (() => {
        const values = [10, 30];
        return () => values.shift();
      })(),
      wallClockMs: () => 1_000_000,
      async simulate({ amountInUSDC }) {
        if (amountInUSDC === candidates[1].amount) {
          return {
            executable: false,
            executionGas: 900n,
            rpcLatencyMs: 12,
            simulationContext: context,
            marketFingerprint,
            revert: { name: "Error", args: ["Too little received"] },
          };
        }
        return {
          executable: true,
          wethSold: 1_000_000_000_000_000_000n,
          swapOutputUSDC: 2_500_000_000n,
          surplusUSDC: 1_000_000n,
          executionGas: 1_000n,
          rpcLatencyMs: 10,
          simulationContext: context,
          marketFingerprint,
          feeUpperBounds: {
            unsignedTransactionSizeUpperBound: 256n,
            operatorFeeGasUpperBound: 2_000_000n,
            l1DataFeeUpperBoundWei: 0n,
            operatorFeeWei: 0n,
          },
          executionCall: {
            to: "0x2000000000000000000000000000000000000002",
            data: "0x1234",
          },
        };
      },
      async estimateFees() {
        throw new Error("embedded fee bounds must avoid a second RPC round");
      },
    });

    expect(result).to.include({
      rpcClass: "test",
      stateReadLatencyMs: 20,
      candidateContextsShareCanonicalParent: true,
      candidateContextsMatchObservedPending: true,
      candidateMarketFingerprintsMatch: true,
      stateChangedDuringProbe: false,
      observedPendingMatchesExpected: true,
      simulationMarketMatchesExpected: true,
      simulationContextsMatchExpected: true,
    });
    expect(result.results[0]).to.include({
      executable: true,
      wethSoldBaseUnits: 1_000_000_000_000_000_000n,
      swapOutputBaseUnits: 2_500_000_000n,
      estimatedGasCostUSDC: "0.000001",
      estimatedNetSurplusUSDC: "0.999999",
      estimatedNetSurplusBaseUnits: 999_999n,
      surplusBaseUnits: 1_000_000n,
    });
    expect(result.results[1]).to.include({ executable: false });
  });

  it("starts one exact simulation without pending block reads on the local path", async function () {
    const methods = [];
    let gasPriceResolved = false;
    const rpcClient = {
      async request(method) {
        methods.push(method);
        if (method === "eth_gasPrice") {
          await Promise.resolve();
          gasPriceResolved = true;
          return "0x64";
        }
        throw new Error(`unexpected RPC method ${method}`);
      },
    };
    const result = await evaluatePendingMorphoCandidates({
      rpcClient,
      executorArtifact: { unused: true },
      candidates: [{ display: "100", amount: 100_000_000n }],
      rpcClass: "test",
      readPendingFingerprint: false,
      expectedPendingState: {
        number: 100,
        parentHash: "0xparent",
        timestamp: 1_000,
        transactionCount: 1,
        lastTransaction: "0xtx",
      },
      expectedMarketFingerprint: marketFingerprint,
      async simulate() {
        expect(gasPriceResolved).to.equal(false);
        return {
          executable: false,
          executionGas: 900n,
          rpcLatencyMs: 12,
          simulationContext: context,
          marketFingerprint,
          revert: { name: "Error", args: ["negative"] },
        };
      },
    });

    expect(methods).to.deep.equal(["eth_gasPrice"]);
    expect(result).to.include({
      before: null,
      after: null,
      stateChangedDuringProbe: null,
      candidateContextsMatchObservedPending: null,
      observedPendingMatchesExpected: null,
      simulationContextsMatchExpected: true,
      simulationMarketMatchesExpected: true,
    });
  });

  it("rejects embedded fee bounds that do not cover the final transaction", async function () {
    const rpcClient = {
      async request(method) {
        if (method === "eth_gasPrice") return "0x64";
        throw new Error(`unexpected RPC method ${method}`);
      },
    };
    let error;
    try {
      await evaluatePendingMorphoCandidates({
        rpcClient,
        executorArtifact: { unused: true },
        candidates: [{ display: "100", amount: 100_000_000n }],
        rpcClass: "test",
        readPendingFingerprint: false,
        async simulate() {
          return {
            executable: true,
            wethSold: 1_000_000_000_000_000_000n,
            swapOutputUSDC: 2_500_000_000n,
            surplusUSDC: 1_000_000n,
            executionGas: 1_000n,
            rpcLatencyMs: 10,
            simulationContext: context,
            marketFingerprint,
            feeUpperBounds: {
              unsignedTransactionSizeUpperBound: 1n,
              operatorFeeGasUpperBound: 2_000_000n,
              l1DataFeeUpperBoundWei: 0n,
              operatorFeeWei: 0n,
            },
            executionCall: {
              to: "0x2000000000000000000000000000000000000002",
              data: "0x1234",
            },
          };
        },
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.equal(
      "simulated fee upper bounds do not cover the transaction",
    );
  });
});
