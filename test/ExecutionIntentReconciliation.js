import { expect } from "chai";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  AbiCoder,
  Interface,
  Transaction,
  Wallet,
  id,
  keccak256,
  zeroPadValue,
} from "ethers";

import { FileExecutionQueue } from "../src/adapters/persistence/fileExecutionQueue.js";
import { FileExecutionOutcomeStore } from "../src/adapters/persistence/fileExecutionOutcomeStore.js";
import {
  reconcileExecutionIntentQueue,
} from "../src/app/services/reconcileExecutionIntentAction.js";

const HASH = (byte) => `0x${byte.repeat(64)}`;
const OPERATION_HASH = HASH("1");
const REPLACEMENT_HASH = HASH("2");
const BLOCK_HASH = HASH("a");
const sender = new Wallet(`0x${"33".repeat(32)}`).address;
const executor = "0x2000000000000000000000000000000000000002";
const coder = AbiCoder.defaultAbiCoder();
const operatorFeeOracle = new Interface([
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);
const calldata = "0x1234";

function executedLog({ transactionHash = OPERATION_HASH, profit = 120n } = {}) {
  return {
    address: executor,
    transactionHash,
    topics: [
      id("Executed(address,uint256,uint256,uint256,uint256,uint256)"),
      zeroPadValue(sender, 32),
    ],
    data: coder.encode(
      ["uint256", "uint256", "uint256", "uint256", "uint256"],
      [10n, 20n, 30n, 40n, profit],
    ),
  };
}

function transaction({
  hash = OPERATION_HASH,
  from = sender,
  to = executor,
  nonce = "0x7",
  input = calldata,
  value = "0x0",
  blockNumber = "0x65",
} = {}) {
  return { hash, from, to, nonce, input, value, blockNumber };
}

function receipt({
  transactionHash = OPERATION_HASH,
  blockNumber = "0x65",
  blockHash = BLOCK_HASH,
  status = "0x1",
  l1Fee = "0x0",
  logs = [executedLog({ transactionHash })],
} = {}) {
  return {
    transactionHash,
    blockNumber,
    blockHash,
    status,
    gasUsed: "0x64",
    effectiveGasPrice: "0x2",
    l1Fee,
    logs,
  };
}

function rpc(handler, { operatorFee = 0n } = {}) {
  return {
    calls: [],
    async request(method, params) {
      this.calls.push({ method, params });
      if (method === "eth_call") {
        expect(params[0].to.toLowerCase()).to.equal(
          "0x420000000000000000000000000000000000000f",
        );
        expect(["0x65", "0x66"]).to.include(params[1]);
        expect(
          operatorFeeOracle.decodeFunctionData("getOperatorFee", params[0].data)[0],
        ).to.equal(100n);
        return operatorFeeOracle.encodeFunctionResult("getOperatorFee", [operatorFee]);
      }
      return handler(method, params);
    },
  };
}

async function seed(queue, { chainId = "8453", marketId = "base-usdc-weth" } = {}) {
  await queue.withLease(async (held) => {
    await held.append({
      operationId: OPERATION_HASH,
      details: {
        chainId,
        marketId,
        nonce: "7",
        sender,
        executorAddress: executor,
        exactBlockNumber: 100,
        exactBlockHash: HASH("b"),
        gasLimit: "200000",
        auditedGasPriceWei: "2",
        transactionMinimumProfit: "100",
        exactProfit: "120",
        preflightMode: "required",
        runtimeHash: HASH("c"),
        unsignedTransactionHash: HASH("d"),
        calldataHash: keccak256(calldata),
        requiredConfirmations: 2,
        maximumReplacementScanBlocks: 256,
      },
    });
    await held.observe({ operationId: OPERATION_HASH, phase: "submitted" });
  });
}

async function reconcileOne(input) {
  const result = await reconcileExecutionIntentQueue(input);
  return result.reconciled.at(-1) ?? result;
}

describe("execution intent reconciliation", function () {
  let directory;
  let queue;
  let outcomeStore;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-reconcile-"));
    queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    outcomeStore = new FileExecutionOutcomeStore({
      directory: path.join(directory, "outcomes"),
    });
    await seed(queue);
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("records a canonical successful receipt before clearing the capital barrier", async function () {
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return receipt();
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method} ${params}`);
    });

    const result = await reconcileOne({
      queue,
      rpcClient: client,
      outcomeStore,
    });

    expect(result).to.include({ resolved: true, phase: "finalized" });
    expect(result.outcome).to.include({
      replacementKind: "original",
      status: "succeeded",
      gasLimit: "200000",
      gasHeadroom: "199900",
      preflightMode: "required",
      predictedProfitBaseUnits: "120",
      realizedProfitBaseUnits: "120",
      profitDeltaBaseUnits: "0",
      nativeGasCost: "200",
    });
    expect(await queue.pending()).to.equal(null);
    const stored = JSON.parse(
      await readFile(
        path.join(directory, "outcomes", `${OPERATION_HASH}.json`),
        "utf8",
      ),
    );
    expect(stored).to.deep.equal(result.outcome);
  });

  it("includes OP Stack L1 and operator fees in the realized cost", async function () {
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return receipt({ l1Fee: "0x7" });
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    }, { operatorFee: 5n });

    const result = await reconcileOne({ queue, rpcClient: client, outcomeStore });
    expect(result.outcome).to.include({
      l1Fee: "7",
      operatorFee: "5",
      nativeGasCost: "212",
    });
    expect(client.calls.filter(({ method }) => method === "eth_call")).to.have.length(1);
  });

  it("keeps the action guarded when an OP Stack receipt omits the L1 fee", async function () {
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") {
        const result = receipt();
        delete result.l1Fee;
        return result;
      }
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    });

    let failure;
    try {
      await reconcileOne({ queue, rpcClient: client, outcomeStore });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal("OP Stack receipt is missing its L1 fee");
    expect(await queue.pending()).to.not.equal(null);
  });

  it("does not interpret a missing execution-gas field as zero cost", async function () {
    let missingField = "gasUsed";
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") {
        const result = receipt();
        result[missingField] = null;
        return result;
      }
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    });

    for (missingField of ["gasUsed", "effectiveGasPrice"]) {
      let failure;
      try {
        await reconcileOne({ queue, rpcClient: client, outcomeStore });
      } catch (error) {
        failure = error;
      }
      expect(failure?.message).to.include("must be a JSON-RPC quantity");
      expect(await queue.pending()).to.not.equal(null);
    }
  });

  it("derives Citrea's realized state-diff fee from the confirmed receipt", async function () {
    const citreaQueue = new FileExecutionQueue({
      statePath: path.join(directory, "citrea-queue.json"),
    });
    await seed(citreaQueue, { chainId: "4114", marketId: "citrea-test" });
    let includeFeeRate = false;
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x1012";
      if (method === "eth_getTransactionReceipt") {
        const result = receipt();
        delete result.l1Fee;
        result.l1DiffSize = "0x1e";
        if (includeFeeRate) result.l1FeeRate = "0x2";
        return result;
      }
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    });

    let failure;
    try {
      await reconcileOne({ queue: citreaQueue, rpcClient: client, outcomeStore });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "Citrea receipt is missing its L1 fee components",
    );
    expect(await citreaQueue.pending()).to.not.equal(null);

    includeFeeRate = true;
    const result = await reconcileOne({
      queue: citreaQueue,
      rpcClient: client,
      outcomeStore,
    });
    expect(result.outcome).to.include({
      l1DiffSize: "30",
      l1FeeRate: "2",
      l1Fee: "60",
      operatorFee: "0",
      nativeGasCost: "260",
    });
    expect(client.calls.some(({ method }) => method === "eth_call")).to.equal(false);
  });

  it("keeps a visible pending transaction unresolved", async function () {
    const client = rpc((method) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return null;
      if (method === "eth_getTransactionByHash") {
        return transaction({ blockNumber: null });
      }
      if (method === "eth_getTransactionCount") return "0x7";
      if (method === "eth_getBlockByNumber") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    });

    const result = await reconcileOne({
      queue,
      rpcClient: client,
      outcomeStore,
    });

    expect(result).to.include({ resolved: false, phase: "submitted-pending" });
    expect(await queue.pending()).to.include({ phase: "submitted-pending" });
  });

  it("offers one exact retry only when hash and pending nonce are both absent", async function () {
    const retryQueue = new FileExecutionQueue({
      statePath: path.join(directory, "retry-transactions.json"),
    });
    const wallet = new Wallet(`0x${"33".repeat(32)}`);
    const unsigned = Transaction.from({
      type: 0,
      chainId: 8_453n,
      nonce: 7,
      gasPrice: 2n,
      gasLimit: 200_000n,
      to: executor,
      value: 0n,
      data: calldata,
    });
    const signedSerialized = await wallet.signTransaction(unsigned);
    const signed = Transaction.from(signedSerialized);
    await retryQueue.withLease(async (held) => {
      await held.append({
        operationId: signed.hash,
        details: {
          chainId: "8453",
          marketId: "base-usdc-weth",
          nonce: "7",
          sender,
          executorAddress: executor,
          exactBlockNumber: 100,
          exactBlockHash: HASH("b"),
          gasLimit: "200000",
          auditedGasPriceWei: "2",
          transactionMinimumProfit: "100",
          exactProfit: "120",
          preflightMode: "required",
          runtimeHash: HASH("c"),
          unsignedTransactionHash: keccak256(unsigned.unsignedSerialized),
          calldataHash: keccak256(calldata),
          requiredConfirmations: 2,
          maximumReplacementScanBlocks: 256,
          signedSerialized,
        },
      });
      await held.observe({
        operationId: signed.hash,
        phase: "submission-unknown",
        details: { errorCode: "TIMEOUT", submissionAttempts: 1 },
      });
    });
    const client = rpc((method) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return null;
      if (method === "eth_getTransactionByHash") return null;
      if (method === "eth_getTransactionCount") return "0x7";
      if (method === "eth_getBlockByNumber") {
        return { number: "0x66", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method}`);
    });

    const result = await reconcileExecutionIntentQueue({
      queue: retryQueue,
      rpcClient: client,
      outcomeStore,
    });
    expect(result).to.include({
      resolved: false,
      phase: "resubmittable",
      operationId: signed.hash,
      submissionAttempts: 1,
    });
    expect((await retryQueue.pending()).phase).to.equal("submission-unknown");

    await retryQueue.withLease(async (held) => {
      await held.observe({
        operationId: signed.hash,
        phase: "submission-hash-mismatch",
        details: {
          submittedHash: HASH("9"),
          submissionAttempts: 1,
        },
      });
    });
    const terminal = await reconcileExecutionIntentQueue({
      queue: retryQueue,
      rpcClient: client,
      outcomeStore,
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

  it("finds and finalizes an equivalent fee replacement by sender and nonce", async function () {
    const replacement = transaction({
      hash: REPLACEMENT_HASH,
      blockNumber: "0x66",
    });
    const replacementReceipt = receipt({
      transactionHash: REPLACEMENT_HASH,
      blockNumber: "0x66",
      logs: [executedLog({ transactionHash: REPLACEMENT_HASH })],
    });
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") {
        return params[0] === OPERATION_HASH ? null : replacementReceipt;
      }
      if (method === "eth_getTransactionByHash") return null;
      if (method === "eth_getTransactionCount") return "0x8";
      if (method === "eth_getBlockByNumber" && params[1] === true) {
        return {
          number: params[0],
          hash: params[0] === "0x66" ? BLOCK_HASH : HASH("e"),
          transactions: params[0] === "0x66" ? [replacement] : [],
        };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "0x66") {
        return { number: "0x66", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x67", hash: HASH("e") };
      }
      throw new Error(`unexpected RPC ${method} ${params}`);
    });

    const result = await reconcileOne({
      queue,
      rpcClient: client,
      outcomeStore,
    });

    expect(result.outcome).to.include({
      transactionHash: REPLACEMENT_HASH,
      replacementKind: "equivalent-replacement",
      status: "succeeded",
    });
    expect(await queue.pending()).to.equal(null);
  });

  it("fails closed for an unrelated replacement that consumed the nonce", async function () {
    const replacement = transaction({
      hash: REPLACEMENT_HASH,
      to: "0x4000000000000000000000000000000000000004",
      input: "0xabcd",
      blockNumber: "0x66",
    });
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return null;
      if (method === "eth_getTransactionByHash") return null;
      if (method === "eth_getTransactionCount") return "0x8";
      if (method === "eth_getBlockByNumber" && params[1] === true) {
        return { number: params[0], hash: BLOCK_HASH, transactions: [replacement] };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x66", hash: BLOCK_HASH };
      }
      throw new Error(`unexpected RPC ${method} ${params}`);
    });

    const result = await reconcileOne({
      queue,
      rpcClient: client,
      outcomeStore,
    });

    expect(result).to.include({
      resolved: false,
      phase: "unreviewed-replacement",
      replacementHash: REPLACEMENT_HASH,
    });
    expect(await queue.pending()).to.include({ phase: "unreviewed-replacement" });
  });

  it("waits for the configured canonical confirmation depth", async function () {
    const client = rpc((method, params) => {
      if (method === "eth_chainId") return "0x2105";
      if (method === "eth_getTransactionReceipt") return receipt();
      if (method === "eth_getTransactionByHash") return transaction();
      if (method === "eth_getBlockByNumber" && params[0] === "0x65") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      if (method === "eth_getBlockByNumber" && params[0] === "latest") {
        return { number: "0x65", hash: BLOCK_HASH };
      }
      throw new Error(`unexpected RPC ${method} ${params}`);
    });

    const result = await reconcileOne({
      queue,
      rpcClient: client,
      outcomeStore,
    });

    expect(result).to.include({
      resolved: false,
      phase: "receipt-awaiting-confirmations",
      confirmations: 1,
      requiredConfirmations: 2,
    });
    expect(await queue.pending()).to.include({
      phase: "receipt-awaiting-confirmations",
    });
  });
});

