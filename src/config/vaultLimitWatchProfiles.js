import { BASE_VAULT_LIMIT_WATCHLIST } from "./baseVaultLimitWatchlist.js";
import { BSC_VAULT_LIMIT_WATCHLIST } from "./bscVaultLimitWatchlist.js";
import { COLD_VAULT_LIMIT_WATCHLISTS } from "./coldVaultLimitWatchlists.js";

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
  hedera: Object.freeze({
    id: "hedera",
    chainId: 295,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["HEDERA_CHAINSTACK_RPC", "HEDERA_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.hedera,
  }),
  celo: Object.freeze({
    id: "celo",
    chainId: 42220,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["CELO_CHAINSTACK_RPC", "CELO_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.celo,
  }),
  polygon: Object.freeze({
    id: "polygon",
    chainId: 137,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["POLYGON_CHAINSTACK_RPC", "POLYGON_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.polygon,
  }),
  linea: Object.freeze({
    id: "linea",
    chainId: 59144,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["LINEA_CHAINSTACK_RPC", "LINEA_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.linea,
  }),
  nibiru: Object.freeze({
    id: "nibiru",
    chainId: 6900,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["NIBIRU_CHAINSTACK_RPC", "NIBIRU_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.nibiru,
  }),
  ethereum: Object.freeze({
    id: "ethereum",
    chainId: 1,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["ETHEREUM_CHAINSTACK_RPC", "ETHEREUM_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.ethereum,
  }),
  flare: Object.freeze({
    id: "flare",
    chainId: 14,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze([
        "FLARE_EVM_ANCR_RPC",
        "FLARE_DRPC_RPC",
        "FLARE_CHAINSTACK_RPC",
        "FLARE_RPC",
      ]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.flare,
  }),
  flow: Object.freeze({
    id: "flow",
    chainId: 747,
    providerEnvironment: Object.freeze({
      rpc: Object.freeze(["FLOW_CHAINSTACK_RPC", "FLOW_RPC"]),
    }),
    candidates: COLD_VAULT_LIMIT_WATCHLISTS.flow,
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
