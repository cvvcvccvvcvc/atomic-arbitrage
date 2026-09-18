import { Contract, getAddress, Interface, isHexString, keccak256 } from "ethers";

import { morphoPrincipal } from "./readMorphoPrincipalCapacities.js";
import { readMulticall3 } from "./readMulticall3.js";

const TOKEN_INTERFACE = new Interface([
  "function balanceOf(address account) view returns(uint256)",
]);
const SILO_INTERFACE = new Interface([
  "function maxFlashLoan(address token) view returns(uint256)",
]);
const AAVE_POOL_ABI = [
  "function FLASHLOAN_PREMIUM_TOTAL() view returns(uint128)",
  "function getReserveData(address asset) view returns(tuple(uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
];
const BALANCER_VAULT_ABI = [
  "function getProtocolFeesCollector() view returns(address)",
];
const BALANCER_COLLECTOR_ABI = [
  "function getFlashLoanFeePercentage() view returns(uint256)",
];
const V3_POOL_ABI = [
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function fee() view returns(uint24)",
];
const ALGEBRA_POOL_ABI = [
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function plugin() view returns(address)",
];
const ONE_18 = 10n ** 18n;

function capacityKey(protocol, lenderAddress, assetAddress) {
  return `${protocol}:${getAddress(lenderAddress).toLowerCase()}:${getAddress(assetAddress).toLowerCase()}`;
}

function fundingToken(spec) {
  const index =
    spec?.funding?.tokenIndex ?? spec?.vaultSpec?.expectedDepositTokenIndex;
  if (index !== 0 && index !== 1) {
    throw new TypeError(`market ${spec?.id ?? "unknown"} has no funding token index`);
  }
  return getAddress(
    index === 0 ? spec.vaultSpec.token0Address : spec.vaultSpec.token1Address,
  );
}

async function resolveAaveCandidate({
  provider,
  poolAddress,
  assetAddress,
  feeBps,
  id,
  blockTag,
}) {
  const pool = new Contract(poolAddress, AAVE_POOL_ABI, provider);
  const [premium, reserve] = await Promise.all([
    pool.FLASHLOAN_PREMIUM_TOTAL({ blockTag }),
    pool.getReserveData(assetAddress, { blockTag }),
  ]);
  if (Number(premium) !== feeBps) {
    throw new Error(
      `Aave flash premium changed for ${id}: expected ${feeBps}, received ${premium}`,
    );
  }
  const holder = getAddress(reserve.aTokenAddress);
  return Object.freeze({
    id,
    protocol: "aave-v3",
    lenderAddress: getAddress(poolAddress),
    assetAddress: getAddress(assetAddress),
    feeBps,
    capacityKey: capacityKey("aave-v3", holder, assetAddress),
    capacityRequest: Object.freeze({
      target: getAddress(assetAddress),
      interface: TOKEN_INTERFACE,
      functionName: "balanceOf",
      args: Object.freeze([holder]),
    }),
  });
}

async function validateBalancerFee({ provider, lender, blockTag }) {
  const vault = new Contract(
    lender.lenderAddress,
    BALANCER_VAULT_ABI,
    provider,
  );
  const collectorAddress = await vault.getProtocolFeesCollector({ blockTag });
  const percentage = BigInt(
    await new Contract(
      collectorAddress,
      BALANCER_COLLECTOR_ABI,
      provider,
    ).getFlashLoanFeePercentage({ blockTag }),
  );
  const scaled = percentage * 10_000n;
  if (
    scaled % ONE_18 !== 0n ||
    Number(scaled / ONE_18) !== lender.expectedFeeBps
  ) {
    throw new Error(
      `Balancer flash premium changed for ${lender.id}: expected ${lender.expectedFeeBps} bps`,
    );
  }
}

function fixedCandidate(lender) {
  const protocol = lender.protocol;
  const assetAddress = getAddress(lender.assetAddress);
  const lenderAddress = getAddress(lender.lenderAddress);
  let capacityRequest;
  if (protocol === "silo-v2-erc3156") {
    capacityRequest = {
      target: lenderAddress,
      interface: SILO_INTERFACE,
      functionName: "maxFlashLoan",
      args: Object.freeze([assetAddress]),
    };
  } else if (protocol === "balancer-v2") {
    capacityRequest = {
      target: assetAddress,
      interface: TOKEN_INTERFACE,
      functionName: "balanceOf",
      args: Object.freeze([lenderAddress]),
    };
  } else {
    throw new Error(`unsupported fixed flash lender ${protocol}`);
  }
  return Object.freeze({
    id: lender.id,
    protocol,
    lenderAddress,
    assetAddress,
    feeBps: lender.expectedFeeBps,
    capacityKey: capacityKey(protocol, lenderAddress, assetAddress),
    capacityRequest: Object.freeze(capacityRequest),
  });
}

