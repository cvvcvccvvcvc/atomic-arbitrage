function valuesFromList(raw) {
  return String(raw ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function requireScheme(name, value, scheme) {
  if (!value.startsWith(scheme)) throw new Error(`${name} must use ${scheme}`);
  return value;
}

/** Resolves an ordered, deduplicated provider list without exposing URL values. */
export function configuredRpcUrls({
  specs,
  kind,
  scheme,
  environment = process.env,
}) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new TypeError("market specs must be a non-empty array");
  }
  if (kind !== "rpc" && kind !== "wss") {
    throw new TypeError("provider kind must be rpc or wss");
  }
  const names = specs[0].providerEnvironment?.[kind] ?? [];
  const compatible = specs.every(
    (spec) =>
      JSON.stringify(spec.providerEnvironment?.[kind] ?? []) ===
      JSON.stringify(names),
  );
  if (!compatible) {
    throw new Error(`all markets must use the same ${kind} provider configuration`);
  }

  const prefix = `SHADOW_CANONICAL_${kind.toUpperCase()}`;
  const primaryOverride = environment[`${prefix}_URL`];
  const fallbackOverride = environment[`${prefix}_FALLBACK_URLS`];
  let entries;
  if (primaryOverride !== undefined || fallbackOverride !== undefined) {
    if (!primaryOverride) {
      throw new Error(`${prefix}_URL is required when fallback URLs are configured`);
    }
    entries = [
      [`${prefix}_URL`, primaryOverride],
      ...valuesFromList(fallbackOverride).map((value) => [
        `${prefix}_FALLBACK_URLS`,
        value,
      ]),
    ];
  } else {
    entries = names
      .filter((name) => environment[name] !== undefined)
      .map((name) => [name, environment[name]]);
  }

  const result = [];
  const seen = new Set();
  for (const [name, raw] of entries) {
    if (typeof raw !== "string" || raw.length === 0) continue;
    const value = requireScheme(name, raw, scheme);
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  if (result.length === 0) {
    throw new Error(`${names.join(" or ")} must be configured with ${scheme}`);
  }
  return Object.freeze(result);
}
