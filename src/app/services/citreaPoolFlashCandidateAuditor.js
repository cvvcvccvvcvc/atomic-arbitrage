import { getAddress } from "ethers";

import { estimateCitreaTransientPoolFlashExecution } from "../../adapters/evm/estimateCitreaTransientPoolFlashExecution.js";
import {
  priceReviewedWrappedNativeExecutionGas,
  supportsReviewedWrappedNativeGasPricing,
} from "../../adapters/evm/priceDirectWrappedNativeExecutionGas.js";
import {
  CITREA_CHAIN_ID,
  CITREA_TOKENS,
  citreaPoolFlashExecutorConfiguration,
  supportsCitreaPoolFlashExecutor,
} from "../../config/markets/citreaReviewMarkets.js";
import { CanonicalPoolFlashCandidateAuditor } from "./canonicalPoolFlashCandidateAuditor.js";

export function supportsCitreaPoolFlashCandidate({ spec, selected }) {
  if (!supportsCitreaPoolFlashExecutor(spec)) return false;
  const lender = spec.funding.candidates[0];
  const expectedStrategyKind = spec.strategy?.kind ?? "direct-deposit";
  const strategyKind = selected?.plan?.strategyKind ?? "direct-deposit";
  return (
    strategyKind === expectedStrategyKind &&
    selected?.funding?.protocol === "algebra-integral-pool" &&
    selected?.funding?.feeBps === 1 &&
    getAddress(selected?.funding?.lenderAddress) ===
      getAddress(lender.lenderAddress) &&
    selected?.route?.id === spec.routes[0].id &&
    supportsReviewedWrappedNativeGasPricing({
      spec,
      wrappedNativeAddress: CITREA_TOKENS.WCBTC.address,
    })
  );
}

/** Read-only exact auditor for immutable Citrea Satsuma two-hop exits. */
export class CitreaPoolFlashCandidateAuditor {
  #auditor;

  constructor(options) {
    this.#auditor = new CanonicalPoolFlashCandidateAuditor({
      ...options,
      configurationForSpec: citreaPoolFlashExecutorConfiguration,
      isCandidateSupported: supportsCitreaPoolFlashCandidate,
      estimate:
        options.estimate ?? estimateCitreaTransientPoolFlashExecution,
      estimateReviewedExecution: true,
      priceNativeCost: (input) =>
        priceReviewedWrappedNativeExecutionGas({
          ...input,
          wrappedNativeAddress: CITREA_TOKENS.WCBTC.address,
          priceMultiplierBps: options.priceMultiplierBps ?? 10_100n,
        }),
    });
  }

  audit(input) {
    if (input?.spec?.chainId !== CITREA_CHAIN_ID) {
      throw new Error("Citrea exact auditor only accepts Citrea markets");
    }
    return this.#auditor.audit(input);
  }

  prepareExecution(input) {
    if (input?.spec?.chainId !== CITREA_CHAIN_ID) {
      throw new Error("Citrea execution auditor only accepts Citrea markets");
    }
    return this.#auditor.prepareExecution(input);
  }
}
