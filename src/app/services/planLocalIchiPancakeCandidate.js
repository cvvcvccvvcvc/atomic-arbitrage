import { formatUnits } from "ethers";

import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import {
  optimizeIchiDeposit,
  optimizeIchiToken1Deposit,
} from "../../domain/ichiDepositOptimizer.js";
import { optimizeIchiEntrySwapPrincipal } from "../../domain/ichiEntrySwapOptimizer.js";
import { optimizeTwoPoolSplit } from "../../domain/twoPoolSplitOptimizer.js";

const SHARE_SCALE = 1_000_000n;

function requireMarketView(view) {
  if (
    !view ||
    !view.vaultSnapshot ||
    !Array.isArray(view.pools) ||
    typeof view.quoteExactInput !== "function"
  ) {
    throw new TypeError("marketView is not a coherent ICHI exit-market view");
  }
  return view;
}

function pool(view, poolId) {
  const candidate = view.pools.find(({ id }) => id === poolId);
  if (!candidate) throw new Error(`market view has no pool ${poolId}`);
  return candidate;
}

function positionAmounts(position, sqrtPriceX96) {
  const principal = amountsForConcentratedLiquidity(
    sqrtPriceX96,
    sqrtRatioAtTick(position.tickLower),
    sqrtRatioAtTick(position.tickUpper),
    position.liquidity,
  );
  return Object.freeze({
    amount0: principal.amount0 + position.tokensOwed0,
    amount1: principal.amount1 + position.tokensOwed1,
  });
}

export function localIchiPancakeFingerprint(marketView, poolId = "pancake") {
  const view = requireMarketView(marketView);
  const pancake = pool(view, poolId);
  const vault = view.vaultSnapshot;
  const base = positionAmounts(vault.basePosition, vault.sqrtPriceX96);
  const limit = positionAmounts(vault.limitPosition, vault.sqrtPriceX96);
  return Object.freeze({
    vaultTotalWETH: vault.total0,
    vaultTotalUSDC: vault.total1,
    vaultDepositLimitUSDC: vault.deposit1Max,
    vaultTotalSupply: vault.totalSupply,
    vaultBaseLiquidity: vault.basePosition.liquidity,
    vaultBaseWETH: base.amount0,
    vaultBaseUSDC: base.amount1,
    vaultLimitLiquidity: vault.limitPosition.liquidity,
    vaultLimitWETH: limit.amount0,
    vaultLimitUSDC: limit.amount1,
    sourceSqrtPriceX96: vault.sqrtPriceX96,
    sourceTick: vault.spotTick,
    sourceTwapTick: vault.twapTick,
    sourceAuxTwapTick: vault.auxTwapTick,
    sourcePriceTimestamp: vault.sourcePriceTimestamp ?? null,
    vaultHysteresis: vault.hysteresis ?? null,
    vaultFreeWETH: vault.free0,
    vaultFreeUSDC: vault.free1,
    pancakeSqrtPriceX96: pancake.sqrtPriceX96,
    pancakeTick: pancake.tick,
    pancakeLiquidity: pancake.liquidity,
  });
}

