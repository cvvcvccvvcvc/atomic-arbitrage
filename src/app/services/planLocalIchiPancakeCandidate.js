import { formatUnits } from "ethers";

import {
  amountsForConcentratedLiquidity,
  sqrtRatioAtTick,
} from "../../domain/concentratedLiquidity.js";
import { optimizeIchiToken1Deposit } from "../../domain/ichiDepositOptimizer.js";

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
    vaultFreeWETH: vault.free0,
    vaultFreeUSDC: vault.free1,
    pancakeSqrtPriceX96: pancake.sqrtPriceX96,
    pancakeTick: pancake.tick,
    pancakeLiquidity: pancake.liquidity,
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
