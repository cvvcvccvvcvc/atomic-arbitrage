import { expect } from "chai";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Transaction, Wallet, keccak256 } from "ethers";

import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import { reconcileExecutorDeploymentQueue } from "../src/app/services/reconcileExecutorDeploymentAction.js";

const OPERATION_HASH = `0x${"11".repeat(32)}`;
const BLOCK_HASH = `0x${"22".repeat(32)}`;
const sender = "0x1000000000000000000000000000000000000001";
const executorAddress = "0x2000000000000000000000000000000000000002";
const runtime = "0x60006000f3";
const deploymentData = "0x6001";

function transaction(overrides = {}) {
  return {
    hash: OPERATION_HASH,
    from: sender,
    to: null,
    nonce: "0x7",
    value: "0x0",
    input: deploymentData,
    blockNumber: "0x65",
    ...overrides,
  };
}

function receipt(overrides = {}) {
  return {
    transactionHash: OPERATION_HASH,
    status: "0x1",
    contractAddress: executorAddress,
    blockNumber: "0x65",
    blockHash: BLOCK_HASH,
    gasUsed: "0x186a0",
    effectiveGasPrice: "0xa",
    ...overrides,
  };
}

function rpc(resolve) {
  return {
    async request(...args) {
      return resolve(...args);
    },
  };
}

