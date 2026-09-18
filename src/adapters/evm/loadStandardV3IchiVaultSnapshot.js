import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import { arithmeticMeanTick, consultLocalTwapTick } from "../../domain/ichiVaultState.js";
import { loadStandardV3FeeAccrual } from "./standardV3FeeAccrual.js";
import { MULTICALL3_ADDRESS, readMulticall3 } from "./readMulticall3.js";

const VAULT_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function pool() view returns(address)",
  "function allowToken0() view returns(bool)",
  "function allowToken1() view returns(bool)",
  "function totalSupply() view returns(uint256)",
  "function deposit0Max() view returns(uint256)",
  "function deposit1Max() view returns(uint256)",
  "function baseLower() view returns(int24)",
  "function baseUpper() view returns(int24)",
  "function limitLower() view returns(int24)",
  "function limitUpper() view returns(int24)",
  "function twapPeriod() view returns(uint32)",
  "function auxTwapPeriod() view returns(uint32)",
  "function hysteresis() view returns(uint256)",
  "function getTotalAmounts() view returns(uint256 total0, uint256 total1)",
  "function getBasePosition() view returns(uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function getLimitPosition() view returns(uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const TOKEN_INTERFACE = new Interface([
  "function balanceOf(address account) view returns(uint256)",
  "function decimals() view returns(uint8)",
]);
const STANDARD_POOL_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function slot0() view returns(uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
  "function observe(uint32[] secondsAgos) view returns(int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)",
  "function observations(uint256 index) view returns(uint32 blockTimestamp, int56 tickCumulative, uint160 secondsPerLiquidityCumulativeX128, bool initialized)",
]);
const VELODROME_POOL_INTERFACE = new Interface([
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function slot0() view returns(uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, bool unlocked)",
  "function observe(uint32[] secondsAgos) view returns(int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)",
  "function observations(uint256 index) view returns(uint32 blockTimestamp, int56 tickCumulative, uint160 secondsPerLiquidityCumulativeX128, bool initialized)",
]);

function request(target, interface_, functionName, args = []) {
  return { target, interface: interface_, functionName, args };
}

function requireAddress(label, actual, expected) {
  if (getAddress(actual) !== expected) {
    throw new Error(`${label} mismatch: expected ${expected}, received ${actual}`);
  }
}

function sourceConfiguration(sourceModel) {
  if (!sourceModel || sourceModel.type !== "standard-v3") {
    throw new TypeError("sourceModel.type must be standard-v3");
  }
  const poolStyle = sourceModel.poolStyle;
  const interface_ =
    poolStyle === "pancake-v3" ||
    poolStyle === "equalizer-v3" ||
    poolStyle === "uniswap-v3"
      ? STANDARD_POOL_INTERFACE
      : poolStyle === "aerodrome-slipstream"
        ? VELODROME_POOL_INTERFACE
        : null;
  if (!interface_) throw new TypeError(`unsupported standard V3 pool style ${poolStyle}`);
  const expectedPoolCodeHash = String(
    sourceModel.expectedPoolCodeHash ?? "",
  ).toLowerCase();
  if (!isHexString(expectedPoolCodeHash, 32)) {
    throw new TypeError("sourceModel.expectedPoolCodeHash must be a 32-byte hash");
  }
  return Object.freeze({
    poolStyle,
    interface_,
    expectedPoolCodeHash,
    hasAuxTwapPeriod: sourceModel.hasAuxTwapPeriod !== false,
  });
}

function positionWithOwed({ position, tickLower, tickUpper, sqrtPriceX96 }) {
  const liquidity = BigInt(position.liquidity);
  const amount0 = BigInt(position.amount0);
  const amount1 = BigInt(position.amount1);
  if (liquidity === 0n && tickLower === tickUpper) {
    if (amount0 !== 0n || amount1 !== 0n) {
      throw new Error("empty Vault position has non-zero amounts");
    }
    return Object.freeze({
      tickLower,
      tickUpper,
      liquidity,
      tokensOwed0: 0n,
      tokensOwed1: 0n,
    });
  }
  const principal = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(tickLower),
    sqrtRatioAtTick(tickUpper),
    liquidity,
  );
  if (amount0 < principal.amount0 || amount1 < principal.amount1) {
    throw new Error("Vault position amount is smaller than its LP principal");
  }
  return Object.freeze({
    tickLower,
    tickUpper,
    liquidity,
    tokensOwed0: amount0 - principal.amount0,
    tokensOwed1: amount1 - principal.amount1,
  });
}