export function localIchiExitFingerprint(marketView, poolId) {
  const view = requireMarketView(marketView);
  const route = view.exitRoutes?.find(({ id }) => id === poolId) ?? {
    id: poolId,
    poolIds: [poolId],
  };
  if (!Array.isArray(route.poolIds) || route.poolIds.length === 0) {
    throw new Error(`market view has no route ${poolId}`);
  }
  const exitPools = route.poolIds.map((id) => pool(view, id));
  const vault = view.vaultSnapshot;
  const base = positionAmounts(vault.basePosition, vault.sqrtPriceX96);
  const limit = positionAmounts(vault.limitPosition, vault.sqrtPriceX96);
  const poolState = (exitPool) =>
    exitPool.model === "volatile-constant-product" ||
    exitPool.model === "solidly-stable"
      ? {
          model: exitPool.model,
          reserve0: exitPool.reserve0,
          reserve1: exitPool.reserve1,
        }
      : exitPool.model === "balancer-weighted" ||
          exitPool.model === "balancer-gyro-eclp"
        ? {
            model: exitPool.model,
            balance0: exitPool.balance0,
            balance1: exitPool.balance1,
            ...(exitPool.model === "balancer-gyro-eclp"
              ? {
                  tokenRate0: exitPool.tokenRate0,
                  tokenRate1: exitPool.tokenRate1,
                }
              : {}),
          }
        : {
            model: exitPool.model ?? "concentrated-liquidity",
            sqrtPriceX96: exitPool.sqrtPriceX96,
            tick: exitPool.tick,
            liquidity: exitPool.liquidity,
          };
  const common = {
    vaultTotal0: vault.total0,
    vaultTotal1: vault.total1,
    vaultDeposit0Max: vault.deposit0Max,
    vaultDeposit1Max: vault.deposit1Max,
    vaultDepositTokenIndex: vault.depositTokenIndex ?? 1,
    vaultTotalSupply: vault.totalSupply,
    vaultBaseLiquidity: vault.basePosition.liquidity,
    vaultBase0: base.amount0,
    vaultBase1: base.amount1,
    vaultLimitLiquidity: vault.limitPosition.liquidity,
    vaultLimit0: limit.amount0,
    vaultLimit1: limit.amount1,
    sourceSqrtPriceX96: vault.sqrtPriceX96,
    sourceTick: vault.spotTick,
    sourceTwapTick: vault.twapTick,
    sourceAuxTwapTick: vault.auxTwapTick,
    sourcePriceTimestamp: vault.sourcePriceTimestamp ?? null,
    vaultHysteresis: vault.hysteresis ?? null,
    vaultFree0: vault.free0,
    vaultFree1: vault.free1,
    exitRouteId: route.id,
    exitRouteFeePips: Object.freeze(exitPools.map(({ feePips }) => feePips)),
    exitRouteTransferFeePips: Object.freeze(
      exitPools.map(({ inputTransferFeePips = 0 }) => inputTransferFeePips),
    ),
  };
  if (exitPools.length === 1) {
    const [exitPool] = exitPools;
    const state = poolState(exitPool);
    return Object.freeze({
      ...common,
      exitPoolId: exitPool.id,
      exitFeePips: exitPool.feePips,
      exitTransferFeePips: exitPool.inputTransferFeePips ?? 0,
      exitModel: state.model,
      ...(state.model === "volatile-constant-product" ||
      state.model === "solidly-stable"
        ? {
            exitReserve0: state.reserve0,
            exitReserve1: state.reserve1,
          }
        : state.model === "balancer-weighted" ||
            state.model === "balancer-gyro-eclp"
          ? {
              exitBalance0: state.balance0,
              exitBalance1: state.balance1,
              ...(state.model === "balancer-gyro-eclp"
                ? {
                    exitTokenRate0: state.tokenRate0,
                    exitTokenRate1: state.tokenRate1,
                  }
                : {}),
            }
          : {
              exitSqrtPriceX96: state.sqrtPriceX96,
              exitTick: state.tick,
              exitLiquidity: state.liquidity,
            }),
    });
  }
  return Object.freeze({
    ...common,
    exitFeePips: null,
    exitRoutePools: Object.freeze(
      exitPools.map((exitPool) =>
        Object.freeze({
          id: exitPool.id,
          feePips: exitPool.feePips,
          ...poolState(exitPool),
        }),
      ),
    ),
  });
}

export function localIchiParallelExitFingerprint(
  marketView,
  splitId,
  primaryPoolId,
  secondaryPoolId,
) {
  const primary = localIchiExitFingerprint(marketView, primaryPoolId);
  const secondary = localIchiExitFingerprint(marketView, secondaryPoolId);
  return Object.freeze({
    ...primary,
    exitRouteId: splitId,
    exitPoolId: null,
    exitFeePips: null,
    exitRouteFeePips: Object.freeze([
      primary.exitFeePips,
      secondary.exitFeePips,
    ]),
    exitRoutePools: Object.freeze([
      Object.freeze({
        id: primaryPoolId,
        feePips: primary.exitFeePips,
      }),
      Object.freeze({
        id: secondaryPoolId,
        feePips: secondary.exitFeePips,
      }),
    ]),
  });
}

