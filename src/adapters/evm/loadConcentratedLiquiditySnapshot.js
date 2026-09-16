import {
  Interface,
  getAddress,
  isHexString,
  keccak256,
} from "ethers";

import {
  MULTICALL3_ADDRESS,
  readMulticall3,
} from "./readMulticall3.js";

const STANDARD_POOL_ABI = [
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function tickSpacing() view returns (int24)",
  "function fee() view returns (uint24)",
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick)",
  "function tickBitmap(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
];
const ALGEBRA_POOL_ABI = [
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function tickSpacing() view returns (int24)",
  "function fee() view returns (uint24)",
  "function liquidity() view returns (uint128)",
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
  "function tickTable(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint256 liquidityTotal, int128 liquidityDelta, int24 prevTick, int24 nextTick, uint256 outerFeeGrowth0Token, uint256 outerFeeGrowth1Token)",
];
const TOKEN_ABI = ["function decimals() view returns (uint8)"];
const standardPoolInterface = new Interface(STANDARD_POOL_ABI);
const algebraPoolInterface = new Interface(ALGEBRA_POOL_ABI);
const tokenInterface = new Interface(TOKEN_ABI);
export const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

export async function loadEip1967ImplementationIdentity({
  provider,
  poolAddress,
  blockTag,
  expectedImplementationAddress,
  expectedImplementationCodeHash,
}) {
  const expectedAddress = getAddress(expectedImplementationAddress);
  const expectedHash = String(expectedImplementationCodeHash).toLowerCase();
  if (!isHexString(expectedHash, 32)) {
    throw new TypeError(
      "expectedPoolImplementationCodeHash must be a 32-byte hash",
    );
  }
  const raw = await provider.getStorage(
    getAddress(poolAddress),
    EIP1967_IMPLEMENTATION_SLOT,
    blockTag,
  );
  const actualAddress = getAddress(`0x${raw.slice(-40)}`);
  if (actualAddress !== expectedAddress) {
    throw new Error(
      `concentrated-liquidity pool implementation mismatch: expected ${expectedAddress}, received ${actualAddress}`,
    );
  }
  const actualHash = keccak256(
    await provider.getCode(actualAddress, blockTag),
  ).toLowerCase();
  if (actualHash !== expectedHash) {
    throw new Error("concentrated-liquidity pool implementation code hash mismatch");
  }
  return Object.freeze({ address: actualAddress, codeHash: actualHash });
}

function populatedBits(bitmap) {
  const bits = [];
  let remaining = bitmap;
  let position = 0;
  while (remaining !== 0n) {
    if ((remaining & 1n) !== 0n) bits.push(position);
    remaining >>= 1n;
    position += 1;
  }
  return bits;
}

