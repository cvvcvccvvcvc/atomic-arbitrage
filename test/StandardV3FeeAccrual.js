import { expect } from "chai";

import {
  loadStandardV3FeeAccrual,
  standardV3PositionKey,
} from "../src/adapters/evm/standardV3FeeAccrual.js";

describe("standard V3 ICHI fee accrual", function () {
  it("matches the canonical packed position key", function () {
    expect(
      standardV3PositionKey(
        "0x5308a901E12995f9ebbD76A82712FD4AF97325BF",
        -887200,
        887200,
      ),
    ).to.equal(
      "0x40e6fe1f142ed9945d70be7b8f48dd1860103116a161cd8154fb6d5b4db4dc1e",
    );
  });

  it("rejects an unknown position ownership model", function () {
    expect(() =>
      loadStandardV3FeeAccrual({
        feeAccrualModel: { type: "unknown" },
      }),
    ).to.throw("unsupported standard V3 fee-accrual model");
  });
});
