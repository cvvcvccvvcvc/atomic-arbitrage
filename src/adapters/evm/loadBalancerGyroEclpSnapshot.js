import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import { prepareBalancerGyroEclpSnapshot } from "../../domain/balancerGyroEclp.js";
import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const POOL_INTERFACE = new Interface([
  "function getPoolId() view returns(bytes32)",
  "function getVault() view returns(address)",
  "function getSwapFeePercentage() view returns(uint256)",
  "function getTokenRates() view returns(uint256 rate0,uint256 rate1)",
  "function rateProvider0() view returns(address)",
  "function rateProvider1() view returns(address)",
  "function getECLPParams() view returns(tuple(int256 alpha,int256 beta,int256 c,int256 s,int256 lambda) params,tuple(tuple(int256 x,int256 y) tauAlpha,tuple(int256 x,int256 y) tauBeta,int256 u,int256 v,int256 w,int256 z,int256 dSq) d)",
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

/** Loads and validates one coherent Balancer V2 Gyro ECLP snapshot. */
export async function loadBalancerGyroEclpSnapshot({
  provider,
  poolAddress,
  vaultAddress,
  poolId,
  protocol,
  token0,
  token1,
  feePips,
  expectedRateProviders,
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
  if (!Array.isArray(expectedRateProviders) || expectedRateProviders.length !== 2) {
    throw new TypeError("expectedRateProviders must contain exactly two addresses");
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
        request(pool, POOL_INTERFACE, "getSwapFeePercentage"),
        request(pool, POOL_INTERFACE, "getTokenRates"),
        request(pool, POOL_INTERFACE, "rateProvider0"),
        request(pool, POOL_INTERFACE, "rateProvider1"),
        request(pool, POOL_INTERFACE, "getECLPParams"),
        request(vault, VAULT_INTERFACE, "getPoolTokens", [poolId]),
        request(token0.address, TOKEN_INTERFACE, "decimals"),
        request(token1.address, TOKEN_INTERFACE, "decimals"),
      ],
    }),
  ]);

  const codeHash = keccak256(code).toLowerCase();
  if (codeHash !== expectedCodeHash) {
    throw new Error(
      `Gyro ECLP pool code hash mismatch: expected ${expectedCodeHash}, received ${codeHash}`,
    );
  }
  if (reads[0][0].toLowerCase() !== poolId.toLowerCase()) {
    throw new Error(`Gyro ECLP pool id mismatch for ${pool}`);
  }
  if (getAddress(reads[1][0]) !== vault) {
    throw new Error(`Gyro ECLP vault mismatch for ${pool}`);
  }
  const swapFeePercentage = BigInt(reads[2][0]);
  if (swapFeePercentage !== BigInt(feePips) * 10n ** 12n) {
    throw new Error(`Gyro ECLP swap fee mismatch for ${pool}`);
  }
  const rateProviders = [getAddress(reads[4][0]), getAddress(reads[5][0])];
  if (
    rateProviders.some(
      (address, index) => address !== getAddress(expectedRateProviders[index]),
    )
  ) {
    throw new Error(`Gyro ECLP rate-provider mismatch for ${pool}`);
  }
  const [tokens, balances] = reads[7];
  const expectedTokens = [getAddress(token0.address), getAddress(token1.address)];
  if (
    tokens.length !== 2 ||
    tokens.some((address, index) => getAddress(address) !== expectedTokens[index])
  ) {
    throw new Error(`Gyro ECLP token order mismatch for ${pool}`);
  }
  const decimals = [Number(reads[8][0]), Number(reads[9][0])];
  if (decimals[0] !== token0.decimals || decimals[1] !== token1.decimals) {
    throw new Error(`Gyro ECLP token decimals mismatch for ${pool}`);
  }
  if (balances.length !== 2 || balances.some((balance) => BigInt(balance) <= 0n)) {
    throw new Error(`Gyro ECLP pool ${pool} has invalid balances`);
  }
  const [params, derived] = reads[6];
  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash.toLowerCase() !== block.hash.toLowerCase()) {
    throw new Error(`block ${resolvedTag} changed while loading Gyro ECLP snapshot`);
  }

  return prepareBalancerGyroEclpSnapshot({
    model: "balancer-gyro-eclp",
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
    tokenRate0: BigInt(reads[3][0]),
    tokenRate1: BigInt(reads[3][1]),
    rateProvider0: rateProviders[0],
    rateProvider1: rateProviders[1],
    swapFeePercentage,
    eclpParams: Object.freeze({
      alpha: BigInt(params.alpha),
      beta: BigInt(params.beta),
      c: BigInt(params.c),
      s: BigInt(params.s),
      lambda: BigInt(params.lambda),
    }),
    derivedEclpParams: Object.freeze({
      tauAlpha: Object.freeze({
        x: BigInt(derived.tauAlpha.x),
        y: BigInt(derived.tauAlpha.y),
      }),
      tauBeta: Object.freeze({
        x: BigInt(derived.tauBeta.x),
        y: BigInt(derived.tauBeta.y),
      }),
      u: BigInt(derived.u),
      v: BigInt(derived.v),
      w: BigInt(derived.w),
      z: BigInt(derived.z),
      dSq: BigInt(derived.dSq),
    }),
  });
}