/** Selects one executable single-sided ICHI candidate without RPC calls. */
export async function planLocalIchiExitCandidate({
  marketView,
  depositTokenIndex = marketView?.vaultSnapshot?.depositTokenIndex ?? 1,
  minimumDeposit,
  maximumDeposit,
  depositResolution,
  minimumNetProfit = 0n,
  fixedCostDepositToken = 0n,
  proportionalCostBps = 0,
  poolId,
  quoteCapacityFromError = null,
  now = () => performance.now(),
  optimize = optimizeIchiDeposit,
}) {
  const view = requireMarketView(marketView);
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError("depositTokenIndex must be 0 or 1");
  }
  if (typeof poolId !== "string" || poolId.length === 0) {
    throw new TypeError("poolId is required");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (typeof optimize !== "function") {
    throw new TypeError("optimize must be a function");
  }
  const snapshot = view.vaultSnapshot;
  const pairedTokenAddress =
    depositTokenIndex === 0 ? snapshot.token1 : snapshot.token0;
  const depositTokenDecimals =
    depositTokenIndex === 0 ? snapshot.token0Decimals : snapshot.token1Decimals;
  const startedAtMs = now();
  const optimization = await optimize({
    vaultSnapshot: snapshot,
    depositTokenIndex,
    quotePairedTokenExit: async (amountIn) =>
      (await view.quoteExactInput(poolId, pairedTokenAddress, amountIn))
        .amountOut,
    minimumDeposit,
    maximumDeposit,
    depositResolution,
    fixedCostDepositToken,
    proportionalCostBps,
    minimumNetProfit,
    quoteCapacityFromError,
  });
  const optimum = optimization.optimum;
  if (!optimum || typeof optimum.depositAmount !== "bigint") {
    throw new Error("local optimizer returned no candidate");
  }
  return Object.freeze({
    candidate: Object.freeze({
      display: formatUnits(optimum.depositAmount, depositTokenDecimals),
      amount: optimum.depositAmount,
    }),
    depositTokenIndex,
    pairedTokenAddress,
    locallyProfitable: optimization.selected !== null,
    localGrossProfitBaseUnits: optimum.grossProfit,
    localEstimatedCostBaseUnits: optimum.totalCostDepositToken,
    localNetProfitBaseUnits: optimum.netProfit,
    pairedTokenSoldBaseUnits: optimum.pairedAmount,
    swapOutputBaseUnits: optimum.exitAmount,
    quoteCalls: optimization.quoteCalls,
    evaluatedCandidates: optimization.evaluatedCandidates,
    effectiveMaximumDepositBaseUnits: optimization.boundedMaximum,
    quoteCapacityLimited: optimization.quoteCapacityLimited ?? false,
    quoteCapacityFailures: optimization.quoteCapacityFailures ?? 0,
    plannerLatencyMs: Number((now() - startedAtMs).toFixed(3)),
    marketFingerprint: localIchiExitFingerprint(view, poolId),
  });
}

