import { expect } from "chai";

import { CanonicalLogsHttpPollingSource } from "../src/adapters/evm/canonicalLogsHttpPollingSource.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;
const block = (number, parent = number - 1) => ({
  number,
  hash: hash(number),
  parentHash: hash(parent),
  timestamp: 1_000 + number,
});
const log = (number) => ({
  address: "0x0000000000000000000000000000000000000001",
  blockNumber: number,
  blockHash: hash(number),
  transactionHash: hash(1_000 + number),
  transactionIndex: 0,
  index: 0,
  topics: [],
  data: "0x",
  removed: false,
});

describe("canonical logs HTTP polling source", function () {
  it("loads every new block and emits its logs before its head", async function () {
    const scheduled = [];
    const events = [];
    let latest = 100;
    const source = new CanonicalLogsHttpPollingSource({
      provider: {
        async getBlock(value) {
          return block(value === "latest" ? latest : value);
        },
        async getLogs({ fromBlock }) {
          return fromBlock === 101 ? [log(101)] : [];
        },
      },
      logFilters: [{ address: ["0x1"] }, { address: ["0x2"] }],
      pollIntervalMs: 500,
      now: () => 42,
      setTimer(callback, milliseconds) {
        const timer = { callback, milliseconds };
        scheduled.push(timer);
        return timer;
      },
      clearTimer() {},
    });

    expect(await source.start({ onEvent: (event) => events.push(event) })).to.deep.equal({
      pollIntervalMs: 500,
      filterCount: 2,
    });
    latest = 102;
    await scheduled.shift().callback();

    expect(events.map(({ kind }) => kind)).to.deep.equal([
      "canonical-log",
      "canonical-head",
      "canonical-head",
    ]);
    expect(events[0].payload).to.include({ blockNumber: 101, logIndex: 0 });
    expect(events.slice(1).map(({ head }) => head.number)).to.deep.equal([101, 102]);
    source.stop();
  });

  it("disconnects on a changed chain or excessive catch-up", async function () {
    const cases = [
      { latest: block(101, 999), message: "parent hash changed" },
      { latest: block(105), message: "above the 2 block limit" },
    ];
    for (const testCase of cases) {
      const scheduled = [];
      const disconnects = [];
      let calls = 0;
      const source = new CanonicalLogsHttpPollingSource({
        provider: {
          async getBlock() {
            calls += 1;
            return calls === 1 ? block(100) : testCase.latest;
          },
          async getLogs() {
            return [];
          },
        },
        logFilters: [{}],
        maximumCatchUpBlocks: 2,
        setTimer(callback) {
          scheduled.push(callback);
          return callback;
        },
        clearTimer() {},
      });
      await source.start({
        onEvent: () => undefined,
        onDisconnect: (error) => disconnects.push(error),
      });
      await scheduled.shift()();
      expect(disconnects).to.have.length(1);
      expect(disconnects[0].message).to.include(testCase.message);
    }
  });
});
