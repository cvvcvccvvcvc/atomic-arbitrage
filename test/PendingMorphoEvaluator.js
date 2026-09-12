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
  pancakeSqrtPriceX96: 5n,
  pancakeTick: -1,
  pancakeLiquidity: 6n,
});

function pendingBlock() {
  return {
    number: "0x64",
    parentHash: "0xparent",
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
          executionCall: {
            to: "0x2000000000000000000000000000000000000002",
            data: "0x1234",
          },
        };
      },
      async estimateFees() {
        return {
          l1DataFeeUpperBoundWei: 0n,
          operatorFeeWei: 0n,
          unsignedTransactionSize: 100n,
        };
      },
    });

    expect(result).to.include({
      rpcClass: "test",
      stateReadLatencyMs: 20,
      candidateContextsShareCanonicalParent: true,
      candidateContextsMatchObservedPending: true,
      candidateMarketFingerprintsMatch: true,
      stateChangedDuringProbe: false,
    });
    expect(result.results[0]).to.include({
      executable: true,
      estimatedGasCostUSDC: "0.000001",
      estimatedNetSurplusUSDC: "0.999999",
      estimatedNetSurplusBaseUnits: 999_999n,
    });
    expect(result.results[1]).to.include({ executable: false });
  });
});
