import { Interface, JsonRpcProvider } from "ethers";

import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";
import { BASE_VAULT_LIMIT_WATCHLIST } from "../src/config/baseVaultLimitWatchlist.js";
import { configuredRpcUrls } from "../src/config/configuredRpcUrls.js";
import { rpcEndpointRetryPlan } from "../src/config/rpcEndpointRetryPlan.js";

const VAULT_INTERFACE = new Interface([
  "function allowToken0() view returns(bool)",
  "function allowToken1() view returns(bool)",
  "function deposit0Max() view returns(uint256)",
  "function deposit1Max() view returns(uint256)",
]);
const PROVIDER_SPEC = Object.freeze({
  providerEnvironment: Object.freeze({
    rpc: Object.freeze(["BASE_CANONICAL_RPC_URL", "BASE_RPC_URL"]),
  }),
});

async function readWithFallback(urls) {
  const providers = urls.map(
    (url) => new JsonRpcProvider(url, 8453, { staticNetwork: true }),
  );
  const plan = rpcEndpointRetryPlan(urls);
  let lastError;
  for (const { endpointIndex } of plan) {
    const provider = providers[endpointIndex];
    try {
      const block = await provider.getBlock("latest");
      if (!block?.hash) throw new Error("cannot resolve latest Base block");
      const reads = await readMulticall3({
        provider,
        blockTag: Number(block.number),
        requests: BASE_VAULT_LIMIT_WATCHLIST.flatMap((candidate) => [
          {
            target: candidate.vaultAddress,
            interface: VAULT_INTERFACE,
            functionName: "allowToken0",
          },
          {
            target: candidate.vaultAddress,
            interface: VAULT_INTERFACE,
            functionName: "allowToken1",
          },
          {
            target: candidate.vaultAddress,
            interface: VAULT_INTERFACE,
            functionName: "deposit0Max",
          },
          {
            target: candidate.vaultAddress,
            interface: VAULT_INTERFACE,
            functionName: "deposit1Max",
          },
        ]),
      });
      return { block, reads, endpointIndex };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`all Base RPC attempts failed: ${lastError?.message ?? lastError}`);
}

const urls = configuredRpcUrls({
  specs: [PROVIDER_SPEC],
  kind: "rpc",
  scheme: "https://",
});
const { block, reads, endpointIndex } = await readWithFallback(urls);
const markets = BASE_VAULT_LIMIT_WATCHLIST.map((candidate, index) => {
  const offset = index * 4;
  const allowToken0 = Boolean(reads[offset][0]);
  const allowToken1 = Boolean(reads[offset + 1][0]);
  const deposit0Max = BigInt(reads[offset + 2][0]);
  const deposit1Max = BigInt(reads[offset + 3][0]);
  const limits = [deposit0Max, deposit1Max];
  const allows = [allowToken0, allowToken1];
  const depositLimit = limits[candidate.depositTokenIndex];
  const orientationMatches =
    allows[candidate.depositTokenIndex] &&
    !allows[1 - candidate.depositTokenIndex];
  return {
    ...candidate,
    allowToken0,
    allowToken1,
    depositLimit: depositLimit.toString(),
    status: !orientationMatches
      ? "configuration-changed"
      : depositLimit > 0n
        ? "open-review-required"
        : "closed",
  };
});

console.log(
  JSON.stringify(
    {
      chainId: 8453,
      blockNumber: Number(block.number),
      blockHash: block.hash,
      providerIndex: endpointIndex,
      openReviewRequiredCount: markets.filter(
        ({ status }) => status === "open-review-required",
      ).length,
      attentionRequiredCount: markets.filter(
        ({ status }) => status !== "closed",
      ).length,
      markets,
    },
    null,
    2,
  ),
);
