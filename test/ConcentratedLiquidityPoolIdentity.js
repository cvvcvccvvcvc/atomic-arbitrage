import { expect } from "chai";
import { keccak256, zeroPadValue } from "ethers";

import {
  EIP1967_IMPLEMENTATION_SLOT,
  loadEip1967ImplementationIdentity,
} from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";

describe("concentrated-liquidity proxy identity", function () {
  it("binds an EIP-1967 proxy to the reviewed implementation and code", async function () {
    const pool = "0x0000000000000000000000000000000000000011";
    const implementation = "0x0000000000000000000000000000000000000022";
    const code = "0x60006000";
    const provider = {
      async getStorage(address, slot, blockTag) {
        expect({ address, slot, blockTag }).to.deep.equal({
          address: pool,
          slot: EIP1967_IMPLEMENTATION_SLOT,
          blockTag: 123,
        });
        return zeroPadValue(implementation, 32);
      },
      async getCode(address, blockTag) {
        expect({ address, blockTag }).to.deep.equal({
          address: implementation,
          blockTag: 123,
        });
        return code;
      },
    };

    expect(
      await loadEip1967ImplementationIdentity({
        provider,
        poolAddress: pool,
        blockTag: 123,
        expectedImplementationAddress: implementation,
        expectedImplementationCodeHash: keccak256(code),
      }),
    ).to.deep.equal({ address: implementation, codeHash: keccak256(code) });
  });

  it("rejects an implementation address change before loading pool state", async function () {
    const provider = {
      async getStorage() {
        return zeroPadValue(
          "0x0000000000000000000000000000000000000033",
          32,
        );
      },
    };
    let failure;
    try {
      await loadEip1967ImplementationIdentity({
        provider,
        poolAddress: "0x0000000000000000000000000000000000000011",
        blockTag: 123,
        expectedImplementationAddress:
          "0x0000000000000000000000000000000000000022",
        expectedImplementationCodeHash: `0x${"11".repeat(32)}`,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.include("pool implementation mismatch");
  });
});
