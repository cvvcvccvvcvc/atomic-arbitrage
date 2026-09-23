import { getAddress } from "ethers";

import {
  priceOpStackExecutionGas,
  supportsOpStackExecutionGasPricing,
} from "../../adapters/evm/priceOpStackExecutionGas.js";
import {
  INK_CHAIN_ID,
  inkPoolFlashExecutorConfiguration,
  supportsInkPoolFlashExecutor,
} from "../../config/markets/inkReviewMarkets.js";
import { CanonicalPoolFlashCandidateAuditor } from "./canonicalPoolFlashCandidateAuditor.js";

export function supportsInkPoolFlashCandidate({ spec, selected }) {
  if (!supportsInkPoolFlashExecutor(spec)) return false;
  const lender = spec.funding.candidates[0];
  const [exit] = spec.exitPools;
  const routePools = selected?.route?.poolIds;
  return (
    selected?.funding?.protocol === "uniswap-v3-pool" &&
    selected?.funding?.feeBps === lender.expectedFeePips / 100 &&
    getAddress(selected?.funding?.lenderAddress) ===
      getAddress(lender.lenderAddress) &&
    selected?.plan?.strategyKind !== "entry-swap" &&
    Array.isArray(routePools) &&
    routePools.length === 1 &&
    routePools[0] === exit.id &&
    supportsOpStackExecutionGasPricing({ spec, selected })
  );
}

/** Read-only exact auditor for the reviewed Ink pool-flash routes. */
export class InkPoolFlashCandidateAuditor {
  #auditor;

  constructor(options) {
    this.#auditor = new CanonicalPoolFlashCandidateAuditor({
      ...options,
      configurationForSpec: inkPoolFlashExecutorConfiguration,
      isCandidateSupported: supportsInkPoolFlashCandidate,
      priceNativeCost: (input) =>
        priceOpStackExecutionGas({
          ...input,
          priceMultiplierBps: options.priceMultiplierBps ?? 10_100n,
        }),
    });
  }

  audit(input) {
    if (input?.spec?.chainId !== INK_CHAIN_ID) {
      throw new Error("Ink exact auditor only accepts Ink markets");
    }
    return this.#auditor.audit(input);
  }

  prepareExecution(input) {
    if (input?.spec?.chainId !== INK_CHAIN_ID) {
      throw new Error("Ink execution auditor only accepts Ink markets");
    }
    return this.#auditor.prepareExecution(input);
  }
}
