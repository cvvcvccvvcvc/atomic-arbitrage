import { Interface } from "ethers";

const POOL_EVENTS = new Interface([
  "event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
  "event Mint(address sender, address indexed owner, uint256 index, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
  "event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
  "event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1, uint24 pluginFee)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 overrideFee, uint24 pluginFee)",
  "event Upgraded(address indexed implementation)",
]);

const eventTopics = [];
POOL_EVENTS.forEachEvent((event) => eventTopics.push(event.topicHash));

export const CONCENTRATED_LIQUIDITY_EVENT_TOPICS = Object.freeze(eventTopics);

export function decodeConcentratedLiquidityLog(log) {
  let parsed;
  try {
    parsed = POOL_EVENTS.parseLog(log);
  } catch {
    return null;
  }
  if (!parsed) return null;
  const order = {
    transactionIndex: Number(log.transactionIndex ?? 0),
    logIndex: Number(log.index ?? log.logIndex ?? 0),
  };

  if (parsed.name === "Swap") {
    return {
      kind: "swap",
      sqrtPriceX96: BigInt(parsed.args.sqrtPriceX96),
      liquidity: BigInt(parsed.args.liquidity),
      tick: Number(parsed.args.tick),
      ...order,
    };
  }
  if (parsed.name === "Mint" || parsed.name === "Burn") {
    return {
      kind: parsed.name.toLowerCase(),
      tickLower: Number(parsed.args.tickLower),
      tickUpper: Number(parsed.args.tickUpper),
      liquidity: BigInt(parsed.args.amount),
      owner: parsed.args.owner,
      ...order,
    };
  }
  if (parsed.name === "Upgraded") {
    return {
      kind: "invalidate",
      reason: "concentrated-liquidity pool implementation changed",
      ...order,
    };
  }
  return null;
}
