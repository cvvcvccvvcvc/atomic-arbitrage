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

export function morphoV3ExecutionCall({
  prepared,
  amount,
  minimumProfit,
  deadline,
  gasLimit = null,
}) {
  requireBigInt("amount", amount, { positive: true });
  requireBigInt("minimumProfit", minimumProfit, { positive: true });
  requireBigInt("deadline", deadline, { positive: true });
  if (gasLimit !== null) requireBigInt("gasLimit", gasLimit, { positive: true });
  return Object.freeze({
    from: prepared.operator,
    to: prepared.executorAddress,
    data: prepared.executorInterface.encodeFunctionData("executeFlash", [
      amount,
      minimumProfit,
      deadline,
    ]),
    ...(gasLimit === null ? {} : { gas: `0x${gasLimit.toString(16)}` }),
  });
}

/** Materializes a configured Morpho/V3 executor only in RPC state override. */
export async function prepareTransientMorphoV3Executor(options) {
  return prepareTransientRestrictedExecutor(options);
}

export async function estimateTransientMorphoV3Execution({
  rpcClient,
  prepared,
  amount,
  minimumProfit = 1n,
  deadline,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  return estimatePreparedTransientExecution({
    rpcClient,
    prepared,
    executionCall: morphoV3ExecutionCall({ prepared, amount, minimumProfit, deadline }),
    blockParameter,
    now,
  });
}

export async function simulateTransientMorphoV3Execution({
  rpcClient,
  prepared,
  amount,
  minimumProfit = 1n,
  deadline,
  gasLimit = 30_000_000n,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  const result = await callPreparedTransientExecution({
    rpcClient,
    prepared,
    executionCall: morphoV3ExecutionCall({ prepared, amount, minimumProfit, deadline }),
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
  return Object.freeze({
    ...result,
    profit: BigInt(profit),
  });
}
