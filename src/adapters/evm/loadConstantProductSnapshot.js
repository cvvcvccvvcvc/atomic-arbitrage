import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";
import {
  constantProductFeeReader,
  requireValidFeePips,
} from "./constantProductFeeReader.js";

const POOL_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function getReserves() view returns(uint256 reserve0, uint256 reserve1, uint256 timestamp)",
  "function stable() view returns(bool)",
  "function factory() view returns(address)",
]);
const TOKEN_INTERFACE = new Interface(["function decimals() view returns(uint8)"]);

const request = (target, iface, functionName) => ({
  target,
  interface: iface,
  functionName,
});

/** Loads one coherent volatile constant-product pool snapshot. */
export async function loadConstantProductSnapshot({
  provider,
  poolAddress,
  protocol,
  blockTag = "latest",
  quoteOrigin,
  expectedPoolCodeHash,
  expectedStable = false,
  feeMode,
  feeSourceAddress = null,
  expectedFeeSourceCodeHash = null,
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
  const feeReader = constantProductFeeReader({
    poolAddress: pool,
    feeMode,
    feeSourceAddress,
  });
  const externalFeeSource = feeReader.target.toLowerCase() !== pool.toLowerCase();
  const normalizedFeeSourceCodeHash = externalFeeSource
    ? String(expectedFeeSourceCodeHash ?? "").toLowerCase()
    : normalizedCodeHash;
  if (externalFeeSource && !isHexString(normalizedFeeSourceCodeHash, 32)) {
    throw new TypeError("expectedFeeSourceCodeHash must be a 32-byte hash");
  }
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = Number(block.number);
  const commonRequests = [
    request(pool, POOL_INTERFACE, "token0"),
    request(pool, POOL_INTERFACE, "token1"),
    request(pool, POOL_INTERFACE, "getReserves"),
    request(pool, POOL_INTERFACE, "stable"),
  ];
  const factoryRequest =
    feeMode === "aerodrome-classic"
      ? [request(pool, POOL_INTERFACE, "factory")]
      : [];
  const [network, code, feeSourceCode, reads] = await Promise.all([
    provider.getNetwork(),
    provider.getCode(pool, resolvedTag),
    externalFeeSource
      ? provider.getCode(feeReader.target, resolvedTag)
      : Promise.resolve(null),
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      from: origin,
      multicallAddress,
      requests: [
        ...commonRequests,
        ...factoryRequest,
        {
          target: feeReader.target,
          interface: feeReader.interface,
          functionName: feeReader.functionName,
          args: feeReader.args,
        },
      ],
    }),
  ]);
  const codeHash = keccak256(code).toLowerCase();
  if (codeHash !== normalizedCodeHash) {
    throw new Error(
      `constant-product pool code hash mismatch: expected ${normalizedCodeHash}, received ${codeHash}`,
    );
  }
  const feeSourceCodeHash = externalFeeSource
    ? keccak256(feeSourceCode).toLowerCase()
    : codeHash;
  if (feeSourceCodeHash !== normalizedFeeSourceCodeHash) {
    throw new Error(
      `constant-product fee source code hash mismatch: expected ${normalizedFeeSourceCodeHash}, received ${feeSourceCodeHash}`,
    );
  }
  const token0 = getAddress(reads[0][0]);
  const token1 = getAddress(reads[1][0]);
  const stable = Boolean(reads[3][0]);
  if (stable !== expectedStable || stable) {
    throw new Error(`constant-product pool must be volatile (stable=false), received ${stable}`);
  }
  if (
    feeMode === "aerodrome-classic" &&
    getAddress(reads[4][0]) !== feeReader.target
  ) {
    throw new Error(
      `constant-product fee source mismatch: expected ${feeReader.target}, received ${reads[4][0]}`,
    );
  }
  const feeReadIndex = commonRequests.length + factoryRequest.length;
  const feePips = requireValidFeePips(
    feeReader.normalize(reads[feeReadIndex][0]),
  );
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
    feeMode,
    feeSourceAddress: feeReader.target,
    feeSourceCodeHash,
    quoteOrigin: origin,
    blockNumber: resolvedTag,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: token0, decimals: Number(tokenReads[0][0]) },
    token1: { address: token1, decimals: Number(tokenReads[1][0]) },
    reserve0: BigInt(reads[2][0]),
    reserve1: BigInt(reads[2][1]),
    stable,
    feePips,
  };
}
