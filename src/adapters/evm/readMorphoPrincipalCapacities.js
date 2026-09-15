import { getAddress, Interface } from "ethers";

import { readMulticall3 } from "./readMulticall3.js";

const TOKEN_INTERFACE = new Interface([
  "function balanceOf(address account) view returns(uint256)",
]);
const MORPHO_BY_CHAIN = Object.freeze({
  8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb",
});

function depositTokenAddress(spec) {
  const index = spec?.vaultSpec?.expectedDepositTokenIndex;
  if (index !== 0 && index !== 1) {
    throw new TypeError(
      `market ${spec?.id ?? "unknown"} must define expectedDepositTokenIndex`,
    );
  }
  return getAddress(
    index === 0
      ? spec.vaultSpec.token0Address
      : spec.vaultSpec.token1Address,
  );
}

export function morphoPrincipal(spec) {
  if (spec?.funding?.protocol !== "morpho") return null;
  const holder = MORPHO_BY_CHAIN[spec.chainId];
  if (!holder) {
    throw new Error(`no reviewed Morpho deployment for chain ${spec.chainId}`);
  }
  const token = depositTokenAddress(spec);
  return Object.freeze({
    holder: getAddress(holder),
    token,
    key: `${getAddress(holder).toLowerCase()}:${token.toLowerCase()}`,
  });
}

/** Reads every unique Morpho principal balance in one Multicall3 eth_call. */
export async function readMorphoPrincipalCapacities({
  provider,
  specs,
  blockTag,
  from,
  read = readMulticall3,
}) {
  if (!Array.isArray(specs)) throw new TypeError("market specs must be an array");
  const principals = new Map();
  for (const spec of specs) {
    const principal = morphoPrincipal(spec);
    if (principal && !principals.has(principal.key)) {
      principals.set(principal.key, principal);
    }
  }
  if (principals.size === 0) return new Map();
  const entries = [...principals.values()];
  const results = await read({
    provider,
    blockTag,
    from,
    requests: entries.map(({ holder, token }) => ({
      target: token,
      interface: TOKEN_INTERFACE,
      functionName: "balanceOf",
      args: Object.freeze([holder]),
    })),
  });
  return new Map(
    entries.map(({ key }, index) => [key, BigInt(results[index][0])]),
  );
}
