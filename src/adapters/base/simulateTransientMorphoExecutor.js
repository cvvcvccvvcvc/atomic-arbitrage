import {
  ContractFactory,
  Interface,
  getAddress,
  getCreateAddress,
} from "ethers";

const STANDARD_ERRORS = new Interface([
  "error Error(string reason)",
  "error Panic(uint256 code)",
]);
const DEFAULT_OPERATOR = "0x1000000000000000000000000000000000000001";
const MARKET_READER = "0x3000000000000000000000000000000000000003";
const VAULT_ADDRESS = "0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6";
const SOURCE_POOL_ADDRESS = "0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29";
const PANCAKE_POOL_ADDRESS = "0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38";
const WETH_ADDRESS = "0x4200000000000000000000000000000000000006";
const USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const VAULT_INTERFACE = new Interface([
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
  "function deposit1Max() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function getBasePosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function getLimitPosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const SOURCE_POOL_INTERFACE = new Interface([
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
]);
const TOKEN_INTERFACE = new Interface([
  "function balanceOf(address account) view returns (uint256)",
]);
const GAS_PRICE_ORACLE_INTERFACE = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);
const PANCAKE_INTERFACE = new Interface([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
  "function liquidity() view returns (uint128)",
]);
const MARKET_READS = Object.freeze([
  { address: VAULT_ADDRESS, iface: VAULT_INTERFACE, functionName: "getTotalAmounts" },
  { address: VAULT_ADDRESS, iface: VAULT_INTERFACE, functionName: "deposit1Max" },
  { address: VAULT_ADDRESS, iface: VAULT_INTERFACE, functionName: "totalSupply" },
  { address: VAULT_ADDRESS, iface: VAULT_INTERFACE, functionName: "getBasePosition" },
  { address: VAULT_ADDRESS, iface: VAULT_INTERFACE, functionName: "getLimitPosition" },
  { address: SOURCE_POOL_ADDRESS, iface: SOURCE_POOL_INTERFACE, functionName: "globalState" },
  {
    address: WETH_ADDRESS,
    iface: TOKEN_INTERFACE,
    functionName: "balanceOf",
    args: [VAULT_ADDRESS],
  },
  {
    address: USDC_ADDRESS,
    iface: TOKEN_INTERFACE,
    functionName: "balanceOf",
    args: [VAULT_ADDRESS],
  },
  { address: PANCAKE_POOL_ADDRESS, iface: PANCAKE_INTERFACE, functionName: "slot0" },
  { address: PANCAKE_POOL_ADDRESS, iface: PANCAKE_INTERFACE, functionName: "liquidity" },
]);

function feeReads(unsignedTransactionSizeUpperBound, operatorFeeGasUpperBound) {
  return [
    {
      address: GAS_PRICE_ORACLE,
      iface: GAS_PRICE_ORACLE_INTERFACE,
      functionName: "getL1FeeUpperBound",
      args: [unsignedTransactionSizeUpperBound],
    },
    {
      address: GAS_PRICE_ORACLE,
      iface: GAS_PRICE_ORACLE_INTERFACE,
      functionName: "getOperatorFee",
      args: [operatorFeeGasUpperBound],
    },
  ];
}

function requireBigInt(name, value, { positive = false } = {}) {
  if (typeof value !== "bigint" || (positive ? value <= 0n : value < 0n)) {
    throw new TypeError(
      `${name} must be a ${positive ? "positive" : "non-negative"} bigint`,
    );
  }
}

function quantity(value) {
  return `0x${value.toString(16)}`;
}

function parseQuantity(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new Error(`simulation returned invalid ${label}`);
  }
  return BigInt(value);
}

function normalizedErrorArgs(args) {
  return [...args].map((value) =>
    typeof value === "bigint" ? value.toString() : String(value),
  );
}

function decodeRevert(execution, executorInterface) {
  const data = execution.error?.data ?? execution.returnData;
  if (typeof data === "string" && data !== "0x") {
    for (const iface of [executorInterface, STANDARD_ERRORS]) {
      try {
        const parsed = iface.parseError(data);
        if (parsed) {
          return {
            name: parsed.name,
            selector: data.slice(0, 10),
            args: normalizedErrorArgs(parsed.args),
            message: execution.error?.message ?? null,
          };
        }
      } catch {
        // Try the next known ABI before returning the raw selector.
      }
    }
  }
  return {
    name: null,
    selector: typeof data === "string" ? data.slice(0, 10) : null,
    args: [],
    message:
      typeof execution.error === "string"
        ? execution.error
        : execution.error?.message ?? null,
  };
}

