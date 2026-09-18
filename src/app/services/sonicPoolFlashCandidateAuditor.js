import { getAddress } from "ethers";

import {
  priceDirectWrappedNativeExecutionGas,
  priceReviewedWrappedNativeExecutionGas,
  supportsDirectWrappedNativeGasPricing,
  supportsReviewedWrappedNativeGasPricing,
} from "../../adapters/evm/priceDirectWrappedNativeExecutionGas.js";
import {
  SONIC_CHAIN_ID,
  SONIC_TOKENS,
  sonicPoolFlashExitBindings,
  sonicPoolFlashExecutorConfiguration,
  supportsSonicPoolFlashExecutor,
} from "../../config/markets/sonicReviewMarkets.js";
import { CanonicalPoolFlashCandidateAuditor } from "./canonicalPoolFlashCandidateAuditor.js";

export function supportsSonicPoolFlashCandidate({ spec, selected }) {
  if (!supportsSonicPoolFlashExecutor(spec)) return false;
  const lender = spec.funding.candidates.find(
    ({ protocol }) => protocol === "silo-v2-erc3156",
  );
  const routePools = selected?.route?.poolIds;
  const reviewedExits = sonicPoolFlashExitBindings(spec);
  return (
    selected?.funding?.protocol === "silo-v2-erc3156" &&
    selected?.funding?.feeBps === 0 &&
    getAddress(selected?.funding?.lenderAddress) ===
      getAddress(lender.lenderAddress) &&
    selected?.plan?.strategyKind !== "entry-swap" &&
    Array.isArray(routePools) &&
    routePools.length === reviewedExits.length &&
    routePools.every((poolId, index) => poolId === reviewedExits[index].id) &&
    (supportsDirectWrappedNativeGasPricing({
      spec,
      selected,
      wrappedNativeAddress: SONIC_TOKENS.wS.address,
    }) ||
      supportsReviewedWrappedNativeGasPricing({
        spec,
        wrappedNativeAddress: SONIC_TOKENS.wS.address,
      }))
  );
}

/** Read-only exact auditor for reviewed Sonic Silo-funded routes. */
export class SonicPoolFlashCandidateAuditor {
  #auditor;

  constructor(options) {
    this.#auditor = new CanonicalPoolFlashCandidateAuditor({
      ...options,
      configurationForSpec: sonicPoolFlashExecutorConfiguration,
      isCandidateSupported: supportsSonicPoolFlashCandidate,
      priceNativeCost: (input) => {
        const common = {
          ...input,
          wrappedNativeAddress: SONIC_TOKENS.wS.address,
          priceMultiplierBps: options.priceMultiplierBps ?? 10_100n,
        };
        return supportsDirectWrappedNativeGasPricing({
          spec: input.spec,
          selected: input.selected,
          wrappedNativeAddress: SONIC_TOKENS.wS.address,
        })
          ? priceDirectWrappedNativeExecutionGas(common)
          : priceReviewedWrappedNativeExecutionGas(common);
      },
    });
  }

  audit(input) {
    if (input?.spec?.chainId !== SONIC_CHAIN_ID) {
      throw new Error("Sonic exact auditor only accepts Sonic markets");
    }
    return this.#auditor.audit(input);
  }

  prepareExecution(input) {
    if (input?.spec?.chainId !== SONIC_CHAIN_ID) {
      throw new Error("Sonic execution auditor only accepts Sonic markets");
    }
    return this.#auditor.prepareExecution(input);
  }
}
