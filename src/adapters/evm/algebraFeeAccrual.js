import {
  loadAlgebraLegacyFeeAccrual,
  refreshAlgebraLegacyFeeAccrual,
} from "./algebraLegacyFeeAccrual.js";
import {
  loadAlgebraNftFeeAccrual,
  refreshAlgebraNftFeeAccrual,
} from "./algebraNftFeeAccrual.js";

export function loadAlgebraFeeAccrual(options) {
  const type = options.feeAccrualModel?.type;
  if (type === "algebra-integral-nft" || type === "algebra-integral-nft-v1") {
    return loadAlgebraNftFeeAccrual(options);
  }
  if (type === "algebra-integral-address") {
    return loadAlgebraLegacyFeeAccrual(options);
  }
  throw new Error(`unsupported Algebra fee-accrual model ${type}`);
}

export function refreshAlgebraFeeAccrual(options) {
  const type = options.snapshot?.feeAccrual?.type;
  if (type === "algebra-integral-nft" || type === "algebra-integral-nft-v1") {
    return refreshAlgebraNftFeeAccrual(options);
  }
  if (type === "algebra-integral-address") {
    return refreshAlgebraLegacyFeeAccrual(options);
  }
  throw new Error(`unsupported Algebra fee-accrual snapshot ${type}`);
}
