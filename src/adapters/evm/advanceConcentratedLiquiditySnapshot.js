import { Contract } from "ethers";

import { applyConcentratedLiquidityBlock } from "../../domain/concentratedLiquidityState.js";
import { decodeConcentratedLiquidityLog } from "./concentratedLiquidityLogDecoder.js";

const POOL_FEE_ABI = ["function fee() view returns (uint24)"];

export async function readConcentratedLiquidityBlockUpdate({
  provider,
  snapshot,
  block,
  quoteOrigin = snapshot.quoteOrigin,
}) {
  const expectedBlockNumber = snapshot.blockNumber + 1;
  if (!block || !block.hash || Number(block.number) !== expectedBlockNumber) {
    throw new Error(`expected complete block ${expectedBlockNumber}`);
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new Error("parent hash mismatch while reading pool update");
  }

  const pool = new Contract(snapshot.poolAddress, POOL_FEE_ABI, provider);
  const [logs, fee] = await Promise.all([
    provider.getLogs({
      address: snapshot.poolAddress,
      fromBlock: expectedBlockNumber,
      toBlock: expectedBlockNumber,
    }),
    pool.fee({
      blockTag: expectedBlockNumber,
      ...(quoteOrigin ? { from: quoteOrigin } : {}),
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

  return {
    number: Number(block.number),
    hash: block.hash,
    parentHash: block.parentHash,
    feePips: Number(fee),
    events: logs
      .map(decodeConcentratedLiquidityLog)
      .filter((event) => event !== null),
  };
}

/**
 * Advances a pool replica by exactly one canonical block. Callers must reload
 * the snapshot after an error; skipping ahead would hide missed pool events.
 */
export async function advanceConcentratedLiquiditySnapshot({
  provider,
  snapshot,
  quoteOrigin = snapshot.quoteOrigin,
}) {
  const nextBlockNumber = snapshot.blockNumber + 1;
  const block = await provider.getBlock(nextBlockNumber);
  if (!block || !block.hash) {
    throw new Error(`cannot resolve block ${nextBlockNumber}`);
  }
  const update = await readConcentratedLiquidityBlockUpdate({
    provider,
    snapshot,
    block,
    quoteOrigin,
  });
  const confirmationBlock = await provider.getBlock(nextBlockNumber);
  if (!confirmationBlock || confirmationBlock.hash !== block.hash) {
    throw new Error(`block ${nextBlockNumber} changed while updating pool snapshot`);
  }

  return applyConcentratedLiquidityBlock(snapshot, update);
}
