import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { readMorphoPrincipalCapacities } from "../src/adapters/evm/readMorphoPrincipalCapacities.js";
import { ETHEREUM_REVIEW_MARKETS } from "../src/config/markets/ethereumReviewMarkets.js";

const ETHEREUM_RPC = process.env.ETH_CHAINSTACK_RPC;
const REQUESTED_BLOCK = process.env.ETHEREUM_TEST_BLOCK;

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
      ETHEREUM_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.poolAddress.toLowerCase(),
        pool,
      ]),
    ).values(),
  ];
}

describe("Ethereum review batch at one fixed block", function () {
  this.timeout(300_000);

  if (!ETHEREUM_RPC) throw new Error("ETH_CHAINSTACK_RPC is required");
  const provider = new JsonRpcProvider(ETHEREUM_RPC, 1, {
    batchMaxCount: 100,
    batchStallTime: 10,
    staticNetwork: true,
  });
  let fixedBlock;

  before(async function () {
    if (REQUESTED_BLOCK !== undefined) {
      fixedBlock = Number(REQUESTED_BLOCK);
      if (!Number.isSafeInteger(fixedBlock) || fixedBlock < 0) {
        throw new Error("ETHEREUM_TEST_BLOCK must be a non-negative safe integer");
      }
      return;
    }
    fixedBlock = (await provider.getBlockNumber()) - 32;
    if (fixedBlock < 0) throw new Error("Ethereum head is too low for a pinned test");
  });

  after(function () {
    provider.destroy();
  });

  it("loads all ten ICHI sources with exact token, deposit and fee ownership", async function () {
    const snapshots = await concurrentMap(
      ETHEREUM_REVIEW_MARKETS,
      3,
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

    expect(snapshots).to.have.length(10);
    snapshots.forEach((snapshot, index) => {
      const market = ETHEREUM_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: fixedBlock,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
      });
      expect(snapshot.totalSupply).to.be.greaterThan(0n);
      expect(snapshot.feeAccrual?.type).to.equal("standard-v3-address");
    });
  });

  it("loads every shared exit with its reviewed curve model", async function () {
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

  it("reads positive Morpho principal for every deposit token", async function () {
    const capacities = await readMorphoPrincipalCapacities({
      provider,
      specs: ETHEREUM_REVIEW_MARKETS,
      blockTag: fixedBlock,
    });

    expect(capacities.size).to.equal(6);
    expect([...capacities.values()].every((capacity) => capacity > 0n)).to.equal(
      true,
    );
  });
});
