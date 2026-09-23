import { Interface } from "ethers";

const OP_STACK_CHAIN_IDS = new Set([8_453n, 57_073n]);
const CITREA_CHAIN_ID = 4_114n;
const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const oracle = new Interface([
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);

/** Reads the fee outside EVM gas only after a receipt is canonical and confirmed. */
export async function readRealizedNetworkFee({
  rpcClient,
  chainId,
  blockNumber,
  gasUsed,
  l1Fee,
  l1DiffSize,
  l1FeeRate,
}) {
  if (chainId === CITREA_CHAIN_ID) {
    if (l1DiffSize === null || l1FeeRate === null) {
      throw new Error("Citrea receipt is missing its L1 fee components");
    }
    return Object.freeze({
      l1Fee: l1DiffSize * l1FeeRate,
      operatorFee: 0n,
    });
  }
  if (!OP_STACK_CHAIN_IDS.has(chainId)) {
    return Object.freeze({ l1Fee: l1Fee ?? 0n, operatorFee: 0n });
  }
  if (l1Fee === null) {
    throw new Error("OP Stack receipt is missing its L1 fee");
  }
  const data = oracle.encodeFunctionData("getOperatorFee", [gasUsed]);
  const result = await rpcClient.request("eth_call", [
    { to: GAS_PRICE_ORACLE, data },
    `0x${blockNumber.toString(16)}`,
  ]);
  const [operatorFee] = oracle.decodeFunctionResult("getOperatorFee", result);
  return Object.freeze({ l1Fee, operatorFee: BigInt(operatorFee) });
}
