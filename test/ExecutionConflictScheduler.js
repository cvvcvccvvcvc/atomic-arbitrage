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
});
