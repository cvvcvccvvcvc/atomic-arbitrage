import { expect } from "chai";
import { id, zeroPadValue } from "ethers";

import { createIchiMarketLogMatcher } from "../src/adapters/base/ichiMarketLogMatcher.js";

const address = (value) => `0x${value.toString(16).padStart(40, "0")}`;
const vault = address(1);
const sourcePool = address(2);
const plugin = address(3);
const beacon = address(4);
const feeFactory = address(9);
const token0 = address(5);
const token1 = address(6);
const exitPool = address(7);
const other = address(8);
const transfer = id("Transfer(address,address,uint256)");
const topic = (value) => zeroPadValue(value, 32);

const matcher = createIchiMarketLogMatcher({
  vaultAddress: vault,
  sourcePoolAddress: sourcePool,
  sourcePluginAddress: plugin,
  sourcePluginBeaconAddress: beacon,
  feeAccrualFactoryAddress: feeFactory,
  tokenAddresses: [token0, token1],
  exitPoolAddresses: [exitPool],
});

describe("ICHI market log matcher", function () {
  it("accepts every core market log", function () {
    for (const core of [vault, sourcePool, plugin, beacon, feeFactory, exitPool]) {
      expect(matcher({ address: core, topics: [] })).to.equal(true);
    }
  });

  it("accepts only token transfers into or out of the Vault", function () {
    expect(
      matcher({ address: token0, topics: [transfer, topic(other), topic(vault)] }),
    ).to.equal(true);
    expect(
      matcher({ address: token1, topics: [transfer, topic(vault), topic(other)] }),
    ).to.equal(true);
    expect(
      matcher({ address: token0, topics: [transfer, topic(other), topic(sourcePool)] }),
    ).to.equal(false);
    expect(matcher({ address: other, topics: [transfer, topic(vault)] })).to.equal(
      false,
    );
  });

  it("supports a direct source plugin without a beacon", function () {
    const directMatcher = createIchiMarketLogMatcher({
      vaultAddress: vault,
      sourcePoolAddress: sourcePool,
      sourcePluginAddress: plugin,
      sourcePluginBeaconAddress: null,
      tokenAddresses: [token0, token1],
      exitPoolAddresses: [exitPool],
    });

    expect(directMatcher({ address: plugin, topics: [] })).to.equal(true);
    expect(directMatcher({ address: exitPool, topics: [] })).to.equal(true);
  });
});
