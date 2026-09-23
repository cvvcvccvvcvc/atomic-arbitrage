import { expect } from "chai";

import { prepareExecutionOpportunityBatch } from "../src/app/services/prepareExecutionOpportunityBatch.js";

const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
const operator = address(400);
const executor = address(200);
const blockHash = `0x${"11".repeat(32)}`;
const runtimeHash = `0x${"22".repeat(32)}`;

function route(id, poolId, fundingId = "morpho-usdc") {
  return {
    route: { id, poolIds: [poolId] },
    funding: {
      id: fundingId,
      protocol: "morpho",
      lenderAddress: address(900),
      assetAddress: address(1_000),
    },
    plan: {
      locallyProfitable: true,
      localNetProfitBaseUnits: 10_000n,
    },
  };
}

function opportunity({ id, vault, source, pools, routePlans }) {
  return {
    marketId: id,
    spec: {
      id,
      chainId: 8453,
      vaultSpec: { vaultAddress: vault, sourcePoolAddress: source },
      exitPools: pools,
    },
    marketView: {},
    selected: routePlans[0],
    routePlans,
  };
}

function marketPolicy(marketId, state = "armed", overrides = {}) {
  return {
    marketId,
    state,
    chainId: "8453",
    executorAddress: executor,
    runtimeHash,
    maximumGasLimit: "120000",
    maximumFeePerGasWei: "20",
    minimumNetProfitBaseUnits: "5",
    maximumConsecutiveFailures: 2,
    requiredConfirmations: 2,
    maximumReplacementScanBlocks: 256,
    ...overrides,
  };
}

function policy(markets) {
  return { version: 1, globalState: "armed", markets };
}

function audit(marketId, selected, profit = 1_000n) {
  return {
    submissionFresh: true,
    executorMode: "deployed",
    executorAddress: executor,
    executorOperator: operator,
    runtimeHash,
    reused: false,
    executable: true,
    gasProfitable: true,
    exactBlockNumber: 100,
    exactBlockHash: blockHash,
    gasLimit: 120_000n,
    gasPriceWei: 10n,
    additionalNativeCostWei: 100n,
    unsignedTransactionSizeUpperBound: 512n,
    transactionMinimumProfit: 100n,
    maximumGasCostDepositToken: 50n,
    exactNetAfterMaximumGas: profit - 50n,
    configuredRouteId: selected.route.id,
    configuredFundingId: selected.funding.id,
    exact: {
      profit,
      executionCall: {
        from: operator,
        to: executor,
        data: `0x12${marketId.length.toString(16).padStart(2, "0")}`,
        gas: "0x1d4c0",
      },
    },
  };
}

function rpc({ secondBlock = 100 } = {}) {
  const calls = [];
  let blocks = 0;
  return {
    calls,
    async request(method) {
      calls.push(method);
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getBlockByNumber") {
        blocks += 1;
        const number = blocks === 1 ? 100 : secondBlock;
        return {
          number: `0x${number.toString(16)}`,
          hash: number === 100 ? blockHash : `0x${"33".repeat(32)}`,
          timestamp: "0x64",
        };
      }
      if (method === "eth_getTransactionCount") return "0x7";
      if (method === "eth_getBalance") return "0x989680";
      throw new Error(`unexpected RPC ${method}`);
    },
  };
}

