import { Transaction, keccak256 } from "ethers";

import { readOpStackAdditionalFeeUpperBounds } from "../../adapters/evm/priceOpStackExecutionGas.js";
import { readCitreaDeploymentFeeUpperBound } from "../../adapters/evm/readCitreaDeploymentFeeUpperBound.js";

const HASH = /^0x[0-9a-f]{64}$/iu;
const OP_STACK_CHAIN_IDS = new Set([8_453, 57_073]);
const CITREA_CHAIN_ID = 4_114;

function requireMethod(owner, method, label) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
}

function positiveBigInt(value, label) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${label} must be a positive bigint`);
  }
  return value;
}

function nonNegativeBigInt(value, label) {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`${label} must be a non-negative bigint`);
  }
  return value;
}

function positiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
  return value;
}

function quantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error(`RPC returned invalid ${label}`);
  }
  return BigInt(value);
}

function blockHeader(value) {
  if (
    value === null ||
    typeof value !== "object" ||
    typeof value.number !== "string" ||
    typeof value.hash !== "string" ||
    !HASH.test(value.hash)
  ) {
    throw new Error("deployment RPC returned an invalid latest block");
  }
  const number = quantity(value.number, "latest block number");
  if (number > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("latest block number exceeds the safe integer range");
  }
  return Object.freeze({
    number: Number(number),
    hash: value.hash.toLowerCase(),
    baseFeePerGas:
      value.baseFeePerGas === undefined || value.baseFeePerGas === null
        ? null
        : quantity(value.baseFeePerGas, "latest block base fee"),
  });
}

function transactionFees(policy, block) {
  if (policy === null || typeof policy !== "object" || Array.isArray(policy)) {
    throw new TypeError("deployment fee policy must be an object");
  }
  if (policy.mode === "legacy") {
    const gasPrice = positiveBigInt(policy.gasPriceWei, "gasPriceWei");
    return Object.freeze({
      feeCeilingWei: gasPrice,
      transaction: Object.freeze({ type: 0, gasPrice }),
    });
  }
  if (policy.mode !== "eip1559") {
    throw new TypeError("deployment fee policy mode must be legacy or eip1559");
  }
  const maximumFee = positiveBigInt(policy.maxFeePerGasWei, "maxFeePerGasWei");
  const priorityFee = nonNegativeBigInt(
    policy.maxPriorityFeePerGasWei,
    "maxPriorityFeePerGasWei",
  );
  if (priorityFee > maximumFee) {
    throw new Error("deployment priority fee exceeds maximum fee");
  }
  if (block.baseFeePerGas === null) {
    throw new Error("latest block has no base fee for EIP-1559 deployment");
  }
  if (block.baseFeePerGas > maximumFee) {
    throw new Error("latest base fee exceeds deployment maximum fee");
  }
  return Object.freeze({
    feeCeilingWei: maximumFee,
    transaction: Object.freeze({
      type: 2,
      maxFeePerGas: maximumFee,
      maxPriorityFeePerGas: priorityFee,
    }),
  });
}

async function mapConcurrent(values, maximumConcurrent, action) {
  const results = new Array(values.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await action(values[index]);
    }
  }
  const workers = Math.min(maximumConcurrent, values.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

/**
 * Revalidates a reviewed deployment wave against current chain state and
 * freezes the exact unsigned transactions. It neither loads keys nor submits.
 */
export async function prepareExecutorDeploymentBatch({
  rpcClient,
  wave,
  feePolicy,
  additionalNetworkFeeReserveWei = 0n,
  requiredConfirmations,
  maximumReplacementScanBlocks,
  maximumConcurrentChecks = 4,
}) {
  requireMethod(rpcClient, "request", "rpcClient");
  if (!wave || !Array.isArray(wave.deployments) || wave.deployments.length === 0) {
    throw new TypeError("parsed executor deployment wave is required");
  }
  const confirmations = positiveSafeInteger(
    requiredConfirmations,
    "requiredConfirmations",
  );
  const replacementRange = positiveSafeInteger(
    maximumReplacementScanBlocks,
    "maximumReplacementScanBlocks",
  );
  positiveSafeInteger(maximumConcurrentChecks, "maximumConcurrentChecks");
  nonNegativeBigInt(
    additionalNetworkFeeReserveWei,
    "additionalNetworkFeeReserveWei",
  );
  const [rpcChainIdHex, rawBlock, pendingNonceHex, balanceHex] = await Promise.all([
    rpcClient.request("eth_chainId", []),
    rpcClient.request("eth_getBlockByNumber", ["latest", false]),
    rpcClient.request("eth_getTransactionCount", [wave.deployerAddress, "pending"]),
    rpcClient.request("eth_getBalance", [wave.deployerAddress, "latest"]),
  ]);
  const rpcChainId = quantity(rpcChainIdHex, "chain id");
  if (rpcChainId !== BigInt(wave.chainId)) {
    throw new Error("deployment RPC is connected to another chain");
  }
  const currentBlock = blockHeader(rawBlock);
  const pendingNonce = quantity(pendingNonceHex, "pending nonce");
  if (pendingNonce !== wave.startingNonce) {
    throw new Error(
      `deployment nonce changed: planned ${wave.startingNonce}, current ${pendingNonce}`,
    );
  }
  const availableNativeBalanceWei = quantity(balanceHex, "deployer balance");
  const fees = transactionFees(feePolicy, currentBlock);
  const blockParameter = `0x${currentBlock.number.toString(16)}`;

  const checked = await mapConcurrent(
    wave.deployments,
    maximumConcurrentChecks,
    async (deployment) => {
      const preparedTransaction = Transaction.from({
        ...fees.transaction,
        ...deployment.transaction,
      });
      const call = {
        from: wave.deployerAddress,
        data: deployment.transaction.data,
        value: "0x0",
      };
      const [existingCode, runtimeCode, estimatedGasHex, networkFeeBounds] = await Promise.all([
        rpcClient.request("eth_getCode", [deployment.executorAddress, blockParameter]),
        rpcClient.request("eth_call", [call, blockParameter]),
        rpcClient.request("eth_estimateGas", [call, blockParameter]),
        OP_STACK_CHAIN_IDS.has(wave.chainId)
          ? readOpStackAdditionalFeeUpperBounds({
              rpcClient,
              blockParameter,
              gasLimit: deployment.gasLimit,
              unsignedTransactionSizeUpperBound: BigInt(
                (preparedTransaction.unsignedSerialized.length - 2) / 2,
              ),
            })
          : wave.chainId === CITREA_CHAIN_ID
            ? readCitreaDeploymentFeeUpperBound({
                rpcClient,
                call,
                blockParameter,
                blockGasLimit: rawBlock.gasLimit,
                l1FeeRate: rawBlock.l1FeeRate,
                expectedRuntimeHash: deployment.runtimeHash,
              })
          : null,
      ]);
      if (existingCode !== "0x") {
        throw new Error(
          `predicted executor address is occupied for ${deployment.marketId}`,
        );
      }
      if (
        typeof runtimeCode !== "string" ||
        keccak256(runtimeCode) !== deployment.runtimeHash
      ) {
        throw new Error(`deployment runtime changed for ${deployment.marketId}`);
      }
      const estimatedGas = quantity(estimatedGasHex, "deployment gas");
      if (estimatedGas <= 0n || estimatedGas > deployment.gasLimit) {
        throw new Error(`deployment gas no longer fits for ${deployment.marketId}`);
      }
      if (
        wave.chainId === CITREA_CHAIN_ID &&
        networkFeeBounds.traceGas > deployment.gasLimit
      ) {
        throw new Error(`Citrea deployment trace gas no longer fits for ${deployment.marketId}`);
      }
      return Object.freeze({
        deployment,
        estimatedGas,
        preparedTransaction,
        networkFeeUpperBoundWei: networkFeeBounds === null
          ? 0n
          : wave.chainId === CITREA_CHAIN_ID
            ? networkFeeBounds.networkFeeUpperBoundWei
            : networkFeeBounds.l1DataFeeUpperBoundWei + networkFeeBounds.operatorFeeWei,
      });
    },
  );

  const automaticNetworkFeeReserveWei = checked.reduce(
    (total, { networkFeeUpperBoundWei }) => total + networkFeeUpperBoundWei,
    0n,
  );
  const maximumGasCostWei =
    wave.totalGasLimit * fees.feeCeilingWei +
    automaticNetworkFeeReserveWei + additionalNetworkFeeReserveWei;
  if (maximumGasCostWei > availableNativeBalanceWei) {
    throw new Error(
      `insufficient deployer balance for worst-case wave cost: ` +
        `${availableNativeBalanceWei} < ${maximumGasCostWei}`,
    );
  }
  const entries = checked.map(({ deployment, estimatedGas, preparedTransaction }) => {
    return Object.freeze({
      kind: "executor-deployment",
      marketId: deployment.marketId,
      artifactName: deployment.artifactName,
      chainId: BigInt(wave.chainId),
      nonce: deployment.nonce,
      sender: wave.deployerAddress,
      executorAddress: deployment.executorAddress,
      runtimeHash: deployment.runtimeHash,
      deploymentDataHash: deployment.deploymentDataHash,
      preparationBlockNumber: currentBlock.number,
      preparationBlockHash: currentBlock.hash,
      estimatedGas,
      gasLimit: deployment.gasLimit,
      requiredConfirmations: confirmations,
      maximumReplacementScanBlocks: replacementRange,
      unsignedSerialized: preparedTransaction.unsignedSerialized,
      unsignedTransactionHash: keccak256(preparedTransaction.unsignedSerialized),
      transaction: Object.freeze(preparedTransaction.toJSON()),
    });
  });
  return Object.freeze({
    chainId: BigInt(wave.chainId),
    sender: wave.deployerAddress,
    preparationBlockNumber: currentBlock.number,
    preparationBlockHash: currentBlock.hash,
    availableNativeBalanceWei,
    automaticNetworkFeeReserveWei,
    maximumGasCostWei,
    entries: Object.freeze(entries),
  });
}
