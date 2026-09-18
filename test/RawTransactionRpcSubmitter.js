import { expect } from "chai";

import { RawTransactionRpcSubmitter } from "../src/adapters/evm/rawTransactionRpcSubmitter.js";

describe("raw transaction RPC submitter", function () {
  it("forwards only signed bytes through eth_sendRawTransaction", async function () {
    const calls = [];
    const hash = `0x${"11".repeat(32)}`;
    const submitter = new RawTransactionRpcSubmitter({
      rpcClient: {
        async request(method, params) {
          calls.push({ method, params });
          return hash.toUpperCase();
        },
      },
    });
    expect(await submitter.submitRawTransaction("0x1234")).to.equal(hash);
    expect(calls).to.deep.equal([
      { method: "eth_sendRawTransaction", params: ["0x1234"] },
    ]);
  });

  it("rejects malformed input and malformed provider results", async function () {
    const submitter = new RawTransactionRpcSubmitter({
      rpcClient: { async request() { return "0x12"; } },
    });
    let failure = null;
    try {
      await submitter.submitRawTransaction("0x1234");
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.include("invalid transaction hash");
    await expectFailure(submitter.submitRawTransaction("not-hex"), "hex bytes");
  });
});

async function expectFailure(promise, message) {
  let failure = null;
  try {
    await promise;
  } catch (error) {
    failure = error;
  }
  expect(failure?.message).to.include(message);
}
