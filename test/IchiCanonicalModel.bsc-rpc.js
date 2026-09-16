import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { planLocalIchiPancakeCandidate } from "../src/app/services/planLocalIchiPancakeCandidate.js";
import { BSC_WBNB_BTCB_MARKET } from "../src/config/markets/bscWbnbBtcb.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";

const MARKET = BSC_WBNB_BTCB_MARKET;
const BLOCK_NUMBER = 121_688_032;

describe("BSC ICHI canonical model on fixed RPC state", function () {
  it("loads a direct plugin and prices the reviewed Pancake route", async function () {
    const rpcUrl = process.env.BSC_HISTORICAL_RPC_URL;
    if (!rpcUrl) throw new Error("BSC_HISTORICAL_RPC_URL is required");
    const provider = new JsonRpcProvider(rpcUrl, MARKET.chainId, {
      staticNetwork: true,
      batchMaxCount: 1,
    });
    const vault = await loadIchiVaultSnapshot({
      provider,
      ...MARKET.vaultSpec,
      blockTag: BLOCK_NUMBER,
    });
    const exitPool = MARKET.exitPools.find(({ id }) => id === "btcb-wbnb-5bp");
    const pancake = await loadConcentratedLiquiditySnapshot({
      provider,
      ...exitPool,
      blockTag: vault.blockNumber,
    });
    const marketView = {
      vaultSnapshot: vault,
      pools: [{ id: exitPool.id, ...pancake }],
      quoteExactInput(poolId, tokenIn, amountIn) {
        expect(poolId).to.equal(exitPool.id);
        return quoteConcentratedLiquidityExactInput(pancake, tokenIn, amountIn);
      },
    };

    const plan = await planLocalIchiPancakeCandidate({
      marketView,
      token0Address: MARKET.vaultSpec.token0Address,
      minimumDeposit: MARKET.sizing.minimumDeposit,
      maximumDeposit: MARKET.sizing.maximumDeposit,
      depositResolution: MARKET.sizing.depositResolution,
      minimumGrossProfit: 0n,
      fixedCostToken1: MARKET.conservativeCost.amount,
      proportionalCostBps: MARKET.funding.expectedPremiumBps,
      poolId: exitPool.id,
    });

    expect(vault).to.include({
      chainId: 56,
      blockNumber: 121_688_032,
      sourcePluginBeaconAddress: null,
      sourcePluginCodeHash: MARKET.vaultSpec.expectedSourcePluginCodeHash,
      token0Decimals: 18,
      token1Decimals: 18,
      total0: 43_132_229_378_959_785n,
      total1: 31_020_164_231_512_230_623n,
    });
    expect(pancake).to.include({
      chainId: 56,
      blockNumber: 121_688_032,
      feePips: 500,
      tickSpacing: 10,
    });
    expect(plan.candidate.amount).to.equal(MARKET.sizing.minimumDeposit);
    expect(plan.locallyProfitable).to.equal(false);
    expect(plan.quoteCalls).to.be.lessThan(64);
    provider.destroy();
  });
});
