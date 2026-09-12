import { Contract, getAddress } from "ethers";

export const MULTICALL3_ADDRESS =
  "0xcA11bde05977b3631167028862bE2a173976CA11";
const MULTICALL3_ABI = [
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
];

export async function readMulticall3({
  provider,
  requests,
  blockTag,
  from,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  if (!Array.isArray(requests)) {
    throw new TypeError("multicall requests must be an array");
  }
  if (requests.length === 0) return [];
  const multicall = new Contract(
    getAddress(multicallAddress),
    MULTICALL3_ABI,
    provider,
  );
  const calls = requests.map((request) => ({
    target: getAddress(request.target),
    allowFailure: false,
    callData: request.interface.encodeFunctionData(
      request.functionName,
      request.args ?? [],
    ),
  }));
  const results = await multicall.aggregate3.staticCall(calls, {
    blockTag,
    ...(from ? { from: getAddress(from) } : {}),
  });
  return results.map((result, index) => {
    if (!result.success) throw new Error(`multicall request ${index} failed`);
    const request = requests[index];
    return request.interface.decodeFunctionResult(
      request.functionName,
      result.returnData,
    );
  });
}
