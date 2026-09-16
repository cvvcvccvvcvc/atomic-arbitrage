import { expect } from "chai";
import { Interface } from "ethers";

import { readFlashFundingCapacities } from "../src/adapters/evm/readFlashFundingCapacities.js";

describe("flash funding capacities", function () {
  it("deduplicates shared lender capacity reads across markets", async function () {
    const request = Object.freeze({
      target: "0x0000000000000000000000000000000000000001",
      interface: new Interface([
        "function maxFlashLoan(address) view returns(uint256)",
      ]),
      functionName: "maxFlashLoan",
      args: Object.freeze(["0x0000000000000000000000000000000000000002"]),
    });
    const candidate = Object.freeze({
      capacityKey: "shared",
      capacityRequest: request,
    });
    let observed;
    const result = await readFlashFundingCapacities({
      provider: {},
      candidatesByMarket: new Map([
        ["a", [candidate]],
        ["b", [candidate]],
      ]),
      blockTag: 101,
      from: "0x0000000000000000000000000000000000000003",
      async read(input) {
        observed = input;
        return [[123n]];
      },
    });

    expect(observed.blockTag).to.equal(101);
    expect(observed.requests).to.deep.equal([request]);
    expect(result.get("shared")).to.equal(123n);
  });
});
