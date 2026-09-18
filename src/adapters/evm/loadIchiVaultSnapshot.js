import { Interface, getAddress, isHexString, keccak256 } from "ethers";

import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import {
  arithmeticMeanTick,
  consultLocalTwapTick,
} from "../../domain/ichiVaultState.js";
import {
  MULTICALL3_ADDRESS,
  readMulticall3,
} from "./readMulticall3.js";
import { loadAlgebraFeeAccrual } from "./algebraFeeAccrual.js";

const VAULT_INTERFACE = new Interface([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function pool() view returns (address)",
  "function allowToken0() view returns (bool)",
  "function allowToken1() view returns (bool)",
  "function totalSupply() view returns (uint256)",
  "function deposit0Max() view returns (uint256)",
  "function deposit1Max() view returns (uint256)",
  "function baseLower() view returns (int24)",
  "function baseUpper() view returns (int24)",
  "function limitLower() view returns (int24)",
  "function limitUpper() view returns (int24)",
  "function twapPeriod() view returns (uint32)",
  "function auxTwapPeriod() view returns (uint32)",
  "function hysteresis() view returns (uint256)",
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
  "function timepointIndex() view returns (uint16)",
  "function lastTimepointTimestamp() view returns (uint32)",
  "function isInitialized() view returns (bool)",
  "function timepoints(uint256 index) view returns (bool initialized, uint32 blockTimestamp, int56 tickCumulative, uint88 volatilityCumulative, int24 tick, int24 averageTick, uint16 windowStartIndex)",
  "function pool() view returns (address)",
]);
const BEACON_INTERFACE = new Interface([
  "function implementation() view returns (address)",
]);
const EIP1967_BEACON_SLOT =
  "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

function request(target, iface, functionName, args = []) {
  return { target, interface: iface, functionName, args };
}

function consultTick(tickCumulatives, period) {
  const delta = BigInt(tickCumulatives[1]) - BigInt(tickCumulatives[0]);
  return arithmeticMeanTick(delta, period);
}