/** Selects a paired-principal entry-swap cycle on one isolated pool session. */
export async function planLocalIchiEntrySwapCandidate({
  marketView,
  depositTokenIndex = marketView?.vaultSnapshot?.depositTokenIndex ?? 1,
  minimumPrincipal,
  maximumPrincipal,
  principalResolution,
  minimumNetProfit = 1n,
  fixedCostPrincipal = 0n,
  proportionalCostBps = 0,
  poolId,
  quoteCapacityFromError = null,
  now = () => performance.now(),
  optimize = optimizeIchiEntrySwapPrincipal,
}) {
  const view = requireMarketView(marketView);
  if (typeof view.createQuoteSession !== "function") {
    throw new TypeError("marketView must support sequential quote sessions");
  }
  if (depositTokenIndex !== 0 && depositTokenIndex !== 1) {
    throw new TypeError("depositTokenIndex must be 0 or 1");
  }
  if (typeof poolId !== "string" || poolId.length === 0) {
    throw new TypeError("poolId is required");
  }
  const snapshot = view.vaultSnapshot;
  const principalTokenIndex = 1 - depositTokenIndex;
  const principalTokenAddress =
    principalTokenIndex === 0 ? snapshot.token0 : snapshot.token1;
  const principalTokenDecimals =
    principalTokenIndex === 0
      ? snapshot.token0Decimals
      : snapshot.token1Decimals;
  const depositTokenDecimals =
    depositTokenIndex === 0
      ? snapshot.token0Decimals
      : snapshot.token1Decimals;
  const startedAtMs = now();
  const optimization = await optimize({
    vaultSnapshot: snapshot,
    depositTokenIndex,
    routeId: poolId,
    createQuoteSession: () => view.createQuoteSession(),
    minimumPrincipal,
    maximumPrincipal,
    principalResolution,
    fixedCostPrincipal,
    proportionalCostBps,
    minimumNetProfit,
    quoteCapacityFromError,
  });
  const optimum = optimization.optimum;
  if (!optimum || typeof optimum.principalAmount !== "bigint") {
    throw new Error("entry-swap optimizer returned no candidate");
  }
  return Object.freeze({
    strategyKind: "entry-swap",
    candidate: Object.freeze({
      display: formatUnits(optimum.depositAmount, depositTokenDecimals),
      amount: optimum.depositAmount,
    }),
    principal: Object.freeze({
      display: formatUnits(optimum.principalAmount, principalTokenDecimals),
      amount: optimum.principalAmount,
    }),
    depositTokenIndex,
    principalTokenAddress,
    locallyProfitable: optimization.selected !== null,
    localGrossProfitBaseUnits: optimum.grossProfit,
    localEstimatedCostBaseUnits: optimum.totalCostPrincipal,
    localNetProfitBaseUnits: optimum.netProfit,
    entrySwapInputBaseUnits: optimum.principalAmount,
    entrySwapOutputBaseUnits: optimum.depositAmount,
    returnedPrincipalBaseUnits: optimum.returnedPrincipalAmount,
    residualDepositSoldBaseUnits: optimum.returnedDepositAmount,
    residualSwapOutputBaseUnits: optimum.residualPrincipalAmount,
    quoteCalls: optimization.quoteCalls,
    evaluatedCandidates: optimization.evaluatedCandidates,
    effectiveMaximumPrincipalBaseUnits: optimization.boundedMaximum,
    quoteCapacityLimited: optimization.quoteCapacityLimited,
    quoteCapacityFailures: 0,
    plannerLatencyMs: Number((now() - startedAtMs).toFixed(3)),
    marketFingerprint: Object.freeze({
      ...localIchiExitFingerprint(view, poolId),
      strategyKind: "entry-swap",
      principalTokenAddress,
    }),
  });
}

