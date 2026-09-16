const AFFECTED_MARKETS = Object.freeze([
  Object.freeze({ id: "sonic-scusd-wstkscusd", lastKnownTvlUsd: 46_698.04 }),
  Object.freeze({ id: "sonic-busdc20-wstkscusd", lastKnownTvlUsd: 23_256.37 }),
  Object.freeze({ id: "sonic-wstkscusd-scusd", lastKnownTvlUsd: 18_792.8 }),
  Object.freeze({ id: "sonic-wstkscusd-busdc20", lastKnownTvlUsd: 9_243.08 }),
  Object.freeze({ id: "sonic-wstkscusd-asonusdc", lastKnownTvlUsd: 7_448.97 }),
]);

export const SONIC_ROUTE_DEPENDENCY_WATCHLIST = Object.freeze([
  Object.freeze({
    id: "sonic-balancer-v3-boosted-dollar-suite-1",
    protocol: "balancer-v3-stable",
    poolAddress: "0x54Ca9aad90324C022bBeD0A94b7380c03aA5884A",
    affectedMarkets: AFFECTED_MARKETS,
    lastKnownBlockedTvlUsd: Number(
      AFFECTED_MARKETS.reduce(
        (total, market) => total + market.lastKnownTvlUsd,
        0,
      ).toFixed(2),
    ),
    automaticActivation: false,
  }),
]);

export const SONIC_ROUTE_DEPENDENCY_PROFILE = Object.freeze({
  id: "sonic",
  chainId: 146,
  providerEnvironment: Object.freeze({
    rpc: Object.freeze([
      "SONIC_CHAINSTACK_RPC",
      "SONIC_DRPC_RPC",
      "SONIC_ALCHEMY_RPC",
    ]),
  }),
  candidates: SONIC_ROUTE_DEPENDENCY_WATCHLIST,
});
