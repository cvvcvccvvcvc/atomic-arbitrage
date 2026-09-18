import { Contract, getAddress, toQuantity } from "ethers";

export const MULTICALL3_ADDRESS =
  "0xcA11bde05977b3631167028862bE2a173976CA11";
const MULTICALL3_ABI = [
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
];

function encodedRequests(requests) {
  return requests.map((request) => ({
    target: getAddress(request.target),
    callData: request.interface.encodeFunctionData(
      request.functionName,
      request.args ?? [],
    ),
  }));
}

function decodeResults(requests, returnData) {
  return returnData.map((data, index) => {
    const request = requests[index];
    return request.interface.decodeFunctionResult(request.functionName, data);
  });
}

async function readDirectRpcCalls({ provider, calls, blockTag, from }) {
  if (typeof provider?.send !== "function") {
    throw new TypeError("direct RPC calls require provider.send");
  }
  const tag =
    blockTag === undefined || blockTag === null
      ? "latest"
      : typeof blockTag === "number" || typeof blockTag === "bigint"
        ? toQuantity(blockTag)
        : blockTag;
  const sender = from ? getAddress(from) : null;
  return Promise.all(
    calls.map(async ({ target, callData }, index) => {
      try {
        return await provider.send("eth_call", [
          {
            to: target,
            data: callData,
            ...(sender ? { from: sender } : {}),
          },
          tag,
        ]);
      } catch (error) {
        throw new Error(
          `direct RPC request ${index} failed: ${error?.message ?? error}`,
          { cause: error },
        );
      }
    }),
  );
}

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
  const calls = encodedRequests(requests);
  if (multicallAddress === null) {
    return decodeResults(
      requests,
      await readDirectRpcCalls({ provider, calls, blockTag, from }),
    );
  }
  const multicall = new Contract(
    getAddress(multicallAddress),
    MULTICALL3_ABI,
    provider,
  );
  const aggregateCalls = calls.map(({ target, callData }) => ({
    target,
    allowFailure: false,
    callData,
  }));
  const results = await multicall.aggregate3.staticCall(aggregateCalls, {
    blockTag,
    ...(from ? { from: getAddress(from) } : {}),
  });
  return decodeResults(
    requests,
    results.map((result, index) => {
      if (!result.success) throw new Error(`multicall request ${index} failed`);
      return result.returnData;
    }),
  );
}
