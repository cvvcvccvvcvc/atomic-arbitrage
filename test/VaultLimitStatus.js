import { expect } from "chai";

import { BASE_VAULT_LIMIT_WATCHLIST } from "../src/config/baseVaultLimitWatchlist.js";
import { BSC_VAULT_LIMIT_WATCHLIST } from "../src/config/bscVaultLimitWatchlist.js";
import { COLD_VAULT_LIMIT_WATCHLISTS } from "../src/config/coldVaultLimitWatchlists.js";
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
    expect(VAULT_LIMIT_WATCH_PROFILE_IDS).to.deep.equal([
      "base",
      "bsc",
      "hedera",
      "celo",
      "polygon",
      "linea",
      "nibiru",
      "ethereum",
      "flare",
      "flow",
    ]);
    expect(vaultLimitWatchProfile("base").candidates).to.equal(
      BASE_VAULT_LIMIT_WATCHLIST,
    );
    expect(vaultLimitWatchProfile("bsc").candidates).to.equal(
      BSC_VAULT_LIMIT_WATCHLIST,
    );
    expect(vaultLimitWatchProfile("flare").providerEnvironment.rpc).to.deep.equal([
      "FLARE_EVM_ANCR_RPC",
      "FLARE_DRPC_RPC",
      "FLARE_CHAINSTACK_RPC",
      "FLARE_RPC",
    ]);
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

  it("accounts for every significant closed Vault in the global snapshot", function () {
    const expected = {
      hedera: [295, 33, 3_005_410],
      celo: [42220, 34, 208_970],
      polygon: [137, 16, 46_870],
      linea: [59144, 11, 94_040],
      nibiru: [6900, 4, 40_760],
      ethereum: [1, 9, 161_740],
      flare: [14, 7, 232_800],
      flow: [747, 17, 1_129_744],
    };
    for (const [network, [chainId, count, tvlUsd]] of Object.entries(expected)) {
      const candidates = COLD_VAULT_LIMIT_WATCHLISTS[network];
      expect(vaultLimitWatchProfile(network).chainId).to.equal(chainId);
      expect(vaultLimitWatchProfile(network).candidates).to.equal(candidates);
      expect(candidates).to.have.length(count);
      expect(
        candidates.reduce((total, market) => total + market.lastKnownTvlUsd, 0),
      ).to.equal(tvlUsd);
      expect(
        new Set(candidates.map(({ vaultAddress }) => vaultAddress.toLowerCase())).size,
      ).to.equal(count);
      expect(candidates.every(({ automaticActivation }) => !automaticActivation)).to.equal(
        true,
      );
    }
  });
});
