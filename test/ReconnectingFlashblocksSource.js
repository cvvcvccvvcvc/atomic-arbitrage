import { expect } from "chai";

import { ReconnectingFlashblocksSource } from "../src/adapters/base/reconnectingFlashblocksSource.js";

class ControlledSource {
  constructor({ startupError = null } = {}) {
    this.startupError = startupError;
    this.callbacks = null;
    this.stopped = false;
  }

  async start(callbacks) {
    this.callbacks = callbacks;
    if (this.startupError) throw this.startupError;
    return Object.freeze({ subscriptionCount: 2 });
  }

  emit(event) {
    this.callbacks.onEvent(event);
  }

  disconnect(error = new Error("socket closed")) {
    this.callbacks.onDisconnect(error);
  }

  stop() {
    this.stopped = true;
  }
}

function harness(sources, options = {}) {
  const waits = [];
  const factoryCalls = [];
  const connections = [];
  const events = [];
  const disconnects = [];
  const source = new ReconnectingFlashblocksSource({
    sourceFactory(context) {
      factoryCalls.push(context);
      const next = sources.shift();
      if (!next) throw new Error("test source exhausted");
      return next;
    },
    wait: async (milliseconds) => waits.push(milliseconds),
    now: () => 123,
    ...options,
  });
  return {
    source,
    waits,
    factoryCalls,
    connections,
    events,
    disconnects,
    callbacks: {
      onEvent: (event) => events.push(event),
      onConnection: (connection) => connections.push(connection),
      onDisconnect: (error) => disconnects.push(error),
    },
  };
}

async function nextTurn() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("reconnecting Flashblocks source", function () {
  it("emits one gap and starts a new epoch after reconnect", async function () {
    const first = new ControlledSource();
    const second = new ControlledSource();
    const state = harness([first, second]);
    const ready = await state.source.start(state.callbacks);
    first.emit(Object.freeze({ kind: "flashblock", receivedAtMs: 1 }));

    first.disconnect();
    await nextTurn();
    second.emit(Object.freeze({ kind: "flashblock", receivedAtMs: 2 }));

    expect(ready).to.deep.equal({ subscriptionCount: 2, connectionEpoch: 1 });
    expect(state.connections.map(({ epoch }) => epoch)).to.deep.equal([1, 2]);
    expect(state.events.map(({ kind }) => kind)).to.deep.equal([
      "flashblock",
      "gap",
      "flashblock",
    ]);
    expect(state.events.map(({ connectionEpoch }) => connectionEpoch)).to.deep.equal([
      1,
      1,
      2,
    ]);
    expect(state.waits).to.deep.equal([]);
    expect(state.disconnects).to.deep.equal([]);
    state.source.stop();
  });

  it("retries startup with capped exponential backoff", async function () {
    const success = new ControlledSource();
    const state = harness(
      [
        new ControlledSource({ startupError: new Error("first") }),
        new ControlledSource({ startupError: new Error("second") }),
        success,
      ],
      {
        initialReconnectDelayMs: 100,
        maximumReconnectDelayMs: 150,
      },
    );

    const ready = await state.source.start(state.callbacks);

    expect(ready.connectionEpoch).to.equal(1);
    expect(state.waits).to.deep.equal([100, 150]);
    expect(state.connections[0]).to.include({ epoch: 1, failedAttempts: 2 });
    expect(state.factoryCalls).to.deep.equal([
      { reconnecting: false, failedAttempts: 0 },
      { reconnecting: false, failedAttempts: 1 },
      { reconnecting: false, failedAttempts: 2 },
    ]);
    state.source.stop();
  });

  it("reports exhaustion after a live connection is lost", async function () {
    const first = new ControlledSource();
    const state = harness(
      [
        first,
        new ControlledSource({ startupError: new Error("retry one") }),
        new ControlledSource({ startupError: new Error("retry two") }),
      ],
      { maximumReconnectAttempts: 1 },
    );
    await state.source.start(state.callbacks);

    first.disconnect();
    await nextTurn();

    expect(state.events.filter(({ kind }) => kind === "gap")).to.have.length(1);
    expect(state.disconnects).to.have.length(1);
    expect(state.disconnects[0].message).to.include("reconnect limit reached");
  });

  it("does not reconnect after the event handler fails", async function () {
    const first = new ControlledSource();
    const state = harness([first, new ControlledSource()]);
    state.callbacks.onEvent = () => {
      throw new Error("consumer failed");
    };
    await state.source.start(state.callbacks);

    let failure;
    try {
      first.emit(Object.freeze({ kind: "flashblock" }));
    } catch (error) {
      failure = error;
    }
    first.disconnect(failure);
    await nextTurn();

    expect(state.disconnects.map(({ message }) => message)).to.deep.equal([
      "consumer failed",
    ]);
    expect(state.connections).to.have.length(1);
  });

  it("stops when the consumer cannot record the disconnect gap", async function () {
    const first = new ControlledSource();
    const state = harness([first, new ControlledSource()]);
    state.callbacks.onEvent = (event) => {
      if (event.kind === "gap") throw new Error("gap journal unavailable");
    };
    await state.source.start(state.callbacks);

    first.disconnect();
    await nextTurn();

    expect(state.disconnects.map(({ message }) => message)).to.deep.equal([
      "gap journal unavailable",
    ]);
    expect(state.connections).to.have.length(1);
  });
});
