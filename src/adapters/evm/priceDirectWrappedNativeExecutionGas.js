import { getAddress } from "ethers";

import {
  exactInputRoutes,
  quoteExactInputRoute,
} from "../../domain/exactInputRoute.js";

function requirePositiveBigInt(name, value) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive bigint`);
  }
}

function divideRoundingUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

function tokenPair(spec) {
  const depositIndex = spec?.vaultSpec?.expectedDepositTokenIndex;
  if (depositIndex !== 0 && depositIndex !== 1) return null;
  const tokens = [
    getAddress(spec.vaultSpec.token0Address),
    getAddress(spec.vaultSpec.token1Address),
  ];
  return Object.freeze({
    depositToken: tokens[depositIndex],
    pairedToken: tokens[1 - depositIndex],
    settlementToken:
      spec.strategy?.kind === "entry-swap"
        ? tokens[1 - depositIndex]
        : tokens[depositIndex],
  });
}

export function supportsDirectWrappedNativeGasPricing({
  spec,
  selected,
  wrappedNativeAddress,
}) {
  if (selected?.route?.poolIds?.length !== 1) return false;
  const pair = tokenPair(spec);
  if (!pair) return false;
  const wrappedNative = getAddress(wrappedNativeAddress);
  return (
    pair.depositToken === wrappedNative || pair.pairedToken === wrappedNative
  );
}

/** Prices native gas in the token in which the executor realizes profit. */
export async function priceDirectWrappedNativeExecutionGas({
  nativeCostWei,
  spec,
  selected,
  marketView,
  wrappedNativeAddress,
  priceMultiplierBps = 10_100n,
}) {
  requirePositiveBigInt("nativeCostWei", nativeCostWei);
  if (typeof priceMultiplierBps !== "bigint" || priceMultiplierBps < 10_000n) {
    throw new TypeError("priceMultiplierBps must be at least 10000");
  }
  if (
    !supportsDirectWrappedNativeGasPricing({
      spec,
      selected,
      wrappedNativeAddress,
    })
  ) {
    throw new Error(
      `market ${spec?.id ?? "unknown"} has no reviewed direct gas-pricing route`,
    );
  }
  const pair = tokenPair(spec);
  const wrappedNative = getAddress(wrappedNativeAddress);
  let settlementTokenCost = nativeCostWei;
  if (pair.settlementToken !== wrappedNative) {
    if (!marketView || typeof marketView.quoteExactInput !== "function") {
      throw new TypeError("marketView must quote exact-input routes");
    }
    const quote = await marketView.quoteExactInput(
      selected.route.id,
      wrappedNative,
      nativeCostWei,
    );
    if (typeof quote?.amountOut !== "bigint" || quote.amountOut <= 0n) {
      throw new Error(`market ${spec.id} returned an invalid gas quote`);
    }
    settlementTokenCost = quote.amountOut;
  }
  return divideRoundingUp(
    settlementTokenCost * priceMultiplierBps,
    10_000n,
  );
}

export function supportsReviewedWrappedNativeGasPricing({
  spec,
  wrappedNativeAddress,
}) {
  const pair = tokenPair(spec);
  if (!pair) return false;
  const wrappedNative = getAddress(wrappedNativeAddress);
  if (pair.settlementToken === wrappedNative) return true;
  const route = spec?.gasPriceRoute;
  return (
    Array.isArray(route?.poolIds) &&
    route.poolIds.length > 0 &&
    Array.isArray(route?.tokenPath) &&
    route.tokenPath.length === route.poolIds.length + 1 &&
    getAddress(route.tokenPath[0]) === wrappedNative &&
    getAddress(route.tokenPath.at(-1)) === pair.settlementToken
  );
}

/** Prices native gas through a separate reviewed local route when the exit
 * itself does not contain wrapped native. No additional RPC is made here. */
export async function priceReviewedWrappedNativeExecutionGas({
  nativeCostWei,
  spec,
  marketView,
  wrappedNativeAddress,
  priceMultiplierBps = 10_100n,
}) {
  requirePositiveBigInt("nativeCostWei", nativeCostWei);
  if (typeof priceMultiplierBps !== "bigint" || priceMultiplierBps < 10_000n) {
    throw new TypeError("priceMultiplierBps must be at least 10000");
  }
  if (!supportsReviewedWrappedNativeGasPricing({ spec, wrappedNativeAddress })) {
    throw new Error(
      `market ${spec?.id ?? "unknown"} has no reviewed gas-pricing route`,
    );
  }
  const pair = tokenPair(spec);
  const wrappedNative = getAddress(wrappedNativeAddress);
  let settlementTokenCost = nativeCostWei;
  if (pair.settlementToken !== wrappedNative) {
    if (
      !marketView ||
      !Array.isArray(marketView.pools) ||
      typeof marketView.quotePoolExactInput !== "function"
    ) {
      throw new TypeError("marketView must quote reviewed gas-pricing pools");
    }
    const [route] = exactInputRoutes({
      routes: [spec.gasPriceRoute],
      pools: marketView.pools,
      tokenInAddress: wrappedNative,
      tokenOutAddress: pair.settlementToken,
    });
    const quote = await quoteExactInputRoute({
      route,
      tokenInAddress: wrappedNative,
      amountIn: nativeCostWei,
      quotePoolExactInput: marketView.quotePoolExactInput,
    });
    if (typeof quote?.amountOut !== "bigint" || quote.amountOut <= 0n) {
      throw new Error(`market ${spec.id} returned an invalid gas quote`);
    }
    settlementTokenCost = quote.amountOut;
  }
  return divideRoundingUp(
    settlementTokenCost * priceMultiplierBps,
    10_000n,
  );
}
