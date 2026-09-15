function wordPositionForTick(tick, tickSpacing) {
  return Math.floor(tick / tickSpacing) >> 8;
}

function bitPositionForTick(tick, tickSpacing) {
  const compressed = Math.floor(tick / tickSpacing);
  return ((compressed % 256) + 256) % 256;
}

function cloneSnapshot(snapshot) {
  return {
    ...snapshot,
    bitmaps: new Map(snapshot.bitmaps),
    ticks: new Map(
      [...snapshot.ticks].map(([index, tick]) => [index, { ...tick }]),
    ),
  };
}

function updateBoundary(state, tickIndex, grossDelta, netDelta) {
  const bitmapTickSpacing = state.bitmapTickSpacing ?? state.tickSpacing;
  const wordPosition = wordPositionForTick(tickIndex, bitmapTickSpacing);
  if (!state.bitmaps.has(wordPosition)) return 1;

  const previous = state.ticks.get(tickIndex) ?? {
    liquidityGross: 0n,
    liquidityNet: 0n,
  };
  const liquidityGross = previous.liquidityGross + grossDelta;
  const liquidityNet = previous.liquidityNet + netDelta;
  if (liquidityGross < 0n) {
    throw new Error(`negative liquidityGross at tick ${tickIndex}`);
  }

  const bit = 1n << BigInt(bitPositionForTick(tickIndex, bitmapTickSpacing));
  const bitmap = state.bitmaps.get(wordPosition);
  if (liquidityGross === 0n) {
    if (liquidityNet !== 0n) {
      throw new Error(`non-zero liquidityNet at empty tick ${tickIndex}`);
    }
    state.ticks.delete(tickIndex);
    state.bitmaps.set(wordPosition, bitmap & ~bit);
  } else {
    state.ticks.set(tickIndex, { liquidityGross, liquidityNet });
    state.bitmaps.set(wordPosition, bitmap | bit);
  }
  return 0;
}

function applyLiquidityChange(state, event, direction) {
  const amount = BigInt(event.liquidity) * BigInt(direction);
  if (amount === 0n) return;
  const grossDelta = BigInt(event.liquidity) * BigInt(direction);

  state.ignoredBoundaryChanges += updateBoundary(
    state,
    event.tickLower,
    grossDelta,
    amount,
  );
  state.ignoredBoundaryChanges += updateBoundary(
    state,
    event.tickUpper,
    grossDelta,
    -amount,
  );

  if (event.tickLower <= state.tick && state.tick < event.tickUpper) {
    state.liquidity += amount;
    if (state.liquidity < 0n) throw new Error("active liquidity became negative");
  }
}

/**
 * Applies one complete canonical block. A gap or reorg is rejected so the
 * caller can discard the replica and reload an exact on-chain snapshot.
 */
export function applyConcentratedLiquidityBlock(snapshot, block) {
  if (Number(block.number) !== snapshot.blockNumber + 1) {
    throw new Error(
      `non-sequential block: expected ${snapshot.blockNumber + 1}, got ${block.number}`,
    );
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new Error("parent hash mismatch; concentrated-liquidity snapshot must be reloaded");
  }
  if (!Number.isInteger(block.feePips) || block.feePips < 0) {
    throw new Error("block feePips must be a non-negative integer");
  }

  const state = cloneSnapshot(snapshot);
  state.ignoredBoundaryChanges = 0;
  const events = [...block.events].sort(
    (left, right) =>
      left.transactionIndex - right.transactionIndex ||
      left.logIndex - right.logIndex,
  );

  for (const event of events) {
    if (event.kind === "swap") {
      state.sqrtPriceX96 = BigInt(event.sqrtPriceX96);
      state.liquidity = BigInt(event.liquidity);
      state.tick = event.tick;
    } else if (event.kind === "mint") {
      applyLiquidityChange(state, event, 1);
    } else if (event.kind === "burn") {
      applyLiquidityChange(state, event, -1);
    } else {
      throw new Error(`unsupported pool event ${event.kind}`);
    }
  }

  state.blockNumber = Number(block.number);
  state.blockHash = block.hash;
  state.parentHash = block.parentHash;
  state.feePips = block.feePips;
  return state;
}
