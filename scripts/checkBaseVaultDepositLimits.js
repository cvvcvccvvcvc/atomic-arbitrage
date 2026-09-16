process.env.VAULT_LIMIT_WATCH_NETWORK ??= "base";
await import("./checkVaultDepositLimits.js");
