import { Interface, getAddress, keccak256 } from "ethers";

const BYTECODE = /^0x(?:[0-9a-f]{2})+$/iu;
const HASH = /^0x[0-9a-f]{64}$/iu;

function requireRpcClient(rpcClient) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
}

function requireArtifact(executorArtifact) {
  if (!executorArtifact || !Array.isArray(executorArtifact.abi)) {
    throw new TypeError("executorArtifact must contain ABI");
  }
}

function decodeAddress(executorInterface, functionName, returnData) {
  try {
    return getAddress(
      executorInterface.decodeFunctionResult(functionName, returnData)[0],
    );
  } catch (error) {
    throw new Error(`deployed executor returned invalid ${functionName}`, {
      cause: error,
    });
  }
}

/**
 * Binds exact simulation to reviewed code and authorities already deployed on
 * chain. The returned shape is accepted by the same estimate/call path as the
 * transient pre-deployment executor, but never carries RPC state overrides.
 */
export async function prepareDeployedRestrictedExecutor({
  rpcClient,
  executorArtifact,
  executorAddress,
  expectedRuntimeHash,
  expectedOwnerAddress,
  expectedOperatorAddress,
  blockParameter,
  now = () => performance.now(),
}) {
  requireRpcClient(rpcClient);
  requireArtifact(executorArtifact);
  if (typeof blockParameter !== "string" || blockParameter.length === 0) {
    throw new TypeError("blockParameter is required");
  }
  if (typeof expectedRuntimeHash !== "string" || !HASH.test(expectedRuntimeHash)) {
    throw new TypeError("expectedRuntimeHash must be a 32-byte hash");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");

  const address = getAddress(executorAddress);
  const owner = getAddress(expectedOwnerAddress);
  const operator = getAddress(expectedOperatorAddress);
  const executorInterface = new Interface(executorArtifact.abi);
  const startedAt = now();
  const runtimeCode = await rpcClient.request("eth_getCode", [
    address,
    blockParameter,
  ]);
  if (typeof runtimeCode !== "string" || !BYTECODE.test(runtimeCode)) {
    throw new Error("deployed executor address contains no runtime code");
  }
  const runtimeHash = keccak256(runtimeCode);
  if (runtimeHash.toLowerCase() !== expectedRuntimeHash.toLowerCase()) {
    throw new Error("deployed executor runtime hash does not match manifest");
  }

  const [ownerResult, operatorResult] = await Promise.all([
    rpcClient.request("eth_call", [
      {
        to: address,
        data: executorInterface.encodeFunctionData("owner"),
      },
      blockParameter,
    ]),
    rpcClient.request("eth_call", [
      {
        to: address,
        data: executorInterface.encodeFunctionData("operator"),
      },
      blockParameter,
    ]),
  ]);
  if (decodeAddress(executorInterface, "owner", ownerResult) !== owner) {
    throw new Error("deployed executor owner does not match manifest");
  }
  if (decodeAddress(executorInterface, "operator", operatorResult) !== operator) {
    throw new Error("deployed executor operator does not match manifest");
  }

  return Object.freeze({
    mode: "deployed",
    blockParameter,
    owner,
    operator,
    executorAddress: address,
    executorInterface,
    runtimeCode,
    runtimeHash,
    stateOverrides: null,
    preparationLatencyMs: now() - startedAt,
  });
}
