import { expect } from "chai";

import {
  BaseMorphoCandidateAuditor,
  baseMorphoMarketFingerprintMatches,
  baseNativeCostInUsdc,
} from "../src/app/services/baseMorphoCandidateAuditor.js";
import { canonicalShadowMarket } from "../src/config/markets/index.js";

const HASH = `0x${"12".repeat(32)}`;
const localFingerprint = Object.freeze({
  vaultTotal0: 1n,
  vaultTotal1: 2n,
  vaultDeposit1Max: 3n,
  vaultTotalSupply: 4n,
  vaultBaseLiquidity: 5n,
  vaultBase0: 6n,
  vaultBase1: 7n,
  vaultLimitLiquidity: 8n,
  vaultLimit0: 9n,
  vaultLimit1: 10n,
  sourceSqrtPriceX96: 11n,
  sourceTick: -2,
  vaultFree0: 12n,
  vaultFree1: 13n,
  exitRouteId: "pancake-1bp",
  exitRouteFeePips: Object.freeze([100]),
  exitPoolId: "pancake-1bp",
  exitFeePips: 100,
  exitSqrtPriceX96: 1n << 96n,
  exitTick: -1,
  exitLiquidity: 15n,
});
const exactFingerprint = Object.freeze({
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
  pancakeSqrtPriceX96: 1n << 96n,
  pancakeTick: -1,
  pancakeLiquidity: 15n,
});

function routePlans({ profitable = true } = {}) {
  return [
    {
      route: { id: "aerodrome-0.8bp" },
      funding: { id: "morpho", protocol: "morpho", feeBps: 0 },
      plan: { locallyProfitable: true, localNetProfitBaseUnits: 99_999n },
    },
    {
      route: { id: "pancake-1bp" },
      funding: { id: "morpho", protocol: "morpho", feeBps: 0 },
      plan: {
        locallyProfitable: profitable,
        candidate: { amount: 1_000_000n },
        localNetProfitBaseUnits: 50_000n,
        marketFingerprint: localFingerprint,
      },
    },
  ];
}

describe("Base Morpho candidate auditor", function () {
  it("matches the generic local market fingerprint to the fixed executor reads", function () {
    expect(baseMorphoMarketFingerprintMatches(localFingerprint, exactFingerprint)).to.equal(
      true,
    );
    expect(
      baseMorphoMarketFingerprintMatches(localFingerprint, {
        ...exactFingerprint,
        pancakeTick: 0,
      }),
    ).to.equal(false);
  });

  it("includes OP Stack fee bounds and a conservative spot-price reserve", function () {
    expect(
      baseNativeCostInUsdc({
        executionNativeCostWei: 1_000n,
        estimate: {
          feeUpperBounds: {
            l1DataFeeUpperBoundWei: 100n,
            operatorFeeWei: 10n,
          },
          marketFingerprint: exactFingerprint,
        },
      }),
    ).to.equal(1_122n);
  });

  it("audits the executable Pancake plan rather than a better unsupported route", async function () {
    const calls = [];
    const auditor = new BaseMorphoCandidateAuditor({
      rpcClient: {
        async request(method) {
          expect(method).to.equal("eth_gasPrice");
          return "0xa";
        },
      },
      executorArtifact: { abi: [], bytecode: "0x01" },
      minimumBlockAgeMs: 0,
      async simulate({ minimumSurplusUSDC, gasLimit }) {
        calls.push({ minimumSurplusUSDC, gasLimit });
        return {
          executable: true,
          surplusUSDC: 40_000n,
          executionGas: 1_000n,
          simulationContext: { number: 101, parentHash: HASH, timestamp: 1_001 },
          marketFingerprint: exactFingerprint,
          feeUpperBounds: {
            l1DataFeeUpperBoundWei: 0n,
            operatorFeeWei: 0n,
          },
        };
      },
    });
    const result = await auditor.audit({
      spec: canonicalShadowMarket("base-usdc-weth"),
      block: { number: 100, hash: HASH, timestamp: 1_000 },
      routePlans: routePlans(),
    });

    expect(calls).to.deep.equal([
      { minimumSurplusUSDC: 1n, gasLimit: undefined },
      { minimumSurplusUSDC: 12_121n, gasLimit: 1_200n },
    ]);
    expect(result).to.include({
      gasProfitable: true,
      configuredRouteId: "pancake-1bp",
      transactionMinimumProfit: 12_121n,
      exactNetAfterMaximumGas: 27_880n,
      exactBlockNumber: 100,
    });
  });

  it("records an unsupported local winner without calling exact RPC", async function () {
    let requests = 0;
    const auditor = new BaseMorphoCandidateAuditor({
      rpcClient: {
        async request() {
          requests += 1;
          return "0x1";
        },
      },
      executorArtifact: { abi: [], bytecode: "0x01" },
      minimumBlockAgeMs: 0,
    });
    const result = await auditor.audit({
      spec: canonicalShadowMarket("base-usdc-weth"),
      block: { number: 100, hash: HASH, timestamp: 1_000 },
      routePlans: routePlans({ profitable: false }),
    });
    expect(result).to.deep.include({
      auditable: false,
      reason: "configured-route-not-locally-profitable",
    });
    expect(requests).to.equal(0);
  });

  it("waits for canonical state propagation and retries only deployment readiness", async function () {
    const waits = [];
    let simulations = 0;
    const auditor = new BaseMorphoCandidateAuditor({
      rpcClient: { async request() { return "0xa"; } },
      executorArtifact: { abi: [], bytecode: "0x01" },
      wallClockMs: () => 1_000_000,
      async wait(milliseconds) { waits.push(milliseconds); },
      async simulate() {
        simulations += 1;
        if (simulations === 1) {
          throw new Error("transient executor deployment failed in simulation");
        }
        return {
          executable: true,
          surplusUSDC: 40_000n,
          executionGas: 1_000n,
          simulationContext: { number: 1001, parentHash: HASH, timestamp: 1_001 },
          marketFingerprint: exactFingerprint,
          feeUpperBounds: {
            l1DataFeeUpperBoundWei: 0n,
            operatorFeeWei: 0n,
          },
        };
      },
    });
    await auditor.audit({
      spec: canonicalShadowMarket("base-usdc-weth"),
      block: { number: 1000, hash: HASH, timestamp: 1_000 },
      routePlans: routePlans(),
    });
    expect(waits).to.deep.equal([5_000, 1_000]);
    expect(simulations).to.equal(3);
  });
});
