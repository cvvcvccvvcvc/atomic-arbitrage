import { expect } from "chai";

import { RelevantPendingLogsWebSocketSource } from "../src/adapters/base/relevantPendingLogsWebSocketSource.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;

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
    queueMicrotask(() =>
      this.emit("message", {
        data: JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: `subscription-${request.id}`,
        }),
      }),
    );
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

describe("relevant pending logs WebSocket source", function () {
  it("subscribes only to canonical heads and configured pending-log filters", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    let clock = 10;
    const filters = [
      { address: ["0x0000000000000000000000000000000000000001"] },
      { address: ["0x0000000000000000000000000000000000000002"], topics: [hash(9)] },
    ];
    const source = new RelevantPendingLogsWebSocketSource({
      url: "wss://unused.invalid/v2/secret",
      pendingLogFilters: filters,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
      now: () => clock,
    });

    expect(await source.start({ onEvent: (event) => events.push(event) })).to.deep.equal({
      subscriptionCount: 3,
    });
    expect(socket.sent.map((request) => request.params[0])).to.deep.equal([
      "newHeads",
      "pendingLogs",
      "pendingLogs",
    ]);
    expect(socket.sent.slice(1).map((request) => request.params[1])).to.deep.equal(filters);

    socket.notify("subscription-1", {
      number: "0x10",
      hash: hash(16),
      parentHash: hash(15),
      timestamp: "0x100",
    });
    clock = 20;
    socket.notify("subscription-2", {
      address: filters[0].address[0],
      topics: [hash(9)],
      data: "0x",
      blockNumber: "0x11",
      blockHash: hash(17),
      transactionHash: hash(100),
      transactionIndex: "0x2",
      logIndex: "0x3",
      removed: false,
    });

    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "canonical-head",
      "relevant-log",
    ]);
    expect(events[0].head).to.deep.equal({
      number: 16,
      hash: hash(16),
      parentHash: hash(15),
      timestamp: 256,
    });
    expect(events[1].receivedAtMs).to.equal(20);
    expect(events.every(({ wireBytes }) => wireBytes > 0)).to.equal(true);
    source.stop();
    expect(socket.closed).to.equal(true);
  });

  it("can place canonical heads and pending logs on separate sockets", async function () {
    const logsSocket = new FakeWebSocket();
    const headsSocket = new FakeWebSocket();
    const source = new RelevantPendingLogsWebSocketSource({
      url: "wss://logs.invalid",
      headsUrl: "wss://heads.invalid",
      pendingLogFilters: [{ address: ["0x1"] }],
      webSocketFactory(endpoint) {
        const socket = endpoint.includes("logs") ? logsSocket : headsSocket;
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });

    expect(await source.start({ onEvent: () => undefined })).to.deep.equal({
      subscriptionCount: 2,
    });
    expect(headsSocket.sent.map(({ params }) => params[0])).to.deep.equal([
      "newHeads",
    ]);
    expect(logsSocket.sent.map(({ params }) => params[0])).to.deep.equal([
      "pendingLogs",
    ]);
    source.stop();
    expect(headsSocket.closed).to.equal(true);
    expect(logsSocket.closed).to.equal(true);
  });
});
