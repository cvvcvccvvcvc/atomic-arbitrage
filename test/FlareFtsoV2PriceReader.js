import { expect } from "chai";
import { Interface } from "ethers";

import {
  FlareFtsoV2PriceReader,
  flareNativeWeiToFxrpBaseUnits,
} from "../src/adapters/flare/flareFtsoV2PriceReader.js";

const registryInterface = new Interface([
  "function getContractAddressByName(string name) view returns(address)",
]);
const ftsoInterface = new Interface([
  "function getFeedsByIdInWei(bytes21[] feedIds) payable returns(uint256[] values,uint64 timestamp)",
]);
const ftsoAddress = "0x7BDE3Df0624114eDB3A67dFe6753e62f4e7c1d20";

describe("Flare FTSOv2 price reader", function () {
  it("resolves FtsoV2 once and validates pinned feed freshness", async function () {
    const requests = [];
    const rpcClient = {
      async request(method, params) {
        requests.push({ method, params });
        const data = params[0].data;
        if (data.startsWith(registryInterface.getFunction("getContractAddressByName").selector)) {
          return registryInterface.encodeFunctionResult(
            "getContractAddressByName",
            [ftsoAddress],
          );
        }
        return ftsoInterface.encodeFunctionResult("getFeedsByIdInWei", [
          [6_246_180_000_000_000n, 1_270_724_000_000_000_000n],
          1_000n,
        ]);
      },
    };
    const reader = new FlareFtsoV2PriceReader({ rpcClient });
    const first = await reader.read({
      blockParameter: "0x64",
      blockTimestamp: 1_005,
    });
    const second = await reader.read({
      blockParameter: "0x65",
      blockTimestamp: 1_006,
    });
    expect(first).to.include({
      ftsoAddress,
      flrUsdWei: 6_246_180_000_000_000n,
      xrpUsdWei: 1_270_724_000_000_000_000n,
      timestamp: 1_000,
    });
    expect(second.ftsoAddress).to.equal(ftsoAddress);
    expect(requests).to.have.length(3);
  });

  it("rounds native FLR gas value up into six-decimal FXRP units", function () {
    expect(
      flareNativeWeiToFxrpBaseUnits({
        nativeCostWei: 1_000_000_000_000_000_000n,
        flrUsdWei: 6_246_180_000_000_000n,
        xrpUsdWei: 1_270_724_000_000_000_000n,
      }),
    ).to.equal(4_916n);
  });

  it("rejects a future or stale feed at the pinned block", async function () {
    const rpcClient = {
      async request(_method, params) {
        const data = params[0].data;
        if (data.startsWith(registryInterface.getFunction("getContractAddressByName").selector)) {
          return registryInterface.encodeFunctionResult(
            "getContractAddressByName",
            [ftsoAddress],
          );
        }
        return ftsoInterface.encodeFunctionResult("getFeedsByIdInWei", [
          [1n, 1n],
          800n,
        ]);
      },
    };
    const reader = new FlareFtsoV2PriceReader({
      rpcClient,
      maximumAgeSeconds: 120,
    });
    let failure;
    try {
      await reader.read({ blockParameter: "0x64", blockTimestamp: 1_000 });
    } catch (error) {
      failure = error;
    }
    expect(failure.message).to.equal(
      "FTSO price timestamp is outside the accepted block window",
    );
  });
});
