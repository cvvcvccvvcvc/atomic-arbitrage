import { expect } from "chai";

import {
  createExecutionOpportunityHandler,
  createExecutionRehearsalHandler,
  executeOpportunityBatch,
} from "../src/app/services/executionOpportunityOrchestrator.js";

const runtimeHash = `0x${"11".repeat(32)}`;
const headHash = `0x${"22".repeat(32)}`;
const executorAddress = "0x2000000000000000000000000000000000000002";

function opportunity(marketId) {
  return { marketId, spec: { id: marketId, chainId: 1 } };
}

function armedPolicy(marketIds, globalState = "armed") {
  return {
    version: 1,
    globalState,
    markets: marketIds.map((marketId) => ({
      marketId,
      state: "armed",
      chainId: "1",
      executorAddress,
      runtimeHash,
      maximumGasLimit: "120000",
      maximumFeePerGasWei: "10",
      preflightMode: "required",
      minimumNetProfitBaseUnits: "1",
      maximumConsecutiveFailures: 2,
      requiredConfirmations: 2,
      maximumReplacementScanBlocks: 256,
    })),
  };
}

function preparedIntent(marketId) {
  return {
    marketId,
    chainId: 1n,
    executorAddress,
    runtimeHash,
    preflightMode: "required",
    exactBlockNumber: 123,
    exactBlockHash: headHash,
    gasLimit: 120_000n,
    transactionMinimumProfit: 2n,
    maximumGasCostDepositToken: 1n,
    transaction: { gasPrice: 10n },
  };
}

