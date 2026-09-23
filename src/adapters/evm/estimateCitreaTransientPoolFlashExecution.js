import { poolFlashExecutionCall } from "./simulateTransientPoolFlashExecutor.js";

const MAX_UINT256 = `0x${"ff".repeat(32)}`;
const ACCOUNT_STATE_BYTES_UPPER_BOUND = 73n + 12n;
const NEW_ACCOUNT_INDEX_BYTES = 24n + 8n;
const STORAGE_STATE_BYTES = 36n + 32n;
const ACCOUNT_DISCOUNT_PERCENT = 32n;
const STORAGE_DISCOUNT_PERCENT = 66n;
const BROTLI_PERCENT = 48n;
const L1_FEE_OVERHEAD_BYTES = 2n;

function quantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error(`Citrea trace returned invalid ${label}`);
  }
  return BigInt(value);
}

export function fundedStateOverrides(prepared, caller) {
  const overrides = prepared.stateOverrides ?? {};
  const existingKey = Object.keys(overrides).find(
    (address) => address.toLowerCase() === caller.toLowerCase(),
  );
  const key = existingKey ?? caller;
  return Object.freeze({
    ...overrides,
    [key]: Object.freeze({
      ...(overrides[key] ?? {}),
      balance: MAX_UINT256,
    }),
  });
}

export function touchedState(prestate) {
  if (!prestate || typeof prestate !== "object" || Array.isArray(prestate)) {
    throw new Error("Citrea trace returned invalid prestate");
  }
  const accounts = Object.values(prestate);
  if (accounts.length === 0) {
    throw new Error("Citrea trace returned empty prestate");
  }
  let storageSlots = 0n;
  for (const account of accounts) {
    if (!account || typeof account !== "object" || Array.isArray(account)) {
      throw new Error("Citrea trace returned invalid account prestate");
    }
    const storage = account.storage ?? {};
    if (!storage || typeof storage !== "object" || Array.isArray(storage)) {
      throw new Error("Citrea trace returned invalid storage prestate");
    }
    storageSlots += BigInt(Object.keys(storage).length);
  }
  return Object.freeze({ accounts: BigInt(accounts.length), storageSlots });
}

/**
 * Upper-bounds Citrea's post-execution state-diff charge from a prestate trace.
 *
 * Citrea charges only changed accounts and storage slots. Counting every
 * account and slot touched by the transaction as changed, contract-sized and
 * newly indexed deliberately overstates each component while following the
 * network's own byte and discount formula.
 */
export function conservativeCitreaL1DiffSize({ accounts, storageSlots }) {
  if (typeof accounts !== "bigint" || accounts <= 0n) {
    throw new TypeError("accounts must be a positive bigint");
  }
  if (typeof storageSlots !== "bigint" || storageSlots < 0n) {
    throw new TypeError("storageSlots must be a non-negative bigint");
  }
  const accountBytes =
    (accounts * ACCOUNT_STATE_BYTES_UPPER_BOUND * ACCOUNT_DISCOUNT_PERCENT) /
    100n;
  const storageBytes =
    (storageSlots * STORAGE_STATE_BYTES * STORAGE_DISCOUNT_PERCENT) / 100n;
  const newAccountBytes = accounts * NEW_ACCOUNT_INDEX_BYTES;
  return (
    ((accountBytes + storageBytes + newAccountBytes) * BROTLI_PERCENT) / 100n +
    L1_FEE_OVERHEAD_BYTES
  );
}

function traceRevert(callTrace, prepared) {
  const data = typeof callTrace?.output === "string" ? callTrace.output : null;
  if (data && data !== "0x") {
    try {
      const decoded = prepared.executorInterface.parseError(data);
      if (decoded) {
        return Object.freeze({
          name: decoded.name,
          selector: data.slice(0, 10),
          args: Object.freeze(
            [...decoded.args].map((value) =>
              typeof value === "bigint" ? value.toString() : String(value),
            ),
          ),
          message: callTrace.error ?? null,
        });
      }
    } catch {
      // Preserve the raw trace boundary when the executor ABI cannot decode it.
    }
  }
  return Object.freeze({
    name: null,
    selector: data?.slice(0, 10) ?? null,
    args: Object.freeze([]),
    message: callTrace?.error ?? "Citrea trace reverted",
  });
}

/**
 * Executes one capped Citrea trace instead of the network's broken gas binary
 * search. The mux trace supplies total gas, exact return data, and a
 * conservative L1 state-diff fee upper bound in one RPC request.
 */
export async function estimateCitreaTransientPoolFlashExecution({
  rpcClient,
  prepared,
  amount,
  primarySharePpm,
  minimumProfit = 1n,
  deadline,
  blockParameter = prepared?.blockParameter,
  blockHeader,
  gasLimit = null,
  now = () => performance.now(),
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  const blockGasLimit = quantity(blockHeader?.gasLimit, "block gas limit");
  const l1FeeRate = quantity(blockHeader?.l1FeeRate, "L1 fee rate");
  const traceGasLimit = gasLimit ?? blockGasLimit;
  if (typeof traceGasLimit !== "bigint" || traceGasLimit <= 0n) {
    throw new TypeError("gasLimit must be a positive bigint");
  }
  if (traceGasLimit > blockGasLimit) {
    throw new RangeError("gasLimit exceeds the Citrea block gas limit");
  }
  const executionCall = poolFlashExecutionCall({
    prepared,
    amount,
    primarySharePpm,
    minimumProfit,
    deadline,
    gasLimit: traceGasLimit,
  });
  const startedAt = now();
  const trace = await rpcClient.request("debug_traceCall", [
    executionCall,
    blockParameter,
    {
      tracer: "muxTracer",
      tracerConfig: {
        callTracer: { onlyTopCall: true, withLog: false },
        prestateTracer: { diffMode: false, disableCode: true },
      },
      stateOverrides: fundedStateOverrides(prepared, executionCall.from),
    },
  ]);
  const rpcLatencyMs = now() - startedAt;
  const callTrace = trace?.callTracer;
  if (!callTrace || typeof callTrace !== "object") {
    throw new Error("Citrea mux trace returned no call trace");
  }
  if (callTrace.error) {
    return Object.freeze({
      executable: false,
      executionGas: null,
      additionalNativeCostWei: null,
      rpcLatencyMs,
      executionCall,
      revert: traceRevert(callTrace, prepared),
    });
  }
  const executionGas = quantity(callTrace.gasUsed, "execution gas");
  if (executionGas <= 0n || executionGas > traceGasLimit) {
    throw new Error("Citrea trace returned execution gas outside its cap");
  }
  if (typeof callTrace.output !== "string") {
    throw new Error("Citrea trace returned no execution output");
  }
  const [profit] = prepared.executorInterface.decodeFunctionResult(
    "executeFlash",
    callTrace.output,
  );
  const touched = touchedState(trace?.prestateTracer);
  const l1DiffSizeUpperBound = conservativeCitreaL1DiffSize(touched);
  return Object.freeze({
    executable: true,
    executionGas,
    additionalNativeCostWei: l1FeeRate * l1DiffSizeUpperBound,
    l1FeeRate,
    l1DiffSizeUpperBound,
    touchedAccounts: touched.accounts,
    touchedStorageSlots: touched.storageSlots,
    traceProfit: BigInt(profit),
    rpcLatencyMs,
    executionCall,
  });
}
