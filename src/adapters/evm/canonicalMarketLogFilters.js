import { id, zeroPadValue } from "ethers";

import { CONCENTRATED_LIQUIDITY_EVENT_TOPICS } from "./concentratedLiquidityLogDecoder.js";

const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");

function poolsFor(spec) {
  const pools = spec.exitPools ?? (spec.exitPool ? [spec.exitPool] : []);
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new Error(`market ${spec.id} must define at least one exit pool`);
  }
  return pools;
}

function addAddress(addresses, address) {
  if (!address) return;
  addresses.set(address.toLowerCase(), address);
}

/**
 * Keeps state-critical contracts broad while limiting exit-only pools to the
 * Swap/Mint/Burn events understood by the local concentrated-liquidity model.
 */
export function canonicalMarketLogFilters(specs) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new TypeError("market specs must be a non-empty array");
  }
  const critical = new Map();
  const exits = new Map();
  const transfers = [];

  for (const spec of specs) {
    for (const address of [
      spec.vaultSpec.vaultAddress,
      spec.vaultSpec.sourcePoolAddress,
      spec.vaultSpec.sourcePluginAddress,
      spec.vaultSpec.sourcePluginBeaconAddress,
    ]) {
      addAddress(critical, address);
    }
    for (const { poolAddress } of poolsFor(spec)) addAddress(exits, poolAddress);

    const vaultTopic = zeroPadValue(spec.vaultSpec.vaultAddress, 32);
    const tokens = [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address];
    transfers.push(
      { address: tokens, topics: [TRANSFER_TOPIC, vaultTopic] },
      { address: tokens, topics: [TRANSFER_TOPIC, null, vaultTopic] },
    );
  }

  const exitOnly = [...exits]
    .filter(([key]) => !critical.has(key))
    .map(([, address]) => address);
  return [
    { address: [...critical.values()] },
    ...(exitOnly.length === 0
      ? []
      : [
          {
            address: exitOnly,
            topics: [[...CONCENTRATED_LIQUIDITY_EVENT_TOPICS]],
          },
        ]),
    ...transfers,
  ];
}
