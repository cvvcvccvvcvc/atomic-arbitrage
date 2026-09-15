import { refreshAlgebraFeeAccrual } from "./algebraFeeAccrual.js";
import { refreshStandardV3FeeAccrual } from "./standardV3FeeAccrual.js";

/** Refreshes the protocol-specific LP-fee view used by an ICHI quote. */
export function refreshIchiVaultFeeAccrual(options) {
  const type = options.snapshot?.feeAccrual?.type;
  if (type === "standard-v3-address" || type === "standard-v3-nft") {
    return refreshStandardV3FeeAccrual(options);
  }
  return refreshAlgebraFeeAccrual(options);
}
