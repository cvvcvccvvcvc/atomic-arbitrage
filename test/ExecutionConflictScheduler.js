import { expect } from "chai";

import {
  executionResourceKeys,
  scheduleExecutionOpportunities,
} from "../src/domain/executionConflictScheduler.js";

const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;

function opportunity({
  id,
  chain = 1,
  vault,
  source,
  pools,
  routes,
  routePlans = null,
  funding = { protocol: "morpho", lenderAddress: address(900) },
}) {
  const candidates = (routePlans ?? routes.map(({ id: routeId, poolIds }) => ({
    route: { id: routeId, poolIds },
    funding,
    plan: { locallyProfitable: true },
  }))).map((candidate) => ({ ...candidate, funding: candidate.funding ?? funding }));
  return {
    marketId: id,
    spec: {
      id,
      chainId: chain,
      vaultSpec: { vaultAddress: vault, sourcePoolAddress: source },
      exitPools: pools.map(({ id: poolId, poolAddress }) => ({
        id: poolId,
        poolAddress,
      })),
    },
    selected: candidates[0],
    routePlans: candidates,
  };
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function shuffle(values, random) {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function maximumIndependentSize(conflicts) {
  let maximum = 0;
  const count = conflicts.length;
  for (let mask = 0; mask < 1 << count; mask += 1) {
    let size = 0;
    let independent = true;
    for (let left = 0; left < count && independent; left += 1) {
      if ((mask & (1 << left)) === 0) continue;
      size += 1;
      for (let right = left + 1; right < count; right += 1) {
        if ((mask & (1 << right)) !== 0 && conflicts[left].has(right)) {
          independent = false;
          break;
        }
      }
    }
    if (independent) maximum = Math.max(maximum, size);
  }
  return maximum;
}

describe("execution conflict scheduler", function () {
  it("selects every independent opportunity and orders equal work deterministically", function () {
    const second = opportunity({
      id: "second",
      vault: address(2),
      source: address(12),
      pools: [{ id: "exit-2", poolAddress: address(22) }],
      routes: [{ id: "route-2", poolIds: ["exit-2"] }],
    });
    const first = opportunity({
      id: "first",
      vault: address(1),
      source: address(11),
      pools: [{ id: "exit-1", poolAddress: address(21) }],
      routes: [{ id: "route-1", poolIds: ["exit-1"] }],
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [second, null, first],
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "first",
      "second",
    ]);
    expect(scheduled.rejected).to.deep.equal([]);
  });

  it("uses priority only to break equal-cardinality conflicts", function () {
    const shared = address(50);
    const lower = opportunity({
      id: "lower",
      vault: address(1),
      source: address(11),
      pools: [{ id: "shared-a", poolAddress: shared }],
      routes: [{ id: "route-a", poolIds: ["shared-a"] }],
    });
    const higher = opportunity({
      id: "higher",
      vault: address(2),
      source: address(12),
      pools: [{ id: "shared-b", poolAddress: shared }],
      routes: [{ id: "route-b", poolIds: ["shared-b"] }],
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [lower, higher],
      priorityForMarket: (id) => (id === "higher" ? 10 : 1),
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "higher",
    ]);
    expect(scheduled.rejected[0]).to.include({ marketId: "lower" });
    expect(scheduled.rejected[0].conflictsWith).to.deep.equal(["higher"]);
  });

  it("prefers greater fresh net profit when conflicting markets settle in one asset", function () {
    const shared = address(50);
    const older = opportunity({
      id: "older",
      vault: address(1),
      source: address(11),
      pools: [{ id: "old-exit", poolAddress: shared }],
      routes: [{ id: "old-route", poolIds: ["old-exit"] }],
    });
    const richer = opportunity({
      id: "richer",
      vault: address(2),
      source: address(12),
      pools: [{ id: "new-exit", poolAddress: shared }],
      routes: [{ id: "new-route", poolIds: ["new-exit"] }],
    });
    const priorityForMarket = (id) => id === "older" ? 10 : 1;
    const economicValueForOpportunity = ({ marketId }) => ({
      assetAddress: address(100),
      netProfitBaseUnits: marketId === "richer" ? 1_337_541n : 215_629n,
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [older, richer],
      priorityForMarket,
      economicValueForOpportunity,
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "richer",
    ]);
    expect(scheduleExecutionOpportunities({
      opportunities: [richer, older],
      priorityForMarket,
      economicValueForOpportunity,
    }).selected.map(({ marketId }) => marketId)).to.deep.equal(["richer"]);

    const incomparable = scheduleExecutionOpportunities({
      opportunities: [older, richer],
      priorityForMarket,
      economicValueForOpportunity: ({ marketId }) => ({
        assetAddress: address(marketId === "richer" ? 101 : 100),
        netProfitBaseUnits: marketId === "richer" ? 1_337_541n : 215_629n,
      }),
    });
    expect(incomparable.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "older",
    ]);
    const incomplete = scheduleExecutionOpportunities({
      opportunities: [older, richer],
      priorityForMarket,
      economicValueForOpportunity: (opportunity) =>
        opportunity.marketId === "richer"
          ? economicValueForOpportunity(opportunity)
          : null,
    });
    expect(incomplete.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "older",
    ]);
  });

  it("chooses the larger total same-asset profit across a conflict component", function () {
    const leftPool = address(51);
    const rightPool = address(52);
    const left = opportunity({
      id: "left",
      vault: address(1),
      source: address(11),
      pools: [{ id: "left", poolAddress: leftPool }],
      routes: [{ id: "left-route", poolIds: ["left"] }],
    });
    const middle = opportunity({
      id: "middle",
      vault: address(2),
      source: address(12),
      pools: [
        { id: "left-alias", poolAddress: leftPool },
        { id: "right-alias", poolAddress: rightPool },
      ],
      routes: [{ id: "middle-route", poolIds: ["left-alias", "right-alias"] }],
    });
    const right = opportunity({
      id: "right",
      vault: address(3),
      source: address(13),
      pools: [{ id: "right", poolAddress: rightPool }],
      routes: [{ id: "right-route", poolIds: ["right"] }],
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [middle, left, right],
      economicValueForOpportunity: ({ marketId }) => ({
        assetAddress: address(100),
        netProfitBaseUnits: marketId === "middle" ? 100n : 20n,
      }),
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "middle",
    ]);
  });

  it("maximizes compatible count across a transitive conflict component", function () {
    const leftPool = address(51);
    const rightPool = address(52);
    const left = opportunity({
      id: "left",
      vault: address(1),
      source: address(11),
      pools: [{ id: "left", poolAddress: leftPool }],
      routes: [{ id: "left-route", poolIds: ["left"] }],
    });
    const middle = opportunity({
      id: "middle",
      vault: address(2),
      source: address(12),
      pools: [
        { id: "left-alias", poolAddress: leftPool },
        { id: "right-alias", poolAddress: rightPool },
      ],
      routes: [{ id: "middle-route", poolIds: ["left-alias", "right-alias"] }],
    });
    const right = opportunity({
      id: "right",
      vault: address(3),
      source: address(13),
      pools: [{ id: "right", poolAddress: rightPool }],
      routes: [{ id: "right-route", poolIds: ["right"] }],
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [middle, left, right],
      priorityForMarket: (id) => (id === "middle" ? 100 : 0),
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "left",
      "right",
    ]);
    expect(scheduled.rejected[0].conflictsWith).to.deep.equal(["left", "right"]);
  });

  it("reserves every profitable fallback route conservatively", function () {
    const candidate = opportunity({
      id: "candidate",
      vault: address(1),
      source: address(11),
      pools: [
        { id: "primary", poolAddress: address(21) },
        { id: "fallback", poolAddress: address(22) },
      ],
      routes: [],
      routePlans: [
        {
          route: { id: "primary-route", poolIds: ["primary"] },
          plan: { locallyProfitable: true },
        },
        {
          route: { id: "fallback-route", poolIds: ["fallback"] },
          plan: { locallyProfitable: true },
        },
        {
          route: { id: "ignored-route", poolIds: ["primary"] },
          plan: { locallyProfitable: false },
        },
      ],
    });
    expect(executionResourceKeys(candidate)).to.include.members([
      `1:pool:${address(21)}`,
      `1:pool:${address(22)}`,
    ]);
  });

  it("treats mutable pool-flash lenders as conflicts but ignores Morpho holders", function () {
    const flashPool = address(70);
    const flash = opportunity({
      id: "flash",
      vault: address(1),
      source: address(11),
      pools: [{ id: "exit-a", poolAddress: address(21) }],
      routes: [{ id: "route-a", poolIds: ["exit-a"] }],
      funding: {
        protocol: "uniswap-v3-pool",
        lenderAddress: flashPool,
      },
    });
    const exit = opportunity({
      id: "exit",
      vault: address(2),
      source: address(12),
      pools: [{ id: "exit-b", poolAddress: flashPool }],
      routes: [{ id: "route-b", poolIds: ["exit-b"] }],
    });
    const morpho = opportunity({
      id: "morpho",
      vault: address(3),
      source: address(13),
      pools: [{ id: "exit-c", poolAddress: address(23) }],
      routes: [{ id: "route-c", poolIds: ["exit-c"] }],
      funding: { protocol: "morpho", lenderAddress: flashPool },
    });
    const scheduled = scheduleExecutionOpportunities({
      opportunities: [flash, exit, morpho],
      priorityForMarket: (id) => (id === "flash" ? 1 : 0),
    });
    expect(scheduled.selected.map(({ marketId }) => marketId)).to.deep.equal([
      "flash",
      "morpho",
    ]);
    expect(scheduled.rejected[0].marketId).to.equal("exit");
  });

  it("fails closed on unknown route pools and mixed-chain batches", function () {
    const first = opportunity({
      id: "first",
      vault: address(1),
      source: address(11),
      pools: [{ id: "known", poolAddress: address(21) }],
      routes: [{ id: "bad", poolIds: ["unknown"] }],
    });
    expect(() => executionResourceKeys(first)).to.throw(
      "route references unknown pool unknown",
    );
    first.selected.route.poolIds[0] = "known";
    first.routePlans[0].route.poolIds[0] = "known";
    const second = opportunity({
      id: "second",
      chain: 2,
      vault: address(2),
      source: address(12),
      pools: [{ id: "known-2", poolAddress: address(22) }],
      routes: [{ id: "good", poolIds: ["known-2"] }],
    });
    expect(() =>
      scheduleExecutionOpportunities({ opportunities: [first, second] }),
    ).to.throw("must contain exactly one chain");
  });

  it("preserves maximum-cardinality conflict safety across generated portfolios", function () {
    const random = seededRandom(0x51ced123);
    for (let iteration = 0; iteration < 160; iteration += 1) {
      const count = 2 + Math.floor(random() * 8);
      const conflicts = Array.from({ length: count }, () => new Set());
      const poolIds = Array.from({ length: count }, () => []);
      let nextAddress = 1_000 + iteration * 100;
      for (let left = 0; left < count; left += 1) {
        for (let right = left + 1; right < count; right += 1) {
          if (random() >= 0.32) continue;
          conflicts[left].add(right);
          conflicts[right].add(left);
          const poolAddress = address(nextAddress++);
          poolIds[left].push({
            id: `edge-${left}-${right}-left`,
            poolAddress,
          });
          poolIds[right].push({
            id: `edge-${left}-${right}-right`,
            poolAddress,
          });
        }
      }
      const priorities = new Map();
      const opportunities = Array.from({ length: count }, (_, index) => {
        const id = `market-${index}`;
        priorities.set(id, Math.floor(random() * 5));
        const pools = poolIds[index].length > 0
          ? poolIds[index]
          : [{ id: `isolated-${index}`, poolAddress: address(nextAddress++) }];
        return opportunity({
          id,
          vault: address(nextAddress++),
          source: address(nextAddress++),
          pools,
          routes: [{
            id: `route-${index}`,
            poolIds: pools.map(({ id: poolId }) => poolId),
          }],
        });
      });
      const schedule = (ordered) => scheduleExecutionOpportunities({
        opportunities: ordered,
        priorityForMarket: (id) => priorities.get(id),
      });
      const scheduled = schedule(opportunities);
      const selectedIds = scheduled.selected.map(({ marketId }) => marketId);
      const selectedIndices = selectedIds.map((id) => Number(id.slice(7)));

      expect(selectedIds).to.have.length(maximumIndependentSize(conflicts));
      for (let left = 0; left < selectedIndices.length; left += 1) {
        for (let right = left + 1; right < selectedIndices.length; right += 1) {
          expect(conflicts[selectedIndices[left]].has(selectedIndices[right])).to.equal(false);
        }
      }
      for (const rejected of scheduled.rejected) {
        const rejectedIndex = Number(rejected.marketId.slice(7));
        expect(
          selectedIndices.some((selected) => conflicts[rejectedIndex].has(selected)),
        ).to.equal(true);
      }
      expect(
        schedule(shuffle(opportunities, random)).selected.map(({ marketId }) => marketId),
      ).to.deep.equal(selectedIds);
    }
  });
});
