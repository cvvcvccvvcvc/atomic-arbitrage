import { BASE_VAULT_LIMIT_WATCHLIST } from "./baseVaultLimitWatchlist.js";
import { BSC_VAULT_LIMIT_WATCHLIST } from "./bscVaultLimitWatchlist.js";

const PROFILES = Object.freeze({
  base: Object.freeze({
    id: "base",
    chainId: 8453,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze([
        "BASE_CHAINSTACK_RPC",
        "BASE_CANONICAL_RPC_URL",
        "BASE_RPC_URL",
      ]),
    }),
    candidates: BASE_VAULT_LIMIT_WATCHLIST,
  }),
  bsc: Object.freeze({
    id: "bsc",
    chainId: 56,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze([
        "BSC_CHAINSTACK_RPC",
        "BSC_CANONICAL_RPC_URL",
        "BSC_ANCR_RPC",
        "BSC_DRPC_RPC",
        "BSC_INFURA_RPC",
        "BSC_ALCHEMY_RPC",
      ]),
    }),
    candidates: BSC_VAULT_LIMIT_WATCHLIST,
  }),
});

export function vaultLimitWatchProfile(id) {
  const profile = PROFILES[String(id ?? "").toLowerCase()];
  if (!profile) {
    throw new Error(
      `unknown Vault limit watch profile ${id}; expected ${Object.keys(PROFILES).join(", ")}`,
    );
  }
  return profile;
}

export const VAULT_LIMIT_WATCH_PROFILE_IDS = Object.freeze(
  Object.keys(PROFILES),
);

