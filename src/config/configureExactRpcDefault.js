/** Assigns an exact-read endpoint from reviewed network aliases when none is explicit. */
export function configureExactRpcDefault({
  providerNames,
  environment = process.env,
}) {
  if (!Array.isArray(providerNames) || providerNames.length === 0) {
    throw new TypeError("providerNames must be a non-empty array");
  }
  if (environment.SHADOW_EXACT_RPC_URL !== undefined) return false;
  for (const name of providerNames) {
    if (typeof name !== "string" || name.length === 0) {
      throw new TypeError("providerNames must contain non-empty strings");
    }
    const value = environment[name];
    if (typeof value !== "string" || value.length === 0) continue;
    environment.SHADOW_EXACT_RPC_URL = value;
    return true;
  }
  return false;
}
