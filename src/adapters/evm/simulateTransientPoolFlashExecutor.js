import {
  callPreparedTransientExecution,
  estimatePreparedTransientExecution,
  prepareTransientRestrictedExecutor,
} from "./transientRestrictedExecutor.js";

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

export function poolFlashExecutionCall({
  prepared,
  amount,
  primarySharePpm,
  minimumProfit,
  deadline,
  gasLimit = null,
}) {
  requireBigInt("amount", amount, { positive: true });
  if (
    !Number.isInteger(primarySharePpm) ||
    primarySharePpm < 0 ||
    primarySharePpm > 1_000_000
  ) {
    throw new TypeError("primarySharePpm must be an integer from 0 to 1000000");
  }
  requireBigInt("minimumProfit", minimumProfit, { positive: true });
  requireBigInt("deadline", deadline, { positive: true });
  if (gasLimit !== null) requireBigInt("gasLimit", gasLimit, { positive: true });
  return Object.freeze({
    from: prepared.operator,
    to: prepared.executorAddress,
    data: prepared.executorInterface.encodeFunctionData("executeFlash", [
      amount,
      primarySharePpm,
      minimumProfit,
      deadline,
    ]),
    ...(gasLimit === null ? {} : { gas: `0x${gasLimit.toString(16)}` }),
  });
}

/** Materializes one immutable pool-flash executor only in RPC state override. */
export async function prepareTransientPoolFlashExecutor(options) {
  return prepareTransientRestrictedExecutor(options);
}

/** Executes the complete route through eth_estimateGas. */
export async function estimateTransientPoolFlashExecution({
  rpcClient,
  prepared,
  amount,
  primarySharePpm,
  minimumProfit = 1n,
  deadline,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  return estimatePreparedTransientExecution({
    rpcClient,
    prepared,
    executionCall: poolFlashExecutionCall({
      prepared,
      amount,
      primarySharePpm,
      minimumProfit,
      deadline,
    }),
    blockParameter,
    now,
  });
}

/** Returns exact token profit from the same immutable executor call. */
export async function simulateTransientPoolFlashExecution({
  rpcClient,
  prepared,
  amount,
  primarySharePpm,
  minimumProfit = 1n,
  deadline,
  gasLimit = 30_000_000n,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  const result = await callPreparedTransientExecution({
    rpcClient,
    prepared,
    executionCall: poolFlashExecutionCall({
      prepared,
      amount,
      primarySharePpm,
      minimumProfit,
      deadline,
    }),
    gasLimit,
    blockParameter,
    now,
  });
  if (!result.executable) {
    return Object.freeze({ ...result, profit: null });
  }
  const [profit] = prepared.executorInterface.decodeFunctionResult(
    "executeFlash",
    result.returnData,
  );
  return Object.freeze({ ...result, profit: BigInt(profit) });
}
