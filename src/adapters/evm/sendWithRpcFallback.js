const RETRYABLE_CODES = new Set([
  "NETWORK_ERROR",
  "TIMEOUT",
  "SERVER_ERROR",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EAI_AGAIN",
  "RPC_BLOCK_UNAVAILABLE",
]);
const RETRYABLE_RPC_CODES = new Set([-32603, -32005]);
const RETRYABLE_MESSAGE =
  /(?:timeout|timed out|socket|connection|network|fetch failed|rate.?limit|too many requests|capacity limit|compute units|service unavailable|bad gateway|gateway timeout|temporarily unavailable|no available upstreams|upstream lower height|block not found|missing trie node)/iu;

function requireAvailableBlock(method, result) {
  if (
    result === null &&
    (method === "eth_getBlockByNumber" || method === "eth_getBlockByHash")
  ) {
    throw Object.assign(new Error(`${method} returned no block`), {
      code: "RPC_BLOCK_UNAVAILABLE",
    });
  }
  return result;
}

export function isRetryableRpcError(error) {
  if (error?.code === "CALL_EXCEPTION" || error?.code === "BAD_DATA") return false;
  if (RETRYABLE_CODES.has(error?.code)) return true;
  const rpcCode = Number(error?.error?.code ?? error?.info?.error?.code);
  if (RETRYABLE_RPC_CODES.has(rpcCode)) return true;
  const status = Number(error?.status ?? error?.response?.status);
  if (status === 429 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return (
    RETRYABLE_MESSAGE.test(String(error?.message ?? error)) ||
    RETRYABLE_MESSAGE.test(
      String(error?.error?.message ?? error?.info?.error?.message ?? ""),
    )
  );
}

/**
 * Canonical state reads may receive a provider-generated CALL_EXCEPTION with
 * no EVM revert payload. The absence of revert evidence makes that response
 * ambiguous, so a bounded retry/fallback is safer than terminating a
 * long-running replica. Reverts carrying data remain deterministic.
 */
export function isRetryableCanonicalReadError(method, error) {
  if (isRetryableRpcError(error)) return true;
  return (
    method === "eth_call" &&
    error?.code === "CALL_EXCEPTION" &&
    (error?.data === null || error?.data === undefined || error?.data === "0x") &&
    error?.reason == null &&
    error?.revert == null
  );
}

/** Executes one logical read sequentially; healthy requests never fan out. */
export async function sendWithRpcFallback({
  method,
  params,
  attemptPlan,
  senders,
  onAttempt = () => undefined,
  shouldRetry = isRetryableRpcError,
}) {
  for (let attempt = 0; attempt < attemptPlan.length; attempt += 1) {
    const { endpointIndex } = attemptPlan[attempt];
    try {
      const result = requireAvailableBlock(
        method,
        await senders[endpointIndex](method, params),
      );
      onAttempt({ method, endpointIndex, attempt, failed: false });
      return result;
    } catch (error) {
      onAttempt({ method, endpointIndex, attempt, failed: true });
      if (!shouldRetry(error) || attempt === attemptPlan.length - 1) throw error;
    }
  }
  throw new Error("RPC attempt plan is empty");
}
