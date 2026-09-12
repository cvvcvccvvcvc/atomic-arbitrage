import { Interface, getAddress } from "ethers";

import {
  MULTICALL3_ADDRESS,
  readMulticall3,
} from "./readMulticall3.js";

const VAULT_INTERFACE = new Interface([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function pool() view returns (address)",
  "function allowToken0() view returns (bool)",
  "function allowToken1() view returns (bool)",
  "function totalSupply() view returns (uint256)",
  "function deposit1Max() view returns (uint256)",
  "function baseLower() view returns (int24)",
  "function baseUpper() view returns (int24)",
  "function limitLower() view returns (int24)",
  "function limitUpper() view returns (int24)",
  "function twapPeriod() view returns (uint32)",
  "function auxTwapPeriod() view returns (uint32)",
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
  "function getBasePosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function getLimitPosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const POOL_INTERFACE = new Interface([
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
  "function plugin() view returns (address)",
]);
const TOKEN_INTERFACE = new Interface([
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);
const ORACLE_INTERFACE = new Interface([
  "function getTimepoints(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint88[] volatilityCumulatives)",
]);

function request(target, iface, functionName, args = []) {
  return { target, interface: iface, functionName, args };
}

function consultTick(tickCumulatives, period) {
  const delta = BigInt(tickCumulatives[1]) - BigInt(tickCumulatives[0]);
  const divisor = BigInt(period);
  let tick = delta / divisor;
  if (delta < 0n && delta % divisor !== 0n) tick -= 1n;
  return Number(tick);
}

function requireAddress(name, actual, expected) {
  if (getAddress(actual) !== expected) {
    throw new Error(`${name} mismatch: expected ${expected}, received ${actual}`);
  }
}

/** Loads one coherent snapshot for the reviewed token1-only ICHI Vault. */
export async function loadIchiVaultSnapshot({
  provider,
  vaultAddress,
  sourcePoolAddress,
  token0Address,
  token1Address,
  sourcePluginAddress,
  expectedTwapPeriod,
  expectedAuxTwapPeriod,
  blockTag = "latest",
  quoteOrigin,
  requireFullCommunityFee = true,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const vault = getAddress(vaultAddress);
  const sourcePool = getAddress(sourcePoolAddress);
  const token0 = getAddress(token0Address);
  const token1 = getAddress(token1Address);
  const sourcePlugin = getAddress(sourcePluginAddress);
  const origin = quoteOrigin ? getAddress(quoteOrigin) : null;
  if (!Number.isInteger(expectedTwapPeriod) || expectedTwapPeriod <= 0) {
    throw new TypeError("expectedTwapPeriod must be a positive integer");
  }
  if (!Number.isInteger(expectedAuxTwapPeriod) || expectedAuxTwapPeriod < 0) {
    throw new TypeError("expectedAuxTwapPeriod must be a non-negative integer");
  }
  const oraclePeriods = [expectedTwapPeriod];
  if (expectedAuxTwapPeriod > 0) oraclePeriods.push(expectedAuxTwapPeriod);
  oraclePeriods.push(0);
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = block.number;

  const reads = await readMulticall3({
    provider,
    blockTag: resolvedTag,
    from: origin,
    multicallAddress,
    requests: [
      request(vault, VAULT_INTERFACE, "token0"),
      request(vault, VAULT_INTERFACE, "token1"),
      request(vault, VAULT_INTERFACE, "pool"),
      request(vault, VAULT_INTERFACE, "allowToken0"),
      request(vault, VAULT_INTERFACE, "allowToken1"),
      request(vault, VAULT_INTERFACE, "totalSupply"),
      request(vault, VAULT_INTERFACE, "deposit1Max"),
      request(vault, VAULT_INTERFACE, "baseLower"),
      request(vault, VAULT_INTERFACE, "baseUpper"),
      request(vault, VAULT_INTERFACE, "limitLower"),
      request(vault, VAULT_INTERFACE, "limitUpper"),
      request(vault, VAULT_INTERFACE, "twapPeriod"),
      request(vault, VAULT_INTERFACE, "auxTwapPeriod"),
      request(vault, VAULT_INTERFACE, "getTotalAmounts"),
      request(vault, VAULT_INTERFACE, "getBasePosition"),
      request(vault, VAULT_INTERFACE, "getLimitPosition"),
      request(sourcePool, POOL_INTERFACE, "globalState"),
      request(sourcePool, POOL_INTERFACE, "plugin"),
      request(token0, TOKEN_INTERFACE, "balanceOf", [vault]),
      request(token1, TOKEN_INTERFACE, "balanceOf", [vault]),
      request(token0, TOKEN_INTERFACE, "decimals"),
      request(token1, TOKEN_INTERFACE, "decimals"),
      request(sourcePlugin, ORACLE_INTERFACE, "getTimepoints", [oraclePeriods]),
    ],
  });

  requireAddress("Vault token0", reads[0][0], token0);
  requireAddress("Vault token1", reads[1][0], token1);
  requireAddress("Vault pool", reads[2][0], sourcePool);
  if (reads[3][0] || !reads[4][0]) {
    throw new Error("Vault must allow only token1 deposits");
  }
  const globalState = reads[16];
  if (!globalState.unlocked) throw new Error("source pool is locked");
  requireAddress("source plugin", reads[17][0], sourcePlugin);
  if (Number(reads[20][0]) !== 18 || Number(reads[21][0]) !== 6) {
    throw new Error("reviewed route requires 18-decimal token0 and 6-decimal token1");
  }
  const communityFee = Number(globalState.communityFee);
  if (requireFullCommunityFee && communityFee !== 1_000) {
    throw new Error(
      `source community fee ${communityFee} can accrue unmodeled Vault LP fees`,
    );
  }

  const twapPeriod = Number(reads[11][0]);
  const auxTwapPeriod = Number(reads[12][0]);
  if (
    twapPeriod !== expectedTwapPeriod ||
    auxTwapPeriod !== expectedAuxTwapPeriod
  ) {
    throw new Error(
      `Vault TWAP periods changed: expected ${expectedTwapPeriod}/${expectedAuxTwapPeriod}, received ${twapPeriod}/${auxTwapPeriod}`,
    );
  }
  const tickCumulatives = reads[22].tickCumulatives;
  const twapTick = consultTick(
    [tickCumulatives[0], tickCumulatives.at(-1)],
    twapPeriod,
  );
  const auxTwapTick =
    auxTwapPeriod > 0
      ? consultTick([tickCumulatives[1], tickCumulatives.at(-1)], auxTwapPeriod)
      : twapTick;

  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash !== block.hash) {
    throw new Error(`block ${resolvedTag} changed while loading ICHI snapshot`);
  }
  const totals = reads[13];
  const base = reads[14];
  const limit = reads[15];
  return Object.freeze({
    chainId: Number((await provider.getNetwork()).chainId),
    blockNumber: block.number,
    blockHash: block.hash,
    parentHash: block.parentHash,
    vaultAddress: vault,
    sourcePoolAddress: sourcePool,
    sourcePluginAddress: sourcePlugin,
    token0,
    token1,
    deposit1Max: BigInt(reads[6][0]),
    totalSupply: BigInt(reads[5][0]),
    total0: BigInt(totals.total0),
    total1: BigInt(totals.total1),
    free0: BigInt(reads[18][0]),
    free1: BigInt(reads[19][0]),
    sqrtPriceX96: BigInt(globalState.price),
    spotTick: Number(globalState.tick),
    twapTick,
    auxTwapTick,
    twapPeriod,
    auxTwapPeriod,
    sourceCommunityFee: communityFee,
    basePosition: Object.freeze({
      tickLower: Number(reads[7][0]),
      tickUpper: Number(reads[8][0]),
      liquidity: BigInt(base.liquidity),
    }),
    limitPosition: Object.freeze({
      tickLower: Number(reads[9][0]),
      tickUpper: Number(reads[10][0]),
      liquidity: BigInt(limit.liquidity),
    }),
  });
}