function findExecutedEvent(logs, executorInterface) {
  for (const log of logs ?? []) {
    try {
      const parsed = executorInterface.parseLog(log);
      if (parsed?.name === "Executed") return parsed;
    } catch {
      // Logs from the Vault and pools are expected in the same call result.
    }
  }
  return null;
}

function simulationContext(blockResult) {
  if (
    typeof blockResult.number !== "string" ||
    typeof blockResult.parentHash !== "string" ||
    typeof blockResult.timestamp !== "string"
  ) {
    throw new Error("eth_simulateV1 result has no block context");
  }
  return Object.freeze({
    number: Number(BigInt(blockResult.number)),
    parentHash: blockResult.parentHash,
    timestamp: Number(BigInt(blockResult.timestamp)),
  });
}

function marketFingerprint(calls) {
  const decoded = MARKET_READS.map((read, index) => {
    const call = calls[index];
    if (call?.status !== "0x1") {
      throw new Error(`market fingerprint call ${read.functionName} failed`);
    }
    return read.iface.decodeFunctionResult(read.functionName, call.returnData);
  });
  return Object.freeze({
    vaultTotalWETH: BigInt(decoded[0][0]),
    vaultTotalUSDC: BigInt(decoded[0][1]),
    vaultDepositLimitUSDC: BigInt(decoded[1][0]),
    vaultTotalSupply: BigInt(decoded[2][0]),
    vaultBaseLiquidity: BigInt(decoded[3][0]),
    vaultBaseWETH: BigInt(decoded[3][1]),
    vaultBaseUSDC: BigInt(decoded[3][2]),
    vaultLimitLiquidity: BigInt(decoded[4][0]),
    vaultLimitWETH: BigInt(decoded[4][1]),
    vaultLimitUSDC: BigInt(decoded[4][2]),
    sourceSqrtPriceX96: BigInt(decoded[5][0]),
    sourceTick: Number(decoded[5][1]),
    vaultFreeWETH: BigInt(decoded[6][0]),
    vaultFreeUSDC: BigInt(decoded[7][0]),
    pancakeSqrtPriceX96: BigInt(decoded[8][0]),
    pancakeTick: Number(decoded[8][1]),
    pancakeLiquidity: BigInt(decoded[9][0]),
  });
}

function feeUpperBounds(
  calls,
  unsignedTransactionSizeUpperBound,
  operatorFeeGasUpperBound,
) {
  const reads = feeReads(
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound,
  );
  const decoded = reads.map((read, offset) => {
    const call = calls[MARKET_READS.length + offset];
    if (call?.status !== "0x1") {
      throw new Error(`fee upper-bound call ${read.functionName} failed`);
    }
    return read.iface.decodeFunctionResult(read.functionName, call.returnData);
  });
  return Object.freeze({
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound,
    l1DataFeeUpperBoundWei: BigInt(decoded[0][0]),
    operatorFeeWei: BigInt(decoded[1][0]),
  });
}

export async function buildTransientMorphoSimulation({
  executorArtifact,
  amountInUSDC,
  minimumSurplusUSDC = 0n,
  deadline,
  operatorAddress = DEFAULT_OPERATOR,
  gasLimit = 12_000_000n,
  deploymentGasLimit = 12_000_000n,
  unsignedTransactionSizeUpperBound = 256n,
  operatorFeeGasUpperBound = 2_000_000n,
}) {
  requireBigInt("amountInUSDC", amountInUSDC, { positive: true });
  requireBigInt("minimumSurplusUSDC", minimumSurplusUSDC);
  requireBigInt("deadline", deadline, { positive: true });
  requireBigInt("gasLimit", gasLimit, { positive: true });
  requireBigInt("deploymentGasLimit", deploymentGasLimit, { positive: true });
  requireBigInt("unsignedTransactionSizeUpperBound", unsignedTransactionSizeUpperBound, {
    positive: true,
  });
  requireBigInt("operatorFeeGasUpperBound", operatorFeeGasUpperBound, {
    positive: true,
  });
  if (
    !executorArtifact ||
    !Array.isArray(executorArtifact.abi) ||
    typeof executorArtifact.bytecode !== "string" ||
    executorArtifact.bytecode === "0x"
  ) {
    throw new TypeError("executorArtifact must contain ABI and creation bytecode");
  }

  const operator = getAddress(operatorAddress);
  const executorInterface = new Interface(executorArtifact.abi);
  const factory = new ContractFactory(
    executorArtifact.abi,
    executorArtifact.bytecode,
  );
  const deployment = await factory.getDeployTransaction(operator, operator);
  const executorAddress = getCreateAddress({ from: operator, nonce: 0 });
  const executeData = executorInterface.encodeFunctionData("executeFlash", [
    amountInUSDC,
    minimumSurplusUSDC,
    deadline,
  ]);
  const marketCalls = MARKET_READS.map((read) => ({
    from: MARKET_READER,
    to: read.address,
    gas: quantity(1_000_000n),
    data: read.iface.encodeFunctionData(read.functionName, read.args ?? []),
  }));
  const feeCalls = feeReads(
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound,
  ).map((read) => ({
    from: MARKET_READER,
    to: read.address,
    gas: quantity(1_000_000n),
    data: read.iface.encodeFunctionData(read.functionName, read.args),
  }));
  const executionCall = {
    from: operator,
    to: executorAddress,
    gas: quantity(gasLimit),
    data: executeData,
  };

  return {
    executorAddress,
    executorInterface,
    executionCall,
    payload: {
      blockStateCalls: [
        {
          calls: [
            ...marketCalls,
            ...feeCalls,
            {
              from: operator,
              gas: quantity(deploymentGasLimit),
              data: deployment.data,
            },
            executionCall,
          ],
          stateOverrides: {
            [operator]: {
              nonce: "0x0",
              balance: quantity(1_000n * 10n ** 18n),
              code: "0x",
            },
            [executorAddress]: { nonce: "0x0", code: "0x" },
            [MARKET_READER]: {
              nonce: "0x0",
              balance: quantity(1n * 10n ** 18n),
              code: "0x",
            },
          },
        },
      ],
      traceTransfers: false,
      validation: false,
    },
  };
}

