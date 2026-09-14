import { Interface } from "ethers";

import { decodeConstantProductLog, CONSTANT_PRODUCT_SYNC_TOPIC } from "./constantProductLogDecoder.js";
import { readMulticall3 } from "./readMulticall3.js";

const POOL_INTERFACE = new Interface(["function getFee() view returns(uint256)"]);

/** Reads a single fallback/recovery block. The canonical hot path supplies logs directly. */
export async function readConstantProductBlockUpdate({
  provider,
  snapshot,
  block,
  quoteOrigin = snapshot.quoteOrigin,
}) {
  const expectedBlockNumber = snapshot.blockNumber + 1;
  if (!block?.hash || Number(block.number) !== expectedBlockNumber) {
    throw new Error(`expected complete block ${expectedBlockNumber}`);
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new Error("parent hash mismatch while reading constant-product update");
  }
  const [logs, feeReads] = await Promise.all([
    provider.getLogs({
      address: snapshot.poolAddress,
      topics: [CONSTANT_PRODUCT_SYNC_TOPIC],
      fromBlock: expectedBlockNumber,
      toBlock: expectedBlockNumber,
    }),
    readMulticall3({
      provider,
      blockTag: expectedBlockNumber,
      from: quoteOrigin,
      requests: [
        {
          target: snapshot.poolAddress,
          interface: POOL_INTERFACE,
          functionName: "getFee",
        },
      ],
    }),
  ]);
  for (const log of logs) {
    if (
      Number(log.blockNumber) !== expectedBlockNumber ||
      (log.blockHash && log.blockHash.toLowerCase() !== block.hash.toLowerCase())
    ) {
      throw new Error(`pool log does not belong to block ${expectedBlockNumber}`);
    }
  }
  const feePips = Number(BigInt(feeReads[0][0]) * 10n);
  if (!Number.isInteger(feePips) || feePips < 0 || feePips >= 1_000_000) {
    throw new Error(`constant-product pool returned invalid fee ${feePips}`);
  }
  return {
    number: Number(block.number),
    hash: block.hash,
    parentHash: block.parentHash,
    feePips,
    events: logs.map(decodeConstantProductLog).filter((event) => event !== null),
  };
}
