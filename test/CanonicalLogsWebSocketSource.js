import { expect } from "chai";

import { CanonicalLogsWebSocketSource } from "../src/adapters/evm/canonicalLogsWebSocketSource.js";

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

describe("canonical logs WebSocket source", function () {
  it("subscribes to heads and standard filtered logs", async function () {
    const socket = new FakeWebSocket();
    const events = [];
    const filters = [
      { address: ["0x0000000000000000000000000000000000000001"] },
      { address: ["0x0000000000000000000000000000000000000002"], topics: [hash(9)] },
    ];
    const source = new CanonicalLogsWebSocketSource({
      url: "wss://unused.invalid",
      logFilters: filters,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
      now: () => 42,
    });

    expect(await source.start({ onEvent: (event) => events.push(event) })).to.deep.equal({
      subscriptionCount: 3,
    });
    expect(socket.sent.map(({ params }) => params[0])).to.deep.equal([
      "newHeads",
      "logs",
      "logs",
    ]);
    expect(socket.sent.slice(1).map(({ params }) => params[1])).to.deep.equal(filters);

    socket.notify("subscription-1", {
      number: "0x65",
      hash: hash(101),
      parentHash: hash(100),
      timestamp: "0x44c",
    });
    socket.notify("subscription-2", {
      address: filters[0].address[0],
      topics: [hash(9)],
      data: "0x",
      blockNumber: "0x65",
      blockHash: hash(101),
      transactionHash: hash(999),
      transactionIndex: "0x2",
      logIndex: "0x3",
      removed: false,
    });

    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "canonical-head",
      "canonical-log",
    ]);
    expect(events[0].head).to.deep.equal({
      number: 101,
      hash: hash(101),
      parentHash: hash(100),
      timestamp: 1_100,
    });
    expect(events[1]).to.include({ receivedAtMs: 42, stream: "canonical-log" });
    expect(events[1].payload).to.include({
      blockNumber: 101,
      transactionIndex: 2,
      logIndex: 3,
    });
    source.stop();
    expect(socket.closed).to.equal(true);
  });

  it("fails startup when a standard logs subscription is rejected", async function () {
    const socket = new FakeWebSocket();
    socket.send = function (data) {
      const request = JSON.parse(data);
      this.sent.push(request);
      queueMicrotask(() =>
        this.emit("message", {
          data: JSON.stringify(
            request.id === 2
              ? { jsonrpc: "2.0", id: 2, error: { message: "not supported" } }
              : { jsonrpc: "2.0", id: request.id, result: `subscription-${request.id}` },
          ),
        }),
      );
    };
    const source = new CanonicalLogsWebSocketSource({
      url: "wss://unused.invalid",
      logFilters: [{ address: ["0x1"] }],
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
    });

    let error;
    try {
      await source.start({ onEvent: () => undefined });
    } catch (caught) {
      error = caught;
    }
    expect(error.message).to.equal("canonical subscription failed: not supported");
    expect(socket.closed).to.equal(true);
  });

  it("disconnects a ready socket when canonical heads become silent", async function () {
    const socket = new FakeWebSocket();
    const scheduled = [];
    const cleared = [];
    const disconnects = [];
    const source = new CanonicalLogsWebSocketSource({
      url: "wss://unused.invalid",
      logFilters: [{ address: ["0x1"] }],
      maximumHeadSilenceMs: 12_345,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
      setTimer(callback, milliseconds) {
        const timer = { callback, milliseconds };
        scheduled.push(timer);
        return timer;
      },
      clearTimer(timer) {
        cleared.push(timer);
      },
    });

    await source.start({
      onEvent: () => undefined,
      onDisconnect: (error) => disconnects.push(error),
    });
    expect(scheduled).to.have.length(1);
    expect(scheduled[0].milliseconds).to.equal(12_345);

    scheduled[0].callback();

    expect(disconnects.map(({ message }) => message)).to.deep.equal([
      "canonical head stream became idle",
    ]);
    expect(socket.closed).to.equal(true);
  });

  it("can hold heads briefly so provider-late logs arrive before block closure", async function () {
    const socket = new FakeWebSocket();
    const scheduled = [];
    const cleared = [];
    const events = [];
    let now = 100;
    const source = new CanonicalLogsWebSocketSource({
      url: "wss://unused.invalid",
      logFilters: [{ address: ["0x0000000000000000000000000000000000000001"] }],
      headEmissionDelayMs: 150,
      webSocketFactory() {
        queueMicrotask(() => socket.emit("open"));
        return socket;
      },
      setTimer(callback, milliseconds) {
        const timer = { callback, milliseconds };
        scheduled.push(timer);
        return timer;
      },
      clearTimer(timer) {
        cleared.push(timer);
      },
      now: () => now,
    });

    await source.start({ onEvent: (event) => events.push(event) });
    socket.notify("subscription-1", {
      number: "0x65",
      hash: hash(101),
      parentHash: hash(100),
      timestamp: "0x44c",
    });
    now = 125;
    socket.notify("subscription-2", {
      address: "0x0000000000000000000000000000000000000001",
      topics: [hash(9)],
      data: "0x",
      blockNumber: "0x64",
      blockHash: hash(100),
      transactionHash: hash(999),
      transactionIndex: "0x2",
      logIndex: "0x3",
      removed: false,
    });

    expect(events.map(({ kind }) => kind)).to.deep.equal(["canonical-log"]);
    expect(events[0].lateAfterChildHeadMs).to.equal(25);
    const delayedHead = scheduled.find(({ milliseconds }) => milliseconds === 150);
    expect(delayedHead).to.not.equal(undefined);
    delayedHead.callback();
    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "canonical-log",
      "canonical-head",
    ]);

    socket.notify("subscription-1", {
      number: "0x66",
      hash: hash(102),
      parentHash: hash(101),
      timestamp: "0x44d",
    });
    const pendingHead = scheduled.filter(({ milliseconds }) => milliseconds === 150).at(-1);
    source.stop();
    expect(cleared).to.include(pendingHead);
    pendingHead.callback();
    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "canonical-log",
      "canonical-head",
    ]);
  });
});
