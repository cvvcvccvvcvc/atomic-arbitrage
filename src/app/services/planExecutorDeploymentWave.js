import {
  ContractFactory,
  getAddress,
  getCreateAddress,
  keccak256,
} from "ethers";

const BYTECODE = /^0x(?:[0-9a-f]{2})+$/iu;
const HASH = /^0x[0-9a-f]{64}$/iu;

function quantity(value) {
  return `0x${BigInt(value).toString(16)}`;
}

function parseQuantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error(`RPC returned invalid ${label}`);
  }
  return BigInt(value);
}

function divideRoundingUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

function requireArtifact(artifacts, name) {
  const artifact = artifacts?.[name];
  if (
    !artifact ||
    !Array.isArray(artifact.abi) ||
    typeof artifact.bytecode !== "string" ||
    artifact.bytecode === "0x"
  ) {
    throw new TypeError(`missing deployable artifact ${name}`);
  }
  return artifact;
}

/**
 * Simulates and freezes an unsigned, sequential EOA deployment wave. It never
 * signs or sends. Regenerate it immediately before deployment because pending
 * nonces and constructor state are intentionally part of the evidence.
 */
export async function planExecutorDeploymentWave({
  rpcClient,
  chainId,
  plans,
  artifacts,
  ownerAddress,
  operatorAddress,
  deployerAddress,
  gasLimitMultiplierBps = 12_000n,
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new TypeError("chainId must be a positive safe integer");
  }
  if (!Array.isArray(plans) || plans.length === 0) {
    throw new TypeError("plans must be a non-empty array");
  }
  if (plans.some((plan) => plan.chainId !== chainId)) {
    throw new Error("deployment plans must belong to one chain");
  }
  if (typeof gasLimitMultiplierBps !== "bigint" || gasLimitMultiplierBps < 10_000n) {
    throw new TypeError("gasLimitMultiplierBps must be at least 10000");
  }
  const owner = getAddress(ownerAddress);
  const operator = getAddress(operatorAddress);
  const deployer = getAddress(deployerAddress);
  const [rpcChainIdHex, header, nonceHex] = await Promise.all([
    rpcClient.request("eth_chainId", []),
    rpcClient.request("eth_getBlockByNumber", ["latest", false]),
    rpcClient.request("eth_getTransactionCount", [deployer, "pending"]),
  ]);
  if (parseQuantity(rpcChainIdHex, "chain id") !== BigInt(chainId)) {
    throw new Error("deployment RPC is connected to another chain");
  }
  if (
    typeof header?.number !== "string" ||
    typeof header?.hash !== "string" ||
    !HASH.test(header.hash) ||
    typeof header?.gasLimit !== "string"
  ) {
    throw new Error("deployment RPC returned an invalid latest block");
  }
  const blockNumber = parseQuantity(header.number, "block number");
  const blockGasLimit = parseQuantity(header.gasLimit, "block gas limit");
  if (blockGasLimit <= 0n) {
    throw new Error("deployment block gas limit is zero");
  }
  if (blockNumber > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("deployment block number exceeds safe integer range");
  }
  const startingNonce = parseQuantity(nonceHex, "pending nonce");
  if (startingNonce > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("deployment nonce exceeds safe integer range");
  }
  const blockParameter = quantity(blockNumber);
  const deployments = [];

  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index];
    const artifact = requireArtifact(artifacts, plan.artifactName);
    const nonce = startingNonce + BigInt(index);
    const executorAddress = getCreateAddress({ from: deployer, nonce });
    const deployment = await new ContractFactory(
      artifact.abi,
      artifact.bytecode,
    ).getDeployTransaction(owner, operator, plan.configuration);
    const transaction = Object.freeze({
      from: deployer,
      data: deployment.data,
      value: "0x0",
    });
    const [existingCode, runtimeCode, estimatedGasHex] = await Promise.all([
      rpcClient.request("eth_getCode", [executorAddress, blockParameter]),
      rpcClient.request("eth_call", [transaction, blockParameter]),
      rpcClient.request("eth_estimateGas", [transaction, blockParameter]),
    ]);
    if (existingCode !== "0x") {
      throw new Error(`predicted executor address is occupied for ${plan.marketId}`);
    }
    if (typeof runtimeCode !== "string" || !BYTECODE.test(runtimeCode)) {
      throw new Error(`constructor returned invalid runtime for ${plan.marketId}`);
    }
    const estimatedGas = parseQuantity(estimatedGasHex, "deployment gas");
    if (estimatedGas <= 0n) {
      throw new Error(`deployment gas is zero for ${plan.marketId}`);
    }
    if (estimatedGas > blockGasLimit) {
      throw new Error(`deployment exceeds block gas limit for ${plan.marketId}`);
    }
    const bufferedGasLimit = divideRoundingUp(
      estimatedGas * gasLimitMultiplierBps,
      10_000n,
    );
    const gasLimit = bufferedGasLimit > blockGasLimit
      ? blockGasLimit
      : bufferedGasLimit;
    deployments.push(
      Object.freeze({
        marketId: plan.marketId,
        artifactName: plan.artifactName,
        nonce,
        executorAddress,
        runtimeHash: keccak256(runtimeCode),
        deploymentDataHash: keccak256(deployment.data),
        estimatedGas,
        gasLimit,
        transaction: Object.freeze({
          chainId: BigInt(chainId),
          nonce,
          gasLimit,
          to: null,
          value: 0n,
          data: deployment.data,
        }),
      }),
    );
  }

  return Object.freeze({
    version: 1,
    chainId,
    blockNumber: Number(blockNumber),
    blockHash: header.hash.toLowerCase(),
    blockGasLimit,
    ownerAddress: owner,
    operatorAddress: operator,
    deployerAddress: deployer,
    startingNonce,
    totalEstimatedGas: deployments.reduce(
      (total, deployment) => total + deployment.estimatedGas,
      0n,
    ),
    totalGasLimit: deployments.reduce(
      (total, deployment) => total + deployment.gasLimit,
      0n,
    ),
    deployments: Object.freeze(deployments),
    manifest: Object.freeze({
      version: 1,
      chainId,
      deploymentOwnerAddress: owner,
      deploymentOperatorAddress: operator,
      ownerAddress: owner,
      operatorAddress: operator,
      executors: Object.freeze(
        deployments.map(
          ({
            marketId,
            artifactName,
            executorAddress,
            runtimeHash,
            deploymentDataHash,
          }) =>
            Object.freeze({
              marketId,
              artifactName,
              executorAddress,
              runtimeHash,
              deploymentDataHash,
            }),
        ),
      ),
    }),
  });
}
