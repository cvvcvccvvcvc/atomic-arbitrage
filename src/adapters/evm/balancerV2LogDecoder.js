import { Interface } from "ethers";

const VAULT_INTERFACE = new Interface([
  "event Swap(bytes32 indexed poolId,address indexed tokenIn,address indexed tokenOut,uint256 amountIn,uint256 amountOut)",
  "event PoolBalanceChanged(bytes32 indexed poolId,address indexed liquidityProvider,address[] tokens,int256[] deltas,uint256[] protocolFeeAmounts)",
  "event PoolBalanceManaged(bytes32 indexed poolId,address indexed assetManager,address indexed token,int256 cashDelta,int256 managedDelta)",
]);
const POOL_INTERFACE = new Interface([
  "event SwapFeePercentageChanged(uint256 swapFeePercentage)",
]);

export const BALANCER_V2_VAULT_EVENT_TOPICS = Object.freeze([
  VAULT_INTERFACE.getEvent("Swap").topicHash,
  VAULT_INTERFACE.getEvent("PoolBalanceChanged").topicHash,
  VAULT_INTERFACE.getEvent("PoolBalanceManaged").topicHash,
]);
export const BALANCER_V2_POOL_EVENT_TOPICS = Object.freeze([
  POOL_INTERFACE.getEvent("SwapFeePercentageChanged").topicHash,
]);

function order(log) {
  return {
    transactionIndex: Number(log.transactionIndex ?? 0),
    logIndex: Number(log.index ?? log.logIndex ?? 0),
  };
}

/** Decodes only state transitions belonging to one reviewed Balancer V2 pool. */
export function decodeBalancerV2Log(log, snapshot) {
  if (!log || typeof log.address !== "string" || !Array.isArray(log.topics)) {
    return null;
  }
  const address = log.address.toLowerCase();
  const poolAddress = snapshot.poolAddress.toLowerCase();
  const vaultAddress = snapshot.vaultAddress.toLowerCase();
  let parsed;
  if (address === vaultAddress) {
    try {
      parsed = VAULT_INTERFACE.parseLog(log);
    } catch {
      return null;
    }
    if (
      String(parsed.args.poolId).toLowerCase() !== snapshot.poolId.toLowerCase()
    ) {
      return null;
    }
    if (parsed.name === "Swap") {
      return Object.freeze({
        kind: "swap",
        tokenIn: String(parsed.args.tokenIn),
        tokenOut: String(parsed.args.tokenOut),
        amountIn: BigInt(parsed.args.amountIn),
        amountOut: BigInt(parsed.args.amountOut),
        ...order(log),
      });
    }
    if (parsed.name === "PoolBalanceChanged") {
      return Object.freeze({
        kind: "pool-balance-changed",
        tokens: Object.freeze(parsed.args.tokens.map(String)),
        deltas: Object.freeze(parsed.args.deltas.map(BigInt)),
        protocolFeeAmounts: Object.freeze(
          parsed.args.protocolFeeAmounts.map(BigInt),
        ),
        ...order(log),
      });
    }
    if (parsed.name === "PoolBalanceManaged") {
      return Object.freeze({
        kind: "pool-balance-managed",
        token: String(parsed.args.token),
        cashDelta: BigInt(parsed.args.cashDelta),
        managedDelta: BigInt(parsed.args.managedDelta),
        ...order(log),
      });
    }
    return null;
  }
  if (address !== poolAddress) return null;
  try {
    parsed = POOL_INTERFACE.parseLog(log);
  } catch {
    return null;
  }
  return Object.freeze({
    kind: "swap-fee-percentage-changed",
    swapFeePercentage: BigInt(parsed.args.swapFeePercentage),
    ...order(log),
  });
}
