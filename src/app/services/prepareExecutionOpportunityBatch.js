import { getAddress } from "ethers";

import { scheduleExecutionOpportunities } from "../../domain/executionConflictScheduler.js";
import {
  authorizeExecutionIntent,
  normalizeExecutionLaunchPolicy,
} from "./executionLaunchPolicy.js";
import {
  buildPreparedUnsignedExecutionIntent,
  prepareFreshExecutionEvidence,
  readExecutionChainHead,
} from "./prepareFreshUnsignedExecutionIntent.js";

function requireMethod(owner, method, label) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${label} must implement ${method}`);
  }
}

function safeQuantity(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a JSON-RPC quantity`, { cause: error });
  }
  if (parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError(`${label} exceeds the safe integer range`);
  }
  return Number(parsed);
}

function unsignedQuantity(value, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError(`${label} must be a JSON-RPC quantity`, { cause: error });
  }
  if (parsed < 0n) throw new TypeError(`${label} must be non-negative`);
  return parsed;
}

function skip(opportunity, reason, evidence = null) {
  return Object.freeze({
    marketId: opportunity?.marketId ?? null,
    opportunity,
    reason,
    ...(evidence === null ? {} : { evidence }),
  });
}

function configuredSelection(opportunity, evidence) {
  const result = evidence.mode === "required" ? evidence.audit : evidence.execution;
  const routeId = result?.configuredRouteId;
  const fundingId = result?.configuredFundingId;
  if (typeof routeId !== "string" || typeof fundingId !== "string") {
    throw new Error(
      `execution evidence for ${opportunity.marketId} is missing route or funding identity`,
    );
  }
  const candidates = opportunity.routePlans ?? [opportunity.selected];
  const selected = candidates.find(
    (candidate) =>
      candidate?.route?.id === routeId && candidate?.funding?.id === fundingId,
  );
  if (!selected) {
    throw new Error(
      `execution evidence for ${opportunity.marketId} selected unknown ` +
        `${routeId}/${fundingId}`,
    );
  }
  return selected;
}

function sameBlock(left, right) {
  return left.number === right.number && left.hash === right.hash;
}

/**
 * Turns all eligible opportunities from one canonical block into one ordered,
 * compatible, contiguous-nonce batch. It signs and submits nothing.
 */
