import { Interface, Transaction } from "ethers";

const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const ORACLE_INTERFACE = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

async function callOracle(rpcClient, functionName, args, blockParameter) {
  const data = ORACLE_INTERFACE.encodeFunctionData(functionName, args);
  const result = await rpcClient.request("eth_call", [
    { to: GAS_PRICE_ORACLE, data },
    blockParameter,
  ]);
  return BigInt(ORACLE_INTERFACE.decodeFunctionResult(functionName, result)[0]);
}

export function unsignedEip1559Transaction({
  chainId,
  to,
  data,
  gasLimit,
  maxFeePerGas,
  maxPriorityFeePerGas,
}) {
  requireBigInt("chainId", chainId, { positive: true });
  requireBigInt("gasLimit", gasLimit, { positive: true });
  requireBigInt("maxFeePerGas", maxFeePerGas, { positive: true });
  requireBigInt("maxPriorityFeePerGas", maxPriorityFeePerGas);
  return Transaction.from({
    type: 2,
    chainId,
    nonce: 0,
    to,
    gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas,
    value: 0,
    data,
    accessList: [],
  }).unsignedSerialized;
}

export async function estimateOpStackFees({
  rpcClient,
  unsignedSerializedTransaction,
  gasUsed,
  blockParameter = "pending",
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  if (
    typeof unsignedSerializedTransaction !== "string" ||
    !/^0x[0-9a-f]+$/i.test(unsignedSerializedTransaction)
  ) {
    throw new TypeError("unsignedSerializedTransaction must be hex data");
  }
  requireBigInt("gasUsed", gasUsed, { positive: true });
  const unsignedSize = BigInt((unsignedSerializedTransaction.length - 2) / 2);
  const [l1DataFeeUpperBoundWei, operatorFeeWei] = await Promise.all([
    callOracle(
      rpcClient,
      "getL1FeeUpperBound",
      [unsignedSize],
      blockParameter,
    ),
    callOracle(rpcClient, "getOperatorFee", [gasUsed], blockParameter),
  ]);
  return {
    unsignedTransactionSize: unsignedSize,
    l1DataFeeUpperBoundWei,
    operatorFeeWei,
  };
}
