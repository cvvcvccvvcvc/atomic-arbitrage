import { getAddress } from "ethers";

import { supportsOpStackExecutionGasPricing } from "../../adapters/evm/priceOpStackExecutionGas.js";
import {
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../../adapters/evm/priceDirectWrappedNativeExecutionGas.js";
import {
  MORPHO_V3_EXECUTOR_BINDINGS,
  morphoV3ExecutorArtifactName,
  morphoV3ExecutorConfiguration,
} from "../../config/morphoV3ExecutorBindings.js";
import {
  BSC_REVIEW_MARKETS,
  BSC_TOKENS,
  bscPoolFlashExecutorConfiguration,
  supportsBscPoolFlashExecutor,
} from "../../config/markets/bscReviewMarkets.js";
import {
  CITREA_REVIEW_MARKETS,
  CITREA_TOKENS,
  citreaPoolFlashExecutorConfiguration,
  supportsCitreaPoolFlashExecutor,
} from "../../config/markets/citreaReviewMarkets.js";
import {
  FLARE_REVIEW_MARKETS,
  flareExecutorConfiguration,
} from "../../config/markets/flareReviewMarkets.js";
import { CANONICAL_SHADOW_MARKETS } from "../../config/markets/index.js";
import {
  INK_REVIEW_MARKETS,
  INK_TOKENS,
  inkPoolFlashExecutorConfiguration,
  supportsInkPoolFlashExecutor,
} from "../../config/markets/inkReviewMarkets.js";
import {
  SONIC_REVIEW_MARKETS,
  SONIC_TOKENS,
  sonicPoolFlashExitBindings,
  sonicPoolFlashExecutorConfiguration,
  supportsSonicPoolFlashExecutor,
} from "../../config/markets/sonicReviewMarkets.js";

const POOL_FLASH_ARTIFACT = "AtomicIchiPoolFlashExecutor";
const WRAPPED_NATIVE_BY_CHAIN = Object.freeze({
  1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  999: "0x5555555555555555555555555555555555555555",
});

function directRoute(spec, poolId = null) {
  const route = spec.routes.find(
    ({ poolIds }) =>
      poolIds.length === 1 && (poolId === null || poolIds[0] === poolId),
  );
  if (!route) throw new Error(`market ${spec.id} has no reviewed direct route`);
  return route;
}

function morphoPlans() {
  return MORPHO_V3_EXECUTOR_BINDINGS.flatMap((binding) => {
    const spec = CANONICAL_SHADOW_MARKETS[binding.marketId];
    if (!spec) throw new Error(`missing market ${binding.marketId}`);
    const selected = Object.freeze({
      route: Object.freeze({
        id: binding.routeId,
        poolIds: binding.poolIds,
      }),
      funding: Object.freeze({
        id: "morpho",
        protocol: "morpho",
        feeBps: 0,
        lenderAddress: binding.morphoAddress,
      }),
    });
    const gasReady = spec.chainId === 8453
      ? supportsOpStackExecutionGasPricing({ spec, selected })
      : supportsDirectWrappedNativeGasPricing({
          spec,
          selected,
          wrappedNativeAddress: WRAPPED_NATIVE_BY_CHAIN[spec.chainId],
        }) ||
        supportsReviewedWrappedNativeGasPricing({
          spec,
          wrappedNativeAddress: WRAPPED_NATIVE_BY_CHAIN[spec.chainId],
        });
    if (!gasReady) return [];
    return [
      Object.freeze({
        chainId: spec.chainId,
        marketId: spec.id,
        artifactName: morphoV3ExecutorArtifactName({ spec, selected }),
        configuration: morphoV3ExecutorConfiguration({ spec, selected }),
      }),
    ];
  });
}

function bscPlans() {
  return BSC_REVIEW_MARKETS.filter(supportsBscPoolFlashExecutor).flatMap(
    (spec) => {
      const route = directRoute(spec);
      const selected = { route };
      if (
        !supportsDirectWrappedNativeGasPricing({
          spec,
          selected,
          wrappedNativeAddress: BSC_TOKENS.WBNB.address,
        }) &&
        !supportsReviewedWrappedNativeGasPricing({
          spec,
          wrappedNativeAddress: BSC_TOKENS.WBNB.address,
        })
      ) return [];
      return [
        Object.freeze({
          chainId: spec.chainId,
          marketId: spec.id,
          artifactName: POOL_FLASH_ARTIFACT,
          configuration: bscPoolFlashExecutorConfiguration(spec),
          selectedRouteId: selected.route.id,
        }),
      ];
    },
  );
}

function sonicPlans() {
  return SONIC_REVIEW_MARKETS.filter(supportsSonicPoolFlashExecutor).flatMap(
    (spec) => {
      const exits = sonicPoolFlashExitBindings(spec);
      const route = spec.routes.find(
        ({ poolIds }) =>
          poolIds.length === exits.length &&
          poolIds.every((poolId, index) => poolId === exits[index].id),
      );
      if (!route) {
        throw new Error(`market ${spec.id} has no reviewed executor route`);
      }
      const selected = { route };
      if (
        !supportsDirectWrappedNativeGasPricing({
          spec,
          selected,
          wrappedNativeAddress: SONIC_TOKENS.wS.address,
        }) &&
        !supportsReviewedWrappedNativeGasPricing({
          spec,
          wrappedNativeAddress: SONIC_TOKENS.wS.address,
        })
      ) return [];
      return [
        Object.freeze({
          chainId: spec.chainId,
          marketId: spec.id,
          artifactName: POOL_FLASH_ARTIFACT,
          configuration: sonicPoolFlashExecutorConfiguration(spec),
          selectedRouteId: route.id,
        }),
      ];
    },
  );
}

function flarePlans() {
  return FLARE_REVIEW_MARKETS.map((spec) =>
    Object.freeze({
      chainId: spec.chainId,
      marketId: spec.id,
      artifactName: POOL_FLASH_ARTIFACT,
      configuration: flareExecutorConfiguration(spec),
    }),
  );
}

function citreaPlans() {
  return CITREA_REVIEW_MARKETS.filter(supportsCitreaPoolFlashExecutor).flatMap(
    (spec) => {
      if (
        !supportsReviewedWrappedNativeGasPricing({
          spec,
          wrappedNativeAddress: CITREA_TOKENS.WCBTC.address,
        })
      ) return [];
      return [
        Object.freeze({
          chainId: spec.chainId,
          marketId: spec.id,
          artifactName: POOL_FLASH_ARTIFACT,
          configuration: citreaPoolFlashExecutorConfiguration(spec),
          selectedRouteId: spec.routes[0].id,
        }),
      ];
    },
  );
}

function inkPlans() {
  return INK_REVIEW_MARKETS.filter(supportsInkPoolFlashExecutor).flatMap(
    (spec) => {
      const route = directRoute(spec);
      const selected = { route };
      if (
        !supportsDirectWrappedNativeGasPricing({
          spec,
          selected,
          wrappedNativeAddress: INK_TOKENS.WETH.address,
        }) &&
        !supportsReviewedWrappedNativeGasPricing({
          spec,
          wrappedNativeAddress: INK_TOKENS.WETH.address,
        })
      ) return [];
      return [
        Object.freeze({
          chainId: spec.chainId,
          marketId: spec.id,
          artifactName: POOL_FLASH_ARTIFACT,
          configuration: inkPoolFlashExecutorConfiguration(spec),
          selectedRouteId: route.id,
        }),
      ];
    },
  );
}

const PLANS = Object.freeze([
  ...morphoPlans(),
  ...bscPlans(),
  ...sonicPlans(),
  ...flarePlans(),
  ...citreaPlans(),
  ...inkPlans(),
]);

export function reviewedExecutorDeploymentPlans(chainId) {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new TypeError("chainId must be a positive safe integer");
  }
  return Object.freeze(PLANS.filter((plan) => plan.chainId === chainId));
}

export const REVIEWED_EXECUTOR_DEPLOYMENT_PLANS = PLANS;
