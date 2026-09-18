import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import {
  readFlashFundingCapacities,
  resolveFlashFundingCandidates,
} from "../src/adapters/evm/readFlashFundingCapacities.js";
import { INK_REVIEW_MARKETS } from "../src/config/markets/inkReviewMarkets.js";

const INK_RPC = process.env.INK_RPC_URL ?? "https://rpc-qnd.inkonchain.com";
const REQUESTED_BLOCK = process.env.INK_TEST_BLOCK;

async function concurrentMap(values, concurrency, action) {
  const results = new Array(values.length);
  let cursor = 0;
  async function worker() {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await action(values[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, () => worker()),
  );
  return results;
}

function uniqueExitPools() {
  return [
    ...new Map(
      INK_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.poolAddress.toLowerCase(),
        pool,
      ]),
    ).values(),
  ];
}

describe("Ink review batch at one fixed block", function () {
  this.timeout(300_000);

  const provider = new JsonRpcProvider(INK_RPC, 57_073, {
    batchMaxCount: 50,
    batchStallTime: 10,
    staticNetwork: true,
  });
  let fixedBlock;

  before(async function () {
    if (REQUESTED_BLOCK !== undefined) {
      fixedBlock = Number(REQUESTED_BLOCK);
      if (!Number.isSafeInteger(fixedBlock) || fixedBlock < 0) {
        throw new Error("INK_TEST_BLOCK must be a non-negative safe integer");
      }
      return;
    }
    fixedBlock = (await provider.getBlockNumber()) - 32;
    if (fixedBlock < 0) throw new Error("Ink head is too low for a pinned test");
  });

  after(function () {
    provider.destroy();
  });

  it("loads all five ICHI sources with exact fee ownership", async function () {
    const snapshots = await concurrentMap(
      INK_REVIEW_MARKETS,
      2,
      async (market) => {
        try {
          return await loadStandardV3IchiVaultSnapshot({
            provider,
            ...market.vaultSpec,
            blockTag: fixedBlock,
          });
        } catch (error) {
          throw new Error(`${market.id}: ${error.message}`, { cause: error });
        }
      },
    );

    expect(snapshots).to.have.length(5);
    snapshots.forEach((snapshot, index) => {
      const market = INK_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: fixedBlock,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
      });
      expect(snapshot.totalSupply).to.be.greaterThan(0n);
      expect(snapshot.feeAccrual?.type).to.equal(
        market.vaultSpec.feeAccrualModel.type,
      );
    });
  });

  it("loads every independent exit", async function () {
    const pools = uniqueExitPools();
    const snapshots = await concurrentMap(pools, 2, (pool) =>
      loadConcentratedLiquiditySnapshot({
        provider,
        ...pool,
        blockTag: fixedBlock,
      }),
    );

    expect(snapshots).to.have.length(3);
    snapshots.forEach((snapshot, index) => {
      expect(snapshot.blockNumber).to.equal(fixedBlock);
      expect(snapshot.token0.address.toLowerCase()).to.equal(
        pools[index].token0.address.toLowerCase(),
      );
      expect(snapshot.token1.address.toLowerCase()).to.equal(
        pools[index].token1.address.toLowerCase(),
      );
    });
  });

  it("resolves the reviewed pool-flash lenders and positive capacities", async function () {
    const candidates = await resolveFlashFundingCandidates({
      provider,
      specs: INK_REVIEW_MARKETS,
      blockTag: fixedBlock,
    });
    const capacities = await readFlashFundingCapacities({
      provider,
      candidatesByMarket: candidates,
      blockTag: fixedBlock,
    });

    expect(candidates).to.have.length(5);
    for (const market of INK_REVIEW_MARKETS) {
      const [candidate] = candidates.get(market.id);
      expect(candidate.protocol).to.equal("uniswap-v3-pool");
      expect(capacities.get(candidate.capacityKey)).to.be.greaterThan(0n);
    }
  });
});