async function resolveV3PoolCandidate({ provider, lender, assetAddress, blockTag }) {
  const lenderAddress = getAddress(lender.lenderAddress);
  const expectedHash = String(lender.expectedPoolCodeHash).toLowerCase();
  if (!isHexString(expectedHash, 32)) {
    throw new TypeError(`${lender.id} expectedPoolCodeHash must be a 32-byte hash`);
  }
  if (
    !Number.isInteger(lender.expectedFeePips) ||
    lender.expectedFeePips < 0 ||
    lender.expectedFeePips % 100 !== 0
  ) {
    throw new TypeError(
      `${lender.id} expectedFeePips must be a non-negative whole basis-point fee`,
    );
  }
  const pool = new Contract(lenderAddress, V3_POOL_ABI, provider);
  const [token0, token1, fee, code] = await Promise.all([
    pool.token0({ blockTag }),
    pool.token1({ blockTag }),
    pool.fee({ blockTag }),
    provider.getCode(lenderAddress, blockTag),
  ]);
  const tokens = [getAddress(token0), getAddress(token1)];
  if (!tokens.includes(assetAddress)) {
    throw new Error(`${lender.id} does not contain funding asset ${assetAddress}`);
  }
  if (Number(fee) !== lender.expectedFeePips) {
    throw new Error(
      `V3 flash fee changed for ${lender.id}: expected ${lender.expectedFeePips}, received ${fee}`,
    );
  }
  if (keccak256(code).toLowerCase() !== expectedHash) {
    throw new Error(`V3 flash pool code hash mismatch for ${lender.id}`);
  }
  return Object.freeze({
    id: lender.id,
    protocol: "uniswap-v3-pool",
    lenderAddress,
    assetAddress,
    feeBps: lender.expectedFeePips / 100,
    capacityKey: capacityKey("uniswap-v3-pool", lenderAddress, assetAddress),
    capacityRequest: Object.freeze({
      target: assetAddress,
      interface: TOKEN_INTERFACE,
      functionName: "balanceOf",
      args: Object.freeze([lenderAddress]),
    }),
  });
}

async function resolveAlgebraPoolCandidate({
  provider,
  lender,
  assetAddress,
  blockTag,
}) {
  const lenderAddress = getAddress(lender.lenderAddress);
  const expectedHash = String(lender.expectedPoolCodeHash).toLowerCase();
  if (!isHexString(expectedHash, 32)) {
    throw new TypeError(`${lender.id} expectedPoolCodeHash must be a 32-byte hash`);
  }
  if (lender.expectedFeePips !== 100) {
    throw new TypeError(
      `${lender.id} Algebra Integral flash fee must be the protocol-fixed 100 pips`,
    );
  }
  const expectedPlugin = getAddress(lender.expectedPluginAddress);
  const pool = new Contract(lenderAddress, ALGEBRA_POOL_ABI, provider);
  const [token0, token1, plugin, code] = await Promise.all([
    pool.token0({ blockTag }),
    pool.token1({ blockTag }),
    pool.plugin({ blockTag }),
    provider.getCode(lenderAddress, blockTag),
  ]);
  const tokens = [getAddress(token0), getAddress(token1)];
  if (!tokens.includes(assetAddress)) {
    throw new Error(`${lender.id} does not contain funding asset ${assetAddress}`);
  }
  if (getAddress(plugin) !== expectedPlugin) {
    throw new Error(`Algebra flash plugin changed for ${lender.id}`);
  }
  if (keccak256(code).toLowerCase() !== expectedHash) {
    throw new Error(`Algebra flash pool code hash mismatch for ${lender.id}`);
  }
  return Object.freeze({
    id: lender.id,
    protocol: "algebra-integral-pool",
    lenderAddress,
    assetAddress,
    feeBps: 1,
    capacityKey: capacityKey(
      "algebra-integral-pool",
      lenderAddress,
      assetAddress,
    ),
    capacityRequest: Object.freeze({
      target: assetAddress,
      interface: TOKEN_INTERFACE,
      functionName: "balanceOf",
      args: Object.freeze([lenderAddress]),
    }),
  });
}

