import { Interface, getAddress } from "ethers";

const SOLIDLY_POOL_EVENTS = new Interface([
  "event Sync(uint256 reserve0, uint256 reserve1)",
]);
const UNISWAP_V2_POOL_EVENTS = new Interface([
  "event Sync(uint112 reserve0, uint112 reserve1)",
]);
const TRANSFER_FEE_EVENTS = new Interface([
  "event ProjectTaxBasisPointsChanged(uint256 oldBuyTaxBasisPoints, uint256 newBuyTaxBasisPoints, uint256 oldSellTaxBasisPoints, uint256 newSellTaxBasisPoints)",
  "event LiquidityPoolAdded(address addedLiquidityPool)",
  "event LiquidityPoolRemoved(address removedLiquidityPool)",
]);

export const CONSTANT_PRODUCT_SYNC_TOPICS = Object.freeze([
  SOLIDLY_POOL_EVENTS.getEvent("Sync").topicHash,
  UNISWAP_V2_POOL_EVENTS.getEvent("Sync").topicHash,
]);
export const CONSTANT_PRODUCT_TRANSFER_FEE_TOPICS = Object.freeze([
  TRANSFER_FEE_EVENTS.getEvent("ProjectTaxBasisPointsChanged").topicHash,
  TRANSFER_FEE_EVENTS.getEvent("LiquidityPoolAdded").topicHash,
  TRANSFER_FEE_EVENTS.getEvent("LiquidityPoolRemoved").topicHash,
]);
export const CONSTANT_PRODUCT_EVENT_TOPICS = CONSTANT_PRODUCT_SYNC_TOPICS;

export function decodeConstantProductLog(log, snapshot = null) {
  for (const iface of [SOLIDLY_POOL_EVENTS, UNISWAP_V2_POOL_EVENTS]) {
    try {
      const parsed = iface.parseLog(log);
      if (parsed?.name === "Sync") {
        return {
          kind: "sync",
          reserve0: BigInt(parsed.args.reserve0),
          reserve1: BigInt(parsed.args.reserve1),
          transactionIndex: Number(log.transactionIndex ?? 0),
          logIndex: Number(log.index ?? log.logIndex ?? 0),
        };
      }
    } catch {
      // Try the other reviewed event shape.
    }
  }
  if (!snapshot?.inputTransferFeeToken) return null;
  let parsed;
  try {
    parsed = TRANSFER_FEE_EVENTS.parseLog(log);
  } catch {
    return null;
  }
  if (!parsed) return null;
  const order = {
    transactionIndex: Number(log.transactionIndex ?? 0),
    logIndex: Number(log.index ?? log.logIndex ?? 0),
  };
  if (parsed.name === "ProjectTaxBasisPointsChanged") {
    return {
      kind: "inputTransferFeeRate",
      configuredFeePips: Number(parsed.args.newSellTaxBasisPoints) * 100,
      ...order,
    };
  }
  const pool = getAddress(
    parsed.name === "LiquidityPoolAdded"
      ? parsed.args.addedLiquidityPool
      : parsed.args.removedLiquidityPool,
  );
  if (pool !== snapshot.poolAddress) return null;
  return {
    kind:
      parsed.name === "LiquidityPoolAdded"
        ? "inputTransferFeeEnabled"
        : "inputTransferFeeDisabled",
    ...order,
  };
}
