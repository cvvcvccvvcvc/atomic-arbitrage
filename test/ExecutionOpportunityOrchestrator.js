import { expect } from "chai";

import {
  createExecutionOpportunityHandler,
  createExecutionRehearsalHandler,
  executeOpportunityBatch,
} from "../src/app/services/executionOpportunityOrchestrator.js";

const runtimeHash = `0x${"11".repeat(32)}`;

function opportunity(marketId) {
  return { marketId, spec: { id: marketId, chainId: 1 } };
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
        return [
          { transactionHash: `0x${"22".repeat(32)}` },
          { transactionHash: `0x${"33".repeat(32)}` },
        ];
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

  it("uses the provider-neutral read client for reconciliation", async function () {
    const readRpcClient = { async request() {} };
    const pending = { transactionHash: runtimeHash };
    const handler = createExecutionOpportunityHandler({
      chainId: 1n,
      queue: { async pending() { return pending; } },
      policyReader: { async readPolicy() {} },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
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
      policyReader: { async readPolicy() {} },
      outcomeStore: {
        async readConsecutiveFailures() { return 0; },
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