describe("prepare execution opportunity batch", function () {
  function fixture() {
    const sharedFallback = address(99);
    const sharedPrimary = address(21);
    const firstRoutes = [
      route("first-primary", "first-primary"),
      route("first-fallback", "first-fallback"),
    ];
    const first = opportunity({
      id: "first",
      vault: address(1),
      source: address(11),
      pools: [
        { id: "first-primary", poolAddress: sharedPrimary },
        { id: "first-fallback", poolAddress: sharedFallback },
      ],
      routePlans: firstRoutes,
    });
    const second = opportunity({
      id: "second",
      vault: address(2),
      source: address(12),
      pools: [{ id: "second-exit", poolAddress: sharedFallback }],
      routePlans: [route("second-route", "second-exit")],
    });
    const third = opportunity({
      id: "third",
      vault: address(3),
      source: address(13),
      pools: [{ id: "third-exit", poolAddress: sharedPrimary }],
      routePlans: [route("third-route", "third-exit")],
    });
    const exactSelection = new Map([
      ["first", firstRoutes[0]],
      ["second", second.selected],
      ["third", third.selected],
    ]);
    return { opportunities: [first, second, third], exactSelection };
  }

  it("shares RPC reads, schedules exact routes, and assigns contiguous nonces", async function () {
    const { opportunities, exactSelection } = fixture();
    opportunities[0] = {
      ...opportunities[0],
      signalMode: "current-canonical-head",
    };
    const client = rpc();
    const policies = policy(opportunities.map(({ marketId }) => marketPolicy(marketId)));
    const result = await prepareExecutionOpportunityBatch({
      opportunities,
      chainId: 8453n,
      readRpcClient: client,
      policyReader: { async readPolicy() { return policies; } },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      auditorForMarket: (marketId) => ({
        async audit(input) {
          expect(input.minimumNetProfitBaseUnits).to.equal(5n);
          return audit(marketId, exactSelection.get(marketId));
        },
      }),
      feePolicyForMarket: () => ({ audit: exact }) => ({
        gasPriceWei: exact.gasPriceWei,
      }),
    });

    expect(result.entries.map(({ opportunity: value }) => value.marketId)).to.deep.equal([
      "first",
      "second",
    ]);
    expect(result.entries[0].opportunity.signalMode).to.equal(
      "current-canonical-head",
    );
    expect(result.entries.map(({ intent }) => intent.nonce)).to.deep.equal([7, 8]);
    expect(result.skipped.find(({ marketId }) => marketId === "third")).to.include({
      marketId: "third",
      reason: "conflicting-resources",
    });
    expect(
      result.skipped.find(({ marketId }) => marketId === "third").conflictsWith,
    ).to.deep.equal(["first"]);
    expect(client.calls.filter((method) => method === "eth_getTransactionCount")).to.have.length(1);
    expect(client.calls.filter((method) => method === "eth_getBalance")).to.have.length(1);
    expect(client.calls.filter((method) => method === "eth_getBlockByNumber")).to.have.length(2);
  });

  it("selects the higher exact USDC profit when two approved routes share an exit", async function () {
    const { opportunities, exactSelection } = fixture();
    const conflicting = opportunities.filter(({ marketId }) => marketId !== "second");
    const policies = policy(conflicting.map(({ marketId }) => marketPolicy(marketId)));
    const result = await prepareExecutionOpportunityBatch({
      opportunities: conflicting,
      chainId: 8453n,
      readRpcClient: rpc(),
      policyReader: { async readPolicy() { return policies; } },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      auditorForMarket: (marketId) => ({
        async audit() {
          return audit(
            marketId,
            exactSelection.get(marketId),
            marketId === "third" ? 5_000n : 1_000n,
          );
        },
      }),
      feePolicyForMarket: () => ({ audit: exact }) => ({
        gasPriceWei: exact.gasPriceWei,
      }),
    });
    expect(result.entries.map(({ opportunity }) => opportunity.marketId)).to.deep.equal([
      "third",
    ]);
    expect(result.entries[0].intent.nonce).to.equal(7);
    expect(result.skipped.find(({ marketId }) => marketId === "first")).to.include({
      reason: "conflicting-resources",
    });
  });

  it("compacts nonces after the second policy read pauses one market", async function () {
    const { opportunities, exactSelection } = fixture();
    const initial = policy(opportunities.map(({ marketId }) => marketPolicy(marketId)));
    const final = policy([
      marketPolicy("first", "paused"),
      marketPolicy("second"),
      marketPolicy("third"),
    ]);
    const policies = [initial, final];
    const result = await prepareExecutionOpportunityBatch({
      opportunities,
      chainId: 8453n,
      readRpcClient: rpc(),
      policyReader: { async readPolicy() { return policies.shift(); } },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      auditorForMarket: (marketId) => ({
        async audit() { return audit(marketId, exactSelection.get(marketId)); },
      }),
      feePolicyForMarket: () => ({ audit: exact }) => ({
        gasPriceWei: exact.gasPriceWei,
      }),
    });

    expect(result.entries.map(({ opportunity: value }) => value.marketId)).to.deep.equal([
      "second",
    ]);
    expect(result.entries[0].intent.nonce).to.equal(7);
    expect(result.skipped.find(({ marketId }) => marketId === "first")).to.include({
      marketId: "first",
      reason: "market-paused",
    });
  });

  it("discards the whole prepared batch when the submit head changes", async function () {
    const { opportunities, exactSelection } = fixture();
    const result = await prepareExecutionOpportunityBatch({
      opportunities,
      chainId: 8453n,
      readRpcClient: rpc({ secondBlock: 101 }),
      policyReader: {
        async readPolicy() {
          return policy(opportunities.map(({ marketId }) => marketPolicy(marketId)));
        },
      },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      auditorForMarket: (marketId) => ({
        async audit() { return audit(marketId, exactSelection.get(marketId)); },
      }),
      feePolicyForMarket: () => ({ audit: exact }) => ({
        gasPriceWei: exact.gasPriceWei,
      }),
    });

    expect(result.entries).to.deep.equal([]);
    expect(result.skipped.filter(({ reason }) =>
      reason === "head-changed-during-batch-preparation"
    )).to.have.length(2);
  });

  it("requires a fresh preflight for a current-head projection", async function () {
    const { opportunities } = fixture();
    const candidate = {
      ...opportunities[0],
      signalMode: "current-canonical-head",
    };
    const client = rpc();
    const result = await prepareExecutionOpportunityBatch({
      opportunities: [candidate],
      chainId: 8453n,
      readRpcClient: client,
      policyReader: {
        async readPolicy() {
          return policy([
            marketPolicy(candidate.marketId, "armed", {
              preflightMode: "disabled",
              minimumProfitBaseUnits: "1",
              minimumNetProfitBaseUnits: null,
              additionalNativeFeeUpperBoundWei: "100",
            }),
          ]);
        },
      },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      auditorForMarket() {
        throw new Error("current-head direct mode must not reach the auditor");
      },
      feePolicyForMarket() {
        throw new Error("current-head direct mode must not reach fee policy");
      },
    });

    expect(result.entries).to.deep.equal([]);
    expect(result.skipped).to.have.length(1);
    expect(result.skipped[0]).to.include({
      marketId: candidate.marketId,
      reason: "current-head-requires-preflight",
    });
    expect(client.calls).to.deep.equal([]);
  });
});
