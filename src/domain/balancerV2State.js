import { prepareBalancerGyroEclpSnapshot } from "./balancerGyroEclp.js";

const ONE_18 = 10n ** 18n;

function checkedBalance(value, label) {
  if (value < 0n) throw new RangeError(`${label} became negative`);
  return value;
}

function tokenIndex(snapshot, address) {
  const normalized = String(address).toLowerCase();
  if (normalized === snapshot.token0.address.toLowerCase()) return 0;
  if (normalized === snapshot.token1.address.toLowerCase()) return 1;
  throw new Error(
    `token ${address} is not in Balancer pool ${snapshot.poolAddress}`,
  );
}

function applyDelta(state, index, delta) {
  if (index === 0) {
    state.balance0 = checkedBalance(
      state.balance0 + delta,
      "Balancer balance0",
    );
  } else {
    state.balance1 = checkedBalance(
      state.balance1 + delta,
      "Balancer balance1",
    );
  }
}

/** Advances a two-token Balancer V2 weighted or Gyro snapshot without RPC. */
export function applyBalancerV2Block(snapshot, update) {
  if (Number(update.number) !== snapshot.blockNumber + 1) {
    throw new Error("Balancer update must extend the current block by one");
  }
  if (
    typeof update.parentHash !== "string" ||
    update.parentHash.toLowerCase() !== snapshot.blockHash.toLowerCase()
  ) {
    throw new Error("Balancer update parent hash does not match the snapshot");
  }
  const state = {
    ...snapshot,
    blockNumber: Number(update.number),
    blockHash: update.hash,
    parentHash: update.parentHash,
  };
  const events = [...(update.events ?? [])].sort(
    (left, right) =>
      left.transactionIndex - right.transactionIndex ||
      left.logIndex - right.logIndex,
  );
  for (const event of events) {
    if (event.kind === "swap") {
      applyDelta(state, tokenIndex(snapshot, event.tokenIn), event.amountIn);
      applyDelta(state, tokenIndex(snapshot, event.tokenOut), -event.amountOut);
    } else if (event.kind === "pool-balance-changed") {
      if (
        event.tokens.length !== 2 ||
        event.deltas.length !== 2 ||
        event.protocolFeeAmounts.length !== 2
      ) {
        throw new Error(
          "Balancer two-token balance event has invalid array lengths",
        );
      }
      for (let index = 0; index < 2; index += 1) {
        applyDelta(
          state,
          tokenIndex(snapshot, event.tokens[index]),
          event.deltas[index] - event.protocolFeeAmounts[index],
        );
      }
    } else if (event.kind === "pool-balance-managed") {
      applyDelta(
        state,
        tokenIndex(snapshot, event.token),
        event.cashDelta + event.managedDelta,
      );
    } else if (event.kind === "swap-fee-percentage-changed") {
      if (
        event.swapFeePercentage < 0n ||
        event.swapFeePercentage >= ONE_18 ||
        event.swapFeePercentage % 10n ** 12n !== 0n
      ) {
        throw new RangeError(
          "Balancer swap fee cannot be represented as fee pips",
        );
      }
      state.swapFeePercentage = event.swapFeePercentage;
    } else {
      throw new Error(`unsupported Balancer event ${event.kind}`);
    }
  }
  if (update.tokenRates) {
    if (snapshot.model !== "balancer-gyro-eclp") {
      throw new Error("token rates were provided for a non-Gyro Balancer pool");
    }
    state.tokenRate0 = BigInt(update.tokenRates[0]);
    state.tokenRate1 = BigInt(update.tokenRates[1]);
  }
  return snapshot.model === "balancer-gyro-eclp"
    ? prepareBalancerGyroEclpSnapshot(state)
    : Object.freeze(state);
}
