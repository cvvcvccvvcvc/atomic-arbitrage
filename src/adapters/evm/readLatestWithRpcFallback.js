import { JsonRpcProvider } from "ethers";

import { rpcEndpointRetryPlan } from "../../config/rpcEndpointRetryPlan.js";
import { isRetryableRpcError } from "./sendWithRpcFallback.js";

/** Reads one coherent latest-block snapshot without fanning out healthy calls. */
export async function readLatestWithRpcFallback({
  urls,
  chainId,
  read,
  providerFactory = (url) =>
    new JsonRpcProvider(url, chainId, {
      staticNetwork: true,
      batchMaxCount: 1,
    }),
}) {
  const providers = urls.map(providerFactory);
  let lastError;
  try {
    for (const { endpointIndex } of rpcEndpointRetryPlan(urls)) {
      const provider = providers[endpointIndex];
      try {
        const block = await provider.getBlock("latest");
        if (!block?.hash) {
          throw new Error(`cannot resolve latest block on chain ${chainId}`);
        }
        return {
          block,
          value: await read({ provider, block }),
          endpointIndex,
        };
      } catch (error) {
        if (!isRetryableRpcError(error)) throw error;
        lastError = error;
      }
    }
  } finally {
    for (const provider of providers) provider.destroy?.();
  }
  throw new Error(
    `all chain ${chainId} RPC attempts failed: ${lastError?.message ?? lastError}`,
  );
}
