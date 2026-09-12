import { Contract } from "ethers";

import { applyConcentratedLiquidityBlock } from "../../domain/concentratedLiquidityState.js";
import { decodeConcentratedLiquidityLog } from "./concentratedLiquidityLogDecoder.js";

const POOL_FEE_ABI = ["function fee() view returns (uint24)"];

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
  const [block, logs] = await Promise.all([
    provider.getBlock(nextBlockNumber),
    provider.getLogs({
      address: snapshot.poolAddress,
      fromBlock: nextBlockNumber,
      toBlock: nextBlockNumber,
    }),
  ]);
  if (!block || !block.hash) {
    throw new Error(`cannot resolve block ${nextBlockNumber}`);
  }

  const pool = new Contract(snapshot.poolAddress, POOL_FEE_ABI, provider);
  const feePips = Number(
    await pool.fee({
      blockTag: nextBlockNumber,
      ...(quoteOrigin ? { from: quoteOrigin } : {}),
    }),
  );
  const events = logs
    .map(decodeConcentratedLiquidityLog)
    .filter((event) => event !== null);
  const confirmationBlock = await provider.getBlock(nextBlockNumber);
  if (!confirmationBlock || confirmationBlock.hash !== block.hash) {
    throw new Error(`block ${nextBlockNumber} changed while updating pool snapshot`);
  }

  return applyConcentratedLiquidityBlock(snapshot, {
    number: block.number,
    hash: block.hash,
    parentHash: block.parentHash,
    feePips,
    events,
  });
}
