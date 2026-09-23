const ADDRESS = /^0x[0-9a-f]{40}$/iu;
const EXACT_COMPONENT_LIMIT = 32;

function address(value, label) {
  if (typeof value !== "string" || !ADDRESS.test(value)) {
    throw new TypeError(`${label} must be an EVM address`);
  }
  return value.toLowerCase();
}

function marketId(value) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError("opportunity marketId is required");
  }
  return value;
}

function chainId(value) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch (error) {
    throw new TypeError("opportunity chainId must be a positive integer", {
      cause: error,
    });
  }
  if (parsed <= 0n) {
    throw new TypeError("opportunity chainId must be a positive integer");
  }
  return parsed;
}

function routeCandidates(opportunity) {
  const candidates = opportunity.routePlans ?? [opportunity.selected];
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new TypeError(
      `opportunity ${opportunity.marketId} must contain route candidates`,
    );
  }
  const profitable = candidates.filter(
    (candidate) => candidate?.plan?.locallyProfitable === true,
  );
  if (profitable.length === 0) {
    throw new TypeError(
      `opportunity ${opportunity.marketId} has no locally profitable route`,
    );
  }
  return profitable;
}

function poolAddresses(spec) {
  const result = new Map();
  for (const pool of [...(spec.exitPools ?? []), ...(spec.auxiliaryPools ?? [])]) {
    if (typeof pool?.id !== "string" || pool.id.length === 0) {
      throw new TypeError(`market ${spec.id} contains a pool without an id`);
    }
    const normalized = address(
      pool.poolAddress,
      `market ${spec.id} pool ${pool.id}`,
    );
    const previous = result.get(pool.id);
    if (previous !== undefined && previous !== normalized) {
      throw new Error(`market ${spec.id} reuses pool id ${pool.id}`);
    }
    result.set(pool.id, normalized);
  }
  return result;
}

function poolFunding(candidate) {
  return (
    candidate?.funding?.protocol === "uniswap-v3-pool" ||
    candidate?.funding?.protocol === "algebra-integral-pool"
  );
}

/**
 * Returns every mutable on-chain resource that any executable route candidate
 * may change. Gas-price routes are read-only and deliberately absent.
 */
export function executionResourceKeys(opportunity) {
  const id = marketId(opportunity?.marketId);
  const spec = opportunity?.spec;
  if (!spec || spec.id !== id) {
    throw new Error(`opportunity ${id} must match its market descriptor`);
  }
  const network = chainId(spec.chainId).toString();
  const prefix = `${network}:`;
  const keys = new Set([
    `${prefix}vault:${address(
      spec.vaultSpec?.vaultAddress,
      `market ${id} Vault`,
    )}`,
    `${prefix}pool:${address(
      spec.vaultSpec?.sourcePoolAddress,
      `market ${id} source pool`,
    )}`,
  ]);
  const pools = poolAddresses(spec);
  for (const candidate of routeCandidates(opportunity)) {
    if (!Array.isArray(candidate?.route?.poolIds) || candidate.route.poolIds.length === 0) {
      throw new TypeError(`market ${id} selected an invalid route`);
    }
    for (const poolId of candidate.route.poolIds) {
      const poolAddress = pools.get(poolId);
      if (poolAddress === undefined) {
        throw new Error(`market ${id} route references unknown pool ${poolId}`);
      }
      keys.add(`${prefix}pool:${poolAddress}`);
    }
    if (poolFunding(candidate)) {
      keys.add(
        `${prefix}pool:${address(
          candidate.funding.lenderAddress,
          `market ${id} flash pool`,
        )}`,
      );
    }
  }
  return Object.freeze([...keys].sort());
}

function conflict(left, right) {
  const smaller = left.size <= right.size ? left : right;
  const larger = smaller === left ? right : left;
  for (const key of smaller) if (larger.has(key)) return true;
  return false;
}

function compareEntry(left, right) {
  if (left.priority !== right.priority) return right.priority - left.priority;
  return left.marketId.localeCompare(right.marketId);
}

function betterSelection(left, right, entries, comparable) {
  if (comparable) {
    const total = (selection) => selection.reduce(
      (sum, index) => sum + entries[index].economicValue.netProfitBaseUnits,
      0n,
    );
    const leftProfit = total(left);
    const rightProfit = total(right);
    if (leftProfit !== rightProfit) return leftProfit > rightProfit ? left : right;
  }
  if (left.length !== right.length) return left.length > right.length ? left : right;
  const orderedLeft = left.map((index) => entries[index]).sort(compareEntry);
  const orderedRight = right.map((index) => entries[index]).sort(compareEntry);
  for (let index = 0; index < orderedLeft.length; index += 1) {
    if (orderedLeft[index].priority !== orderedRight[index].priority) {
      return orderedLeft[index].priority > orderedRight[index].priority
        ? left
        : right;
    }
    const difference = orderedLeft[index].marketId.localeCompare(
      orderedRight[index].marketId,
    );
    if (difference !== 0) return difference < 0 ? left : right;
  }
  return left;
}

function connectedComponents(adjacency) {
  const visited = new Set();
  const result = [];
  for (let start = 0; start < adjacency.length; start += 1) {
    if (visited.has(start)) continue;
    const component = [];
    const pending = [start];
    visited.add(start);
    while (pending.length > 0) {
      const current = pending.pop();
      component.push(current);
      for (const neighbor of adjacency[current]) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        pending.push(neighbor);
      }
    }
    result.push(component);
  }
  return result;
}

