import { Interface, getAddress } from "ethers";

const HYDREX_CLASSIC_INTERFACE = new Interface([
  "function getFee() view returns(uint256)",
]);
const AERODROME_CLASSIC_INTERFACE = new Interface([
  "function getFee(address pool, bool stable) view returns(uint256)",
]);

/** Builds and normalizes the protocol-specific fee read into common millionths. */
export function constantProductFeeReader({
  poolAddress,
  feeMode,
  feeSourceAddress = null,
  fixedFeePips = null,
}) {
  const pool = getAddress(poolAddress);
  if (feeMode === "fixed") {
    return Object.freeze({
      fixedFeePips: requireValidFeePips(fixedFeePips),
      target: null,
      interface: null,
      functionName: null,
      args: Object.freeze([]),
      normalize: null,
    });
  }
  if (feeMode === "hydrex-classic") {
    return Object.freeze({
      target: pool,
      interface: HYDREX_CLASSIC_INTERFACE,
      functionName: "getFee",
      args: Object.freeze([]),
      normalize(value) {
        return Number(BigInt(value) * 10n);
      },
    });
  }
  if (feeMode === "aerodrome-classic") {
    if (!feeSourceAddress) {
      throw new Error("aerodrome-classic feeSourceAddress is required");
    }
    return Object.freeze({
      target: getAddress(feeSourceAddress),
      interface: AERODROME_CLASSIC_INTERFACE,
      functionName: "getFee",
      args: Object.freeze([pool, false]),
      normalize(value) {
        return Number(BigInt(value) * 100n);
      },
    });
  }
  throw new Error(`unsupported constant-product fee mode ${feeMode}`);
}

export function requireValidFeePips(value, label = "constant-product pool") {
  if (!Number.isInteger(value) || value < 0 || value >= 1_000_000) {
    throw new Error(`${label} returned invalid fee ${value}`);
  }
  return value;
}
