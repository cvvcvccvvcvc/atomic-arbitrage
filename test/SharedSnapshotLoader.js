import { expect } from "chai";

import { createSharedSnapshotLoader } from "../src/app/services/sharedSnapshotLoader.js";

describe("shared snapshot loader", function () {
  it("shares identical in-flight reads and bounds unique work", async function () {
    const started = [];
    const releases = [];
    const loader = createSharedSnapshotLoader({
      maximumConcurrency: 2,
      cacheKey: ({ id }) => id,
      loadSnapshot: ({ id }) =>
        new Promise((resolve) => {
          started.push(id);
          releases.push(() => resolve({ id }));
        }),
    });

    const a = loader({ id: "a" });
    const duplicateA = loader({ id: "a" });
    const b = loader({ id: "b" });
    const c = loader({ id: "c" });
    await Promise.resolve();
    expect(started).to.deep.equal(["a", "b"]);

    releases.shift()();
    expect(await a).to.deep.equal({ id: "a" });
    expect(await duplicateA).to.deep.equal({ id: "a" });
    await Promise.resolve();
    expect(started).to.deep.equal(["a", "b", "c"]);

    releases.shift()();
    releases.shift()();
    expect(await Promise.all([b, c])).to.deep.equal([{ id: "b" }, { id: "c" }]);
  });

  it("evicts a failed read so a later call can retry", async function () {
    let calls = 0;
    const loader = createSharedSnapshotLoader({
      cacheKey: ({ id }) => id,
      async loadSnapshot({ id }) {
        calls += 1;
        if (calls === 1) throw new Error("temporary failure");
        return { id };
      },
    });

    let failure;
    try {
      await loader({ id: "a" });
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
    expect(failure.message).to.equal("temporary failure");
    expect(await loader({ id: "a" })).to.deep.equal({ id: "a" });
    expect(calls).to.equal(2);
  });
});
