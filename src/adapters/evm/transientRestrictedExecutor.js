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
  const message = String(error?.message ?? "");
  for (const pattern of [
    /output:\s*Some\((0x[0-9a-f]+)\)/iu,
    /revert(?:ed)?(?:\s+data)?[:=]\s*(0x[0-9a-f]+)/iu,
  ]) {
    const embedded = message.match(pattern)?.[1];
    if (
      typeof embedded === "string" &&
      embedded.length >= 10 &&
      embedded.length % 2 === 0
    ) {
      return embedded;
    }
  }
  // JSON-RPC error code 3 is the standard EVM execution revert indicator.
  // Some providers (notably Sonic) return this without revert data bytes.
  if (error?.code === 3) return "0x";
  // Ethers.js marks EVM reverts with CALL_EXCEPTION regardless of data.
  if (error?.code === "CALL_EXCEPTION") return "0x";
  // Bare "execution reverted" without embedded hex is still a valid revert.
  if (/\bexecution reverted\b/iu.test(message)) return "0x";
  return null;
}

function cappedExecutionRejection(error, gasLimit) {
  const message = String(error?.message ?? "").trim().toLowerCase();
  if (error?.code === -32000) {
    if (message === "out of gas") return "gas-limit-exhausted";
    if (message === "execution unsuccessful") return "execution-unsuccessful";
  }
  if (error?.code === -32003) {
    const match = /^out of gas: gas required exceeds: (\d+)$/u.exec(message);
    if (match !== null && BigInt(match[1]) === gasLimit) {
      return "gas-limit-exhausted";
    }
  }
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

function requirePreparedExecutor(prepared) {
  if (!prepared?.executorInterface) {
    throw new TypeError("prepared executor is required");
  }
  if (prepared.mode === "transient") {
    if (!prepared.stateOverrides) {
      throw new TypeError("transient executor requires state overrides");
    }
    return;
  }
  if (prepared.mode === "deployed") {
    if (prepared.stateOverrides !== null) {
      throw new TypeError("deployed executor must not use state overrides");
    }
    return;
  }
  throw new TypeError("prepared executor mode is required");
}

function executionRpcParams(executionCall, blockParameter, prepared) {
  const params = [executionCall, blockParameter];
  if (prepared.mode === "transient") params.push(prepared.stateOverrides);
  return params;
}

/** Materializes one immutable restricted executor inside an RPC state override. */
export async function prepareTransientRestrictedExecutor({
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
    mode: "transient",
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

/** Estimates a prepared immutable executor call and decodes contract reverts. */
export async function estimatePreparedTransientExecution({
  rpcClient,
  prepared,
  executionCall,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  requireRpcClient(rpcClient);
  requirePreparedExecutor(prepared);
  if (!executionCall || typeof executionCall.data !== "string") {
    throw new TypeError("executionCall is required");
  }
  const startedAt = now();
  try {
    const result = await rpcClient.request(
      "eth_estimateGas",
      executionRpcParams(executionCall, blockParameter, prepared),
    );
    return Object.freeze({
      executable: true,
      executionGas: parseQuantity(result, "execution gas"),
      rpcLatencyMs: now() - startedAt,
      executionCall,
    });
  } catch (error) {
    if (revertData(error) === null) throw error;
    return Object.freeze({
      executable: false,
      executionGas: null,
      rpcLatencyMs: now() - startedAt,
      executionCall,
      revert: decodeRevert(error, prepared.executorInterface),
    });
  }
}

/** Calls a prepared immutable executor and preserves decoded revert evidence. */
export async function callPreparedTransientExecution({
  rpcClient,
  prepared,
  executionCall,
  gasLimit = 30_000_000n,
  blockParameter = prepared?.blockParameter,
  now = () => performance.now(),
}) {
  requireRpcClient(rpcClient);
  requirePreparedExecutor(prepared);
  requireBigInt("gasLimit", gasLimit, { positive: true });
  if (!executionCall || typeof executionCall.data !== "string") {
    throw new TypeError("executionCall is required");
  }
  const call = { ...executionCall, gas: quantity(gasLimit) };
  const startedAt = now();
  try {
    const returnData = await rpcClient.request(
      "eth_call",
      executionRpcParams(call, blockParameter, prepared),
    );
    return Object.freeze({
      executable: true,
      returnData,
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
    });
  } catch (error) {
    const data = revertData(error);
    const cappedFailure =
      data === null || data === "0x"
        ? cappedExecutionRejection(error, gasLimit)
        : null;
    if (data === null && cappedFailure === null) {
      throw error;
    }
    return Object.freeze({
      executable: false,
      gasLimitExhausted: cappedFailure === "gas-limit-exhausted",
      returnData: null,
      rpcLatencyMs: now() - startedAt,
      executionCall: call,
      revert: decodeRevert(error, prepared.executorInterface),
    });
  }
}
