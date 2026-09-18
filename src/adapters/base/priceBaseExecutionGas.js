import { Interface, getAddress } from "ethers";

import { MULTICALL3_ADDRESS } from "../evm/readMulticall3.js";
import {
  priceDirectWrappedNativeExecutionGas,
  priceReviewedWrappedNativeExecutionGas,
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../evm/priceDirectWrappedNativeExecutionGas.js";

const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const GAS_PRICE_ORACLE_INTERFACE = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);
const MULTICALL_INTERFACE = new Interface([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
]);

function requirePositiveBigInt(name, value) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive bigint`);
  }
}

const BASE_WRAPPED_NATIVE = getAddress(
  "0x4200000000000000000000000000000000000006",
);

export function supportsBaseExecutionGasPricing({ spec, selected }) {
  return (
    supportsDirectWrappedNativeGasPricing({
      spec,
      selected,
      wrappedNativeAddress: BASE_WRAPPED_NATIVE,
    }) ||
    supportsReviewedWrappedNativeGasPricing({
      spec,
      wrappedNativeAddress: BASE_WRAPPED_NATIVE,
    })
  );
}

export async function readBaseAdditionalFeeUpperBounds({
  rpcClient,
  blockParameter,
  gasLimit,
  unsignedTransactionSizeUpperBound = 512n,
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  requirePositiveBigInt("gasLimit", gasLimit);
  requirePositiveBigInt(
    "unsignedTransactionSizeUpperBound",
    unsignedTransactionSizeUpperBound,
  );
  const calls = [
    ["getL1FeeUpperBound", unsignedTransactionSizeUpperBound],
    ["getOperatorFee", gasLimit],
  ].map(([functionName, argument]) => ({
    target: GAS_PRICE_ORACLE,
    allowFailure: false,
    callData: GAS_PRICE_ORACLE_INTERFACE.encodeFunctionData(functionName, [
      argument,
    ]),
  }));
  const data = MULTICALL_INTERFACE.encodeFunctionData("aggregate3", [calls]);
  const raw = await rpcClient.request("eth_call", [
    { to: MULTICALL3_ADDRESS, data },
    blockParameter,
  ]);
  const [results] = MULTICALL_INTERFACE.decodeFunctionResult("aggregate3", raw);
  if (results.length !== 2 || results.some(({ success }) => !success)) {
    throw new Error("Base fee oracle multicall failed");
  }
  const l1DataFeeUpperBoundWei = BigInt(
    GAS_PRICE_ORACLE_INTERFACE.decodeFunctionResult(
      "getL1FeeUpperBound",
      results[0].returnData,
    )[0],
  );
  const operatorFeeWei = BigInt(
    GAS_PRICE_ORACLE_INTERFACE.decodeFunctionResult(
      "getOperatorFee",
      results[1].returnData,
    )[0],
  );
  return Object.freeze({
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound: gasLimit,
    l1DataFeeUpperBoundWei,
    operatorFeeWei,
  });
}

/** Prices Base execution gas in the market deposit token at one pinned state. */
export async function priceBaseExecutionGas({
  nativeCostWei,
  gasLimit,
  rpcClient,
  blockParameter,
  spec,
  selected,
  marketView,
  priceMultiplierBps = 10_100n,
  unsignedTransactionSizeUpperBound = 512n,
}) {
  requirePositiveBigInt("nativeCostWei", nativeCostWei);
  requirePositiveBigInt("gasLimit", gasLimit);
  if (typeof priceMultiplierBps !== "bigint" || priceMultiplierBps < 10_000n) {
    throw new TypeError("priceMultiplierBps must be at least 10000");
  }
  const bounds = await readBaseAdditionalFeeUpperBounds({
    rpcClient,
    blockParameter,
    gasLimit,
    unsignedTransactionSizeUpperBound,
  });
  const totalNativeCostWei =
    nativeCostWei + bounds.l1DataFeeUpperBoundWei + bounds.operatorFeeWei;
  const input = {
    nativeCostWei: totalNativeCostWei,
    spec,
    marketView,
    wrappedNativeAddress: BASE_WRAPPED_NATIVE,
    priceMultiplierBps,
  };
  return supportsDirectWrappedNativeGasPricing({
    spec,
    selected,
    wrappedNativeAddress: BASE_WRAPPED_NATIVE,
  })
    ? priceDirectWrappedNativeExecutionGas({ ...input, selected })
    : priceReviewedWrappedNativeExecutionGas(input);
}