/** Selects a deposit and an executable millionths split across two direct exits. */
export async function planLocalIchiParallelExitCandidate({
  marketView,
  depositTokenIndex = marketView?.vaultSnapshot?.depositTokenIndex ?? 1,
  minimumDeposit,
  maximumDeposit,
  depositResolution,
  minimumNetProfit = 0n,
  fixedCostDepositToken = 0n,
  proportionalCostBps = 0,
  splitId,
  primaryPoolId,
  secondaryPoolId,
  minimumSplitImprovement = 0n,
  quoteCapacityFromError = null,
  now = () => performance.now(),
  optimize = optimizeIchiDeposit,
  optimizeSplit = optimizeTwoPoolSplit,
}) {
  const view = requireMarketView(marketView);
  if (typeof splitId !== "string" || splitId.length === 0) {
    throw new TypeError("splitId is required");
  }
  if (
    typeof primaryPoolId !== "string" ||
    primaryPoolId.length === 0 ||
    typeof secondaryPoolId !== "string" ||
    secondaryPoolId.length === 0 ||
    primaryPoolId === secondaryPoolId
  ) {
    throw new TypeError("two distinct split pool ids are required");
  }
  if (typeof minimumSplitImprovement !== "bigint" || minimumSplitImprovement < 0n) {
    throw new TypeError("minimumSplitImprovement must be a non-negative bigint");
  }
  const snapshot = view.vaultSnapshot;
  const pairedTokenAddress =
    depositTokenIndex === 0 ? snapshot.token1 : snapshot.token0;
  const depositTokenDecimals =
    depositTokenIndex === 0 ? snapshot.token0Decimals : snapshot.token1Decimals;
  const startedAtMs = now();
  const splitCache = new Map();
  let splitQuoteCalls = 0;

  const quotePool = async (poolId, amountIn) => {
    if (amountIn === 0n) return 0n;
    splitQuoteCalls += 1;
    return (await view.quoteExactInput(poolId, pairedTokenAddress, amountIn))
      .amountOut;
  };
  const quoteSplit = async (totalInput) => {
    const key = totalInput.toString();
    if (splitCache.has(key)) return splitCache.get(key);
    if (totalInput === 0n) {
      const empty = Object.freeze({
        amountOut: 0n,
        primaryAmount: 0n,
        secondaryAmount: 0n,
        primarySharePpm: 1_000_000,
        splitAccepted: false,
        improvement: 0n,
      });
      splitCache.set(key, empty);
      return empty;
    }
    const inputResolution =
      totalInput > SHARE_SCALE ? totalInput / SHARE_SCALE : 1n;
    const optimized = await optimizeSplit({
      totalInput,
      quoteA: (amount) => quotePool(primaryPoolId, amount),
      quoteB: (amount) => quotePool(secondaryPoolId, amount),
      inputResolution,
      minimumSplitImprovement,
    });
    const selected = optimized.selected;
    let primarySharePpm = Number(
      (selected.amountA * SHARE_SCALE) / totalInput,
    );
    if (selected.amountA === totalInput) primarySharePpm = 1_000_000;
    const primaryAmount =
      (totalInput * BigInt(primarySharePpm)) / SHARE_SCALE;
    const secondaryAmount = totalInput - primaryAmount;
    const [primaryOutput, secondaryOutput] = await Promise.all([
      quotePool(primaryPoolId, primaryAmount),
      quotePool(secondaryPoolId, secondaryAmount),
    ]);
    const amountOut = primaryOutput + secondaryOutput;
    const executableImprovement = amountOut - optimized.baseline.totalOutput;
    const useSplit =
      primaryAmount > 0n &&
      secondaryAmount > 0n &&
      executableImprovement > 0n &&
      executableImprovement >= minimumSplitImprovement;
    const final = useSplit
      ? Object.freeze({
          amountOut,
          primaryAmount,
          secondaryAmount,
          primarySharePpm,
          splitAccepted: true,
          improvement: executableImprovement,
        })
      : Object.freeze({
          amountOut: optimized.baseline.totalOutput,
          primaryAmount: optimized.baseline.amountA,
          secondaryAmount: optimized.baseline.amountB,
          primarySharePpm:
            optimized.baseline.amountA === totalInput ? 1_000_000 : 0,
          splitAccepted: false,
          improvement: 0n,
        });
    splitCache.set(key, final);
    return final;
  };

  const optimization = await optimize({
    vaultSnapshot: snapshot,
    depositTokenIndex,
    quotePairedTokenExit: async (amountIn) => (await quoteSplit(amountIn)).amountOut,
    minimumDeposit,
    maximumDeposit,
    depositResolution,
    fixedCostDepositToken,
    proportionalCostBps,
    minimumNetProfit,
    quoteCapacityFromError,
  });
  const optimum = optimization.optimum;
  if (!optimum || typeof optimum.depositAmount !== "bigint") {
    throw new Error("local optimizer returned no candidate");
  }
  const selectedSplit = await quoteSplit(optimum.pairedAmount);
  return Object.freeze({
    candidate: Object.freeze({
      display: formatUnits(optimum.depositAmount, depositTokenDecimals),
      amount: optimum.depositAmount,
    }),
    depositTokenIndex,
    pairedTokenAddress,
    locallyProfitable:
      optimization.selected !== null && selectedSplit.splitAccepted,
    localGrossProfitBaseUnits: optimum.grossProfit,
    localEstimatedCostBaseUnits: optimum.totalCostDepositToken,
    localNetProfitBaseUnits: optimum.netProfit,
    pairedTokenSoldBaseUnits: optimum.pairedAmount,
    swapOutputBaseUnits: optimum.exitAmount,
    primarySharePpm: selectedSplit.primarySharePpm,
    primaryAmountBaseUnits: selectedSplit.primaryAmount,
    secondaryAmountBaseUnits: selectedSplit.secondaryAmount,
    splitAccepted: selectedSplit.splitAccepted,
    splitImprovementBaseUnits: selectedSplit.improvement,
    quoteCalls: splitQuoteCalls,
    evaluatedCandidates: optimization.evaluatedCandidates,
    effectiveMaximumDepositBaseUnits: optimization.boundedMaximum,
    quoteCapacityLimited: optimization.quoteCapacityLimited ?? false,
    quoteCapacityFailures: optimization.quoteCapacityFailures ?? 0,
    plannerLatencyMs: Number((now() - startedAtMs).toFixed(3)),
    marketFingerprint: localIchiParallelExitFingerprint(
      view,
      splitId,
      primaryPoolId,
      secondaryPoolId,
    ),
  });
}

