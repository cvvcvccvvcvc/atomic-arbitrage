import { Interface, JsonRpcProvider } from "ethers";

import { isRetryableRpcError } from "../src/adapters/evm/sendWithRpcFallback.js";
import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";
import { configuredRpcUrls } from "../src/config/configuredRpcUrls.js";
import { rpcEndpointRetryPlan } from "../src/config/rpcEndpointRetryPlan.js";
import { vaultLimitWatchProfile } from "../src/config/vaultLimitWatchProfiles.js";
import { vaultLimitStatus } from "../src/domain/vaultLimitStatus.js";

const VAULT_INTERFACE = new Interface([
  "function allowToken0() view returns(bool)",
  "function allowToken1() view returns(bool)",
  "function deposit0Max() view returns(uint256)",
  "function deposit1Max() view returns(uint256)",
]);

const profile = vaultLimitWatchProfile(
  process.env.VAULT_LIMIT_WATCH_NETWORK ?? process.argv[2],
);

async function readWithFallback(urls) {
  const providers = urls.map(
    (url) =>
      new JsonRpcProvider(url, profile.chainId, {
        staticNetwork: true,
        batchMaxCount: 1,
      }),
  );
  let lastError;
  try {
    for (const { endpointIndex } of rpcEndpointRetryPlan(urls)) {
      const provider = providers[endpointIndex];
      try {
        const block = await provider.getBlock("latest");
        if (!block?.hash) {
          throw new Error(`cannot resolve latest ${profile.id} block`);
        }
        const reads = await readMulticall3({
          provider,
          blockTag: Number(block.number),
          requests: profile.candidates.flatMap((candidate) =>
            ["allowToken0", "allowToken1", "deposit0Max", "deposit1Max"].map(
              (functionName) => ({
                target: candidate.vaultAddress,
                interface: VAULT_INTERFACE,
                functionName,
              }),
            ),
          ),
        });
        return { block, reads, endpointIndex };
      } catch (error) {
        if (!isRetryableRpcError(error)) throw error;
        lastError = error;
      }
    }
  } finally {
    for (const provider of providers) provider.destroy();
  }
  throw new Error(
    `all ${profile.id} RPC attempts failed: ${lastError?.message ?? lastError}`,
  );
}

const urls = configuredRpcUrls({
  specs: [profile],
  kind: "rpc",
  scheme: "http",
});
const { block, reads, endpointIndex } = await readWithFallback(urls);
const markets = profile.candidates.map((candidate, index) => {
  const offset = index * 4;
  return vaultLimitStatus({
    candidate,
    allowToken0: Boolean(reads[offset][0]),
    allowToken1: Boolean(reads[offset + 1][0]),
    deposit0Max: BigInt(reads[offset + 2][0]),
    deposit1Max: BigInt(reads[offset + 3][0]),
  });
});
const statusCounts = Object.fromEntries(
  [...new Set(markets.map(({ status }) => status))]
    .sort()
    .map((status) => [status, markets.filter((market) => market.status === status).length]),
);

console.log(
  JSON.stringify(
    {
      network: profile.id,
      chainId: profile.chainId,
      blockNumber: Number(block.number),
      blockHash: block.hash,
      providerIndex: endpointIndex,
      candidateCount: markets.length,
      lastKnownTvlUsd: markets.reduce(
        (total, market) => total + market.lastKnownTvlUsd,
        0,
      ),
      statusCounts,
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

