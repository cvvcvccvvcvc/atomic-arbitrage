import { Interface } from "ethers";

import { readLatestWithRpcFallback } from "../src/adapters/evm/readLatestWithRpcFallback.js";
import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";
import { configuredRpcUrls } from "../src/config/configuredRpcUrls.js";
import { SONIC_ROUTE_DEPENDENCY_PROFILE as profile } from "../src/config/sonicRouteDependencyWatchlist.js";
import { routeDependencyStatus } from "../src/domain/routeDependencyStatus.js";

const STABLE_POOL_INTERFACE = new Interface([
  "function getStablePoolDynamicData() view returns ((uint256[] balancesLiveScaled18,uint256[] tokenRates,uint256 staticSwapFeePercentage,uint256 totalSupply,uint256 bptRate,uint256 amplificationParameter,uint256 startValue,uint256 endValue,uint32 startTime,uint32 endTime,bool isAmpUpdating,bool isPoolInitialized,bool isPoolPaused,bool isPoolInRecoveryMode) data)",
]);

const urls = configuredRpcUrls({
  specs: [profile],
  kind: "rpc",
  scheme: "http",
});
const { block, value: reads, endpointIndex } = await readLatestWithRpcFallback({
  urls,
  chainId: profile.chainId,
  read: ({ provider, block }) =>
    readMulticall3({
      provider,
      blockTag: Number(block.number),
      requests: profile.candidates.map((candidate) => ({
        target: candidate.poolAddress,
        interface: STABLE_POOL_INTERFACE,
        functionName: "getStablePoolDynamicData",
      })),
    }),
});
const dependencies = profile.candidates.map((candidate, index) => {
  const data = reads[index][0];
  return routeDependencyStatus({
    candidate,
    isPoolInitialized: data.isPoolInitialized,
    isPoolPaused: data.isPoolPaused,
    isPoolInRecoveryMode: data.isPoolInRecoveryMode,
  });
});

console.log(
  JSON.stringify(
    {
      network: profile.id,
      chainId: profile.chainId,
      blockNumber: Number(block.number),
      blockHash: block.hash,
      providerIndex: endpointIndex,
      dependencyCount: dependencies.length,
      affectedMarketCount: dependencies.reduce(
        (total, dependency) => total + dependency.affectedMarkets.length,
        0,
      ),
      lastKnownBlockedTvlUsd: dependencies.reduce(
        (total, dependency) => total + dependency.lastKnownBlockedTvlUsd,
        0,
      ),
      openReviewRequiredCount: dependencies.filter(
        ({ status }) => status === "open-review-required",
      ).length,
      attentionRequiredCount: dependencies.filter(
        ({ status }) => status !== "blocked",
      ).length,
      dependencies,
    },
    null,
    2,
  ),
);
