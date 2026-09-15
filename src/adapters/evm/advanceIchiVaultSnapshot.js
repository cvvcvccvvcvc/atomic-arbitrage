import { id, zeroPadValue } from "ethers";

import { applyIchiVaultBlock } from "../../domain/ichiVaultState.js";
import { refreshAlgebraNftFeeAccrual } from "./algebraNftFeeAccrual.js";
import { decodeIchiVaultStateLog } from "./ichiVaultLogDecoder.js";

const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");

function checkedBlock(snapshot, block) {
  const expected = snapshot.blockNumber + 1;
  if (!block?.hash || Number(block.number) !== expected) {
    throw new Error(`expected complete block ${expected}`);
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new Error("parent hash mismatch while reading ICHI Vault update");
  }
  if (!Number.isInteger(Number(block.timestamp))) {
    throw new Error(`block ${expected} has no timestamp`);
  }
  return block;
}

export async function readIchiVaultBlockUpdate({ provider, snapshot, block }) {
  const canonicalBlock = checkedBlock(snapshot, block);
  const blockNumber = Number(canonicalBlock.number);
  const vaultTopic = zeroPadValue(snapshot.vaultAddress, 32);
  const filters = [
    {
      address: [
        snapshot.vaultAddress,
        snapshot.sourcePoolAddress,
        snapshot.sourcePluginAddress,
        snapshot.sourcePluginBeaconAddress,
        snapshot.feeAccrual?.vaultFactoryAddress,
      ].filter(Boolean),
    },
    ...[snapshot.token0, snapshot.token1].flatMap((token) => [
      { address: token, topics: [TRANSFER_TOPIC, vaultTopic] },
      { address: token, topics: [TRANSFER_TOPIC, null, vaultTopic] },
    ]),
  ];
  const batches = await Promise.all(
    filters.map((filter) =>
      provider.getLogs({
        ...filter,
        fromBlock: blockNumber,
        toBlock: blockNumber,
      }),
    ),
  );
  const byIdentity = new Map();
  for (const log of batches.flat()) {
    const key = `${log.address.toLowerCase()}:${log.transactionHash ?? log.transactionIndex}:${log.index ?? log.logIndex}`;
    byIdentity.set(key, log);
  }
  const logs = [...byIdentity.values()];
  for (const log of logs) {
    if (
      Number(log.blockNumber) !== blockNumber ||
      (log.blockHash &&
        log.blockHash.toLowerCase() !== canonicalBlock.hash.toLowerCase())
    ) {
      throw new Error(`state log does not belong to block ${blockNumber}`);
    }
  }
  return {
    number: blockNumber,
    hash: canonicalBlock.hash,
    parentHash: canonicalBlock.parentHash,
    timestamp: Number(canonicalBlock.timestamp),
    events: logs
      .map((log) => decodeIchiVaultStateLog(log, snapshot))
      .filter((event) => event !== null),
  };
}

/** Advances the replica by one confirmed block and verifies its block hash. */
export async function advanceIchiVaultSnapshot({
  provider,
  snapshot,
  quoteOrigin = null,
  multicallAddress,
}) {
  const nextBlockNumber = snapshot.blockNumber + 1;
  const block = await provider.getBlock(nextBlockNumber);
  if (!block?.hash) throw new Error(`cannot resolve block ${nextBlockNumber}`);
  const update = await readIchiVaultBlockUpdate({
    provider,
    snapshot,
    block,
  });
  const confirmation = await provider.getBlock(nextBlockNumber);
  if (!confirmation?.hash || confirmation.hash !== block.hash) {
    throw new Error(`block ${nextBlockNumber} changed while updating ICHI snapshot`);
  }
  let advanced = applyIchiVaultBlock(snapshot, update);
  if (advanced.feeAccrualDirty === true) {
    advanced = await refreshAlgebraNftFeeAccrual({
      provider,
      snapshot: advanced,
      blockTag: nextBlockNumber,
      quoteOrigin,
      multicallAddress,
    });
  }
  return advanced;
}
