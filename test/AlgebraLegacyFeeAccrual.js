import { expect } from "chai";

import { algebraLegacyPositionKey } from "../src/adapters/evm/algebraLegacyFeeAccrual.js";

describe("Algebra address-position fee accrual", function () {
  it("matches the packed position keys used by legacy ICHI Vaults", function () {
    const owner = "0x26d48a1695c7e23b68798f086c93fb5431deaeaf";

    expect(algebraLegacyPositionKey(owner, 88_740, 887_220)).to.equal(
      "0x00000000000026d48a1695c7e23b68798f086c93fb5431deaeaf015aa40d89b4",
    );
    expect(algebraLegacyPositionKey(owner, 86_940, 88_740)).to.equal(
      "0x00000000000026d48a1695c7e23b68798f086c93fb5431deaeaf01539c015aa4",
    );
  });
});