function consultTick(tickCumulatives, period) {
  return arithmeticMeanTick(
    BigInt(tickCumulatives[1]) - BigInt(tickCumulatives[0]),
    period,
  );
}

async function loadObservationHistory({
  provider,
  sourcePool,
  poolInterface,
  blockTag,
  origin,
  multicallAddress,
  latestIndex,
  cardinality,
  oldestRequiredTimestamp,
  batchSize,
  maximumObservations,
}) {
  const limit = Math.min(cardinality, maximumObservations);
  const descending = [];
  let covered = false;
  for (let offset = 0; offset < limit; offset += batchSize) {
    const count = Math.min(batchSize, limit - offset);
    const indexes = Array.from(
      { length: count },
      (_, index) => (latestIndex - offset - index + cardinality) % cardinality,
    );
    const reads = await readMulticall3({
      provider,
      blockTag,
      from: origin,
      multicallAddress,
      requests: indexes.map((index) =>
        request(sourcePool, poolInterface, "observations", [index]),
      ),
    });
    for (let index = 0; index < reads.length; index += 1) {
      const point = reads[index];
      if (!point.initialized) break;
      descending.push({
        index: indexes[index],
        timestamp: Number(point.blockTimestamp),
        tickCumulative: BigInt(point.tickCumulative),
        tick: 0,
      });
      if (Number(point.blockTimestamp) <= oldestRequiredTimestamp) {
        covered = true;
        break;
      }
    }
    if (covered) break;
  }
  if (!covered) {
    throw new Error(
      `source oracle does not cover timestamp ${oldestRequiredTimestamp} within ${limit} observations`,
    );
  }
  const ascending = descending.reverse();
  for (let index = 1; index < ascending.length; index += 1) {
    const previous = ascending[index - 1];
    const current = ascending[index];
    if (current.timestamp <= previous.timestamp) {
      throw new Error("source observations are not strictly chronological");
    }
    current.tick = arithmeticMeanTick(
      current.tickCumulative - previous.tickCumulative,
      current.timestamp - previous.timestamp,
    );
  }
  if (ascending.length > 1) ascending[0].tick = ascending[1].tick;
  return Object.freeze(ascending.map((point) => Object.freeze(point)));
}