function requireAddress(name, actual, expected) {
  if (getAddress(actual) !== expected) {
    throw new Error(`${name} mismatch: expected ${expected}, received ${actual}`);
  }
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

async function loadOracleHistory({
  provider,
  sourcePlugin,
  blockTag,
  origin,
  multicallAddress,
  latestIndex,
  latestTimestamp,
  oldestRequiredTimestamp,
  batchSize,
  maximumTimepoints,
}) {
  const descending = [];
  let covered = false;
  for (let offset = 0; offset < maximumTimepoints; offset += batchSize) {
    const count = Math.min(batchSize, maximumTimepoints - offset);
    const indexes = Array.from(
      { length: count },
      (_, index) => (latestIndex - offset - index + 65_536) % 65_536,
    );
    const reads = await readMulticall3({
      provider,
      blockTag,
      from: origin,
      multicallAddress,
      requests: indexes.map((index) =>
        request(sourcePlugin, ORACLE_INTERFACE, "timepoints", [index]),
      ),
    });
    for (let index = 0; index < reads.length; index += 1) {
      const point = reads[index];
      if (!point.initialized) break;
      const timestamp = Number(point.blockTimestamp);
      descending.push({
        index: indexes[index],
        timestamp,
        tickCumulative: BigInt(point.tickCumulative),
        tick: Number(point.tick),
      });
      if (timestamp <= oldestRequiredTimestamp) {
        covered = true;
        break;
      }
    }
    if (covered) break;
  }
  if (!covered) {
    throw new Error(
      `oracle history does not cover timestamp ${oldestRequiredTimestamp} within ${maximumTimepoints} timepoints`,
    );
  }
  if (
    descending[0]?.index !== latestIndex ||
    descending[0]?.timestamp !== latestTimestamp
  ) {
    throw new Error("latest raw oracle timepoint does not match plugin state");
  }
  const ascending = descending.reverse();
  for (let index = 1; index < ascending.length; index += 1) {
    if (ascending[index].timestamp <= ascending[index - 1].timestamp) {
      throw new Error("raw oracle timepoints are not strictly chronological");
    }
  }
  return Object.freeze(ascending.map((point) => Object.freeze(point)));
}

/** Loads one coherent snapshot for a reviewed single-sided ICHI Vault. */
export async function loadIchiVaultSnapshot({
  provider,
  vaultAddress,
  sourcePoolAddress,
  token0Address,
  token1Address,
  sourcePluginAddress,
  sourcePluginBeaconAddress = null,
  expectedSourcePluginImplementationAddress = null,
  expectedSourcePluginCodeHash = null,
  expectedSourcePoolCodeHash = null,
  expectedToken0Decimals = 18,
  expectedToken1Decimals = 6,
  expectedDepositTokenIndex = 1,
  expectedTwapPeriod,
  expectedAuxTwapPeriod,
  blockTag = "latest",
  quoteOrigin,
  feeAccrualModel = null,
  includeOracleHistory = true,
  oracleBatchSize = 128,
  maximumOracleTimepoints = 2_048,
  multicallAddress = MULTICALL3_ADDRESS,
}) {
  const vault = getAddress(vaultAddress);
  const sourcePool = getAddress(sourcePoolAddress);
  const token0 = getAddress(token0Address);
  const token1 = getAddress(token1Address);
  const sourcePlugin = getAddress(sourcePluginAddress);
  const hasBeaconAddress = sourcePluginBeaconAddress !== null;
  const hasImplementation = expectedSourcePluginImplementationAddress !== null;
  const hasDirectCodeHash = expectedSourcePluginCodeHash !== null;
  if (hasBeaconAddress !== hasImplementation) {
    throw new TypeError(
      "sourcePluginBeaconAddress and expectedSourcePluginImplementationAddress must be provided together",
    );
  }
  if (hasBeaconAddress === hasDirectCodeHash) {
    throw new TypeError(
      "configure exactly one source plugin identity: beacon implementation or direct code hash",
    );
  }
  const sourcePluginBeacon = hasBeaconAddress
    ? getAddress(sourcePluginBeaconAddress)
    : null;
  const expectedSourcePluginImplementation = hasImplementation
    ? getAddress(expectedSourcePluginImplementationAddress)
    : null;
  const normalizedSourcePluginCodeHash = hasDirectCodeHash
    ? String(expectedSourcePluginCodeHash).toLowerCase()
    : null;
  const normalizedSourcePoolCodeHash =
    expectedSourcePoolCodeHash === null
      ? null
      : String(expectedSourcePoolCodeHash).toLowerCase();
  if (
    normalizedSourcePluginCodeHash !== null &&
    !isHexString(normalizedSourcePluginCodeHash, 32)
  ) {
    throw new TypeError("expectedSourcePluginCodeHash must be a 32-byte hash");
  }
  if (
    normalizedSourcePoolCodeHash !== null &&
    !isHexString(normalizedSourcePoolCodeHash, 32)
  ) {
    throw new TypeError("expectedSourcePoolCodeHash must be a 32-byte hash");
  }
  for (const [label, value] of [
    ["expectedToken0Decimals", expectedToken0Decimals],
    ["expectedToken1Decimals", expectedToken1Decimals],
  ]) {
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw new TypeError(`${label} must be an integer between 0 and 255`);
    }
  }
  if (expectedDepositTokenIndex !== 0 && expectedDepositTokenIndex !== 1) {
    throw new TypeError("expectedDepositTokenIndex must be 0 or 1");
  }
  const origin = quoteOrigin ? getAddress(quoteOrigin) : null;
  if (!Number.isInteger(expectedTwapPeriod) || expectedTwapPeriod <= 0) {
    throw new TypeError("expectedTwapPeriod must be a positive integer");
  }
  if (!Number.isInteger(expectedAuxTwapPeriod) || expectedAuxTwapPeriod < 0) {
    throw new TypeError("expectedAuxTwapPeriod must be a non-negative integer");
  }
  if (typeof includeOracleHistory !== "boolean") {
    throw new TypeError("includeOracleHistory must be a boolean");
  }
  if (!Number.isInteger(oracleBatchSize) || oracleBatchSize < 1) {
    throw new TypeError("oracleBatchSize must be a positive integer");
  }
  if (oracleBatchSize > 1_024) {
    throw new RangeError("oracleBatchSize must not exceed 1024");
  }
  if (
    !Number.isInteger(maximumOracleTimepoints) ||
    maximumOracleTimepoints < oracleBatchSize ||
    maximumOracleTimepoints > 65_536
  ) {
    throw new TypeError(
      "maximumOracleTimepoints must be between oracleBatchSize and 65536",
    );
  }
  const oraclePeriods = [expectedTwapPeriod];
  if (expectedAuxTwapPeriod > 0) oraclePeriods.push(expectedAuxTwapPeriod);
  oraclePeriods.push(0);
  const block = await provider.getBlock(blockTag);
  if (!block?.hash) throw new Error(`cannot resolve block ${blockTag}`);
  const resolvedTag = block.number;
  const requests = [
    request(vault, VAULT_INTERFACE, "token0"),
    request(vault, VAULT_INTERFACE, "token1"),
    request(vault, VAULT_INTERFACE, "pool"),
    request(vault, VAULT_INTERFACE, "allowToken0"),
    request(vault, VAULT_INTERFACE, "allowToken1"),
    request(vault, VAULT_INTERFACE, "totalSupply"),
    request(vault, VAULT_INTERFACE, "deposit0Max"),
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
  ];
  if (includeOracleHistory) {
    requests.push(
      request(sourcePlugin, ORACLE_INTERFACE, "timepointIndex"),
      request(sourcePlugin, ORACLE_INTERFACE, "lastTimepointTimestamp"),
      request(sourcePlugin, ORACLE_INTERFACE, "isInitialized"),
      request(sourcePlugin, ORACLE_INTERFACE, "pool"),
    );
    if (sourcePluginBeacon) {
      requests.push(
        request(sourcePluginBeacon, BEACON_INTERFACE, "implementation"),
      );
    }
  }
  const hysteresisReadIndex = requests.length;
  requests.push(request(vault, VAULT_INTERFACE, "hysteresis"));
  const sourcePriceTimestampReadIndex = includeOracleHistory
    ? 25
    : requests.length;
  if (!includeOracleHistory) {
    requests.push(
      request(sourcePlugin, ORACLE_INTERFACE, "lastTimepointTimestamp"),
    );
  }

  const [reads, pluginIdentityEvidence, sourcePoolCode, network] = await Promise.all([
    readMulticall3({
      provider,
      blockTag: resolvedTag,
      from: origin,
      multicallAddress,
      requests,
    }),
    includeOracleHistory && sourcePluginBeacon
      ? provider.getStorage(sourcePlugin, EIP1967_BEACON_SLOT, resolvedTag)
      : includeOracleHistory
        ? provider.getCode(sourcePlugin, resolvedTag)
        : Promise.resolve(null),
    normalizedSourcePoolCodeHash === null
      ? Promise.resolve(null)
      : provider.getCode(sourcePool, resolvedTag),
    provider.getNetwork(),
  ]);

  requireAddress("Vault token0", reads[0][0], token0);
  requireAddress("Vault token1", reads[1][0], token1);
  requireAddress("Vault pool", reads[2][0], sourcePool);
  if (
    normalizedSourcePoolCodeHash !== null &&
    keccak256(sourcePoolCode).toLowerCase() !== normalizedSourcePoolCodeHash
  ) {
    throw new Error("source pool code hash mismatch");
  }
  const allowsToken0 = Boolean(reads[3][0]);
  const allowsToken1 = Boolean(reads[4][0]);
  if (
    (expectedDepositTokenIndex === 0 && (!allowsToken0 || allowsToken1)) ||
    (expectedDepositTokenIndex === 1 && (allowsToken0 || !allowsToken1))
  ) {
    throw new Error(
      `Vault must allow only token${expectedDepositTokenIndex} deposits`,
    );
  }
  const globalState = reads[17];
  if (!globalState.unlocked) throw new Error("source pool is locked");
  requireAddress("source plugin", reads[18][0], sourcePlugin);
  if (includeOracleHistory) {
    if (sourcePluginBeacon) {
      requireAddress(
        "source plugin beacon",
        `0x${pluginIdentityEvidence.slice(-40)}`,
        sourcePluginBeacon,
      );
    } else {
      const actualCodeHash = keccak256(pluginIdentityEvidence).toLowerCase();
      if (actualCodeHash !== normalizedSourcePluginCodeHash) {
        throw new Error(
          `source plugin code hash mismatch: expected ${normalizedSourcePluginCodeHash}, received ${actualCodeHash}`,
        );
      }
    }
  }
  const token0Decimals = Number(reads[21][0]);
  const token1Decimals = Number(reads[22][0]);
  if (
    token0Decimals !== expectedToken0Decimals ||
    token1Decimals !== expectedToken1Decimals
  ) {
    throw new Error(
      `token decimals changed: expected ${expectedToken0Decimals}/${expectedToken1Decimals}, received ${token0Decimals}/${token1Decimals}`,
    );
  }
  const communityFee = Number(globalState.communityFee);
  if (communityFee !== 1_000 && feeAccrualModel === null) {
    throw new Error(
      `source community fee ${communityFee} requires a Vault LP fee-accrual model`,
    );
  }

  const twapPeriod = Number(reads[12][0]);
  const auxTwapPeriod = Number(reads[13][0]);
  if (
    twapPeriod !== expectedTwapPeriod ||
    auxTwapPeriod !== expectedAuxTwapPeriod
  ) {
    throw new Error(
      `Vault TWAP periods changed: expected ${expectedTwapPeriod}/${expectedAuxTwapPeriod}, received ${twapPeriod}/${auxTwapPeriod}`,
    );
  }
  const tickCumulatives = reads[23].tickCumulatives;
  const twapTick = consultTick(
    [tickCumulatives[0], tickCumulatives.at(-1)],
    twapPeriod,
  );
  const auxTwapTick =
    auxTwapPeriod > 0
      ? consultTick([tickCumulatives[1], tickCumulatives.at(-1)], auxTwapPeriod)
      : twapTick;

  if (includeOracleHistory) {
    if (!reads[26][0]) throw new Error("source oracle is not initialized");
    requireAddress("source plugin pool", reads[27][0], sourcePool);
    if (sourcePluginBeacon) {
      requireAddress(
        "source plugin implementation",
        reads[28][0],
        expectedSourcePluginImplementation,
      );
    }
  }
  const blockTimestamp = Number(block.timestamp);
  const oldestRequiredTimestamp =
    blockTimestamp - Math.max(twapPeriod, auxTwapPeriod);
  if (oldestRequiredTimestamp < 0) {
    throw new Error("Vault TWAP period predates uint32 time");
  }
  const oracleTimepoints = includeOracleHistory
    ? await loadOracleHistory({
        provider,
        sourcePlugin,
        blockTag: resolvedTag,
        origin,
        multicallAddress,
        latestIndex: Number(reads[24][0]),
        latestTimestamp: Number(reads[25][0]),
        oldestRequiredTimestamp,
        batchSize: oracleBatchSize,
        maximumTimepoints: maximumOracleTimepoints,
      })
    : null;

  const totals = reads[14];
  const base = reads[15];
  const limit = reads[16];
  const sqrtPriceX96 = BigInt(globalState.price);
  const basePosition = positionWithOwed({
    position: base,
    tickLower: Number(reads[8][0]),
    tickUpper: Number(reads[9][0]),
    sqrtPriceX96,
  });
  const limitPosition = positionWithOwed({
    position: limit,
    tickLower: Number(reads[10][0]),
    tickUpper: Number(reads[11][0]),
    sqrtPriceX96,
  });
  const snapshot = {
    chainId: Number(network.chainId),
    blockNumber: block.number,
    blockHash: block.hash,
    parentHash: block.parentHash,
    blockTimestamp,
    vaultAddress: vault,
    sourcePoolAddress: sourcePool,
    sourcePoolCodeHash: normalizedSourcePoolCodeHash,
    sourcePluginAddress: sourcePlugin,
    sourcePluginBeaconAddress: sourcePluginBeacon,
    sourcePluginImplementationAddress: expectedSourcePluginImplementation,
    sourcePluginCodeHash: normalizedSourcePluginCodeHash,
    token0,
    token1,
    token0Decimals,
    token1Decimals,
    depositTokenIndex: expectedDepositTokenIndex,
    deposit0Max: BigInt(reads[6][0]),
    deposit1Max: BigInt(reads[7][0]),
    totalSupply: BigInt(reads[5][0]),
    total0: BigInt(totals.total0),
    total1: BigInt(totals.total1),
    free0: BigInt(reads[19][0]),
    free1: BigInt(reads[20][0]),
    sqrtPriceX96,
    spotTick: Number(globalState.tick),
    twapTick,
    auxTwapTick,
    twapPeriod,
    auxTwapPeriod,
    hysteresis: BigInt(reads[hysteresisReadIndex][0]),
    sourcePriceTimestamp: Number(reads[sourcePriceTimestampReadIndex][0]),
    sourceCommunityFee: communityFee,
    basePosition,
    limitPosition,
    oracleTimepoints,
    feeAccrual: null,
    feeAccrualDirty: false,
  };
  if (
    oracleTimepoints &&
    consultLocalTwapTick(snapshot, twapPeriod, blockTimestamp) !== twapTick ||
    (oracleTimepoints &&
      auxTwapPeriod > 0 &&
      consultLocalTwapTick(snapshot, auxTwapPeriod, blockTimestamp) !==
        auxTwapTick)
  ) {
    throw new Error("raw oracle history does not reproduce Vault TWAP ticks");
  }
  const computedTotal0 =
    snapshot.free0 + BigInt(base.amount0) + BigInt(limit.amount0);
  const computedTotal1 =
    snapshot.free1 + BigInt(base.amount1) + BigInt(limit.amount1);
  if (
    computedTotal0 !== snapshot.total0 ||
    computedTotal1 !== snapshot.total1
  ) {
    throw new Error("Vault totals do not match positions and free balances");
  }
  const resolvedSnapshot =
    feeAccrualModel === null
      ? Object.freeze(snapshot)
      : await loadAlgebraFeeAccrual({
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
  return resolvedSnapshot;
}
