import { expect } from "chai";

import {
  configuredExplicitRpcUrls,
  configuredRpcUrls,
} from "../src/config/configuredRpcUrls.js";
import { rpcEndpointRetryPlan } from "../src/config/rpcEndpointRetryPlan.js";
import {
  isRetryableCanonicalReadError,
  isRetryableRpcError,
  sendWithRpcFallback,
} from "../src/adapters/evm/sendWithRpcFallback.js";
import { readLatestWithRpcFallback } from "../src/adapters/evm/readLatestWithRpcFallback.js";
import { configureExactRpcDefault } from "../src/config/configureExactRpcDefault.js";

const specs = [
  {
    providerEnvironment: {
      rpc: ["PRIMARY_RPC", "FALLBACK_RPC"],
      wss: ["PRIMARY_WSS", "FALLBACK_WSS"],
    },
  },
];

describe("RPC endpoint configuration", function () {
  it("resolves and deduplicates role-specific endpoints in declared order", function () {
    expect(
      configuredRpcUrls({
        specs,
        kind: "wss",
        scheme: "wss://",
        environment: {
          PRIMARY_WSS: "wss://primary.invalid",
          FALLBACK_WSS: "wss://fallback.invalid",
        },
      }),
    ).to.deep.equal(["wss://primary.invalid", "wss://fallback.invalid"]);
  });

  it("supports an explicit primary and comma-separated cold fallbacks", function () {
    expect(
      configuredRpcUrls({
        specs,
        kind: "rpc",
        scheme: "http",
        environment: {
          SHADOW_CANONICAL_RPC_URL: "https://primary.invalid",
          SHADOW_CANONICAL_RPC_FALLBACK_URLS:
            "https://fallback-a.invalid, https://fallback-b.invalid",
        },
      }),
    ).to.deep.equal([
      "https://primary.invalid",
      "https://fallback-a.invalid",
      "https://fallback-b.invalid",
    ]);
  });

  it("resolves an independent exact-audit provider role", function () {
    expect(
      configuredExplicitRpcUrls({
        primaryName: "SHADOW_EXACT_RPC_URL",
        fallbackName: "SHADOW_EXACT_RPC_FALLBACK_URLS",
        scheme: "http",
        environment: {
          SHADOW_EXACT_RPC_URL: "https://exact.invalid",
          SHADOW_EXACT_RPC_FALLBACK_URLS:
            "https://fallback.invalid,https://exact.invalid",
        },
      }),
    ).to.deep.equal([
      "https://exact.invalid",
      "https://fallback.invalid",
    ]);
  });

  it("assigns the first configured exact-read alias without inventing a value", function () {
    const environment = { FALLBACK_RPC: "https://fallback.invalid" };
    expect(
      configureExactRpcDefault({
        providerNames: ["PRIMARY_RPC", "FALLBACK_RPC"],
        environment,
      }),
    ).to.equal(true);
    expect(environment.SHADOW_EXACT_RPC_URL).to.equal(
      "https://fallback.invalid",
    );

    const missing = {};
    expect(
      configureExactRpcDefault({
        providerNames: ["PRIMARY_RPC"],
        environment: missing,
      }),
    ).to.equal(false);
    expect(missing).not.to.have.property("SHADOW_EXACT_RPC_URL");
  });

  it("preserves an explicit exact-read endpoint", function () {
    const environment = {
      SHADOW_EXACT_RPC_URL: "https://exact.invalid",
      PRIMARY_RPC: "https://primary.invalid",
    };
    expect(
      configureExactRpcDefault({
        providerNames: ["PRIMARY_RPC"],
        environment,
      }),
    ).to.equal(false);
    expect(environment.SHADOW_EXACT_RPC_URL).to.equal("https://exact.invalid");
  });

  it("retries primary once, checks fallbacks once, then returns to primary", function () {
    expect(
      rpcEndpointRetryPlan([
        "wss://primary.invalid",
        "wss://fallback-a.invalid",
        "wss://fallback-b.invalid",
      ]).map(({ endpointIndex }) => endpointIndex),
    ).to.deep.equal([0, 0, 1, 2, 0]);
  });

  it("uses the fallback only after two retryable primary failures", async function () {
    const calls = [];
    const attempts = [];
    const primary = async () => {
      calls.push("primary");
      throw Object.assign(new Error("request timed out"), { code: "TIMEOUT" });
    };
    const fallback = async () => {
      calls.push("fallback");
      return "ok";
    };

    expect(
      await sendWithRpcFallback({
        method: "eth_getBlockByNumber",
        params: ["latest", false],
        attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
        senders: [primary, fallback],
        onAttempt: (attempt) => attempts.push(attempt),
      }),
    ).to.equal("ok");
    expect(calls).to.deep.equal(["primary", "primary", "fallback"]);
    expect(attempts.map(({ endpointIndex, failed }) => [endpointIndex, failed])).to.deep.equal([
      [0, true],
      [0, true],
      [1, false],
    ]);
  });

  it("falls back when a provider has announced a block but cannot serve it", async function () {
    const calls = [];
    const result = await sendWithRpcFallback({
      method: "eth_getBlockByNumber",
      params: ["0x64", false],
      attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
      senders: [
        async () => {
          calls.push("primary");
          return null;
        },
        async () => {
          calls.push("fallback");
          return { number: "0x64" };
        },
      ],
    });

    expect(result).to.deep.equal({ number: "0x64" });
    expect(calls).to.deep.equal(["primary", "primary", "fallback"]);
  });

  it("recognizes an upstream state-height mismatch as retryable", function () {
    expect(
      isRetryableRpcError(
        new Error("no available upstreams: upstream lower height"),
      ),
    ).to.equal(true);
  });

  it("recognizes a provider block-availability race as retryable", function () {
    expect(isRetryableRpcError(new Error("block not found: 0x311e329"))).to.equal(
      true,
    );
  });

  it("falls back when a provider has pruned the requested state trie", async function () {
    const calls = [];
    const result = await sendWithRpcFallback({
      method: "eth_getCode",
      params: ["0x0000000000000000000000000000000000000001", "0x4314b27"],
      attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
      senders: [
        async () => {
          calls.push("primary");
          throw Object.assign(new Error("could not coalesce error"), {
            code: "UNKNOWN_ERROR",
            error: { code: -32000, message: "missing trie node: state is not available" },
          });
        },
        async () => {
          calls.push("fallback");
          return "0x6000";
        },
      ],
    });

    expect(result).to.equal("0x6000");
    expect(calls).to.deep.equal(["primary", "primary", "fallback"]);
    expect(isRetryableRpcError(new Error("execution reverted"))).to.equal(false);
  });

  it("retries a low-level connection reset on the primary", async function () {
    let calls = 0;
    const result = await sendWithRpcFallback({
      method: "eth_call",
      params: [],
      attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
      senders: [
        async () => {
          calls += 1;
          if (calls === 1) {
            throw Object.assign(new Error("read ECONNRESET"), {
              code: "ECONNRESET",
            });
          }
          return "ok";
        },
        async () => "fallback",
      ],
    });

    expect(result).to.equal("ok");
    expect(calls).to.equal(2);
  });

  it("does not repeat deterministic execution failures", async function () {
    const calls = [];
    const error = Object.assign(new Error("execution reverted"), {
      code: "CALL_EXCEPTION",
    });
    let caught;
    try {
      await sendWithRpcFallback({
        method: "eth_call",
        params: [],
        attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
        senders: [
          async () => {
            calls.push("primary");
            throw error;
          },
          async () => {
            calls.push("fallback");
            return "unexpected";
          },
        ],
      });
    } catch (failure) {
      caught = failure;
    }
    expect(caught).to.equal(error);
    expect(calls).to.deep.equal(["primary"]);
    expect(isRetryableRpcError(error)).to.equal(false);
  });

  it("falls back for an eth_call failure without EVM revert evidence", async function () {
    const calls = [];
    const error = Object.assign(new Error("missing revert data"), {
      code: "CALL_EXCEPTION",
      data: null,
      reason: null,
      revert: null,
    });
    const result = await sendWithRpcFallback({
      method: "eth_call",
      params: [],
      attemptPlan: rpcEndpointRetryPlan(["primary", "fallback"]),
      senders: [
        async () => {
          calls.push("primary");
          throw error;
        },
        async () => {
          calls.push("fallback");
          return "ok";
        },
      ],
      shouldRetry: (failure) =>
        isRetryableCanonicalReadError("eth_call", failure),
    });

    expect(result).to.equal("ok");
    expect(calls).to.deep.equal(["primary", "primary", "fallback"]);
  });

  it("does not replay a canonical call with concrete revert data", function () {
    const error = Object.assign(new Error("execution reverted"), {
      code: "CALL_EXCEPTION",
      data: "0x08c379a0",
      reason: "reverted",
    });
    expect(isRetryableCanonicalReadError("eth_call", error)).to.equal(false);
  });

  it("keeps a latest-block snapshot on one fallback and closes every provider", async function () {
    const destroyed = [];
    const providers = {
      primary: {
        async getBlock() {
          throw Object.assign(new Error("request timed out"), { code: "TIMEOUT" });
        },
        destroy() {
          destroyed.push("primary");
        },
      },
      fallback: {
        async getBlock() {
          return { number: 42, hash: "0x42" };
        },
        destroy() {
          destroyed.push("fallback");
        },
      },
    };

    const result = await readLatestWithRpcFallback({
      urls: ["primary", "fallback"],
      chainId: 1,
      providerFactory: (url) => providers[url],
      read: async ({ provider, block }) => ({ provider, block }),
    });

    expect(result.endpointIndex).to.equal(1);
    expect(result.value.provider).to.equal(providers.fallback);
    expect(result.value.block.number).to.equal(42);
    expect(destroyed).to.deep.equal(["primary", "fallback"]);
  });
});
