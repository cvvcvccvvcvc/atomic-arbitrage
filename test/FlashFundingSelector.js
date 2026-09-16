import { expect } from "chai";

import { selectFlashFunding } from "../src/domain/flashFundingSelector.js";

const ASSET = "0x0000000000000000000000000000000000000001";
const OTHER = "0x0000000000000000000000000000000000000002";

function candidate(id, feeBps, maximumAmount, assetAddress = ASSET) {
  return { id, protocol: id, lenderAddress: OTHER, assetAddress, feeBps, maximumAmount };
}

describe("flash funding selector", function () {
  it("uses the cheapest single lender that covers the exact principal", function () {
    const result = selectFlashFunding({
      assetAddress: ASSET,
      amount: 1_000_001n,
      candidates: [
        candidate("silo", 0, 1_000_000n),
        candidate("balancer", 3, 2_000_000n),
        candidate("aave", 5, 9_000_000n),
      ],
    });

    expect(result).to.include({ id: "balancer", feeBps: 3, feeAmount: 301n });
  });

  it("prefers zero-fee Silo while its live capacity is sufficient", function () {
    const result = selectFlashFunding({
      assetAddress: ASSET,
      amount: 1_000_000n,
      candidates: [candidate("silo", 0, 1_000_000n), candidate("balancer", 3, 9_000_000n)],
    });
    expect(result).to.include({ id: "silo", feeAmount: 0n });
  });

  it("returns null when no reviewed lender covers the asset and amount", function () {
    expect(selectFlashFunding({
      assetAddress: ASSET,
      amount: 2n,
      candidates: [candidate("other", 0, 9n, OTHER), candidate("thin", 0, 1n)],
    })).to.equal(null);
  });
});
