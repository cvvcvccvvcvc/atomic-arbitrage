function address(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`${label} is not a valid address`);
  }
  return value.toLowerCase();
}

function poolTokens(pool) {
  return [
    address(pool.token0?.address, `pool ${pool.id} token0`),
    address(pool.token1?.address, `pool ${pool.id} token1`),
  ];
}

function freezeRoute(route) {
  return Object.freeze({
    id: route.id,
    poolIds: Object.freeze([...route.poolIds]),
    tokenPath: Object.freeze([...route.tokenPath]),
  });
}

/** Validates explicit routes against one immutable pool-state generation. */
export function exactInputRoutes({
  routes = null,
  pools,
  tokenInAddress,
  tokenOutAddress,
}) {
  if (!Array.isArray(pools) || pools.length === 0) {
    throw new TypeError("pools must be a non-empty array");
  }
  const tokenIn = address(tokenInAddress, "route token in");
  const tokenOut = address(tokenOutAddress, "route token out");
  if (tokenIn === tokenOut) throw new Error("route endpoints must be distinct");
  const poolsById = new Map();
  for (const pool of pools) {
    if (!pool || typeof pool.id !== "string" || pool.id.length === 0) {
      throw new TypeError("every pool must have a non-empty id");
    }
    if (poolsById.has(pool.id)) throw new Error(`duplicate pool id ${pool.id}`);
    poolsById.set(pool.id, pool);
  }
  const configured =
    routes ??
    pools.map((pool) => ({
      id: pool.id,
      poolIds: [pool.id],
      tokenPath: [tokenInAddress, tokenOutAddress],
    }));
  if (!Array.isArray(configured) || configured.length === 0) {
    throw new TypeError("routes must be a non-empty array");
  }

  const routeIds = new Set();
  return Object.freeze(
    configured.map((route) => {
      if (!route || typeof route.id !== "string" || route.id.length === 0) {
        throw new TypeError("every route must have a non-empty id");
      }
      if (routeIds.has(route.id)) throw new Error(`duplicate route id ${route.id}`);
      routeIds.add(route.id);
      if (!Array.isArray(route.poolIds) || route.poolIds.length === 0) {
        throw new TypeError(`route ${route.id} must contain at least one pool`);
      }
      if (
        !Array.isArray(route.tokenPath) ||
        route.tokenPath.length !== route.poolIds.length + 1
      ) {
        throw new Error(`route ${route.id} token path must cover every pool hop`);
      }
      const tokenPath = route.tokenPath.map((token, index) =>
        address(token, `route ${route.id} token ${index}`),
      );
      if (tokenPath[0] !== tokenIn || tokenPath.at(-1) !== tokenOut) {
        throw new Error(`route ${route.id} does not connect the required endpoints`);
      }
      const seenPools = new Set();
      route.poolIds.forEach((poolId, index) => {
        if (typeof poolId !== "string" || poolId.length === 0) {
          throw new TypeError(`route ${route.id} contains an invalid pool id`);
        }
        if (seenPools.has(poolId)) {
          throw new Error(`route ${route.id} reuses pool ${poolId}`);
        }
        seenPools.add(poolId);
        const pool = poolsById.get(poolId);
        if (!pool) throw new Error(`route ${route.id} references unknown pool ${poolId}`);
        const actual = new Set(poolTokens(pool));
        if (!actual.has(tokenPath[index]) || !actual.has(tokenPath[index + 1])) {
          throw new Error(`route ${route.id} hop ${poolId} has incompatible tokens`);
        }
      });
      return freezeRoute({ ...route, tokenPath });
    }),
  );
}

/** Quotes a route without mutating its immutable pool-state generation. */
export function quoteExactInputRoute({
  route,
  tokenInAddress,
  amountIn,
  quotePoolExactInput,
}) {
  if (!route || !Array.isArray(route.poolIds) || !Array.isArray(route.tokenPath)) {
    throw new TypeError("route must be a normalized exact-input route");
  }
  if (address(tokenInAddress, "quote token in") !== route.tokenPath[0]) {
    throw new Error(`route ${route.id} received the wrong input token`);
  }
  if (typeof amountIn !== "bigint" || amountIn < 0n) {
    throw new TypeError("amountIn must be a non-negative bigint");
  }
  if (typeof quotePoolExactInput !== "function") {
    throw new TypeError("quotePoolExactInput must be a function");
  }
  if (route.poolIds.length === 1) {
    return quotePoolExactInput(route.poolIds[0], route.tokenPath[0], amountIn);
  }
  return (async () => {
    let currentAmount = amountIn;
    const hops = [];
    for (let index = 0; index < route.poolIds.length; index += 1) {
      const result = await quotePoolExactInput(
        route.poolIds[index],
        route.tokenPath[index],
        currentAmount,
      );
      if (typeof result?.amountOut !== "bigint" || result.amountOut < 0n) {
        throw new Error(`route ${route.id} hop ${route.poolIds[index]} returned invalid output`);
      }
      hops.push(
        Object.freeze({
          poolId: route.poolIds[index],
          tokenIn: route.tokenPath[index],
          tokenOut: route.tokenPath[index + 1],
          amountIn: currentAmount,
          amountOut: result.amountOut,
        }),
      );
      if (result.executable === false) {
        return Object.freeze({
          amountOut: 0n,
          executable: false,
          routeId: route.id,
          hops: Object.freeze(hops),
        });
      }
      currentAmount = result.amountOut;
    }
    return Object.freeze({
      amountOut: currentAmount,
      routeId: route.id,
      hops: Object.freeze(hops),
    });
  })();
}
