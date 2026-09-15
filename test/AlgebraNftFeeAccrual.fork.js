import { expect } from "chai";
import { network } from "hardhat";

import { advanceIchiVaultSnapshot } from "../src/adapters/evm/advanceIchiVaultSnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { BASE_TREBLE_USDC_WETH_MARKET } from "../src/config/markets/baseTrebleWethUsdc.js";

const BEFORE_SOURCE_SWAP = 51_130_465;
const SOURCE_SWAP_BLOCK = 51_130_466;
const HISTORICAL_CALLER = "0x4200000000000000000000000000000000000019";

function exactState(snapshot) {
  return {
    blockNumber: snapshot.blockNumber,
    blockHash: snapshot.blockHash,
    blockTimestamp: snapshot.blockTimestamp,
    sqrtPriceX96: snapshot.sqrtPriceX96,
    spotTick: snapshot.spotTick,
    twapTick: snapshot.twapTick,
    auxTwapTick: snapshot.auxTwapTick,
    total0: snapshot.total0,
    total1: snapshot.total1,
    free0: snapshot.free0,
    free1: snapshot.free1,
    totalSupply: snapshot.totalSupply,
    basePosition: snapshot.basePosition,
    limitPosition: snapshot.limitPosition,
    feeAccrual: snapshot.feeAccrual,
    feeAccrualDirty: snapshot.feeAccrualDirty,
  };
}

describe("Algebra NFT fee accrual on Base fork", function () {
  this.timeout(120_000);

  it("matches a fresh ICHI snapshot after a real source swap", async function () {
    const { ethers } = await network.create();
    const vaultSpec = BASE_TREBLE_USDC_WETH_MARKET.vaultSpec;
    const initial = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...vaultSpec,
      blockTag: BEFORE_SOURCE_SWAP,
      quoteOrigin: HISTORICAL_CALLER,
    });

    const advanced = await advanceIchiVaultSnapshot({
      provider: ethers.provider,
      snapshot: initial,
      quoteOrigin: HISTORICAL_CALLER,
    });
    const fresh = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...vaultSpec,
      blockTag: SOURCE_SWAP_BLOCK,
      quoteOrigin: HISTORICAL_CALLER,
    });

    expect(advanced.blockNumber).to.equal(SOURCE_SWAP_BLOCK);
    expect(advanced.feeAccrualDirty).to.equal(false);
    expect(exactState(advanced)).to.deep.equal(exactState(fresh));
  });
});
