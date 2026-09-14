import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const POOL_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function getReserves() view returns(uint256 reserve0, uint256 reserve1, uint256 timestamp)",
  "function stable() view returns(bool)",
  "function getFee() view returns(uint256)",
]);
const TOKEN_INTERFACE = new Interface(["function decimals() view returns(uint8)"]);

const request = (target, iface, functionName) => ({
  target,
  interface: iface,
  functionName,
});

/** Loads one coherent Hydrex Classic volatile-pool snapshot. */
export async function loadConstantProductSnapshot({
  provider,
  poolAddress,
  protocol,
  blockTag = "latest",
  quoteOrigin,
  expectedPoolCodeHash,
  expectedStable = false,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const pool = getAddress(poolAddress);
  const origin = quoteOrigin ? getAddress(quoteOrigin) : null;
  const normalizedCodeHash = String(expectedPoolCodeHash ?? "").toLowerCase();
  if (!isHexString(normalizedCodeHash, 32)) {
    throw new TypeError("expectedPoolCodeHash must be a 32-byte hash");
  }
  if (typeof expectedStable !== "boolean") {
    throw new TypeError("expectedStable must be a boolean");
  }
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = Number(block.number);
  const [network, code, reads] = await Promise.all([
    provider.getNetwork(),
    provider.getCode(pool, resolvedTag),
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      from: origin,
      multicallAddress,
      requests: [
        request(pool, POOL_INTERFACE, "token0"),
        request(pool, POOL_INTERFACE, "token1"),
        request(pool, POOL_INTERFACE, "getReserves"),
        request(pool, POOL_INTERFACE, "stable"),
        request(pool, POOL_INTERFACE, "getFee"),
      ],
    }),
  ]);
  const codeHash = keccak256(code).toLowerCase();
  if (codeHash !== normalizedCodeHash) {
    throw new Error(
      `constant-product pool code hash mismatch: expected ${normalizedCodeHash}, received ${codeHash}`,
    );
  }
  const token0 = getAddress(reads[0][0]);
  const token1 = getAddress(reads[1][0]);
  const stable = Boolean(reads[3][0]);
  if (stable !== expectedStable || stable) {
    throw new Error(`constant-product pool must be volatile (stable=false), received ${stable}`);
  }
  const feeUnits = BigInt(reads[4][0]);
  const feePips = feeUnits * 10n;
  if (feePips < 0n || feePips >= 1_000_000n || feePips > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`constant-product pool returned invalid fee ${feeUnits}`);
  }
  const tokenReads = await readMulticall3({
    provider,
    blockTag: resolvedTag,
    from: origin,
    multicallAddress,
    requests: [
      request(token0, TOKEN_INTERFACE, "decimals"),
      request(token1, TOKEN_INTERFACE, "decimals"),
    ],
  });
  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
    throw new Error(`block ${resolvedTag} changed while loading constant-product snapshot`);
  }

  return {
    model: "volatile-constant-product",
    protocol,
    chainId: Number(network.chainId),
    poolAddress: pool,
    poolCodeHash: codeHash,
    quoteOrigin: origin,
    blockNumber: resolvedTag,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: token0, decimals: Number(tokenReads[0][0]) },
    token1: { address: token1, decimals: Number(tokenReads[1][0]) },
    reserve0: BigInt(reads[2][0]),
    reserve1: BigInt(reads[2][1]),
    stable,
    feePips: Number(feePips),
  };
}
