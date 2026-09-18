import { getAddress } from "ethers";

import {
  priceDirectWrappedNativeExecutionGas,
  priceReviewedWrappedNativeExecutionGas,
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../../adapters/evm/priceDirectWrappedNativeExecutionGas.js";
import {
  BSC_CHAIN_ID,
  BSC_TOKENS,
  bscPoolFlashExitBindings,
  bscPoolFlashExecutorConfiguration,
  supportsBscPoolFlashExecutor,
} from "../../config/markets/bscReviewMarkets.js";
import { CanonicalPoolFlashCandidateAuditor } from "./canonicalPoolFlashCandidateAuditor.js";

export function supportsBscPoolFlashCandidate({ spec, selected }) {
  if (!supportsBscPoolFlashExecutor(spec)) return false;
  const funding = selected?.funding;
  const routePools = selected?.route?.poolIds;
  return (
    typeof funding?.lenderAddress === "string" &&
    funding?.protocol === "aave-v3" &&
    funding?.feeBps === spec.funding.expectedPremiumBps &&
    getAddress(funding?.lenderAddress) === getAddress(spec.funding.poolAddress) &&
    selected?.plan?.strategyKind !== "entry-swap" &&
    Array.isArray(routePools) &&
    routePools.length === 1 &&
    bscPoolFlashExitBindings(spec).some(({ id }) => id === routePools[0]) &&
    (supportsDirectWrappedNativeGasPricing({
      spec,
      selected,
      wrappedNativeAddress: BSC_TOKENS.WBNB.address,
    }) ||
      supportsReviewedWrappedNativeGasPricing({
        spec,
        wrappedNativeAddress: BSC_TOKENS.WBNB.address,
      }))
  );
}

/** Read-only exact auditor for reviewed BSC Aave/Pancake routes. */
export class BscPoolFlashCandidateAuditor {
  #auditor;

  constructor(options) {
    this.#auditor = new CanonicalPoolFlashCandidateAuditor({
      ...options,
      configurationForSpec: bscPoolFlashExecutorConfiguration,
      isCandidateSupported: supportsBscPoolFlashCandidate,
      priceNativeCost: (input) => {
        const common = {
          ...input,
          wrappedNativeAddress: BSC_TOKENS.WBNB.address,
          priceMultiplierBps: options.priceMultiplierBps ?? 10_100n,
        };
        return supportsDirectWrappedNativeGasPricing({
          spec: input.spec,
          selected: input.selected,
          wrappedNativeAddress: BSC_TOKENS.WBNB.address,
        })
          ? priceDirectWrappedNativeExecutionGas(common)
          : priceReviewedWrappedNativeExecutionGas(common);
      },
    });
  }

  audit(input) {
    if (input?.spec?.chainId !== BSC_CHAIN_ID) {
      throw new Error("BSC exact auditor only accepts BSC markets");
    }
    return this.#auditor.audit(input);
  }

  prepareExecution(input) {
    if (input?.spec?.chainId !== BSC_CHAIN_ID) {
      throw new Error("BSC execution auditor only accepts BSC markets");
    }
    return this.#auditor.prepareExecution(input);
  }
}
