import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  readFlashFundingCapacities,
  resolveFlashFundingCandidates,
} from "../src/adapters/evm/readFlashFundingCapacities.js";
import { CITREA_REVIEW_MARKETS } from "../src/config/markets/citreaReviewMarkets.js";

const CITREA_RPC =
  process.env.CITREA_RPC_URL ?? "https://rpc.mainnet.citrea.xyz";
const REQUESTED_BLOCK = process.env.CITREA_TEST_BLOCK;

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
      CITREA_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.poolAddress.toLowerCase(),
        pool,
      ]),
    ).values(),
  ];
}

describe("Citrea review batch at one fixed block", function () {
  this.timeout(300_000);

  const provider = new JsonRpcProvider(CITREA_RPC, 4_114, {
    batchMaxCount: 100,
    batchStallTime: 10,
    staticNetwork: true,
  });
  let fixedBlock;

  before(async function () {
    if (REQUESTED_BLOCK !== undefined) {
      fixedBlock = Number(REQUESTED_BLOCK);
      if (!Number.isSafeInteger(fixedBlock) || fixedBlock < 0) {
        throw new Error("CITREA_TEST_BLOCK must be a non-negative safe integer");
      }
      return;
    }
    fixedBlock = (await provider.getBlockNumber()) - 32;
    if (fixedBlock < 0) throw new Error("Citrea head is too low for a pinned test");
  });

  after(function () {
    provider.destroy();
  });

  it("loads all seven ICHI sources without a Multicall3 deployment", async function () {
    const snapshots = await concurrentMap(
      CITREA_REVIEW_MARKETS,
      2,
      async (market) => {
        try {
          return await loadIchiVaultSnapshot({
            provider,
            ...market.vaultSpec,
            blockTag: fixedBlock,
          });
        } catch (error) {
          throw new Error(`${market.id}: ${error.message}`, { cause: error });
        }
      },
    );

    expect(snapshots).to.have.length(7);
    snapshots.forEach((snapshot, index) => {
      const market = CITREA_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: fixedBlock,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
      });
      expect(snapshot.totalSupply).to.be.greaterThan(0n);
      expect(snapshot.feeAccrual?.type).to.equal("algebra-integral-address");
    });
  });

  it("loads every shared dynamic-fee exit on the same block", async function () {
    const pools = uniqueExitPools();
    const snapshots = await concurrentMap(pools, 2, (pool) =>
      loadConcentratedLiquiditySnapshot({
        provider,
        ...pool,
        blockTag: fixedBlock,
      }),
    );

    expect(snapshots).to.have.length(6);
    snapshots.forEach((snapshot, index) => {
      expect(snapshot.blockNumber).to.equal(fixedBlock);
      expect(snapshot.token0.address.toLowerCase()).to.equal(
        pools[index].token0.address.toLowerCase(),
      );
      expect(snapshot.token1.address.toLowerCase()).to.equal(
        pools[index].token1.address.toLowerCase(),
      );
      expect(snapshot.feePips).to.be.within(0, 65_535);
    });
  });

  it("resolves every one-basis-point pool-flash lender and capacity", async function () {
    const candidates = await resolveFlashFundingCandidates({
      provider,
      specs: CITREA_REVIEW_MARKETS,
      blockTag: fixedBlock,
    });
    const capacities = await readFlashFundingCapacities({
      provider,
      candidatesByMarket: candidates,
      blockTag: fixedBlock,
      multicallAddress: null,
    });

    expect(candidates).to.have.length(7);
    for (const market of CITREA_REVIEW_MARKETS) {
      const [candidate] = candidates.get(market.id);
      expect(candidate).to.include({
        protocol: "algebra-integral-pool",
        feeBps: 1,
      });
      expect(capacities.get(candidate.capacityKey)).to.be.greaterThan(0n);
    }
  });
});
