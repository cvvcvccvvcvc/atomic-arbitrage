import {
  ContractFactory,
  Interface,
  getAddress,
  getCreateAddress,
  keccak256,
  zeroPadValue,
} from "ethers";

const DEFAULT_OPERATOR = "0x1000000000000000000000000000000000000001";
const OPERATOR_AND_PHASE_SLOT = zeroPadValue("0x01", 32);
const REENTRANCY_GUARD_SLOT =
  "0x9b779b17422d0df92223018b32b4d1fa46e071723d6817e2486d003becc55f00";
const NOT_ENTERED = zeroPadValue("0x01", 32);
const STANDARD_ERRORS = new Interface([
  "error Error(string reason)",
  "error Panic(uint256 code)",
]);

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

function quantity(value) {
  return `0x${value.toString(16)}`;
}

function parseQuantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error(`simulation returned invalid ${label}`);
  }
  return BigInt(value);
}

function requireArtifact(executorArtifact) {
  if (
    !executorArtifact ||
    !Array.isArray(executorArtifact.abi) ||
    typeof executorArtifact.bytecode !== "string" ||
    executorArtifact.bytecode === "0x"
  ) {
    throw new TypeError("executorArtifact must contain ABI and creation bytecode");
  }
}

function requireRpcClient(rpcClient) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
}

function normalizedErrorArgs(args) {
  return [...args].map((value) =>
    typeof value === "bigint" ? value.toString() : String(value),
  );
}

function revertData(error) {
  if (typeof error?.data === "string") return error.data;
  if (typeof error?.data?.data === "string") return error.data.data;
  if (typeof error?.error?.data === "string") return error.error.data;
  return null;
}

function decodeRevert(error, executorInterface) {
  const data = revertData(error);
  if (typeof data === "string" && data !== "0x") {
    for (const iface of [executorInterface, STANDARD_ERRORS]) {
      try {
        const parsed = iface.parseError(data);
        if (parsed) {
          return Object.freeze({
            name: parsed.name,
            selector: data.slice(0, 10),
            args: Object.freeze(normalizedErrorArgs(parsed.args)),
            message: error?.message ?? null,
          });
        }
      } catch {
        // Try the next known ABI before returning the raw selector.
      }
    }
  }
  return Object.freeze({
    name: null,
    selector: typeof data === "string" ? data.slice(0, 10) : null,
    args: Object.freeze([]),
    message: error?.message ?? null,
  });
}

function stateOverrides(executorAddress, runtimeCode, operator) {
  return Object.freeze({
    [executorAddress]: Object.freeze({
      code: runtimeCode,
      stateDiff: Object.freeze({
        [OPERATOR_AND_PHASE_SLOT]: zeroPadValue(operator, 32),
        [REENTRANCY_GUARD_SLOT]: NOT_ENTERED,
      }),
    }),
  });
}

function executionCall({ prepared, amount, primarySharePpm, minimumProfit, deadline }) {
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
  return Object.freeze({
    from: prepared.operator,
    to: prepared.executorAddress,
    data: prepared.executorInterface.encodeFunctionData("executeFlash", [
      amount,
      primarySharePpm,
      minimumProfit,
      deadline,
    ]),
  });
}

/**
 * Materializes one immutable pool-flash executor only inside RPC state override.
 * The returned preparation is read-only and contains no signer or submit method.
 */
