import { Contract, Interface, getAddress } from "ethers";

const POOL_ABI = [
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function tickSpacing() view returns (int24)",
  "function fee() view returns (uint24)",
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick)",
  "function tickBitmap(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
];
const TOKEN_ABI = ["function decimals() view returns (uint8)"];
const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11";
const MULTICALL3_ABI = [
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
];
const poolInterface = new Interface(POOL_ABI);
const tokenInterface = new Interface(TOKEN_ABI);

async function readBatch(provider, requests, blockTag, from, multicallAddress) {
  const multicall = new Contract(multicallAddress, MULTICALL3_ABI, provider);
  const calls = requests.map((request) => ({
    target: request.target,
    allowFailure: false,
    callData: request.interface.encodeFunctionData(
      request.functionName,
      request.args ?? [],
    ),
  }));
  const results = await multicall.aggregate3.staticCall(calls, {
    blockTag,
    ...(from ? { from } : {}),
  });
  return results.map((result, index) => {
    if (!result.success) {
      throw new Error(`multicall request ${index} failed`);
    }
    const request = requests[index];
    return request.interface.decodeFunctionResult(
      request.functionName,
      result.returnData,
    );
  });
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
  const poolRequest = (functionName, args = []) => ({
    target: checkedPoolAddress,
    interface: poolInterface,
    functionName,
    args,
  });
  const [network, poolReads] = await Promise.all([
    provider.getNetwork(),
    readBatch(
      provider,
      [
        poolRequest("token0"),
        poolRequest("token1"),
        poolRequest("tickSpacing"),
        poolRequest("fee"),
        poolRequest("liquidity"),
        poolRequest("slot0"),
      ],
      resolvedTag,
      checkedOrigin,
      multicallAddress,
    ),
  ]);
  const token0Address = poolReads[0][0];
  const token1Address = poolReads[1][0];
  const tickSpacingRaw = poolReads[2][0];
  const feeRaw = poolReads[3][0];
  const liquidity = poolReads[4][0];
  const slot0 = poolReads[5];
  const token0 = getAddress(token0Address);
  const token1 = getAddress(token1Address);
  const tickSpacing = Number(tickSpacingRaw);
  const tick = Number(slot0[1]);
  const centerWord = Math.floor(tick / tickSpacing) >> 8;
  const wordPositions = [];
  for (let word = centerWord - wordRadius; word <= centerWord + wordRadius; word += 1) {
    wordPositions.push(word);
  }
  const tokenRequest = (target) => ({
    target,
    interface: tokenInterface,
    functionName: "decimals",
  });
  const secondaryReads = await readBatch(
    provider,
    [
      tokenRequest(token0),
      tokenRequest(token1),
      ...wordPositions.map((word) => poolRequest("tickBitmap", [word])),
    ],
    resolvedTag,
    checkedOrigin,
    multicallAddress,
  );
  const decimals0 = secondaryReads[0][0];
  const decimals1 = secondaryReads[1][0];
  const bitmapValues = secondaryReads.slice(2).map((result) => result[0]);
  const bitmaps = new Map(
    wordPositions.map((word, index) => [word, BigInt(bitmapValues[index])]),
  );
  const tickIndexes = [];
  for (const [word, bitmap] of bitmaps) {
    for (const bit of populatedBits(bitmap)) {
      const index = ((word << 8) + bit) * tickSpacing;
      if (index >= -887272 && index <= 887272) tickIndexes.push(index);
    }
  }
  const tickValues = await readBatch(
    provider,
    tickIndexes.map((index) => poolRequest("ticks", [index])),
    resolvedTag,
    checkedOrigin,
    multicallAddress,
  );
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
    quoteOrigin: checkedOrigin,
    blockNumber: block.number,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: token0, decimals: Number(decimals0) },
    token1: { address: token1, decimals: Number(decimals1) },
    tickSpacing,
    feePips: Number(feeRaw),
    sqrtPriceX96: BigInt(slot0[0]),
    tick,
    liquidity: BigInt(liquidity),
    bitmaps,
    ticks,
  };
}