/** Loads a coherent ICHI snapshot backed by a Uniswap-V3-compatible source. */
export async function loadStandardV3IchiVaultSnapshot({
  provider,
  vaultAddress,
  sourcePoolAddress,
  token0Address,
  token1Address,
  sourceModel,
  expectedToken0Decimals = 18,
  expectedToken1Decimals = 6,
  expectedDepositTokenIndex = 1,
  expectedTwapPeriod,
  expectedAuxTwapPeriod = 0,
  feeAccrualModel,
  blockTag = "latest",
  quoteOrigin,
  includeOracleHistory = true,
  oracleBatchSize = 128,
  maximumOracleTimepoints = 2_048,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const source = sourceConfiguration(sourceModel);
  if (!feeAccrualModel) {
    throw new TypeError("standard V3 ICHI source requires a fee-accrual model");
  }
  const vault = getAddress(vaultAddress);
  const sourcePool = getAddress(sourcePoolAddress);
  const token0 = getAddress(token0Address);
  const token1 = getAddress(token1Address);
  const origin = quoteOrigin ? getAddress(quoteOrigin) : null;
  if (expectedDepositTokenIndex !== 0 && expectedDepositTokenIndex !== 1) {
    throw new TypeError("expectedDepositTokenIndex must be 0 or 1");
  }
  if (!Number.isInteger(expectedTwapPeriod) || expectedTwapPeriod <= 0) {
    throw new TypeError("expectedTwapPeriod must be a positive integer");
  }
  if (!Number.isInteger(expectedAuxTwapPeriod) || expectedAuxTwapPeriod < 0) {
    throw new TypeError("expectedAuxTwapPeriod must be a non-negative integer");
  }
  if (!Number.isInteger(oracleBatchSize) || oracleBatchSize < 1) {
    throw new TypeError("oracleBatchSize must be a positive integer");
  }
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = Number(block.number);
  const periods = [expectedTwapPeriod];
  if (expectedAuxTwapPeriod > 0) periods.push(expectedAuxTwapPeriod);
  periods.push(0);

  const named = [];
  const add = (name, target, interface_, functionName, args = []) => {
    named.push({ name, request: request(target, interface_, functionName, args) });
  };
  for (const name of ["token0", "token1", "pool", "allowToken0", "allowToken1", "totalSupply", "deposit0Max", "deposit1Max", "baseLower", "baseUpper", "limitLower", "limitUpper", "twapPeriod", "hysteresis", "getTotalAmounts", "getBasePosition", "getLimitPosition"]) {
    add(`vault.${name}`, vault, VAULT_INTERFACE, name);
  }
  if (source.hasAuxTwapPeriod) {
    add("vault.auxTwapPeriod", vault, VAULT_INTERFACE, "auxTwapPeriod");
  }
  add("pool.token0", sourcePool, source.interface_, "token0");
  add("pool.token1", sourcePool, source.interface_, "token1");
  add("pool.slot0", sourcePool, source.interface_, "slot0");
  add("pool.observe", sourcePool, source.interface_, "observe", [periods]);
  add("token0.balance", token0, TOKEN_INTERFACE, "balanceOf", [vault]);
  add("token1.balance", token1, TOKEN_INTERFACE, "balanceOf", [vault]);
  add("token0.decimals", token0, TOKEN_INTERFACE, "decimals");
  add("token1.decimals", token1, TOKEN_INTERFACE, "decimals");

  const [reads, code, network] = await Promise.all([
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      from: origin,
      multicallAddress,
      requests: named.map(({ request: value }) => value),
    }),
    provider.getCode(sourcePool, resolvedTag),
    provider.getNetwork(),
  ]);
  if (keccak256(code).toLowerCase() !== source.expectedPoolCodeHash) {
    throw new Error("source pool code hash mismatch");
  }
  const values = new Map(named.map(({ name }, index) => [name, reads[index]]));
  const value = (name) => values.get(name);
  requireAddress("Vault token0", value("vault.token0")[0], token0);
  requireAddress("Vault token1", value("vault.token1")[0], token1);
  requireAddress("Vault pool", value("vault.pool")[0], sourcePool);
  requireAddress("source pool token0", value("pool.token0")[0], token0);
  requireAddress("source pool token1", value("pool.token1")[0], token1);
  const allowsToken0 = Boolean(value("vault.allowToken0")[0]);
  const allowsToken1 = Boolean(value("vault.allowToken1")[0]);
  if (
    (expectedDepositTokenIndex === 0 && (!allowsToken0 || allowsToken1)) ||
    (expectedDepositTokenIndex === 1 && (allowsToken0 || !allowsToken1))
  ) {
    throw new Error(`Vault must allow only token${expectedDepositTokenIndex} deposits`);
  }
  const token0Decimals = Number(value("token0.decimals")[0]);
  const token1Decimals = Number(value("token1.decimals")[0]);
  if (
    token0Decimals !== expectedToken0Decimals ||
    token1Decimals !== expectedToken1Decimals
  ) {
    throw new Error("token decimals changed");
  }
  const twapPeriod = Number(value("vault.twapPeriod")[0]);
  const auxTwapPeriod = source.hasAuxTwapPeriod
    ? Number(value("vault.auxTwapPeriod")[0])
    : 0;
  if (
    twapPeriod !== expectedTwapPeriod ||
    auxTwapPeriod !== expectedAuxTwapPeriod
  ) {
    throw new Error(
      `Vault TWAP periods changed: expected ${expectedTwapPeriod}/${expectedAuxTwapPeriod}, received ${twapPeriod}/${auxTwapPeriod}`,
    );
  }
  const slot0 = value("pool.slot0");
  if (!slot0.unlocked) throw new Error("source pool is locked");
  const tickCumulatives = value("pool.observe").tickCumulatives;
  const twapTick = consultTick(
    [tickCumulatives[0], tickCumulatives.at(-1)],
    twapPeriod,
  );
  const auxTwapTick =
    auxTwapPeriod > 0
      ? consultTick([tickCumulatives[1], tickCumulatives.at(-1)], auxTwapPeriod)
      : twapTick;
  const blockTimestamp = Number(block.timestamp);
  const oracleTimepoints = includeOracleHistory
    ? await loadObservationHistory({
        provider,
        sourcePool,
        poolInterface: source.interface_,
        blockTag: resolvedTag,
        origin,
        multicallAddress,
        latestIndex: Number(slot0.observationIndex),
        cardinality: Number(slot0.observationCardinality),
        oldestRequiredTimestamp:
          blockTimestamp - Math.max(twapPeriod, auxTwapPeriod),
        batchSize: oracleBatchSize,
        maximumObservations: maximumOracleTimepoints,
      })
    : null;
  const sqrtPriceX96 = BigInt(slot0.sqrtPriceX96);
  const baseRaw = value("vault.getBasePosition");
  const limitRaw = value("vault.getLimitPosition");
  const basePosition = positionWithOwed({
    position: baseRaw,
    tickLower: Number(value("vault.baseLower")[0]),
    tickUpper: Number(value("vault.baseUpper")[0]),
    sqrtPriceX96,
  });
  const limitPosition = positionWithOwed({
    position: limitRaw,
    tickLower: Number(value("vault.limitLower")[0]),
    tickUpper: Number(value("vault.limitUpper")[0]),
    sqrtPriceX96,
  });
  const totals = value("vault.getTotalAmounts");
  const snapshot = {
    chainId: Number(network.chainId),
    blockNumber: resolvedTag,
    blockHash: block.hash,
    parentHash: block.parentHash,
    blockTimestamp,
    vaultAddress: vault,
    sourcePoolAddress: sourcePool,
    sourcePoolModel: source.poolStyle,
    sourcePoolCodeHash: source.expectedPoolCodeHash,
    sourcePluginAddress: null,
    sourcePluginBeaconAddress: null,
    token0,
    token1,
    token0Decimals,
    token1Decimals,
    depositTokenIndex: expectedDepositTokenIndex,
    deposit0Max: BigInt(value("vault.deposit0Max")[0]),
    deposit1Max: BigInt(value("vault.deposit1Max")[0]),
    totalSupply: BigInt(value("vault.totalSupply")[0]),
    total0: BigInt(totals.total0),
    total1: BigInt(totals.total1),
    free0: BigInt(value("token0.balance")[0]),
    free1: BigInt(value("token1.balance")[0]),
    sqrtPriceX96,
    spotTick: Number(slot0.tick),
    twapTick,
    auxTwapTick,
    twapPeriod,
    auxTwapPeriod,
    hysteresis: BigInt(value("vault.hysteresis")[0]),
    sourcePriceTimestamp: oracleTimepoints?.at(-1)?.timestamp ?? null,
    sourceCommunityFee: 0,
    basePosition,
    limitPosition,
    oracleTimepoints,
    feeAccrual: null,
    feeAccrualDirty: false,
  };
  if (
    oracleTimepoints &&
    (consultLocalTwapTick(snapshot, twapPeriod, blockTimestamp) !== twapTick ||
      (auxTwapPeriod > 0 &&
        consultLocalTwapTick(snapshot, auxTwapPeriod, blockTimestamp) !==
          auxTwapTick))
  ) {
    throw new Error("raw source observations do not reproduce Vault TWAP ticks");
  }
  const computedTotal0 =
    snapshot.free0 + BigInt(baseRaw.amount0) + BigInt(limitRaw.amount0);
  const computedTotal1 =
    snapshot.free1 + BigInt(baseRaw.amount1) + BigInt(limitRaw.amount1);
  if (computedTotal0 !== snapshot.total0 || computedTotal1 !== snapshot.total1) {
    throw new Error("Vault totals do not match positions and free balances");
  }
  const resolved = await loadStandardV3FeeAccrual({
    provider,
    snapshot,
    feeAccrualModel,
    blockTag: resolvedTag,
    quoteOrigin: origin,
    multicallAddress,
  });
  const confirmation = await provider.getBlock(resolvedTag);
  if (!confirmation?.hash || confirmation.hash !== block.hash) {
    throw new Error(`block ${resolvedTag} changed while loading ICHI snapshot`);
  }
  return resolved;
}
