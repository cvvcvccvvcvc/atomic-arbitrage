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
