function candidate({
  id,
  direction,
  vaultAddress,
  depositTokenIndex,
  sourceFeeBps,
  lastKnownTvlUsd,
  routeStatus,
}) {
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError(`invalid deposit token index for ${id}`);
  }
  return Object.freeze({
    id,
    direction,
    vaultAddress,
    depositTokenIndex,
    sourceFeeBps,
    lastKnownTvlUsd,
    routeStatus,
    validationStatus: "discovered",
    automaticActivation: false,
  });
}

/**
 * Closed Base Vaults worth re-screening when their single-sided deposit limit
 * reopens. This registry is observational and cannot activate a shadow market.
 */
export const BASE_VAULT_LIMIT_WATCHLIST = Object.freeze([
  candidate({
    id: "base-weth-treb",
    direction: "WETH→TREB",
    vaultAddress: "0x5019e698a9d1cdcb647045bd4c8c5f25cd5f388b",
    depositTokenIndex: 0,
    sourceFeeBps: 50.2,
    lastKnownTvlUsd: 28_753,
    routeStatus: "independent exit not found",
  }),
  candidate({
    id: "base-usdc-guru",
    direction: "USDC→GURU",
    vaultAddress: "0x4f5788fc5d260f63cefe6043d26d5fa0ffa60044",
    depositTokenIndex: 1,
    sourceFeeBps: 100,
    lastKnownTvlUsd: 7_625,
    routeStatus: "independent exit not found",
  }),
  candidate({
    id: "base-weth-up",
    direction: "WETH→UP",
    vaultAddress: "0xf349fa49651d5ae67771b61840c4ccc7a2565764",
    depositTokenIndex: 0,
    sourceFeeBps: 30,
    lastKnownTvlUsd: 7_441,
    routeStatus: "independent exit not found",
  }),
  candidate({
    id: "base-usdc-treb",
    direction: "USDC→TREB",
    vaultAddress: "0xf23f70ac661f934e2b0046ce852866bcb50f1800",
    depositTokenIndex: 0,
    sourceFeeBps: 50.29,
    lastKnownTvlUsd: 3_308,
    routeStatus: "independent exit not found",
  }),
  candidate({
    id: "base-pepe-weth",
    direction: "PEPE→WETH",
    vaultAddress: "0xcdc814e01f982300895fbde9377feb799a577793",
    depositTokenIndex: 1,
    sourceFeeBps: 100,
    lastKnownTvlUsd: 2_964,
    routeStatus: "direct exit found; entry funding deferred",
  }),
  candidate({
    id: "base-weth-betr",
    direction: "WETH→BETR",
    vaultAddress: "0x81bfdcf0c7daf4e24130d8a8c3adcf70b50427de",
    depositTokenIndex: 1,
    sourceFeeBps: 5,
    lastKnownTvlUsd: 2_229,
    routeStatus: "direct exit found",
  }),
  candidate({
    id: "base-usdc-zro",
    direction: "USDC→ZRO",
    vaultAddress: "0xd921e54761f63868897df5fc96a178e2ee178f9a",
    depositTokenIndex: 1,
    sourceFeeBps: 100,
    lastKnownTvlUsd: 925,
    routeStatus: "below current TVL floor; direct exit found",
  }),
]);
