/**
 * Retries the primary once, tries each configured fallback once, then returns
 * to the primary. The returned entries intentionally expose only an index next
 * to the URL so runtime status never needs to print credentials.
 */
export function rpcEndpointRetryPlan(urls) {
  if (!Array.isArray(urls) || urls.length === 0) {
    throw new TypeError("RPC endpoint URLs must be a non-empty array");
  }
  const unique = [];
  const seen = new Set();
  for (const url of urls) {
    if (typeof url !== "string" || url.length === 0) {
      throw new TypeError("every RPC endpoint URL must be a non-empty string");
    }
    if (!seen.has(url)) {
      seen.add(url);
      unique.push(url);
    }
  }
  const endpoints = unique.map((url, endpointIndex) =>
    Object.freeze({ url, endpointIndex }),
  );
  return Object.freeze([
    endpoints[0],
    endpoints[0],
    ...endpoints.slice(1),
    endpoints[0],
  ]);
}