export async function loadConcentratedLiquiditySnapshot({
  provider,
  poolAddress,
  protocol,
  blockTag = "latest",
  quoteOrigin,
  wordRadius = 1,
  expectedPoolCodeHash = null,
  expectedPoolImplementationAddress = null,
  expectedPoolImplementationCodeHash = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  if (!Number.isInteger(wordRadius) || wordRadius < 0) {
    throw new TypeError("wordRadius must be a non-negative integer");
  }

  const block = await provider.getBlock(blockTag);
  if (!block || !block.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = block.number;
  const checkedPoolAddress = getAddress(poolAddress);
  const checkedOrigin = quoteOrigin ? getAddress(quoteOrigin) : null;
  const algebraStyle =
    protocol === "hydrex-algebra" || protocol === "algebra-integral";
  const poolInterface = algebraStyle
    ? algebraPoolInterface
    : standardPoolInterface;
  const stateFunction = algebraStyle ? "globalState" : "slot0";
  const bitmapFunction = algebraStyle ? "tickTable" : "tickBitmap";
  const normalizedCodeHash =
    expectedPoolCodeHash === null
      ? null
      : String(expectedPoolCodeHash).toLowerCase();
  const hasImplementationAddress = expectedPoolImplementationAddress !== null;
  const hasImplementationHash = expectedPoolImplementationCodeHash !== null;
  if (hasImplementationAddress !== hasImplementationHash) {
    throw new TypeError(
      "expectedPoolImplementationAddress and expectedPoolImplementationCodeHash must be provided together",
    );
  }
  if (algebraStyle && !isHexString(normalizedCodeHash ?? "", 32)) {
    throw new TypeError(
      "Algebra pools require expectedPoolCodeHash as a 32-byte hash",
    );
  }
  const poolRequest = (functionName, args = []) => ({
    target: checkedPoolAddress,
    interface: poolInterface,
    functionName,
    args,
  });
  const [network, code, implementationIdentity, poolReads] = await Promise.all([
    provider.getNetwork(),
    normalizedCodeHash === null
      ? Promise.resolve(null)
      : provider.getCode(checkedPoolAddress, resolvedTag),
    hasImplementationAddress
      ? loadEip1967ImplementationIdentity({
          provider,
          poolAddress: checkedPoolAddress,
          blockTag: resolvedTag,
          expectedImplementationAddress: expectedPoolImplementationAddress,
          expectedImplementationCodeHash: expectedPoolImplementationCodeHash,
        })
      : Promise.resolve(null),
    readMulticall3({
      provider,
      requests: [
        poolRequest("token0"),
        poolRequest("token1"),
        poolRequest("tickSpacing"),
        poolRequest("fee"),
        poolRequest("liquidity"),
        poolRequest(stateFunction),
      ],
      blockTag: resolvedTag,
      from: checkedOrigin,
      multicallAddress,
    }),
  ]);
  if (
    normalizedCodeHash !== null &&
    keccak256(code).toLowerCase() !== normalizedCodeHash
  ) {
    throw new Error("concentrated-liquidity pool code hash mismatch");
  }
  const token0Address = poolReads[0][0];
  const token1Address = poolReads[1][0];
  const tickSpacingRaw = poolReads[2][0];
  const feeRaw = poolReads[3][0];
  const liquidity = poolReads[4][0];
  const slot0 = poolReads[5];
  const token0 = getAddress(token0Address);
  const token1 = getAddress(token1Address);
  const tickSpacing = Number(tickSpacingRaw);
  // Algebra Integral stores tickTable at raw tick resolution. tickSpacing
  // only constrains newly-created positions and can change over time.
  const bitmapTickSpacing = algebraStyle ? 1 : tickSpacing;
  const tick = Number(slot0[1]);
  const centerWord = Math.floor(tick / bitmapTickSpacing) >> 8;
  const wordPositions = [];
  for (let word = centerWord - wordRadius; word <= centerWord + wordRadius; word += 1) {
    wordPositions.push(word);
  }
  const tokenRequest = (target) => ({
    target,
    interface: tokenInterface,
    functionName: "decimals",
  });
  const secondaryReads = await readMulticall3({
    provider,
    requests: [
      tokenRequest(token0),
      tokenRequest(token1),
      ...wordPositions.map((word) => poolRequest(bitmapFunction, [word])),
    ],
    blockTag: resolvedTag,
    from: checkedOrigin,
    multicallAddress,
  });
  const decimals0 = secondaryReads[0][0];
  const decimals1 = secondaryReads[1][0];
  const bitmapValues = secondaryReads.slice(2).map((result) => result[0]);
  const bitmaps = new Map(
    wordPositions.map((word, index) => [word, BigInt(bitmapValues[index])]),
  );
  const tickIndexes = [];
  for (const [word, bitmap] of bitmaps) {
    for (const bit of populatedBits(bitmap)) {
      const index = ((word << 8) + bit) * bitmapTickSpacing;
      if (index >= -887272 && index <= 887272) tickIndexes.push(index);
    }
  }
  const tickValues = await readMulticall3({
    provider,
    requests: tickIndexes.map((index) => poolRequest("ticks", [index])),
    blockTag: resolvedTag,
    from: checkedOrigin,
    multicallAddress,
  });
  const ticks = new Map(
    tickIndexes.map((index, offset) => [
      index,
      {
        liquidityGross: BigInt(tickValues[offset][0]),
        liquidityNet: BigInt(tickValues[offset][1]),
      },
    ]),
  );
  const confirmationBlock = await provider.getBlock(resolvedTag);
  if (!confirmationBlock || confirmationBlock.hash !== block.hash) {
    throw new Error(`block ${resolvedTag} changed while loading pool snapshot`);
  }

  return {
    protocol,
    chainId: Number(network.chainId),
    poolAddress: checkedPoolAddress,
    poolImplementationAddress: implementationIdentity?.address ?? null,
    poolImplementationCodeHash: implementationIdentity?.codeHash ?? null,
    quoteOrigin: checkedOrigin,
    blockNumber: block.number,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: token0, decimals: Number(decimals0) },
    token1: { address: token1, decimals: Number(decimals1) },
    tickSpacing,
    bitmapTickSpacing,
    feePips: Number(feeRaw),
    sqrtPriceX96: BigInt(slot0[0]),
    tick,
    liquidity: BigInt(liquidity),
    bitmaps,
    ticks,
  };
}