export async function prepareExecutionOpportunityBatch({
  opportunities,
  chainId,
  readRpcClient,
  policyReader,
  failureReader,
  auditorForMarket,
  feePolicyForMarket,
}) {
  if (!Array.isArray(opportunities)) {
    throw new TypeError("opportunities must be an array");
  }
  if (typeof chainId !== "bigint" || chainId <= 0n) {
    throw new TypeError("chainId must be a positive bigint");
  }
  requireMethod(readRpcClient, "request", "readRpcClient");
  requireMethod(policyReader, "readPolicy", "policyReader");
  requireMethod(failureReader, "readConsecutiveFailures", "failureReader");
  if (typeof auditorForMarket !== "function") {
    throw new TypeError("auditorForMarket must be a function");
  }
  if (typeof feePolicyForMarket !== "function") {
    throw new TypeError("feePolicyForMarket must be a function");
  }
  const candidates = opportunities.filter(
    (opportunity) => opportunity !== null && opportunity !== undefined,
  );
  for (const opportunity of candidates) {
    if (
      typeof opportunity?.marketId !== "string" ||
      opportunity.marketId !== opportunity?.spec?.id
    ) {
      throw new Error("opportunity marketId must match its market descriptor");
    }
    if (BigInt(opportunity.spec.chainId) !== chainId) {
      throw new Error("execution opportunity belongs to another chain");
    }
    if (
      opportunity.signalMode !== undefined &&
      opportunity.signalMode !== "sealed-canonical" &&
      opportunity.signalMode !== "current-canonical-head"
    ) {
      throw new Error(
        `execution opportunity ${opportunity.marketId} has an unknown signal mode`,
      );
    }
  }
  const preliminaryPolicy = normalizeExecutionLaunchPolicy(
    await policyReader.readPolicy(),
  );
  if (preliminaryPolicy.globalState !== "armed") {
    return Object.freeze({
      ready: true,
      entries: Object.freeze([]),
      skipped: Object.freeze(candidates.map((value) => skip(value, "global-paused"))),
      exactBlock: null,
      availableNativeBalanceWei: 0n,
    });
  }
  const policyIndex = new Map(
    preliminaryPolicy.markets.map((market, index) => [market.marketId, { market, index }]),
  );
  const eligibility = await Promise.all(
    candidates.map(async (opportunity) => {
      const approved = policyIndex.get(opportunity.marketId);
      if (!approved) return { opportunity, skipped: skip(opportunity, "market-not-approved") };
      if (approved.market.state !== "armed") {
        return { opportunity, skipped: skip(opportunity, "market-paused") };
      }
      if (
        opportunity.signalMode === "current-canonical-head" &&
        approved.market.preflightMode !== "required"
      ) {
        return {
          opportunity,
          skipped: skip(opportunity, "current-head-requires-preflight"),
        };
      }
      const consecutiveFailures = await failureReader.readConsecutiveFailures(
        opportunity.marketId,
      );
      if (consecutiveFailures >= approved.market.maximumConsecutiveFailures) {
        return {
          opportunity,
          skipped: skip(opportunity, "failure-circuit-open"),
        };
      }
      return {
        opportunity,
        marketPolicy: approved.market,
        policyOrder: approved.index,
        consecutiveFailures,
      };
    }),
  );
  const skipped = eligibility.flatMap((entry) =>
    entry.skipped === undefined ? [] : [entry.skipped],
  );
  const eligible = eligibility.filter((entry) => entry.skipped === undefined);
  if (eligible.length === 0) {
    return Object.freeze({
      ready: true,
      entries: Object.freeze([]),
      skipped: Object.freeze(skipped),
      exactBlock: null,
      availableNativeBalanceWei: 0n,
    });
  }

  const exactBlock = await readExecutionChainHead({
    rpcClient: readRpcClient,
    chainId,
  });
  const prepared = await Promise.all(
    eligible.map(async (entry) => {
      const evidence = await prepareFreshExecutionEvidence({
        auditor: auditorForMarket(entry.opportunity.marketId),
        marketId: entry.opportunity.marketId,
        chainId,
        spec: entry.opportunity.spec,
        marketView: entry.opportunity.marketView,
        selected: entry.opportunity.selected,
        routePlans: entry.opportunity.routePlans ?? null,
        feePolicy: feePolicyForMarket(entry.opportunity.marketId),
        exactBlock,
        reviewedGasLimit: entry.marketPolicy.maximumGasLimit,
        preflightMode: entry.marketPolicy.preflightMode,
        minimumProfitBaseUnits: entry.marketPolicy.minimumProfitBaseUnits,
        minimumNetProfitBaseUnits: entry.marketPolicy.minimumNetProfitBaseUnits,
        maximumFeePerGasWei: entry.marketPolicy.maximumFeePerGasWei,
        additionalNativeFeeUpperBoundWei:
          entry.marketPolicy.additionalNativeFeeUpperBoundWei,
      });
      return { ...entry, evidence };
    }),
  );
  const executable = [];
  for (const entry of prepared) {
    if (entry.evidence.ready !== true) {
      skipped.push(
        skip(
          entry.opportunity,
          entry.evidence.reason ?? "fresh-intent-unavailable",
          entry.evidence,
        ),
      );
      continue;
    }
    const selected = configuredSelection(entry.opportunity, entry.evidence);
    executable.push({
      ...entry,
      preciseOpportunity: Object.freeze({
        ...entry.opportunity,
        selected,
        routePlans: Object.freeze([selected]),
      }),
    });
  }
  if (executable.length === 0) {
    return Object.freeze({
      ready: true,
      entries: Object.freeze([]),
      skipped: Object.freeze(skipped),
      exactBlock,
      availableNativeBalanceWei: 0n,
    });
  }
  const byMarket = new Map(executable.map((entry) => [entry.opportunity.marketId, entry]));
  const scheduled = scheduleExecutionOpportunities({
    opportunities: executable.map(({ preciseOpportunity }) => preciseOpportunity),
    priorityForMarket: (marketId) =>
      preliminaryPolicy.markets.length - policyIndex.get(marketId).index,
    economicValueForOpportunity: ({ marketId }) => {
      const entry = byMarket.get(marketId);
      if (entry.evidence.mode !== "required") return null;
      return {
        assetAddress: entry.preciseOpportunity.selected.funding.assetAddress,
        netProfitBaseUnits: entry.evidence.audit.exactNetAfterMaximumGas,
      };
    },
  });
  for (const rejected of scheduled.rejected) {
    skipped.push(
      Object.freeze({
        marketId: rejected.marketId,
        opportunity: rejected.opportunity,
        reason: rejected.reason,
        conflictsWith: rejected.conflictsWith,
      }),
    );
  }
  const selected = scheduled.selected.map(({ marketId }) => byMarket.get(marketId));
  const operators = new Set(
    selected.map(({ evidence }) =>
      getAddress(
        evidence.mode === "required"
          ? evidence.audit.executorOperator
          : evidence.execution.executorOperator,
      ),
    ),
  );
  if (operators.size !== 1) {
    throw new Error("execution batch must use exactly one operator");
  }
  const operator = [...operators][0];
  const [currentBlock, nonceHex, balanceHex, finalRawPolicy] = await Promise.all([
    readExecutionChainHead({ rpcClient: readRpcClient, chainId }),
    readRpcClient.request("eth_getTransactionCount", [operator, "pending"]),
    readRpcClient.request("eth_getBalance", [operator, "pending"]),
    policyReader.readPolicy(),
  ]);
  if (!sameBlock(currentBlock, exactBlock)) {
    skipped.push(
      ...selected.map(({ opportunity }) =>
        skip(opportunity, "head-changed-during-batch-preparation"),
      ),
    );
    return Object.freeze({
      ready: true,
      entries: Object.freeze([]),
      skipped: Object.freeze(skipped),
      exactBlock,
      currentBlock,
      availableNativeBalanceWei: unsignedQuantity(balanceHex, "operator balance"),
    });
  }
  const startingNonce = safeQuantity(nonceHex, "pending nonce");
  const finalPolicy = normalizeExecutionLaunchPolicy(finalRawPolicy);
  const authorized = [];
  for (let index = 0; index < selected.length; index += 1) {
    const entry = selected[index];
    const provisionalIntent = buildPreparedUnsignedExecutionIntent({
      evidence: entry.evidence,
      nonce: startingNonce + index,
      currentBlock,
    });
    const authorization = authorizeExecutionIntent({
      policy: finalPolicy,
      intent: provisionalIntent,
      consecutiveFailures: entry.consecutiveFailures,
    });
    if (!authorization.authorized) {
      skipped.push(skip(entry.opportunity, authorization.reason));
      continue;
    }
    authorized.push({ ...entry, authorization });
  }
  const entries = authorized.map((entry, index) => {
    const intent = buildPreparedUnsignedExecutionIntent({
      evidence: entry.evidence,
      nonce: startingNonce + index,
      currentBlock,
    });
    const authorization = authorizeExecutionIntent({
      policy: finalPolicy,
      intent,
      consecutiveFailures: entry.consecutiveFailures,
    });
    if (!authorization.authorized) {
      throw new Error(`final authorization changed for ${entry.opportunity.marketId}`);
    }
    return Object.freeze({
      opportunity: entry.opportunity,
      evidence: entry.evidence,
      intent,
      authorizedPolicy: authorization.market,
    });
  });
  return Object.freeze({
    ready: true,
    entries: Object.freeze(entries),
    skipped: Object.freeze(skipped),
    exactBlock,
    currentBlock,
    availableNativeBalanceWei: unsignedQuantity(balanceHex, "operator balance"),
  });
}
