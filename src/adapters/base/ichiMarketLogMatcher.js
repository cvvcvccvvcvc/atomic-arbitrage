import { getAddress, id, zeroPadValue } from "ethers";

const TRANSFER_TOPIC = id("Transfer(address,address,uint256)").toLowerCase();

function addresses(values, label) {
  if (!Array.isArray(values)) throw new TypeError(`${label} must be an array`);
  return new Set(values.map((value) => getAddress(value).toLowerCase()));
}

/** Matches every state-changing market log and only Vault-related token transfers. */
export function createIchiMarketLogMatcher({
  vaultAddress,
  sourcePoolAddress,
  sourcePluginAddress,
  sourcePluginBeaconAddress,
  feeAccrualFactoryAddress,
  tokenAddresses,
  exitPoolAddresses,
}) {
  const vault = getAddress(vaultAddress).toLowerCase();
  const vaultTopic = zeroPadValue(vault, 32).toLowerCase();
  const core = addresses(
    [
      vault,
      sourcePoolAddress,
      sourcePluginAddress,
      sourcePluginBeaconAddress,
      feeAccrualFactoryAddress,
      ...exitPoolAddresses,
    ].filter(Boolean),
    "market addresses",
  );
  const tokens = addresses(tokenAddresses, "tokenAddresses");
  if (tokens.size === 0) throw new TypeError("tokenAddresses must not be empty");

  return (log) => {
    let logAddress;
    try {
      logAddress = getAddress(log?.address).toLowerCase();
    } catch {
      return false;
    }
    if (core.has(logAddress)) return true;
    if (!tokens.has(logAddress) || !Array.isArray(log.topics)) return false;
    const topics = log.topics.map((topic) => String(topic).toLowerCase());
    return (
      topics[0] === TRANSFER_TOPIC &&
      (topics[1] === vaultTopic || topics[2] === vaultTopic)
    );
  };
}
