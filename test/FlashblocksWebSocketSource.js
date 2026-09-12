import { expect } from "chai";

import { FlashblocksWebSocketSource } from "../src/adapters/base/flashblocksWebSocketSource.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;

function flashblock(transactions = [hash(100)]) {
  return {
    number: "0x10",
    hash: hash(16),
    parentHash: hash(15),
    timestamp: "0x100",
    transactions,
  };
}

class FakeWebSocket {
  listeners = new Map();
  sent = [];
  closed = false;

  addEventListener(name, handler) {
    const handlers = this.listeners.get(name) ?? [];
    handlers.push(handler);
    this.listeners.set(name, handlers);
  }

  emit(name, value = {}) {
    for (const handler of this.listeners.get(name) ?? []) handler(value);
  }

  send(data) {
    const request = JSON.parse(data);
    this.sent.push(request);
    queueMicrotask(() => {
      this.emit("message", {
        data: JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: request.id === 1 ? "flash-sub" : "log-sub",
        }),
      });
    });
  }

  notify(subscription, result) {
    this.emit("message", {
      data: JSON.stringify({
        jsonrpc: "2.0",
        method: "eth_subscription",
        params: { subscription, result },
      }),
    });
  }

  close() {
    this.closed = true;
    this.emit("close");
  }
}

describe("Flashblocks WebSocket source", function () {
  it("subscribes to compact state signals and forwards typed events", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    let clock = 10;
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid/v2/secret",
      addresses: ["0x0000000000000000000000000000000000000001"],
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
      now: () => clock,
    });

    const ready = await source.start({ onEvent: (event) => events.push(event) });
    expect(ready).to.deep.equal({ subscriptionCount: 2 });
    expect(socket.sent.map((request) => request.params[0])).to.deep.equal([
      "newFlashblocks",
      "pendingLogs",
    ]);
    expect(socket.sent[1].params[1].address).to.deep.equal([
      "0x0000000000000000000000000000000000000001",
    ]);

    socket.notify("flash-sub", flashblock());
    clock = 20;
    socket.notify("log-sub", { address: "0x0000000000000000000000000000000000000001" });
    expect(events.map((event) => event.kind)).to.deep.equal([
      "flashblock",
      "relevant-log",
    ]);
    expect(events.map((event) => event.receivedAtMs)).to.deep.equal([10, 20]);
    expect(events[0].flashblock.identity).to.deep.equal({
      number: 16,
      hash: hash(16),
      parentHash: hash(15),
      timestamp: 256,
    });

    source.stop();
    expect(socket.closed).to.equal(true);
  });

  it("emits a gap before accepting a complete replacement payload", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid",
      addresses: ["0x0000000000000000000000000000000000000001"],
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });
    await source.start({ onEvent: (event) => events.push(event) });
    socket.notify("flash-sub", flashblock([hash(100)]));
    socket.notify("flash-sub", flashblock([hash(999)]));

    expect(events.map((event) => event.kind)).to.deep.equal([
      "flashblock",
      "gap",
      "flashblock",
    ]);
    expect(events[1].reason).to.equal("accumulated transaction prefix changed");
    source.stop();
  });

  it("forwards one complete relevant transaction in full-stream mode", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    const relevantAddress = "0x0000000000000000000000000000000000000001";
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid",
      addresses: [relevantAddress],
      includeFullTransactions: true,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });
    await source.start({ onEvent: (event) => events.push(event) });

    expect(socket.sent[1].params).to.deep.equal([
      "newFlashblockTransactions",
      true,
    ]);
    socket.notify("log-sub", {
      hash: hash(700),
      blockNumber: "0x10",
      blockTimestamp: "0x100",
      transactionIndex: "0x2",
      status: "0x1",
      logs: [
        {
          address: relevantAddress,
          topics: [hash(800)],
          data: "0x",
          blockNumber: "0x10",
          blockHash: hash(16),
          blockTimestamp: "0x100",
          transactionHash: hash(700),
          transactionIndex: "0x2",
          logIndex: "0x3",
          removed: false,
        },
        {
          address: "0x0000000000000000000000000000000000000002",
          topics: [hash(801)],
          data: "0x",
          blockHash: hash(16),
        },
      ],
    });

    expect(events).to.have.length(2);
    expect(events[0].kind).to.equal("relevant-transaction");
    expect(events[0].payload).to.include({
      transactionHash: hash(700),
      blockNumber: "0x10",
      blockHash: hash(16),
      transactionIndex: "0x2",
    });
    expect(events[0].payload.logs).to.have.length(1);
    expect(events[1]).to.deep.include({
      kind: "transaction-observed",
      receivedAtMs: events[0].receivedAtMs,
    });
    expect(events[1].payload).to.deep.equal({
      transactionHash: hash(700),
      blockNumber: 16,
      transactionIndex: 2,
    });
    source.stop();
  });

  it("observes irrelevant and failed transactions for block completeness", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid",
      addresses: ["0x0000000000000000000000000000000000000001"],
      includeFullTransactions: true,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });
    await source.start({ onEvent: (event) => events.push(event) });

    for (const [transactionIndex, status] of [[0, "0x1"], [1, "0x0"]]) {
      socket.notify("log-sub", {
        hash: hash(710 + transactionIndex),
        blockNumber: "0x10",
        transactionIndex: `0x${transactionIndex.toString(16)}`,
        status,
        logs: [],
      });
    }

    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "transaction-observed",
      "transaction-observed",
    ]);
    expect(events.map(({ payload }) => payload.transactionIndex)).to.deep.equal([0, 1]);
    source.stop();
  });

  it("disconnects when a relevant log is not part of its full transaction", async function () {
    const socket = new FakeWebSocket();
    const disconnects = [];
    const relevantAddress = "0x0000000000000000000000000000000000000001";
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid",
      addresses: [relevantAddress],
      includeFullTransactions: true,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });
    await source.start({
      onEvent() {},
      onDisconnect: (error) => disconnects.push(error),
    });

    socket.notify("log-sub", {
      hash: hash(700),
      blockNumber: "0x10",
      transactionIndex: "0x2",
      status: "0x1",
      logs: [
        {
          address: relevantAddress,
          topics: [hash(800)],
          data: "0x",
          blockNumber: "0x10",
          blockHash: hash(16),
          transactionHash: hash(701),
          transactionIndex: "0x2",
          logIndex: "0x3",
          removed: false,
        },
      ],
    });

    expect(disconnects.map(({ message }) => message)).to.deep.equal([
      "relevant log does not belong to its full transaction",
    ]);
    expect(socket.closed).to.equal(true);
  });

  it("fails closed when either subscription is rejected", async function () {
    const socket = new FakeWebSocket();
    socket.send = function send(data) {
      const request = JSON.parse(data);
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify(
            request.id === 1
              ? { jsonrpc: "2.0", id: 1, result: "flash-sub" }
              : {
                  jsonrpc: "2.0",
                  id: 2,
                  error: { code: -32601, message: "unsupported" },
                },
          ),
        });
      });
    };
    const source = new FlashblocksWebSocketSource({
      url: "wss://unused.invalid",
      addresses: ["0x0000000000000000000000000000000000000001"],
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });

    let error;
    try {
      await source.start({ onEvent() {} });
    } catch (caught) {
      error = caught;
    }
    expect(error.message).to.equal(
      "Flashblocks subscription failed: unsupported",
    );
    expect(socket.closed).to.equal(true);
  });
});