/** Resolves reviewed lender identities once; mutable capacities are read separately. */
export async function resolveFlashFundingCandidates({
  provider,
  specs,
  blockTag = "latest",
}) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new TypeError("market specs must be a non-empty array");
  }
  const aaveCache = new Map();
  const validatedBalancer = new Set();
  const v3PoolCache = new Map();
  const algebraPoolCache = new Map();
  const result = new Map();
  for (const spec of specs) {
    const assetAddress = fundingToken(spec);
    if (spec.funding?.protocol === "morpho") {
      const principal = morphoPrincipal(spec);
      result.set(spec.id, [
        Object.freeze({
          id: "morpho",
          protocol: "morpho",
          lenderAddress: principal.holder,
          assetAddress: principal.token,
          feeBps: spec.funding.expectedPremiumBps,
          capacityKey: principal.key,
          capacityRequest: Object.freeze({
            target: principal.token,
            interface: TOKEN_INTERFACE,
            functionName: "balanceOf",
            args: Object.freeze([principal.holder]),
          }),
        }),
      ]);
      continue;
    }
    if (spec.funding?.protocol === "aave-v3") {
      const key = `${spec.funding.poolAddress.toLowerCase()}:${assetAddress.toLowerCase()}`;
      if (!aaveCache.has(key)) {
        aaveCache.set(
          key,
          resolveAaveCandidate({
            provider,
            poolAddress: spec.funding.poolAddress,
            assetAddress,
            feeBps: spec.funding.expectedPremiumBps,
            id: `aave-${assetAddress.toLowerCase()}`,
            blockTag,
          }),
        );
      }
      result.set(spec.id, [await aaveCache.get(key)]);
      continue;
    }
    if (spec.funding?.protocol !== "selector") {
      throw new Error(`unsupported funding protocol ${spec.funding?.protocol}`);
    }
    const configured = spec.funding.candidates;
    if (!Array.isArray(configured) || configured.length === 0) {
      throw new Error(`market ${spec.id} has no selector funding candidates`);
    }
    const candidates = [];
    for (const lender of configured) {
      if (getAddress(lender.assetAddress) !== assetAddress) {
        throw new Error(`funding asset mismatch for ${spec.id}/${lender.id}`);
      }
      if (lender.protocol === "aave-v3") {
        const key = `${lender.lenderAddress.toLowerCase()}:${assetAddress.toLowerCase()}`;
        if (!aaveCache.has(key)) {
          aaveCache.set(
            key,
            resolveAaveCandidate({
              provider,
              poolAddress: lender.lenderAddress,
              assetAddress,
              feeBps: lender.expectedFeeBps,
              id: lender.id,
              blockTag,
            }),
          );
        }
        candidates.push(await aaveCache.get(key));
      } else if (lender.protocol === "uniswap-v3-pool") {
        const key = `${lender.lenderAddress.toLowerCase()}:${assetAddress.toLowerCase()}`;
        if (!v3PoolCache.has(key)) {
          v3PoolCache.set(
            key,
            resolveV3PoolCandidate({
              provider,
              lender,
              assetAddress,
              blockTag,
            }),
          );
        }
        candidates.push(await v3PoolCache.get(key));
      } else if (lender.protocol === "algebra-integral-pool") {
        const key = `${lender.lenderAddress.toLowerCase()}:${assetAddress.toLowerCase()}`;
        if (!algebraPoolCache.has(key)) {
          algebraPoolCache.set(
            key,
            resolveAlgebraPoolCandidate({
              provider,
              lender,
              assetAddress,
              blockTag,
            }),
          );
        }
        candidates.push(await algebraPoolCache.get(key));
      } else {
        if (lender.protocol === "balancer-v2") {
          const key = lender.lenderAddress.toLowerCase();
          if (!validatedBalancer.has(key)) {
            await validateBalancerFee({ provider, lender, blockTag });
            validatedBalancer.add(key);
          }
        }
        candidates.push(fixedCandidate(lender));
      }
    }
    result.set(spec.id, Object.freeze(candidates));
  }
  return result;
}

/** Reads all unique lender capacities in one Multicall3 eth_call. */
export async function readFlashFundingCapacities({
  provider,
  candidatesByMarket,
  blockTag,
  from,
  read = readMulticall3,
  multicallAddress,
}) {
  if (!(candidatesByMarket instanceof Map)) {
    throw new TypeError("candidatesByMarket must be a Map");
  }
  const unique = new Map();
  for (const candidates of candidatesByMarket.values()) {
    for (const candidate of candidates) {
      if (!unique.has(candidate.capacityKey)) {
        unique.set(candidate.capacityKey, candidate);
      }
    }
  }
  if (unique.size === 0) return new Map();
  const entries = [...unique.values()];
  const values = await read({
    provider,
    blockTag,
    from,
    multicallAddress,
    requests: entries.map(({ capacityRequest }) => capacityRequest),
  });
  return new Map(
    entries.map(({ capacityKey }, index) => [
      capacityKey,
      BigInt(values[index][0]),
    ]),
  );
}
