function cloneSnapshot(snapshot) {
  return { ...snapshot };
}

/** Applies one complete canonical block to stored constant-product reserves. */
export function applyConstantProductBlock(snapshot, block) {
  if (Number(block.number) !== snapshot.blockNumber + 1) {
    throw new Error(
      `non-sequential block: expected ${snapshot.blockNumber + 1}, got ${block.number}`,
    );
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new Error("parent hash mismatch; constant-product snapshot must be reloaded");
  }
  if (!Number.isInteger(block.feePips) || block.feePips < 0 || block.feePips >= 1_000_000) {
    throw new Error("block feePips must be an integer between 0 and 999999");
  }
  if (!Array.isArray(block.events)) throw new TypeError("block events must be an array");

  const state = cloneSnapshot(snapshot);
  const events = [...block.events].sort(
    (left, right) =>
      left.transactionIndex - right.transactionIndex || left.logIndex - right.logIndex,
  );
  for (const event of events) {
    if (event.kind === "sync") {
      const reserve0 = BigInt(event.reserve0);
      const reserve1 = BigInt(event.reserve1);
      if (reserve0 < 0n || reserve1 < 0n) {
        throw new Error("constant-product reserves must be non-negative");
      }
      state.reserve0 = reserve0;
      state.reserve1 = reserve1;
    } else if (event.kind === "inputTransferFeeRate") {
      const fee = Number(event.configuredFeePips);
      if (!Number.isInteger(fee) || fee < 0 || fee >= 1_000_000) {
        throw new Error(`invalid input transfer fee ${event.configuredFeePips}`);
      }
      state.inputTransferFeeConfiguredPips = fee;
      if (state.inputTransferFeeEnabled) state.inputTransferFeePips = fee;
    } else if (event.kind === "inputTransferFeeEnabled") {
      state.inputTransferFeeEnabled = true;
      state.inputTransferFeePips = state.inputTransferFeeConfiguredPips;
    } else if (event.kind === "inputTransferFeeDisabled") {
      state.inputTransferFeeEnabled = false;
      state.inputTransferFeePips = 0;
    } else {
      throw new Error(`unsupported constant-product event ${event.kind}`);
    }
  }
  state.blockNumber = Number(block.number);
  state.blockHash = block.hash;
  state.parentHash = block.parentHash;
  state.feePips = block.feePips;
  return state;
}
