import { keccak256 } from "ethers";

import {
  conservativeCitreaL1DiffSize,
  fundedStateOverrides,
  touchedState,
} from "./estimateCitreaTransientPoolFlashExecution.js";

function quantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error(`Citrea RPC returned invalid ${label}`);
  }
  return BigInt(value);
}

/**
 * Counts all traced accounts/slots as changed. Three additional accounts
 * cover the created executor, base-fee vault, and block beneficiary if the
 * prestate tracer omits them. Citrea assesses this diff before crediting its
 * L1 fee vault.
 */
export async function readCitreaDeploymentFeeUpperBound({
  rpcClient,
  call,
  blockParameter,
  blockGasLimit,
  l1FeeRate,
  expectedRuntimeHash,
}) {
  const gasLimit = quantity(blockGasLimit, "block gas limit");
  const feeRate = quantity(l1FeeRate, "L1 fee rate");
  if (gasLimit <= 0n) throw new Error("Citrea block gas limit is zero");
  const trace = await rpcClient.request("debug_traceCall", [
    { ...call, gas: blockGasLimit },
    blockParameter,
    {
      tracer: "muxTracer",
      tracerConfig: {
        callTracer: { onlyTopCall: true, withLog: false },
        prestateTracer: { diffMode: false, disableCode: true },
      },
      stateOverrides: fundedStateOverrides({}, call.from),
    },
  ]);
  const execution = trace?.callTracer;
  if (execution?.error) {
    throw new Error(`Citrea deployment trace reverted: ${execution.error}`);
  }
  if (
    typeof execution?.output !== "string" ||
    keccak256(execution.output) !== expectedRuntimeHash
  ) {
    throw new Error("Citrea deployment trace returned different runtime code");
  }
  const traceGas = quantity(execution.gasUsed, "deployment trace gas");
  if (traceGas <= 0n || traceGas > gasLimit) {
    throw new Error("Citrea deployment trace gas is outside the block limit");
  }
  const touched = touchedState(trace?.prestateTracer);
  const diffSizeUpperBound = conservativeCitreaL1DiffSize({
    accounts: touched.accounts + 3n,
    storageSlots: touched.storageSlots,
  });
  return Object.freeze({
    traceGas,
    diffSizeUpperBound,
    networkFeeUpperBoundWei: feeRate * diffSizeUpperBound,
  });
}