export async function simulateTransientMorphoExecutor({
  rpcClient,
  executorArtifact,
  amountInUSDC,
  minimumSurplusUSDC = 0n,
  deadline,
  operatorAddress = DEFAULT_OPERATOR,
  gasLimit = 12_000_000n,
  deploymentGasLimit = 12_000_000n,
  unsignedTransactionSizeUpperBound = 256n,
  operatorFeeGasUpperBound = 2_000_000n,
  blockParameter = "pending",
  now = () => performance.now(),
}) {
  if (!rpcClient || typeof rpcClient.request !== "function") {
    throw new TypeError("rpcClient must implement request");
  }
  const built = await buildTransientMorphoSimulation({
    executorArtifact,
    amountInUSDC,
    minimumSurplusUSDC,
    deadline,
    operatorAddress,
    gasLimit,
    deploymentGasLimit,
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound,
  });
  const startedAt = now();
  const result = await rpcClient.request("eth_simulateV1", [
    built.payload,
    blockParameter,
  ]);
  const rpcLatencyMs = now() - startedAt;
  const blockResult = result?.[0];
  const calls = blockResult?.calls;
  if (!Array.isArray(calls) || calls.length !== MARKET_READS.length + 4) {
    throw new Error("eth_simulateV1 returned an unexpected call structure");
  }
  const deployment = calls.at(-2);
  const execution = calls.at(-1);
  const context = simulationContext(blockResult);
  const fingerprint = marketFingerprint(calls);
  const fees = feeUpperBounds(
    calls,
    unsignedTransactionSizeUpperBound,
    operatorFeeGasUpperBound,
  );
  if (deployment.status !== "0x1") {
    throw new Error("transient executor deployment failed in simulation");
  }
  const deploymentGas = parseQuantity(deployment.gasUsed, "deployment gas");
  const executionGas = parseQuantity(execution.gasUsed, "execution gas");
  if (execution.status !== "0x1") {
    return {
      executable: false,
      amountInUSDC,
      minimumSurplusUSDC,
      executionGas,
      transientDeploymentGas: deploymentGas,
      rpcLatencyMs,
      simulationContext: context,
      marketFingerprint: fingerprint,
      feeUpperBounds: fees,
      executionCall: built.executionCall,
      revert: decodeRevert(execution, built.executorInterface),
    };
  }

  const decoded = built.executorInterface.decodeFunctionResult(
    "executeFlash",
    execution.returnData,
  );
  const surplusUSDC = BigInt(decoded[0]);
  const event = findExecutedEvent(execution.logs, built.executorInterface);
  if (!event) throw new Error("successful simulation did not emit Executed");
  if (
    BigInt(event.args.amountInUSDC) !== amountInUSDC ||
    BigInt(event.args.surplusUSDC) !== surplusUSDC
  ) {
    throw new Error("simulation return value and Executed event disagree");
  }

  return {
    executable: true,
    amountInUSDC,
    minimumSurplusUSDC,
    shares: BigInt(event.args.shares),
    wethSold: BigInt(event.args.wethSold),
    swapOutputUSDC: BigInt(event.args.swapOutputUSDC),
    surplusUSDC,
    executionGas,
    transientDeploymentGas: deploymentGas,
    rpcLatencyMs,
    simulationContext: context,
    marketFingerprint: fingerprint,
    feeUpperBounds: fees,
    executionCall: built.executionCall,
  };
}