/** Selects one Pancake-executable candidate without any RPC calls. */
export async function planLocalIchiPancakeCandidate({
  marketView,
  token0Address,
  minimumDeposit,
  maximumDeposit,
  depositResolution,
  minimumGrossProfit = 0n,
  fixedCostToken1 = 0n,
  proportionalCostBps = 0,
  poolId = "pancake",
  now = () => performance.now(),
  optimize = optimizeIchiToken1Deposit,
}) {
  const view = requireMarketView(marketView);
  if (typeof token0Address !== "string" || token0Address.length === 0) {
    throw new TypeError("token0Address is required");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (typeof optimize !== "function") {
    throw new TypeError("optimize must be a function");
  }
  const startedAtMs = now();
  const optimization = await optimize({
    vaultSnapshot: view.vaultSnapshot,
    quoteToken0Exit: async (amountIn) =>
      (await view.quoteExactInput(poolId, token0Address, amountIn)).amountOut,
    minimumDeposit,
    maximumDeposit,
    depositResolution,
    fixedCostToken1,
    proportionalCostBps,
    minimumNetProfit: minimumGrossProfit,
  });
  const optimum = optimization.optimum;
  if (!optimum || typeof optimum.deposit1 !== "bigint") {
    throw new Error("local optimizer returned no candidate");
  }
  return Object.freeze({
    candidate: Object.freeze({
      display: formatUnits(
        optimum.deposit1,
        view.vaultSnapshot.token1Decimals ?? 6,
      ),
      amount: optimum.deposit1,
    }),
    locallyProfitable: optimization.selected !== null,
    localGrossProfitBaseUnits: optimum.grossProfit,
    localEstimatedCostBaseUnits: optimum.totalCostToken1,
    localNetProfitBaseUnits: optimum.netProfit,
    localWethSoldBaseUnits: optimum.vaultExit.amount0,
    localSwapOutputBaseUnits: optimum.exitAmount1,
    quoteCalls: optimization.quoteCalls,
    evaluatedCandidates: optimization.evaluatedCandidates,
    plannerLatencyMs: Number((now() - startedAtMs).toFixed(3)),
    marketFingerprint: localIchiPancakeFingerprint(view, poolId),
  });
}
