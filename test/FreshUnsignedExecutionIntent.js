import { expect } from "chai";

import { prepareFreshUnsignedExecutionIntent } from "../src/app/services/prepareFreshUnsignedExecutionIntent.js";

const executor = "0x2000000000000000000000000000000000000002";
const operator = "0x4000000000000000000000000000000000000004";
const blockHash = `0x${"11".repeat(32)}`;

function header(number = 123, hash = blockHash) {
  return { number: `0x${number.toString(16)}`, hash, timestamp: "0x64" };
}

function exactAudit(overrides = {}) {
  return {
    submissionFresh: true,
    executorMode: "deployed",
    executorAddress: executor,
    executorOperator: operator,
    runtimeHash: `0x${"22".repeat(32)}`,
    reused: false,
    executable: true,
    gasProfitable: true,
    exactBlockNumber: 123,
    exactBlockHash: blockHash,
    gasLimit: 120_000n,
    gasPriceWei: 10n,
    additionalNativeCostWei: 100n,
    unsignedTransactionSizeUpperBound: 512n,
    transactionMinimumProfit: 1_201n,
    exact: {
      profit: 1_500n,
      executionCall: {
        from: operator,
        to: executor,
        data: "0x1234",
        gas: "0x1d4c0",
      },
    },
    ...overrides,
  };
}

function rpc(headers) {
  const requests = [];
  return {
    requests,
    async request(method) {
      requests.push(method);
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getBlockByNumber") return headers.shift();
      if (method === "eth_getTransactionCount") return "0x7";
      throw new Error(`unexpected RPC method ${method}`);
    },
  };
}

describe("fresh unsigned execution intent", function () {
  it("forces a deployed audit and freezes an intent while its head is current", async function () {
    const client = rpc([header(), header()]);
    const calls = [];
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: client,
      auditor: {
        async audit(input) {
          calls.push(input);
          return exactAudit();
        },
      },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: { plan: {} },
      reviewedGasLimit: 120_000n,
      feePolicy: ({ audit }) => ({ gasPriceWei: audit.gasPriceWei }),
    });

    expect(result.ready).to.equal(true);
    expect(result.intent).to.include({ nonce: 7, exactBlockHash: blockHash });
    expect(calls).to.have.length(1);
    expect(calls[0]).to.include({ forceFresh: true });
    expect(calls[0].reviewedGasLimit).to.equal(120_000n);
    expect(calls[0].block).to.deep.equal({
      number: 123,
      hash: blockHash,
      timestamp: 100,
    });
  });

  it("returns a classified stale result when the head changes during audit", async function () {
    const client = rpc([header(), header(124, `0x${"33".repeat(32)}`)]);
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: client,
      auditor: { async audit() { return exactAudit(); } },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: {},
      feePolicy: () => ({ gasPriceWei: 10n }),
    });

    expect(result).to.include({
      ready: false,
      reason: "head-changed-during-fresh-audit",
    });
  });

  it("passes the pinned base fee to a zero-RPC EIP-1559 fee policy", async function () {
    const withBaseFee = { ...header(), baseFeePerGas: "0x6" };
    let observedBlock = null;
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: rpc([withBaseFee, withBaseFee]),
      auditor: { async audit() { return exactAudit(); } },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: {},
      feePolicy: ({ block }) => {
        observedBlock = block;
        return { maxFeePerGasWei: 10n, maxPriorityFeePerGasWei: 4n };
      },
    });

    expect(result.ready).to.equal(true);
    expect(observedBlock.baseFeePerGas).to.equal(6n);
    expect(result.intent.transaction).to.include({
      maxFeePerGas: "10",
      maxPriorityFeePerGas: "4",
    });
  });

  it("does not read a nonce when the fresh exact audit is unprofitable", async function () {
    const client = rpc([header()]);
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: client,
      auditor: {
        async audit() {
          return exactAudit({ gasProfitable: false, reason: "gas-cost" });
        },
      },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: {},
      feePolicy: () => ({ gasPriceWei: 10n }),
    });

    expect(result).to.include({ ready: false, reason: "gas-cost" });
    expect(client.requests).to.not.include("eth_getTransactionCount");
  });

  it("builds direct calldata without exact audit when static policy allows it", async function () {
    const client = rpc([header(), header()]);
    const calls = { audit: 0, prepare: 0 };
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: client,
      auditor: {
        async audit() {
          calls.audit += 1;
          throw new Error("exact audit must not run");
        },
        async prepareExecution(input) {
          calls.prepare += 1;
          expect(input).to.include({ minimumProfit: 1_201n, gasLimit: 120_000n });
          return {
            ready: true,
            preflighted: false,
            executorMode: "deployed",
            executorAddress: executor,
            executorOperator: operator,
            runtimeHash: `0x${"22".repeat(32)}`,
            blockNumber: 123,
            blockHash,
            gasLimit: 120_000n,
            transactionMinimumProfit: 1_201n,
            executionCall: {
              from: operator,
              to: executor,
              data: "0x1234",
              gas: "0x1d4c0",
            },
          };
        },
      },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: { plan: { localNetProfitBaseUnits: 1_500n } },
      preflightMode: "disabled",
      reviewedGasLimit: 120_000n,
      minimumProfitBaseUnits: 1_201n,
      maximumFeePerGasWei: 10n,
      additionalNativeFeeUpperBoundWei: 100n,
      feePolicy: ({ audit }) => ({ gasPriceWei: audit.gasPriceWei }),
    });

    expect(result.ready).to.equal(true);
    expect(result.intent).to.include({
      preflightMode: "disabled",
      exactProfit: null,
      nonce: 7,
    });
    expect(calls).to.deep.equal({ audit: 0, prepare: 1 });
    expect(client.requests).to.deep.equal([
      "eth_chainId",
      "eth_getBlockByNumber",
      "eth_getBlockByNumber",
      "eth_getTransactionCount",
    ]);
  });

  it("skips direct preparation below the static minimum", async function () {
    const client = rpc([header()]);
    let prepared = false;
    const result = await prepareFreshUnsignedExecutionIntent({
      rpcClient: client,
      auditor: {
        async prepareExecution() {
          prepared = true;
        },
      },
      marketId: "base-usdc-weth",
      chainId: 8_453n,
      spec: { id: "base-usdc-weth" },
      marketView: {},
      selected: { plan: { localNetProfitBaseUnits: 1_200n } },
      preflightMode: "disabled",
      reviewedGasLimit: 120_000n,
      minimumProfitBaseUnits: 1_201n,
      maximumFeePerGasWei: 10n,
      additionalNativeFeeUpperBoundWei: 100n,
      feePolicy: () => ({ gasPriceWei: 10n }),
    });

    expect(result).to.include({
      ready: false,
      reason: "local-profit-below-static-minimum",
    });
    expect(prepared).to.equal(false);
    expect(client.requests).to.not.include("eth_getTransactionCount");
  });
});
