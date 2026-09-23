const RPC_QUANTITY = /^0x(?:0|[1-9a-f][0-9a-f]*)$/iu;

/** A missing or malformed receipt field must never become a zero-cost outcome. */
export function receiptQuantity(value, label) {
  if (typeof value !== "string" || !RPC_QUANTITY.test(value)) {
    throw new TypeError(`${label} must be a JSON-RPC quantity`);
  }
  return BigInt(value);
}