describe("execution intent queue reconciliation", function () {
  let directory;
  let queue;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-reconcile-queue-"));
    queue = new FileExecutionQueue({
      statePath: path.join(directory, "pending-transactions.json"),
    });
    await queue.withLease(async (held) => {
      for (let index = 0; index < 3; index += 1) {
        const operationId = HASH(String(index + 4));
        await held.append({
          operationId,
          details: {
            chainId: "8453",
            marketId: `market-${index}`,
            nonce: String(7 + index),
            sender,
          },
        });
        await held.observe({ operationId, phase: "submitted" });
      }
    });
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("removes only a continuous finalized prefix", async function () {
    const visited = [];
    const firstPass = await reconcileExecutionIntentQueue({
      queue,
      rpcClient: {},
      outcomeStore: {},
      async reconcileHead({ held }) {
        const head = await held.pending();
        visited.push(head.details.nonce);
        if (head.details.nonce === "8") {
          await held.observe({
            operationId: head.operationId,
            phase: "submitted-pending",
          });
          return { resolved: false, phase: "submitted-pending" };
        }
        await held.complete({ operationId: head.operationId });
        return { resolved: true, phase: "finalized" };
      },
    });

    expect(firstPass).to.include({ resolved: false, phase: "submitted-pending" });
    expect(visited).to.deep.equal(["7", "8"]);
    expect((await queue.entries()).map(({ details }) => details.nonce)).to.deep.equal([
      "8",
      "9",
    ]);

    const secondPass = await reconcileExecutionIntentQueue({
      queue,
      rpcClient: {},
      outcomeStore: {},
      async reconcileHead({ held }) {
        const head = await held.pending();
        await held.complete({ operationId: head.operationId });
        return { resolved: true, phase: "finalized" };
      },
    });
    expect(secondPass).to.include({ resolved: true, phase: "clear" });
    expect(await queue.entries()).to.deep.equal([]);
  });
});
