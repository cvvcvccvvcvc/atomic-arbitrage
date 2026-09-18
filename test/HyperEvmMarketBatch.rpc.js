import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { HYPEREVM_REVIEW_MARKETS } from "../src/config/markets/hyperevmReviewMarkets.js";

const HYPEREVM_RPC =
  process.env.HYPEREVM_HISTORICAL_RPC_URL ??
  process.env.HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC;
const REQUESTED_BLOCK = process.env.HYPEREVM_TEST_BLOCK;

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
      HYPEREVM_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.poolAddress.toLowerCase(),
        pool,
      ]),
    ).values(),
  ];
}

describe("HyperEVM review batch at one fixed block", function () {
  this.timeout(180_000);

  if (!HYPEREVM_RPC) {
    throw new Error(
      "HYPEREVM_HISTORICAL_RPC_URL or HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC is required",
    );
  }

  const provider = new JsonRpcProvider(HYPEREVM_RPC, 999, {
    batchMaxCount: 1,
    staticNetwork: true,
  });
  let fixedBlock;

  before(async function () {
    if (REQUESTED_BLOCK !== undefined) {
      fixedBlock = Number(REQUESTED_BLOCK);
      if (!Number.isSafeInteger(fixedBlock) || fixedBlock < 0) {
        throw new Error("HYPEREVM_TEST_BLOCK must be a non-negative safe integer");
      }
      return;
    }
    fixedBlock = (await provider.getBlockNumber()) - 32;
    if (fixedBlock < 0) throw new Error("HyperEVM head is too low for a pinned test");
  });

  after(function () {
    provider.destroy();
  });

  it("loads all 21 ICHI sources with exact token, deposit and fee ownership", async function () {
    const snapshots = await concurrentMap(
      HYPEREVM_REVIEW_MARKETS,
      3,
      async (market) => {
        const load = market.vaultSpec.sourceModel
          ? loadStandardV3IchiVaultSnapshot
          : loadIchiVaultSnapshot;
        try {
          return await load({
            provider,
            ...market.vaultSpec,
            blockTag: fixedBlock,
          });
        } catch (error) {
          throw new Error(`${market.id}: ${error.message}`, { cause: error });
        }
      },
    );

    expect(snapshots).to.have.length(21);
    snapshots.forEach((snapshot, index) => {
      const market = HYPEREVM_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: fixedBlock,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
      });
      expect(snapshot.token0.toLowerCase()).to.equal(
        market.vaultSpec.token0Address.toLowerCase(),
      );
      expect(snapshot.token1.toLowerCase()).to.equal(
        market.vaultSpec.token1Address.toLowerCase(),
      );
      expect(snapshot.totalSupply).to.be.greaterThan(0n);
      expect(snapshot.feeAccrual?.type).to.equal(
        market.vaultSpec.feeAccrualModel.type,
      );
    });
  });

  it("loads every shared exit with the reviewed curve model", async function () {
    const pools = uniqueExitPools();
    const snapshots = await concurrentMap(pools, 3, (pool) =>
      pool.model === "concentrated-liquidity"
        ? loadConcentratedLiquiditySnapshot({
            provider,
            ...pool,
            blockTag: fixedBlock,
          })
        : loadConstantProductSnapshot({
            provider,
            ...pool,
            blockTag: fixedBlock,
          }),
    );

    expect(snapshots).to.have.length(11);
    snapshots.forEach((snapshot, index) => {
      expect(snapshot.blockNumber).to.equal(fixedBlock);
      expect(snapshot.model ?? "concentrated-liquidity").to.equal(
        pools[index].model,
      );
      expect(snapshot.token0.address.toLowerCase()).to.equal(
        pools[index].token0.address.toLowerCase(),
      );
      expect(snapshot.token1.address.toLowerCase()).to.equal(
        pools[index].token1.address.toLowerCase(),
      );
    });
  });
});
