import { Interface, getAddress } from "ethers";

const FLARE_CONTRACT_REGISTRY = "0xaD67FE66660Fb8dFE9d6b1b4240d8650e30F6019";
const FLR_USD_FEED_ID = "0x01464c522f55534400000000000000000000000000";
const XRP_USD_FEED_ID = "0x015852502f55534400000000000000000000000000";
const REGISTRY_INTERFACE = new Interface([
  "function getContractAddressByName(string name) view returns(address)",
]);
const FTSO_INTERFACE = new Interface([
  "function getFeedsByIdInWei(bytes21[] feedIds) payable returns(uint256[] values,uint64 timestamp)",
]);

function divideRoundingUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

function requirePositiveBigInt(name, value) {
  if (typeof value !== "bigint" || value <= 0n) {
    throw new TypeError(`${name} must be a positive bigint`);
  }
}

export function flareNativeWeiToFxrpBaseUnits({
  nativeCostWei,
  flrUsdWei,
  xrpUsdWei,
}) {
  requirePositiveBigInt("nativeCostWei", nativeCostWei);
  requirePositiveBigInt("flrUsdWei", flrUsdWei);
  requirePositiveBigInt("xrpUsdWei", xrpUsdWei);
  return divideRoundingUp(
    nativeCostWei * flrUsdWei * 1_000_000n,
    10n ** 18n * xrpUsdWei,
  );
}

/** Resolves the official FtsoV2 contract through FlareContractRegistry and
 * reads FLR/USD plus XRP/USD at the candidate's pinned block. */
export class FlareFtsoV2PriceReader {
  #rpcClient;
  #maximumAgeSeconds;
  #ftsoAddress = null;

  constructor({ rpcClient, maximumAgeSeconds = 120 }) {
    if (!rpcClient || typeof rpcClient.request !== "function") {
      throw new TypeError("rpcClient must implement request");
    }
    if (!Number.isInteger(maximumAgeSeconds) || maximumAgeSeconds <= 0) {
      throw new TypeError("maximumAgeSeconds must be a positive integer");
    }
    this.#rpcClient = rpcClient;
    this.#maximumAgeSeconds = maximumAgeSeconds;
  }

  async read({ blockParameter, blockTimestamp }) {
    if (typeof blockParameter !== "string" || blockParameter.length === 0) {
      throw new TypeError("blockParameter is required");
    }
    if (!Number.isSafeInteger(blockTimestamp) || blockTimestamp <= 0) {
      throw new TypeError("blockTimestamp must be a positive safe integer");
    }
    const ftsoAddress = await this.#resolveFtso(blockParameter);
    const result = await this.#rpcClient.request("eth_call", [
      {
        to: ftsoAddress,
        value: "0x0",
        data: FTSO_INTERFACE.encodeFunctionData("getFeedsByIdInWei", [
          [FLR_USD_FEED_ID, XRP_USD_FEED_ID],
        ]),
      },
      blockParameter,
    ]);
    const [values, timestampValue] = FTSO_INTERFACE.decodeFunctionResult(
      "getFeedsByIdInWei",
      result,
    );
    const flrUsdWei = BigInt(values[0]);
    const xrpUsdWei = BigInt(values[1]);
    const timestamp = Number(timestampValue);
    requirePositiveBigInt("FTSO FLR/USD value", flrUsdWei);
    requirePositiveBigInt("FTSO XRP/USD value", xrpUsdWei);
    if (
      !Number.isSafeInteger(timestamp) ||
      timestamp > blockTimestamp ||
      blockTimestamp - timestamp > this.#maximumAgeSeconds
    ) {
      throw new Error("FTSO price timestamp is outside the accepted block window");
    }
    return Object.freeze({
      ftsoAddress,
      flrUsdWei,
      xrpUsdWei,
      timestamp,
    });
  }

  async #resolveFtso(blockParameter) {
    if (this.#ftsoAddress) return this.#ftsoAddress;
    const result = await this.#rpcClient.request("eth_call", [
      {
        to: FLARE_CONTRACT_REGISTRY,
        data: REGISTRY_INTERFACE.encodeFunctionData(
          "getContractAddressByName",
          ["FtsoV2"],
        ),
      },
      blockParameter,
    ]);
    const address = getAddress(
      REGISTRY_INTERFACE.decodeFunctionResult(
        "getContractAddressByName",
        result,
      )[0],
    );
    if (address === "0x0000000000000000000000000000000000000000") {
      throw new Error("Flare registry returned an empty FtsoV2 address");
    }
    this.#ftsoAddress = address;
    return address;
  }
}