describe("execution opportunity orchestrator", function () {
  it("reconciles the durable queue before considering a new block", async function () {
    let executions = 0;
    const results = await executeOpportunityBatch({
      handler: {
        async reconcilePending() {
          return { resolved: false, phase: "submitted-pending" };
        },
        async executeBatch() {
          executions += 1;
        },
      },
      opportunities: [opportunity("first")],
    });

    expect(executions).to.equal(0);
    expect(results).to.deep.equal([
      {
        marketId: null,
        result: {
          kind: "reconciliation",
          reconciliation: { resolved: false, phase: "submitted-pending" },
        },
      },
    ]);
  });

  it("reconciles a pending action when the new block has no opportunity", async function () {
    let executions = 0;
    const results = await executeOpportunityBatch({
      handler: {
        async reconcilePending() {
          return { resolved: false, phase: "submitted-pending" };
        },
        async executeBatch() {
          executions += 1;
        },
      },
      opportunities: [],
    });

    expect(executions).to.equal(0);
    expect(results).to.deep.equal([
      {
        marketId: null,
        result: {
          kind: "reconciliation",
          reconciliation: { resolved: false, phase: "submitted-pending" },
        },
      },
    ]);
  });

  it("returns every independent submission and market-local skip", async function () {
    const values = [opportunity("first"), null, opportunity("second")];
    const results = await executeOpportunityBatch({
      handler: {
        async reconcilePending() { return null; },
        async executeBatch(opportunities) {
          expect(opportunities).to.equal(values);
          return [
            {
              marketId: "first",
              result: {
                kind: "submitted",
                submitted: { transactionHash: runtimeHash },
              },
            },
            {
              marketId: "second",
              result: { kind: "skipped", reason: "conflicting-resources" },
            },
          ];
        },
      },
      opportunities: values,
    });

    expect(results.map(({ marketId, result }) => [marketId, result.kind])).to.deep.equal([
      ["first", "submitted"],
      ["second", "skipped"],
    ]);
  });

  it("rejects an invalid execution-handler result", async function () {
    let failure = null;
    try {
      await executeOpportunityBatch({
        handler: {
          async reconcilePending() { return null; },
          async executeBatch() {
            return [{ marketId: "market", result: { kind: "unknown" } }];
          },
        },
        opportunities: [opportunity("market")],
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal("execution handler returned an invalid result");
  });

  it("composes one prepared batch into one durable submission call", async function () {
    const calls = [];
    const readRpcClient = { async request() {} };
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return null; } },
      policyReader: { async readPolicy() {} },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() { return new Map(); },
        async recordOutcome() {},
      },
      readRpcClient,
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() {} },
      auditorForMarket(marketId) {
        calls.push(["auditor", marketId]);
      },
      feePolicyForMarket(marketId) {
        calls.push(["fees", marketId]);
      },
      async prepareBatch(input) {
        expect(input.readRpcClient).to.equal(readRpcClient);
        calls.push(["prepare", input.chainId, input.opportunities.length]);
        return {
          entries: [
            {
              opportunity: input.opportunities[0],
              intent: { marketId: "first" },
              authorizedPolicy: { marketId: "first" },
            },
            {
              opportunity: input.opportunities[1],
              intent: { marketId: "second" },
              authorizedPolicy: { marketId: "second" },
            },
          ],
          skipped: [],
          availableNativeBalanceWei: 100n,
        };
      },
      async reconcileQueue() {},
      async executeUnsignedBatch(input) {
        calls.push([
          "execute",
          input.entries.map(({ intent }) => intent.marketId),
          input.availableNativeBalanceWei,
        ]);
        return {
          submitted: [
            { transactionHash: `0x${"22".repeat(32)}` },
            { transactionHash: `0x${"33".repeat(32)}` },
          ],
          stoppedReason: null,
        };
      },
    });

    const results = await handler.executeBatch([
      opportunity("first"),
      opportunity("second"),
    ]);
    expect(results.map(({ result }) => result.kind)).to.deep.equal([
      "submitted",
      "submitted",
    ]);
    expect(calls).to.deep.equal([
      ["prepare", 1n, 2],
      ["execute", ["first", "second"], 100n],
    ]);
  });

  it("stops an unsigned batch tail when the operator pauses during submission", async function () {
    let policy = armedPolicy(["first", "second"]);
    let snapshotReads = 0;
    const journal = [];
    const values = [opportunity("first"), opportunity("second")];
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return null; } },
      policyReader: { async readPolicy() { return policy; } },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() {
          snapshotReads += 1;
          return new Map();
        },
        async recordOutcome() {},
      },
      readRpcClient: {
        async request(method) {
          if (method === "eth_chainId") return "0x1";
          if (method === "eth_getBlockByNumber") {
            return { number: "0x7b", hash: headHash, timestamp: "0x1" };
          }
          throw new Error(`unexpected ${method}`);
        },
      },
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() {} },
      recorder: {
        async recordPreparedBatch({ prepared, preparationLatencyMs }) {
          expect(prepared.entries).to.have.length(2);
          expect(preparationLatencyMs).to.be.at.least(0);
          journal.push("prepared");
        },
        async recordExecutionResult({ execution }) {
          expect(execution.stoppedReason).to.equal("global-paused");
          journal.push("result");
        },
      },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch() {
        return {
          entries: values.map((value) => ({
            opportunity: value,
            intent: preparedIntent(value.marketId),
            authorizedPolicy: { marketId: value.marketId },
          })),
          skipped: [],
          currentBlock: { number: 123, hash: headHash },
          availableNativeBalanceWei: 1n,
        };
      },
      async reconcileQueue() {},
      async executeUnsignedBatch({ entries, authorizeBeforeSubmission }) {
        expect(journal).to.deep.equal(["prepared"]);
        const submitted = [];
        for (const { intent } of entries) {
          const decision = await authorizeBeforeSubmission(intent, {
            requiredConfirmations: 2,
            maximumReplacementScanBlocks: 256,
          });
          if (!decision.authorized) {
            return { submitted, stoppedReason: decision.reason };
          }
          submitted.push({ transactionHash: runtimeHash });
          policy = armedPolicy(["first", "second"], "paused");
        }
        return { submitted, stoppedReason: null };
      },
    });

    const result = await handler.executeBatch(values);
    expect(result.map(({ result: value }) => [value.kind, value.reason])).to.deep.equal([
      ["submitted", undefined],
      ["skipped", "global-paused"],
    ]);
    expect(snapshotReads).to.equal(1);
    expect(journal).to.deep.equal(["prepared", "result"]);
  });

  it("denies stale head, new failures, and changed reconciliation controls", async function () {
    for (const scenario of [
      { headNumber: 124, failures: 0, reason: "head-changed-before-submission" },
      { headNumber: 123, failures: 2, reason: "failure-circuit-open" },
      { headNumber: 123, failures: 0, confirmations: 3, reason: "reconciliation-policy-changed" },
    ]) {
      const value = opportunity("first");
      const policy = armedPolicy(["first"]);
      if (scenario.confirmations) {
        policy.markets[0].requiredConfirmations = scenario.confirmations;
      }
      const handler = createExecutionOpportunityHandler({
        chainId: 1n,
        queue: { async pending() { return null; } },
        policyReader: { async readPolicy() { return policy; } },
        outcomeStore: {
          async readConsecutiveFailures() { return 0; },
          async readConsecutiveFailuresSnapshot() {
            return new Map([["first", scenario.failures]]);
          },
          async recordOutcome() {},
        },
        readRpcClient: {
          async request(method) {
            if (method === "eth_chainId") return "0x1";
            if (method === "eth_getBlockByNumber") {
              return {
                number: `0x${scenario.headNumber.toString(16)}`,
                hash: headHash,
                timestamp: "0x1",
              };
            }
            throw new Error(`unexpected ${method}`);
          },
        },
        signer: { async signTransaction() {} },
        submitter: { async submitRawTransaction() {} },
        auditorForMarket() {},
        feePolicyForMarket() {},
        async prepareBatch() {
          return {
            entries: [{
              opportunity: value,
              intent: preparedIntent("first"),
              authorizedPolicy: { marketId: "first" },
            }],
            skipped: [],
            currentBlock: { number: 123, hash: headHash },
            availableNativeBalanceWei: 1n,
          };
        },
        async reconcileQueue() {},
        async executeUnsignedBatch({ entries, authorizeBeforeSubmission }) {
          const decision = await authorizeBeforeSubmission(entries[0].intent, {
            requiredConfirmations: 2,
            maximumReplacementScanBlocks: 256,
          });
          return { submitted: [], stoppedReason: decision.reason };
        },
      });

      const [result] = await handler.executeBatch([value]);
      expect(result.result).to.deep.equal({ kind: "skipped", reason: scenario.reason });
    }
  });

  it("does not automatically resend a pending identity after global pause", async function () {
    let sends = 0;
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return { operationId: runtimeHash }; } },
      policyReader: { async readPolicy() { return armedPolicy(["first"], "paused"); } },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() { return new Map(); },
        async recordOutcome() {},
      },
      readRpcClient: { async request() {} },
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() { sends += 1; } },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch() {},
      async reconcileQueue() {
        return {
          resolved: false,
          phase: "resubmittable",
          operationId: runtimeHash,
          submissionAttempts: 1,
        };
      },
      async resubmitQueueHead({ authorizeResubmission }) {
        const authorization = await authorizeResubmission({
          record: {
            details: {
              marketId: "first",
              chainId: "1",
              executorAddress,
              runtimeHash,
              preflightMode: "required",
              transactionMinimumProfit: "2",
              maximumGasCostDepositToken: "1",
              gasLimit: "120000",
            },
          },
          transaction: { toJSON() { return { gasPrice: "10" }; } },
        });
        return { resubmitted: false, reason: authorization.reason };
      },
    });

    expect(await handler.reconcilePending()).to.include({
      resolved: false,
      phase: "resubmission-blocked",
      reason: "global-paused",
    });
    expect(sends).to.equal(0);
  });

  it("uses the provider-neutral read client for reconciliation", async function () {
    const readRpcClient = { async request() {} };
    const pending = { transactionHash: runtimeHash };
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return pending; } },
      policyReader: { async readPolicy() {} },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() { return new Map(); },
        async recordOutcome() {},
      },
      readRpcClient,
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() {} },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch() {},
      async reconcileQueue(input) {
        expect(input.rpcClient).to.equal(readRpcClient);
        return { resolved: false, phase: "submitted-pending" };
      },
      async executeUnsignedBatch() {},
    });

    expect(await handler.reconcilePending()).to.deep.equal({
      resolved: false,
      phase: "submitted-pending",
    });
  });

  it("resubmits exact durable bytes only after reconciliation authorizes it", async function () {
    const readRpcClient = { async request() {} };
    const queue = { async pending() { return { operationId: runtimeHash }; } };
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue,
      policyReader: { async readPolicy() { return armedPolicy(["first"]); } },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() { return new Map(); },
        async recordOutcome() {},
      },
      readRpcClient,
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() {} },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch() {},
      async executeUnsignedBatch() {},
      async reconcileQueue() {
        return {
          resolved: false,
          phase: "resubmittable",
          operationId: runtimeHash,
          submissionAttempts: 1,
        };
      },
      async resubmitQueueHead(input) {
        expect(input).to.include({
          queue,
          operationId: runtimeHash,
          expectedSubmissionAttempts: 1,
        });
        const decision = await input.authorizeResubmission({
          record: {
            details: {
              marketId: "first",
              chainId: "1",
              executorAddress,
              runtimeHash,
              preflightMode: "required",
              transactionMinimumProfit: "2",
              maximumGasCostDepositToken: "1",
              gasLimit: "120000",
            },
          },
          transaction: { toJSON() { return { gasPrice: "10" }; } },
        });
        expect(decision.authorized).to.equal(true);
        return { transactionHash: runtimeHash };
      },
    });

    expect(await handler.reconcilePending()).to.deep.equal({
      resolved: false,
      phase: "resubmitted",
      transactionHash: runtimeHash,
      submissionAttempts: 2,
    });
  });

  it("surfaces prepared skips without invoking the signer boundary", async function () {
    let submissions = 0;
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return null; } },
      policyReader: { async readPolicy() {} },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
        async readConsecutiveFailuresSnapshot() { return new Map(); },
        async recordOutcome() {},
      },
      readRpcClient: { async request() {} },
      signer: { async signTransaction() {} },
      submitter: { async submitRawTransaction() {} },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch({ opportunities }) {
        return {
          entries: [],
          skipped: [
            {
              marketId: opportunities[0].marketId,
              reason: "global-paused",
            },
          ],
          availableNativeBalanceWei: 0n,
        };
      },
      async reconcileQueue() {},
      async executeUnsignedBatch() { submissions += 1; },
    });

    const results = await handler.executeBatch([opportunity("first")]);
    expect(results).to.deep.equal([
      {
        marketId: "first",
        result: { kind: "skipped", reason: "global-paused" },
      },
    ]);
    expect(submissions).to.equal(0);
  });

  it("rehearses the production batch without signer or submission custody", async function () {
    const recorded = [];
    const validated = [];
    const preparedHash = `0x${"44".repeat(32)}`;
    const handler = createExecutionRehearsalHandler({
      chainId: 1n,
      policyReader: { async readPolicy() {} },
      failureReader: { async readConsecutiveFailures() { return 0; } },
      readRpcClient: { async request() {} },
      recorder: {
        async recordPreparedBatch(input) { recorded.push(input); },
      },
      auditorForMarket() {},
      feePolicyForMarket() {},
      async prepareBatch({ opportunities }) {
        return {
          entries: [
            {
              opportunity: opportunities[0],
              intent: { unsignedTransactionHash: preparedHash },
            },
          ],
          skipped: [
            { marketId: opportunities[1].marketId, reason: "conflicting-resources" },
          ],
          availableNativeBalanceWei: 1n,
        };
      },
      validateBatch(input) { validated.push(input); },
    });

    expect(handler.sendsTransactions).to.equal(false);
    expect(await handler.reconcilePending()).to.equal(null);
    expect(
      await executeOpportunityBatch({
        handler,
        opportunities: [opportunity("first"), opportunity("second")],
      }),
    ).to.deep.equal([
      {
        marketId: "first",
        result: {
          kind: "prepared",
          unsignedTransactionHash: preparedHash,
        },
      },
      {
        marketId: "second",
        result: { kind: "skipped", reason: "conflicting-resources" },
      },
    ]);
    expect(recorded).to.have.length(1);
    expect(recorded[0].chainId).to.equal(1n);
    expect(validated).to.have.length(1);
    expect(validated[0].availableNativeBalanceWei).to.equal(1n);
  });
});
