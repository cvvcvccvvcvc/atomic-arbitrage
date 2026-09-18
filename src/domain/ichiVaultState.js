import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "./concentratedLiquidity.js";

const UINT16_MODULO = 65_536;

export class InvalidIchiVaultSnapshot extends Error {
  constructor(message) {
    super(message);
    this.name = "InvalidIchiVaultSnapshot";
  }
}

function requireInteger(name, value, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new TypeError(`${name} must be an integer >= ${minimum}`);
  }
}

function requireUint(name, value) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${name} must be a non-negative bigint`);
  }
}

function requireTick(name, value) {
  if (!Number.isInteger(value) || value < -887_272 || value > 887_272) {
    throw new TypeError(`${name} must be an integer within the V3 tick range`);
  }
}

function requireOrderedTimepoints(timepoints) {
  if (!Array.isArray(timepoints) || timepoints.length === 0) {
    throw new InvalidIchiVaultSnapshot("oracle history is empty");
  }
  for (let index = 0; index < timepoints.length; index += 1) {
    const point = timepoints[index];
    requireInteger(`oracleTimepoints[${index}].timestamp`, point.timestamp);
    requireInteger(`oracleTimepoints[${index}].index`, point.index);
    if (point.index >= UINT16_MODULO) {
      throw new TypeError(`oracleTimepoints[${index}].index exceeds uint16`);
    }
    if (typeof point.tickCumulative !== "bigint") {
      throw new TypeError(
        `oracleTimepoints[${index}].tickCumulative must be a bigint`,
      );
    }
    if (
      index > 0 &&
      point.timestamp <= timepoints[index - 1].timestamp
    ) {
      throw new InvalidIchiVaultSnapshot(
        "oracle timepoints must have strictly increasing timestamps",
      );
    }
  }
}

/** Matches Algebra's division-before-multiplication tick interpolation. */
export function cumulativeTickAt(snapshot, timestamp) {
  requireInteger("timestamp", timestamp);
  requireTick("spotTick", snapshot.spotTick);
  requireOrderedTimepoints(snapshot.oracleTimepoints);
  const points = snapshot.oracleTimepoints;
  if (timestamp < points[0].timestamp) {
    throw new InvalidIchiVaultSnapshot(
      `oracle history does not cover timestamp ${timestamp}`,
    );
  }

  let left = 0;
  let right = points.length - 1;
  while (left < right) {
    const middle = Math.ceil((left + right) / 2);
    if (points[middle].timestamp <= timestamp) left = middle;
    else right = middle - 1;
  }
  const before = points[left];
  if (before.timestamp === timestamp) return before.tickCumulative;
  const after = points[left + 1];
  if (!after) {
    return (
      before.tickCumulative +
      BigInt(snapshot.spotTick) * BigInt(timestamp - before.timestamp)
    );
  }

  const elapsed = BigInt(after.timestamp - before.timestamp);
  const targetElapsed = BigInt(timestamp - before.timestamp);
  return (
    before.tickCumulative +
    ((after.tickCumulative - before.tickCumulative) / elapsed) * targetElapsed
  );
}

export function arithmeticMeanTick(delta, period) {
  if (typeof delta !== "bigint") {
    throw new TypeError("tick cumulative delta must be a bigint");
  }
  requireInteger("period", period, 1);
  const divisor = BigInt(period);
  let tick = delta / divisor;
  if (delta < 0n && delta % divisor !== 0n) tick -= 1n;
  return Number(tick);
}

export function consultLocalTwapTick(snapshot, period, timestamp) {
  requireInteger("period", period, 1);
  requireInteger("timestamp", timestamp);
  if (timestamp < period) {
    throw new InvalidIchiVaultSnapshot("TWAP period predates uint32 time");
  }
  const current = cumulativeTickAt(snapshot, timestamp);
  const past = cumulativeTickAt(snapshot, timestamp - period);
  return arithmeticMeanTick(current - past, period);
}

function positionAmounts(position, sqrtPriceX96) {
  requireUint("position liquidity", position.liquidity);
  requireUint("position tokensOwed0", position.tokensOwed0);
  requireUint("position tokensOwed1", position.tokensOwed1);
  const principal = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    position.liquidity,
  );
  return {
    amount0: principal.amount0 + position.tokensOwed0,
    amount1: principal.amount1 + position.tokensOwed1,
  };
}

function recomputeTotals(state) {
  const base = positionAmounts(state.basePosition, state.sqrtPriceX96);
  const limit = positionAmounts(state.limitPosition, state.sqrtPriceX96);
  state.total0 = state.free0 + base.amount0 + limit.amount0;
  state.total1 = state.free1 + base.amount1 + limit.amount1;
}

function appendOracleTimepoint(state, timestamp) {
  state.sourcePriceTimestamp = timestamp;
  const last = state.oracleTimepoints.at(-1);
  if (timestamp < last.timestamp) {
    throw new InvalidIchiVaultSnapshot("source swap timestamp moved backwards");
  }
  if (timestamp === last.timestamp) return;
  state.oracleTimepoints.push({
    index: (last.index + 1) % UINT16_MODULO,
    timestamp,
    tickCumulative:
      last.tickCumulative +
      BigInt(state.spotTick) * BigInt(timestamp - last.timestamp),
    tick: state.spotTick,
  });
}

function applyTokenTransfer(state, event) {
  requireUint("token transfer value", event.value);
  const token = event.token.toLowerCase();
  const vault = state.vaultAddress.toLowerCase();
  const fromVault = event.from.toLowerCase() === vault;
  const toVault = event.to.toLowerCase() === vault;
  if (fromVault === toVault) return;
  const field =
    token === state.token0.toLowerCase()
      ? "free0"
      : token === state.token1.toLowerCase()
        ? "free1"
        : null;
  if (!field) {
    throw new InvalidIchiVaultSnapshot(
      `transfer for unexpected token ${event.token}`,
    );
  }
  if (toVault) state[field] += event.value;
  else {
    if (state[field] < event.value) {
      throw new InvalidIchiVaultSnapshot(`${field} became negative`);
    }
    state[field] -= event.value;
  }
  if (state.feeAccrual) {
    const rawField = field === "free0" ? "rawFree0" : "rawFree1";
    if (toVault) state.feeAccrual[rawField] += event.value;
    else {
      if (state.feeAccrual[rawField] < event.value) {
        throw new InvalidIchiVaultSnapshot(`${rawField} became negative`);
      }
      state.feeAccrual[rawField] -= event.value;
    }
  }
}

function pruneOracleHistory(state) {
  const period = Math.max(state.twapPeriod, state.auxTwapPeriod);
  const oldestTarget = state.blockTimestamp - period;
  let first = 0;
  while (
    first + 1 < state.oracleTimepoints.length &&
    state.oracleTimepoints[first + 1].timestamp <= oldestTarget
  ) {
    first += 1;
  }
  if (first > 0) state.oracleTimepoints = state.oracleTimepoints.slice(first);
}

function freezeSnapshot(state) {
  return Object.freeze({
    ...state,
    basePosition: Object.freeze({ ...state.basePosition }),
    limitPosition: Object.freeze({ ...state.limitPosition }),
    feeAccrual: state.feeAccrual
      ? Object.freeze({
          ...state.feeAccrual,
          positions: Object.freeze(
            state.feeAccrual.positions.map((position) =>
              Object.freeze({ ...position }),
            ),
          ),
        })
      : null,
    oracleTimepoints: Object.freeze(
      state.oracleTimepoints.map((point) => Object.freeze({ ...point })),
    ),
  });
}

/** Applies one complete canonical block to an ICHI/Hydrex snapshot. */
export function applyIchiVaultBlock(snapshot, block) {
  const expectedNumber = snapshot.blockNumber + 1;
  if (Number(block.number) !== expectedNumber) {
    throw new InvalidIchiVaultSnapshot(
      `non-sequential block: expected ${expectedNumber}, got ${block.number}`,
    );
  }
  if (block.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()) {
    throw new InvalidIchiVaultSnapshot("parent hash mismatch");
  }
  requireInteger("block timestamp", Number(block.timestamp));
  if (Number(block.timestamp) < snapshot.blockTimestamp) {
    throw new InvalidIchiVaultSnapshot("block timestamp moved backwards");
  }
  if (!Array.isArray(block.events)) {
    throw new TypeError("block events must be an array");
  }

  const state = {
    ...snapshot,
    basePosition: { ...snapshot.basePosition },
    limitPosition: { ...snapshot.limitPosition },
    feeAccrual: snapshot.feeAccrual
      ? {
          ...snapshot.feeAccrual,
          positions: snapshot.feeAccrual.positions.map((position) => ({
            ...position,
          })),
        }
      : null,
    feeAccrualDirty: Boolean(snapshot.feeAccrualDirty),
    oracleTimepoints: snapshot.oracleTimepoints.map((point) => ({ ...point })),
  };
  for (const event of block.events) {
    requireInteger("event transactionIndex", event.transactionIndex);
    requireInteger("event logIndex", event.logIndex);
  }
  const events = [...block.events].sort(
    (left, right) =>
      left.transactionIndex - right.transactionIndex ||
      left.logIndex - right.logIndex,
  );
  for (const event of events) {
    if (event.kind === "sourceSwap") {
      appendOracleTimepoint(state, Number(block.timestamp));
      requireUint("source swap sqrtPriceX96", event.sqrtPriceX96);
      if (event.sqrtPriceX96 === 0n) {
        throw new InvalidIchiVaultSnapshot("source swap has zero sqrt price");
      }
      requireTick("source swap tick", event.tick);
      state.sqrtPriceX96 = event.sqrtPriceX96;
      state.spotTick = event.tick;
      if (state.sourceCommunityFee !== 1_000) {
        if (!state.feeAccrual) {
          throw new InvalidIchiVaultSnapshot(
            "source swap requires a Vault LP fee-accrual model",
          );
        }
        state.feeAccrualDirty = true;
      }
    } else if (event.kind === "sourceFeeAccrual") {
      if (!state.feeAccrual) {
        throw new InvalidIchiVaultSnapshot(
          "source fee event requires a Vault LP fee-accrual model",
        );
      }
      state.feeAccrualDirty = true;
    } else if (event.kind === "tokenTransfer") {
      applyTokenTransfer(state, event);
    } else if (event.kind === "vaultDeposit") {
      requireUint("deposit shares", event.shares);
      requireUint("deposit amount0", event.amount0);
      requireUint("deposit amount1", event.amount1);
      const depositTokenIndex = state.depositTokenIndex ?? 1;
      const unexpectedOrientation =
        depositTokenIndex === 0
          ? event.amount0 === 0n || event.amount1 !== 0n
          : event.amount0 !== 0n || event.amount1 === 0n;
      if (event.shares === 0n || unexpectedOrientation) {
        throw new InvalidIchiVaultSnapshot(
          "unexpected Vault deposit orientation or zero shares",
        );
      }
      state.totalSupply += event.shares;
    } else if (event.kind === "depositMax") {
      requireUint("deposit0Max", event.deposit0Max);
      requireUint("deposit1Max", event.deposit1Max);
      state.deposit0Max = event.deposit0Max;
      state.deposit1Max = event.deposit1Max;
    } else if (event.kind === "invalidate") {
      throw new InvalidIchiVaultSnapshot(event.reason);
    } else {
      throw new InvalidIchiVaultSnapshot(`unsupported event ${event.kind}`);
    }
  }

  state.blockNumber = Number(block.number);
  state.blockHash = block.hash;
  state.parentHash = block.parentHash;
  state.blockTimestamp = Number(block.timestamp);
  state.twapTick = consultLocalTwapTick(
    state,
    state.twapPeriod,
    state.blockTimestamp,
  );
  state.auxTwapTick =
    state.auxTwapPeriod > 0
      ? consultLocalTwapTick(
          state,
          state.auxTwapPeriod,
          state.blockTimestamp,
        )
      : state.twapTick;
  recomputeTotals(state);
  pruneOracleHistory(state);
  return freezeSnapshot(state);
}
