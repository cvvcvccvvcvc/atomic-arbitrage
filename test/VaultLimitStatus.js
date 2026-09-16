import { expect } from "chai";

import { BASE_VAULT_LIMIT_WATCHLIST } from "../src/config/baseVaultLimitWatchlist.js";
import { BSC_VAULT_LIMIT_WATCHLIST } from "../src/config/bscVaultLimitWatchlist.js";
import {
  VAULT_LIMIT_WATCH_PROFILE_IDS,
  vaultLimitWatchProfile,
} from "../src/config/vaultLimitWatchProfiles.js";
import { vaultLimitStatus } from "../src/domain/vaultLimitStatus.js";

const candidate = BASE_VAULT_LIMIT_WATCHLIST[0];

describe("Vault limit watch", function () {
  it("classifies a closed, reopened, and reconfigured Vault", function () {
    const common = { candidate, deposit0Max: 0n, deposit1Max: 0n };
    expect(
      vaultLimitStatus({
        ...common,
        allowToken0: true,
        allowToken1: false,
      }).status,
    ).to.equal("closed");
    expect(
      vaultLimitStatus({
        ...common,
        allowToken0: true,
        allowToken1: false,
        deposit0Max: 1n,
      }).status,
    ).to.equal("open-review-required");
    expect(
      vaultLimitStatus({
        ...common,
        allowToken0: false,
        allowToken1: true,
      }).status,
    ).to.equal("configuration-changed");
  });

  it("keeps the operational Base and BSC watchlists bounded and explicit", function () {
    expect(VAULT_LIMIT_WATCH_PROFILE_IDS).to.deep.equal(["base", "bsc"]);
    expect(vaultLimitWatchProfile("base").candidates).to.equal(
      BASE_VAULT_LIMIT_WATCHLIST,
    );
    expect(vaultLimitWatchProfile("bsc").candidates).to.equal(
      BSC_VAULT_LIMIT_WATCHLIST,
    );
    expect(BSC_VAULT_LIMIT_WATCHLIST).to.have.length(25);
    expect(
      BSC_VAULT_LIMIT_WATCHLIST.reduce(
        (total, market) => total + market.lastKnownTvlUsd,
        0,
      ),
    ).to.equal(468_960);
    expect(
      new Set(
        BSC_VAULT_LIMIT_WATCHLIST.map(({ vaultAddress }) =>
          vaultAddress.toLowerCase(),
        ),
      ).size,
    ).to.equal(BSC_VAULT_LIMIT_WATCHLIST.length);
    expect(
      BSC_VAULT_LIMIT_WATCHLIST.every(
        ({ automaticActivation }) => automaticActivation === false,
      ),
    ).to.equal(true);
  });
});

