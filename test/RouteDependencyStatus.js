import { expect } from "chai";

import {
  SONIC_ROUTE_DEPENDENCY_PROFILE,
  SONIC_ROUTE_DEPENDENCY_WATCHLIST,
} from "../src/config/sonicRouteDependencyWatchlist.js";
import { routeDependencyStatus } from "../src/domain/routeDependencyStatus.js";

const candidate = SONIC_ROUTE_DEPENDENCY_WATCHLIST[0];

describe("route dependency watch", function () {
  it("requires manual review only after every blocking pool state clears", function () {
    expect(
      routeDependencyStatus({
        candidate,
        isPoolInitialized: true,
        isPoolPaused: true,
        isPoolInRecoveryMode: true,
      }),
    ).to.include({ status: "blocked" });
    expect(
      routeDependencyStatus({
        candidate,
        isPoolInitialized: true,
        isPoolPaused: false,
        isPoolInRecoveryMode: false,
      }),
    ).to.include({ status: "open-review-required" });
  });

  it("tracks the five markets blocked by one Sonic pool without auto-activation", function () {
    expect(SONIC_ROUTE_DEPENDENCY_PROFILE.chainId).to.equal(146);
    expect(candidate.affectedMarkets).to.have.length(5);
    expect(candidate.lastKnownBlockedTvlUsd).to.be.closeTo(105_439.26, 0.001);
    expect(candidate.automaticActivation).to.equal(false);
  });
});