describe("executor deployment reconciliation", function () {
  let directory;
  let queue;
  let outcomeStore;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "executor-reconcile-"));
    queue = new FileExecutionQueue({
      statePath: path.join(directory, "deployment-queue.json"),
    });
    outcomeStore = new FileExecutionOutcomeStore({
      directory: path.join(directory, "outcomes"),
    });
    await queue.withLease(async (held) => {
      await held.append({
        operationId: OPERATION_HASH,
        details: {
          actionKind: "executor-deployment",
          chainId: "14",
          marketId: "market",
          artifactName: "Executor",
          nonce: "7",
          sender,
          executorAddress,
          runtimeHash: keccak256(runtime),
          deploymentDataHash: keccak256(deploymentData),
          preparationBlockNumber: 100,
          preparationBlockHash: `0x${"33".repeat(32)}`,
          gasLimit: "120000",
          requiredConfirmations: 2,
          maximumReplacementScanBlocks: 128,
          unsignedTransactionHash: `0x${"44".repeat(32)}`,
        },
      });
      await held.observe({ operationId: OPERATION_HASH, phase: "submitted" });
    });
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("verifies canonical receipt and deployed runtime before clearing", async function () {
    const result = await reconcileExecutorDeploymentQueue({
      queue,
      outcomeStore,
      rpcClient: rpc((method, params) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return receipt();
        if (method === "eth_getTransactionByHash") return transaction();
        if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
          return { number: "0x65", hash: BLOCK_HASH };
        }
        if (method === "eth_getBlockByNumber" && params[0] === "latest") {
          return { number: "0x66", hash: `0x${"55".repeat(32)}` };
        }
        if (method === "eth_getCode") return runtime;
        throw new Error(`unexpected RPC ${method} ${params}`);
      }),
    });

    expect(result).to.include({ resolved: true, phase: "clear" });
    expect(result.reconciled[0].outcome).to.include({
      actionKind: "executor-deployment",
      status: "succeeded",
      executorAddress,
      nativeGasCost: "1000000",
    });
    expect(await queue.pending()).to.equal(null);
  });

  it("keeps a deployment unresolved when the receipt omits gas cost", async function () {
    let failure;
    try {
      await reconcileExecutorDeploymentQueue({
        queue,
        outcomeStore,
        rpcClient: rpc((method, params) => {
          if (method === "eth_chainId") return "0xe";
          if (method === "eth_getTransactionReceipt") {
            return receipt({ effectiveGasPrice: null });
          }
          if (method === "eth_getTransactionByHash") return transaction();
          if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
            return { number: "0x65", hash: BLOCK_HASH };
          }
          if (method === "eth_getBlockByNumber" && params[0] === "latest") {
            return { number: "0x66", hash: `0x${"55".repeat(32)}` };
          }
          throw new Error(`unexpected RPC ${method}`);
        }),
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "receipt effective gas price must be a JSON-RPC quantity",
    );
    expect(await queue.pending()).to.not.equal(null);
  });

  it("keeps a visible pending deployment unresolved", async function () {
    const result = await reconcileExecutorDeploymentQueue({
      queue,
      outcomeStore,
      rpcClient: rpc((method) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return null;
        if (method === "eth_getTransactionByHash") {
          return transaction({ blockNumber: null });
        }
        throw new Error(`unexpected RPC ${method}`);
      }),
    });

    expect(result).to.include({ resolved: false, phase: "submitted-pending" });
    expect(await queue.pending()).to.include({ phase: "submitted-pending" });
  });

  it("leaves a never-submitted signed head available for exact resume", async function () {
    await queue.withLease(async (held) => {
      await held.observe({ operationId: OPERATION_HASH, phase: "signed" });
    });
    const result = await reconcileExecutorDeploymentQueue({
      queue,
      outcomeStore,
      rpcClient: rpc((method) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return null;
        if (method === "eth_getTransactionByHash") return null;
        if (method === "eth_getTransactionCount") return "0x7";
        if (method === "eth_getBlockByNumber") {
          return { number: "0x65", hash: BLOCK_HASH };
        }
        throw new Error(`unexpected RPC ${method}`);
      }),
    });
    expect(result).to.include({ resolved: false, phase: "signed" });
    expect(await queue.pending()).to.include({ phase: "signed" });
  });

  it("offers one exact retry for a dropped submitted deployment", async function () {
    const signer = new Wallet(`0x${"77".repeat(32)}`);
    const unsigned = Transaction.from({
      type: 0,
      chainId: 14n,
      nonce: 7,
      gasPrice: 10n,
      gasLimit: 120_000n,
      to: null,
      value: 0n,
      data: deploymentData,
    });
    const signedSerialized = await signer.signTransaction(unsigned);
    const signed = Transaction.from(signedSerialized);
    const retryQueue = new FileExecutionQueue({
      statePath: path.join(directory, "retry-queue.json"),
    });
    await retryQueue.withLease(async (held) => {
      await held.append({
        operationId: signed.hash,
        details: {
          actionKind: "executor-deployment",
          chainId: "14",
          marketId: "market",
          artifactName: "Executor",
          nonce: "7",
          sender: signer.address,
          executorAddress,
          runtimeHash: keccak256(runtime),
          deploymentDataHash: keccak256(deploymentData),
          preparationBlockNumber: 100,
          preparationBlockHash: `0x${"33".repeat(32)}`,
          gasLimit: "120000",
          requiredConfirmations: 2,
          maximumReplacementScanBlocks: 128,
          unsignedTransactionHash: keccak256(unsigned.unsignedSerialized),
          signedSerialized,
        },
      });
      await held.observe({
        operationId: signed.hash,
        phase: "submission-unknown",
        details: { errorCode: "TIMEOUT", submissionAttempts: 1 },
      });
    });
    const result = await reconcileExecutorDeploymentQueue({
      queue: retryQueue,
      outcomeStore,
      rpcClient: rpc((method) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return null;
        if (method === "eth_getTransactionByHash") return null;
        if (method === "eth_getTransactionCount") return "0x7";
        if (method === "eth_getBlockByNumber") {
          return { number: "0x65", hash: BLOCK_HASH };
        }
        throw new Error(`unexpected RPC ${method}`);
      }),
    });
    expect(result).to.include({
      resolved: false,
      phase: "resubmittable",
      operationId: signed.hash,
      submissionAttempts: 1,
    });

    await retryQueue.withLease(async (held) => {
      await held.observe({
        operationId: signed.hash,
        phase: "submission-hash-mismatch",
        details: {
          submittedHash: `0x${"99".repeat(32)}`,
          submissionAttempts: 1,
        },
      });
    });
    const terminal = await reconcileExecutorDeploymentQueue({
      queue: retryQueue,
      outcomeStore,
      rpcClient: rpc((method) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return null;
        if (method === "eth_getTransactionByHash") return null;
        if (method === "eth_getTransactionCount") return "0x7";
        if (method === "eth_getBlockByNumber") {
          return { number: "0x65", hash: BLOCK_HASH };
        }
        throw new Error(`unexpected RPC ${method}`);
      }),
    });
    expect(terminal).to.include({
      resolved: false,
      phase: "submission-hash-mismatch",
      operationId: signed.hash,
      submissionAttempts: 1,
    });
    expect((await retryQueue.pending()).phase).to.equal(
      "submission-hash-mismatch",
    );
  });

  it("fails closed when the created runtime differs from the reviewed wave", async function () {
    let failure = null;
    try {
      await reconcileExecutorDeploymentQueue({
        queue,
        outcomeStore,
        rpcClient: rpc((method, params) => {
          if (method === "eth_chainId") return "0xe";
          if (method === "eth_getTransactionReceipt") return receipt();
          if (method === "eth_getTransactionByHash") return transaction();
          if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
            return { number: "0x65", hash: BLOCK_HASH };
          }
          if (method === "eth_getBlockByNumber" && params[0] === "latest") {
            return { number: "0x66", hash: `0x${"55".repeat(32)}` };
          }
          if (method === "eth_getCode") return "0x6001";
          throw new Error(`unexpected RPC ${method} ${params}`);
        }),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.equal(
      "deployed executor runtime does not match the reviewed wave",
    );
    expect(await queue.pending()).to.not.equal(null);
  });

  it("does not accept an unrelated nonce replacement", async function () {
    const replacementHash = `0x${"66".repeat(32)}`;
    const result = await reconcileExecutorDeploymentQueue({
      queue,
      outcomeStore,
      rpcClient: rpc((method, params) => {
        if (method === "eth_chainId") return "0xe";
        if (method === "eth_getTransactionReceipt") return null;
        if (method === "eth_getTransactionByHash") return null;
        if (method === "eth_getTransactionCount") return "0x8";
        if (method === "eth_getBlockByNumber" && params[1] === true) {
          return {
            number: params[0],
            hash: BLOCK_HASH,
            transactions: [
              transaction({
                hash: replacementHash,
                to: "0x3000000000000000000000000000000000000003",
                input: "0xabcd",
              }),
            ],
          };
        }
        if (method === "eth_getBlockByNumber" && params[0] === "latest") {
          return { number: "0x65", hash: BLOCK_HASH };
        }
        throw new Error(`unexpected RPC ${method} ${params}`);
      }),
    });

    expect(result).to.include({
      resolved: false,
      phase: "unreviewed-replacement",
    });
    expect(await queue.pending()).to.include({ phase: "unreviewed-replacement" });
  });
});