function maximumIndependentComponent(component, adjacency, entries) {
  if (component.length === 1) return component;
  if (component.length > EXACT_COMPONENT_LIMIT) {
    throw new Error(
      `execution conflict component has ${component.length} markets; ` +
        `review the resource model before raising the exact limit`,
    );
  }
  const localIndex = new Map(component.map((global, local) => [global, local]));
  const economicAssets = new Set(
    component.map((global) => entries[global].economicValue?.assetAddress),
  );
  const comparable = economicAssets.size === 1 && !economicAssets.has(undefined);
  const neighbors = component.map((global) => {
    let mask = 0n;
    for (const neighbor of adjacency[global]) {
      const local = localIndex.get(neighbor);
      if (local !== undefined) mask |= 1n << BigInt(local);
    }
    return mask;
  });
  const memo = new Map();
  const solve = (mask) => {
    if (mask === 0n) return [];
    const key = mask.toString();
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let pivot = 0;
    let pivotDegree = -1;
    for (let local = 0; local < component.length; local += 1) {
      const bit = 1n << BigInt(local);
      if ((mask & bit) === 0n) continue;
      let degree = 0;
      let remaining = neighbors[local] & mask;
      while (remaining !== 0n) {
        remaining &= remaining - 1n;
        degree += 1;
      }
      if (degree > pivotDegree) {
        pivot = local;
        pivotDegree = degree;
      }
    }
    const pivotBit = 1n << BigInt(pivot);
    const withoutPivot = mask & ~pivotBit;
    const excluded = solve(withoutPivot);
    const included = [
      component[pivot],
      ...solve(withoutPivot & ~neighbors[pivot]),
    ];
    const selected = betterSelection(included, excluded, entries, comparable);
    memo.set(key, selected);
    return selected;
  };
  return solve((1n << BigInt(component.length)) - 1n);
}

/**
 * Selects compatible markets. When every member of a conflict component has
 * supplied net profit in the same asset, maximize that profit; otherwise maximize
 * compatible count. Explicit priorities break ties and determine nonce order.
 */
export function scheduleExecutionOpportunities({
  opportunities,
  priorityForMarket = () => 0,
  economicValueForOpportunity = () => null,
}) {
  if (!Array.isArray(opportunities)) {
    throw new TypeError("opportunities must be an array");
  }
  if (typeof priorityForMarket !== "function") {
    throw new TypeError("priorityForMarket must be a function");
  }
  if (typeof economicValueForOpportunity !== "function") {
    throw new TypeError("economicValueForOpportunity must be a function");
  }
  const compact = opportunities.filter((value) => value !== null && value !== undefined);
  const entries = compact.map((opportunity) => {
    const id = marketId(opportunity.marketId);
    const priority = priorityForMarket(id);
    if (!Number.isSafeInteger(priority) || priority < 0) {
      throw new TypeError(`execution priority for ${id} must be non-negative`);
    }
    const rawEconomicValue = economicValueForOpportunity(opportunity);
    let economicValue = null;
    if (rawEconomicValue !== null) {
      const netProfitBaseUnits = rawEconomicValue?.netProfitBaseUnits;
      if (typeof netProfitBaseUnits !== "bigint" || netProfitBaseUnits <= 0n) {
        throw new TypeError(`economic net profit for ${id} must be positive bigint`);
      }
      economicValue = Object.freeze({
        assetAddress: address(rawEconomicValue.assetAddress, `economic asset for ${id}`),
        netProfitBaseUnits,
      });
    }
    return {
      marketId: id,
      opportunity,
      priority,
      economicValue,
      resources: new Set(executionResourceKeys(opportunity)),
    };
  });
  const ids = new Set();
  for (const entry of entries) {
    if (ids.has(entry.marketId)) {
      throw new Error(`duplicate execution opportunity ${entry.marketId}`);
    }
    ids.add(entry.marketId);
  }
  const chains = new Set(entries.map(({ opportunity }) => String(opportunity.spec.chainId)));
  if (chains.size > 1) {
    throw new Error("execution opportunity batch must contain exactly one chain");
  }
  const adjacency = entries.map(() => new Set());
  for (let left = 0; left < entries.length; left += 1) {
    for (let right = left + 1; right < entries.length; right += 1) {
      if (!conflict(entries[left].resources, entries[right].resources)) continue;
      adjacency[left].add(right);
      adjacency[right].add(left);
    }
  }
  const selectedIndices = new Set(
    connectedComponents(adjacency).flatMap((component) =>
      maximumIndependentComponent(component, adjacency, entries),
    ),
  );
  const selectedEntries = entries
    .filter((_, index) => selectedIndices.has(index))
    .sort(compareEntry);
  const rejected = entries
    .filter((_, index) => !selectedIndices.has(index))
    .map((entry) => {
      const conflictsWith = selectedEntries
        .filter((selected) => conflict(entry.resources, selected.resources))
        .map(({ marketId: selectedId }) => selectedId)
        .sort();
      if (conflictsWith.length === 0) {
        throw new Error(`scheduler rejected compatible market ${entry.marketId}`);
      }
      return Object.freeze({
        opportunity: entry.opportunity,
        marketId: entry.marketId,
        reason: "conflicting-resources",
        conflictsWith: Object.freeze(conflictsWith),
      });
    })
    .sort((left, right) => left.marketId.localeCompare(right.marketId));
  return Object.freeze({
    selected: Object.freeze(
      selectedEntries.map(({ opportunity }) => opportunity),
    ),
    rejected: Object.freeze(rejected),
  });
}
