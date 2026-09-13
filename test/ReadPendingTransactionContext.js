import { expect } from "chai";

import { readPendingTransactionContext } from "../src/adapters/base/readPendingTransactionContext.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;

function log(overrides = {}) {
  return {
    address: "0x0000000000000000000000000000000000000001",
    topics: [hash(900)],
    data: "0x",
    blockNumber: "0x66",
    blockHash: hash(1021),
    transactionHash: hash(2001),
    transactionIndex: "0x2",
    logIndex: "0x3",
    removed: false,
    ...overrides,
  };
}

function rpc({ receipt = {}, block = {} } = {}) {
  const requests = [];
  return {
    requests,
    async request(method, params) {
      requests.push({ method, params });
      if (method === "eth_getTransactionReceipt") {
        return {
          transactionHash: hash(2001),
          blockNumber: "0x66",
          blockHash: hash(1021),
          transactionIndex: "0x2",
          status: "0x1",
          logs: [log(), log({ address: "0x0000000000000000000000000000000000000002", logIndex: "0x4" })],
          ...receipt,
        };
      }
      return {
        number: "0x66",
        hash: hash(1029),
        parentHash: hash(101),
        timestamp: "0x100",
        transactions: [hash(1999), hash(2000), hash(2001), hash(2002)],
        ...block,
      };
    },
  };
}

describe("read pending transaction context", function () {
  it("hydrates one atomic relevant receipt and truncates a later pending prefix", async function () {
    const client = rpc();
    let clock = 10;
    const result = await readPendingTransactionContext({
      rpcClient: client,
      signalLog: log(),
      isRelevantLog: (entry) => entry.address.endsWith("1"),
      now: () => (clock += 5),
    });

    expect(client.requests.map(({ method }) => method).sort()).to.deep.equal([
      "eth_getBlockByNumber",
      "eth_getTransactionReceipt",
    ]);
    expect(result.block).to.deep.equal({
      number: 102,
      hash: hash(1021),
      parentHash: hash(101),
      timestamp: 256,
      transactionCount: 3,
      transactionHashes: [hash(1999), hash(2000), hash(2001)],
    });
    expect(result.transaction.logs).to.have.length(1);
    expect(result.available).to.equal(true);
    expect(result.rpcLatencyMs).to.equal(5);
  });

  it("marks a receipt outside the current pending prefix as stale", async function () {
    const client = rpc({
      block: { transactions: [hash(1999), hash(2000), hash(9999)] },
    });
    const result = await readPendingTransactionContext({
      rpcClient: client,
      signalLog: log(),
      isRelevantLog: () => true,
    });

    expect(result).to.include({
      available: false,
      reason: "pending block transaction prefix does not contain the receipt",
    });
    expect(
      client.requests.filter(({ method }) => method === "eth_getBlockByNumber"),
    ).to.have.length(2);
  });

  it("recovers when the first pending block response trails the receipt", async function () {
    const client = rpc();
    let blockReads = 0;
    const request = client.request.bind(client);
    client.request = (method, params) => {
      if (method !== "eth_getBlockByNumber") return request(method, params);
      blockReads += 1;
      if (blockReads === 1) {
        return request(method, params).then((block) => ({
          ...block,
          transactions: block.transactions.slice(0, 2),
        }));
      }
      return request(method, params);
    };

    const result = await readPendingTransactionContext({
      rpcClient: client,
      signalLog: log(),
      isRelevantLog: () => true,
    });

    expect(result.available).to.equal(true);
    expect(blockReads).to.equal(2);
  });

  it("can read the receipt and pending block from separate RPC roles", async function () {
    const receiptClient = rpc();
    const blockClient = rpc();
    const result = await readPendingTransactionContext({
      receiptRpcClient: receiptClient,
      blockRpcClient: blockClient,
      signalLog: log(),
      isRelevantLog: () => true,
    });

    expect(result.available).to.equal(true);
    expect(receiptClient.requests.map(({ method }) => method)).to.deep.equal([
      "eth_getTransactionReceipt",
    ]);
    expect(blockClient.requests.map(({ method }) => method)).to.deep.equal([
      "eth_getBlockByNumber",
    ]);
  });

  it("accepts a provider-specific receipt hash when pendingLogs uses the zero hash", async function () {
    const providerHash = hash(5555);
    const result = await readPendingTransactionContext({
      rpcClient: rpc({
        receipt: {
          blockHash: providerHash,
          logs: [log({ blockHash: providerHash })],
        },
      }),
      signalLog: log({ blockHash: hash(0) }),
      isRelevantLog: () => true,
    });

    expect(result.available).to.equal(true);
    expect(result.block.hash).to.equal(hash(0));
  });
});
