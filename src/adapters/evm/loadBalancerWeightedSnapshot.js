import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const POOL_INTERFACE = new Interface([
  "function getPoolId() view returns(bytes32)",
  "function getVault() view returns(address)",
  "function getNormalizedWeights() view returns(uint256[])",
  "function getSwapFeePercentage() view returns(uint256)",
]);
const VAULT_INTERFACE = new Interface([
  "function getPoolTokens(bytes32 poolId) view returns(address[] tokens,uint256[] balances,uint256 lastChangeBlock)",
]);
const TOKEN_INTERFACE = new Interface(["function decimals() view returns(uint8)"]);

const request = (target, interface_, functionName, args = []) => ({
  target,
  interface: interface_,
  functionName,
  args,
});

/** Loads and validates one coherent Balancer V2 weighted-pool snapshot. */
export async function loadBalancerWeightedSnapshot({
  provider,
  poolAddress,
  vaultAddress,
  poolId,
  protocol,
  token0,
  token1,
  normalizedWeights,
  feePips,
  expectedPoolCodeHash,
  blockTag = "latest",
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const pool = getAddress(poolAddress);
  const vault = getAddress(vaultAddress);
  const expectedCodeHash = String(expectedPoolCodeHash ?? "").toLowerCase();
  if (!isHexString(expectedCodeHash, 32)) {
    throw new TypeError("expectedPoolCodeHash must be a 32-byte hash");
  }
  if (!isHexString(poolId, 32)) throw new TypeError("poolId must be a 32-byte hash");
  if (!Array.isArray(normalizedWeights) || normalizedWeights.length !== 2) {
    throw new TypeError("normalizedWeights must contain exactly two values");
  }

  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = Number(block.number);
  const [network, code, reads] = await Promise.all([
    provider.getNetwork(),
    provider.getCode(pool, resolvedTag),
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      multicallAddress,
      requests: [
        request(pool, POOL_INTERFACE, "getPoolId"),
        request(pool, POOL_INTERFACE, "getVault"),
        request(pool, POOL_INTERFACE, "getNormalizedWeights"),
        request(pool, POOL_INTERFACE, "getSwapFeePercentage"),
        request(vault, VAULT_INTERFACE, "getPoolTokens", [poolId]),
        request(token0.address, TOKEN_INTERFACE, "decimals"),
        request(token1.address, TOKEN_INTERFACE, "decimals"),
      ],
    }),
  ]);

  const codeHash = keccak256(code).toLowerCase();
  if (codeHash !== expectedCodeHash) {
    throw new Error(
      `Balancer pool code hash mismatch: expected ${expectedCodeHash}, received ${codeHash}`,
    );
  }
  if (reads[0][0].toLowerCase() !== poolId.toLowerCase()) {
    throw new Error(`Balancer pool id mismatch for ${pool}`);
  }
  if (getAddress(reads[1][0]) !== vault) {
    throw new Error(`Balancer vault mismatch for ${pool}`);
  }
  const weights = reads[2][0].map(BigInt);
  const expectedWeights = normalizedWeights.map(BigInt);
  if (weights.length !== 2 || weights.some((value, index) => value !== expectedWeights[index])) {
    throw new Error(`Balancer normalized weights mismatch for ${pool}`);
  }
  const swapFeePercentage = BigInt(reads[3][0]);
  if (swapFeePercentage !== BigInt(feePips) * 10n ** 12n) {
    throw new Error(`Balancer swap fee mismatch for ${pool}`);
  }
  const [tokens, balances] = reads[4];
  const expectedTokens = [getAddress(token0.address), getAddress(token1.address)];
  if (
    tokens.length !== 2 ||
    tokens.some((address, index) => getAddress(address) !== expectedTokens[index])
  ) {
    throw new Error(`Balancer token order mismatch for ${pool}`);
  }
  const decimals = [Number(reads[5][0]), Number(reads[6][0])];
  if (decimals[0] !== token0.decimals || decimals[1] !== token1.decimals) {
    throw new Error(`Balancer token decimals mismatch for ${pool}`);
  }
  if (decimals.some((value) => value > 18) || balances.length !== 2) {
    throw new Error(`Balancer pool ${pool} is not a two-token weighted pool`);
  }
  const scalingFactors = decimals.map(
    (value) => 10n ** 18n * 10n ** BigInt(18 - value),
  );
  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
    throw new Error(`block ${resolvedTag} changed while loading Balancer snapshot`);
  }

  return Object.freeze({
    model: "balancer-weighted",
    protocol,
    chainId: Number(network.chainId),
    poolAddress: pool,
    poolCodeHash: codeHash,
    vaultAddress: vault,
    poolId: poolId.toLowerCase(),
    blockNumber: resolvedTag,
    blockHash: block.hash,
    parentHash: block.parentHash,
    token0: Object.freeze({ ...token0, address: expectedTokens[0] }),
    token1: Object.freeze({ ...token1, address: expectedTokens[1] }),
    balance0: BigInt(balances[0]),
    balance1: BigInt(balances[1]),
    normalizedWeight0: weights[0],
    normalizedWeight1: weights[1],
    scalingFactor0: scalingFactors[0],
    scalingFactor1: scalingFactors[1],
    swapFeePercentage,
  });
}
