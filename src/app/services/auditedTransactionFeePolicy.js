function positiveBigInt(value, label) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${label} must be a positive bigint`);
  }
  return value;
}

const EIP1559_CHAIN_IDS = new Set([
  1n,
  14n,
  146n,
  999n,
  4_114n,
  8_453n,
  57_073n,
]);
const LEGACY_CHAIN_IDS = new Set([56n]);

/** Uses exactly the per-gas ceiling already included in the exact PnL gate. */
export function auditedLegacyTransactionFees({ audit }) {
  return Object.freeze({
    gasPriceWei: positiveBigInt(audit?.gasPriceWei, "audit gasPriceWei"),
  });
}

/**
 * Builds an EIP-1559 envelope without another RPC read. The exact audit's gas
 * price stays the hard maximum; the pinned block determines the affordable tip.
 */
export function auditedEip1559TransactionFees({ audit, block }) {
  const maximumFee = positiveBigInt(audit?.gasPriceWei, "audit gasPriceWei");
  const baseFee = positiveBigInt(block?.baseFeePerGas, "block baseFeePerGas");
  if (baseFee > maximumFee) {
    throw new Error("pinned block base fee exceeds the audited gas budget");
  }
  return Object.freeze({
    maxFeePerGasWei: maximumFee,
    maxPriorityFeePerGasWei: maximumFee - baseFee,
  });
}

/** Selects only fee envelopes verified for the current launch networks. */
export function auditedTransactionFeePolicyForChain(chainId) {
  const normalized = positiveBigInt(chainId, "chainId");
  if (EIP1559_CHAIN_IDS.has(normalized)) return auditedEip1559TransactionFees;
  if (LEGACY_CHAIN_IDS.has(normalized)) return auditedLegacyTransactionFees;
  throw new Error(`no reviewed transaction fee policy for chain ${normalized}`);
}
