import { expect } from "chai";

import { readFilteredCanonicalLogs } from "../src/adapters/base/readFilteredCanonicalLogs.js";

const hash = (value) => `0x${value.toString(16).padStart(64, "0")}`;

function log(transactionIndex, logIndex) {
  return {
    address: "0x0000000000000000000000000000000000000001",
    topics: [hash(1)],
    data: "0x",
    blockNumber: "0x64",
    blockHash: hash(100),
    transactionHash: hash(1_000 + transactionIndex),
    transactionIndex: `0x${transactionIndex.toString(16)}`,
    logIndex: `0x${logIndex.toString(16)}`,
    removed: false,
  };
}

describe("filtered canonical log reader", function () {
  it("reads every filter at one block and returns ordered unique logs", async function () {
    const requests = [];
    const responses = [[log(2, 3), log(1, 2)], [log(1, 2)], []];
    const result = await readFilteredCanonicalLogs({
      rpcClient: {
        async request(method, params) {
          requests.push({ method, params });
          return responses.shift();
        },
      },
      blockNumber: 100,
      filters: [{ address: ["0x1"] }, { topics: [hash(1)] }, { topics: [hash(2)] }],
    });

    expect(requests).to.have.length(3);
    expect(
      requests.every(
        ({ params }) =>
          params[0].fromBlock === "0x64" && params[0].toBlock === "0x64",
      ),
    ).to.equal(true);
    expect(result.map(({ transactionIndex }) => transactionIndex)).to.deep.equal([
      "0x1",
      "0x2",
    ]);
  });
});