export async function prepareTransientPoolFlashExecutor({
  rpcClient,
  executorArtifact,
  configuration,
  blockParameter,
  ownerAddress = DEFAULT_OPERATOR,
  operatorAddress = DEFAULT_OPERATOR,
  constructorGasLimit = 30_000_000n,
  now = () => performance.now(),
}) {
  requireRpcClient(rpcClient);
  requireArtifact(executorArtifact);
  if (!configuration || typeof configuration !== "object") {
    throw new TypeError("configuration is required");
  }
  if (typeof blockParameter !== "string" || blockParameter.length === 0) {
    throw new TypeError("blockParameter is required");
  }
  requireBigInt("constructorGasLimit", constructorGasLimit, { positive: true });
  if (typeof now !== "function") throw new TypeError("now must be a function");

  const owner = getAddress(ownerAddress);
  const operator = getAddress(operatorAddress);
  const executorAddress = getCreateAddress({ from: operator, nonce: 0 });
  const executorInterface = new Interface(executorArtifact.abi);
  const factory = new ContractFactory(
    executorArtifact.abi,
    executorArtifact.bytecode,
  );
  const deployment = await factory.getDeployTransaction(
    owner,
    operator,
    configuration,
  );
  const startedAt = now();
  const [existingCode, runtimeCode] = await Promise.all([
    rpcClient.request("eth_getCode", [executorAddress, blockParameter]),
    rpcClient.request("eth_call", [
      {
        from: operator,
        gas: quantity(constructorGasLimit),
        data: deployment.data,
      },
      blockParameter,
    ]),
  ]);
  const preparationLatencyMs = now() - startedAt;
  if (existingCode !== "0x") {
    throw new Error("transient executor address already contains code");
  }
  if (
    typeof runtimeCode !== "string" ||
    !/^0x[0-9a-f]+$/iu.test(runtimeCode) ||
    runtimeCode === "0x"
  ) {
    throw new Error("constructor simulation returned invalid runtime code");
  }

  const overrides = stateOverrides(executorAddress, runtimeCode, operator);
  const returnedOperator = await rpcClient.request("eth_call", [
    {
      from: operator,
      to: executorAddress,
      data: executorInterface.encodeFunctionData("operator"),
    },
    blockParameter,
    overrides,
  ]);
  const decodedOperator = getAddress(
    executorInterface.decodeFunctionResult("operator", returnedOperator)[0],
  );
  if (decodedOperator !== operator) {
    throw new Error("transient executor storage does not reproduce operator");
  }

  return Object.freeze({
    blockParameter,
    owner,
    operator,
    executorAddress,
    executorInterface,
    runtimeCode,
    runtimeHash: keccak256(runtimeCode),
    stateOverrides: overrides,
    preparationLatencyMs,
  });
}

/** Executes the complete route through eth_estimateGas. A decoded contract
 * revert is a valid non-executable result; provider failures still throw. */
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
  requireRpcClient(rpcClient);
  if (!prepared?.executorInterface || !prepared?.stateOverrides) {
    throw new TypeError("prepared transient executor is required");
  }
  if (typeof blockParameter !== "string" || blockParameter.length === 0) {
    throw new TypeError("blockParameter is required");
  }
  const call = executionCall({
    prepared,
    amount,
    primarySharePpm,
    minimumProfit,
    deadline,
  });
  const startedAt = now();
  try {
    const result = await rpcClient.request("eth_estimateGas", [
      call,
      blockParameter,
      prepared.stateOverrides,
    ]);
    return Object.freeze({
      executable: true,
      executionGas: parseQuantity(result, "execution gas"),
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
    });
  } catch (error) {
    if (revertData(error) === null) throw error;
    return Object.freeze({
      executable: false,
      executionGas: null,
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
      revert: decodeRevert(error, prepared.executorInterface),
    });
  }
}

/** Returns the exact token profit from the same immutable executor call. */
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
  requireRpcClient(rpcClient);
  if (!prepared?.executorInterface || !prepared?.stateOverrides) {
    throw new TypeError("prepared transient executor is required");
  }
  requireBigInt("gasLimit", gasLimit, { positive: true });
  if (typeof blockParameter !== "string" || blockParameter.length === 0) {
    throw new TypeError("blockParameter is required");
  }
  const call = {
    ...executionCall({
      prepared,
      amount,
      primarySharePpm,
      minimumProfit,
      deadline,
    }),
    gas: quantity(gasLimit),
  };
  const startedAt = now();
  try {
    const result = await rpcClient.request("eth_call", [
      call,
      blockParameter,
      prepared.stateOverrides,
    ]);
    const decoded = prepared.executorInterface.decodeFunctionResult(
      "executeFlash",
      result,
    );
    return Object.freeze({
      executable: true,
      profit: BigInt(decoded[0]),
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
    });
  } catch (error) {
    if (revertData(error) === null) throw error;
    return Object.freeze({
      executable: false,
      profit: null,
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
      revert: decodeRevert(error, prepared.executorInterface),
    });
  }
}
