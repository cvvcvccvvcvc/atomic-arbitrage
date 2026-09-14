import { decodeConstantProductLog, CONSTANT_PRODUCT_SYNC_TOPIC } from "./constantProductLogDecoder.js";
import {
  constantProductFeeReader,
  requireValidFeePips,
} from "./constantProductFeeReader.js";
import { readMulticall3 } from "./readMulticall3.js";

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
  const feeReader = constantProductFeeReader(snapshot);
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
          target: feeReader.target,
          interface: feeReader.interface,
          functionName: feeReader.functionName,
          args: feeReader.args,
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
  const feePips = requireValidFeePips(feeReader.normalize(feeReads[0][0]));
  return {
    number: Number(block.number),
    hash: block.hash,
    parentHash: block.parentHash,
    feePips,
    events: logs.map(decodeConstantProductLog).filter((event) => event !== null),
  };
}
