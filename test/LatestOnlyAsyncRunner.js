import { expect } from "chai";

import { LatestOnlyAsyncRunner } from "../src/app/services/latestOnlyAsyncRunner.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("latest-only async runner", function () {
  it("keeps the running item and replaces pending work with the newest state", async function () {
    const first = deferred();
    const values = [];
    const runner = new LatestOnlyAsyncRunner({
      async worker(value) {
        values.push(value);
        if (value === 1) await first.promise;
      },
    });

    runner.trigger(1);
    runner.trigger(2);
    runner.trigger(3);
    expect(runner.status()).to.include({
      accepted: 3,
      started: 1,
      replaced: 1,
      running: true,
      pending: true,
    });
    first.resolve();
    await runner.waitForIdle();

    expect(values).to.deep.equal([1, 3]);
    expect(runner.status()).to.include({
      completed: 2,
      failed: 0,
      running: false,
      pending: false,
    });
  });

  it("records a failure and continues with the latest pending state", async function () {
    const errors = [];
    const values = [];
    const first = deferred();
    const runner = new LatestOnlyAsyncRunner({
      async worker(value) {
        values.push(value);
        if (value === "bad") {
          await first.promise;
          throw new Error("probe failed");
        }
      },
      onError(error, value) {
        errors.push({ message: error.message, value });
      },
    });

    runner.trigger("bad");
    runner.trigger("fresh");
    first.resolve();
    await runner.close();

    expect(values).to.deep.equal(["bad", "fresh"]);
    expect(errors).to.deep.equal([{ message: "probe failed", value: "bad" }]);
    expect(runner.status()).to.include({ completed: 1, failed: 1, closed: true });
    expect(runner.trigger("late")).to.equal(false);
  });
});
