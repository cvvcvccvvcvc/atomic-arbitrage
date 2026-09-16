import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";
import {
  constantProductFeeReader,
  requireValidFeePips,
} from "./constantProductFeeReader.js";

const POOL_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function getReserves() view returns(uint256 reserve0, uint256 reserve1, uint256 timestamp)",
  "function stable() view returns(bool)",
  "function factory() view returns(address)",
]);
const TOKEN_INTERFACE = new Interface(["function decimals() view returns(uint8)"]);
const TRANSFER_FEE_TOKEN_INTERFACE = new Interface([
  "function totalSellTaxBasisPoints() view returns(uint256)",
  "function isLiquidityPool(address) view returns(bool)",
]);

const request = (target, iface, functionName) => ({
  target,
  interface: iface,
  functionName,
});

/** Loads one coherent volatile or Solidly-stable pool snapshot. */
export async function loadConstantProductSnapshot({
  provider,
  poolAddress,
  protocol,
  blockTag = "latest",
  quoteOrigin,
  expectedPoolCodeHash,
  poolStyle = "solidly",
  expectedStable = false,
  feeMode,
  feeSourceAddress = null,
  expectedFeeSourceCodeHash = null,
  fixedFeePips = null,
  expectedFactoryAddress = null,
  inputTransferFee = null,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const pool = getAddress(poolAddress);
  const origin = quoteOrigin ? getAddress(quoteOrigin) : null;
  const normalizedCodeHash = String(expectedPoolCodeHash ?? "").toLowerCase();
  if (!isHexString(normalizedCodeHash, 32)) {
    throw new TypeError("expectedPoolCodeHash must be a 32-byte hash");
  }
  if (poolStyle !== "solidly" && poolStyle !== "uniswap-v2") {
    throw new Error(`unsupported constant-product pool style ${poolStyle}`);
  }
  if (typeof expectedStable !== "boolean") {
    throw new TypeError("expectedStable must be a boolean");
  }
  const feeReader = constantProductFeeReader({
    poolAddress: pool,
    feeMode,
    feeSourceAddress,
    fixedFeePips,
  });
  const hasFeeRead = feeReader.target !== null;
  const externalFeeSource =
    hasFeeRead && feeReader.target.toLowerCase() !== pool.toLowerCase();
  const normalizedFeeSourceCodeHash = externalFeeSource
    ? String(expectedFeeSourceCodeHash ?? "").toLowerCase()
    : normalizedCodeHash;
  if (externalFeeSource && !isHexString(normalizedFeeSourceCodeHash, 32)) {
    throw new TypeError("expectedFeeSourceCodeHash must be a 32-byte hash");
  }
  const transferFeeToken = inputTransferFee
    ? getAddress(inputTransferFee.tokenAddress)
    : null;
  if (
    inputTransferFee !== null &&
    inputTransferFee.mode !== "project-sell-tax-bps"
  ) {
    throw new Error(
      `unsupported input transfer fee mode ${inputTransferFee.mode}`,
    );
  }
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = Number(block.number);
  const commonRequests = [
    request(pool, POOL_INTERFACE, "token0"),
    request(pool, POOL_INTERFACE, "token1"),
    request(pool, POOL_INTERFACE, "getReserves"),
    ...(poolStyle === "solidly"
      ? [request(pool, POOL_INTERFACE, "stable")]
      : []),
  ];
  const factoryRequest =
    feeMode === "aerodrome-classic" || poolStyle === "uniswap-v2"
      ? [request(pool, POOL_INTERFACE, "factory")]
      : [];
  const feeRequest = hasFeeRead
    ? [
        {
          target: feeReader.target,
          interface: feeReader.interface,
          functionName: feeReader.functionName,
          args: feeReader.args,
        },
      ]
    : [];
  const transferFeeRequests = transferFeeToken
    ? [
        request(
          transferFeeToken,
          TRANSFER_FEE_TOKEN_INTERFACE,
          "totalSellTaxBasisPoints",
        ),
        {
          target: transferFeeToken,
          interface: TRANSFER_FEE_TOKEN_INTERFACE,
          functionName: "isLiquidityPool",
          args: [pool],
        },
      ]
    : [];
  const [network, code, feeSourceCode, reads] = await Promise.all([
    provider.getNetwork(),
    provider.getCode(pool, resolvedTag),
    externalFeeSource
      ? provider.getCode(feeReader.target, resolvedTag)
      : Promise.resolve(null),
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      from: origin,
      multicallAddress,
      requests: [
        ...commonRequests,
        ...factoryRequest,
        ...feeRequest,
        ...transferFeeRequests,
      ],
    }),
  ]);
  const codeHash = keccak256(code).toLowerCase();
  if (codeHash !== normalizedCodeHash) {
    throw new Error(
      `constant-product pool code hash mismatch: expected ${normalizedCodeHash}, received ${codeHash}`,
    );
  }
  const feeSourceCodeHash = externalFeeSource
    ? keccak256(feeSourceCode).toLowerCase()
    : codeHash;
  if (feeSourceCodeHash !== normalizedFeeSourceCodeHash) {
    throw new Error(
      `constant-product fee source code hash mismatch: expected ${normalizedFeeSourceCodeHash}, received ${feeSourceCodeHash}`,
    );
  }
  const token0 = getAddress(reads[0][0]);
  const token1 = getAddress(reads[1][0]);
  let cursor = 3;
  const stable = poolStyle === "solidly" ? Boolean(reads[cursor++][0]) : false;
  if (stable !== expectedStable) {
    throw new Error(
      `constant-product pool stable flag mismatch: expected ${expectedStable}, received ${stable}`,
    );
  }
  if (factoryRequest.length > 0) {
    const factory = getAddress(reads[cursor++][0]);
    const expectedFactory =
      feeMode === "aerodrome-classic"
        ? feeReader.target
        : getAddress(expectedFactoryAddress);
    if (factory !== expectedFactory) {
      throw new Error(
        `constant-product factory mismatch: expected ${expectedFactory}, received ${factory}`,
      );
    }
  }
  const feePips = hasFeeRead
    ? requireValidFeePips(feeReader.normalize(reads[cursor++][0]))
    : feeReader.fixedFeePips;
  let inputTransferFeeConfiguredPips = 0;
  let inputTransferFeeEnabled = false;
  if (transferFeeToken) {
    const sellTaxBps = BigInt(reads[cursor++][0]);
    if (sellTaxBps < 0n || sellTaxBps >= 10_000n) {
      throw new Error(`input token returned invalid sell tax ${sellTaxBps}`);
    }
    inputTransferFeeConfiguredPips = Number(sellTaxBps * 100n);
    inputTransferFeeEnabled = Boolean(reads[cursor++][0]);
    if (!inputTransferFeeEnabled) {
      throw new Error(`input transfer fee token does not recognize pool ${pool}`);
    }
  }
  const tokenReads = await readMulticall3({
    provider,
    blockTag: resolvedTag,
    from: origin,
    multicallAddress,
    requests: [
      request(token0, TOKEN_INTERFACE, "decimals"),
      request(token1, TOKEN_INTERFACE, "decimals"),
    ],
  });
  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
    throw new Error(`block ${resolvedTag} changed while loading constant-product snapshot`);
  }

  return {
    model: stable ? "solidly-stable" : "volatile-constant-product",
    protocol,
    chainId: Number(network.chainId),
    poolAddress: pool,
    poolCodeHash: codeHash,
    poolStyle,
    feeMode,
    fixedFeePips: feeReader.fixedFeePips ?? null,
    feeSourceAddress: feeReader.target,
    feeSourceCodeHash,
    quoteOrigin: origin,
    blockNumber: resolvedTag,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: { address: token0, decimals: Number(tokenReads[0][0]) },
    token1: { address: token1, decimals: Number(tokenReads[1][0]) },
    reserve0: BigInt(reads[2][0]),
    reserve1: BigInt(reads[2][1]),
    stable,
    feePips,
    inputTransferFeeToken: transferFeeToken,
    inputTransferFeeConfiguredPips,
    inputTransferFeeEnabled,
    inputTransferFeePips: inputTransferFeeEnabled
      ? inputTransferFeeConfiguredPips
      : 0,
  };
}
