import { Interface } from "ethers";

const POOL_EVENTS = new Interface([
  "event Sync(uint256 reserve0, uint256 reserve1)",
]);
const syncEvent = POOL_EVENTS.getEvent("Sync");

export const CONSTANT_PRODUCT_SYNC_TOPIC = syncEvent.topicHash;
export const CONSTANT_PRODUCT_EVENT_TOPICS = Object.freeze([
  CONSTANT_PRODUCT_SYNC_TOPIC,
]);

export function decodeConstantProductLog(log) {
  let parsed;
  try {
    parsed = POOL_EVENTS.parseLog(log);
  } catch {
    return null;
  }
  if (parsed?.name !== "Sync") return null;
  return {
    kind: "sync",
    reserve0: BigInt(parsed.args.reserve0),
    reserve1: BigInt(parsed.args.reserve1),
    transactionIndex: Number(log.transactionIndex ?? 0),
    logIndex: Number(log.index ?? log.logIndex ?? 0),
  };
}
