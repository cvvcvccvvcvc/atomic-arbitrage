import { expect } from "chai";
import {
  Contract,
  JsonRpcProvider,
  ZeroAddress,
} from "ethers";

import { loadBalancerGyroEclpSnapshot } from "../src/adapters/evm/loadBalancerGyroEclpSnapshot.js";
import { loadBalancerWeightedSnapshot } from "../src/adapters/evm/loadBalancerWeightedSnapshot.js";
import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";
import { quoteBalancerGyroEclpExactInput } from "../src/domain/balancerGyroEclp.js";
import { quoteBalancerWeightedExactInput } from "../src/domain/balancerWeighted.js";

const FIXED_BLOCK = 79_286_023;
const SONIC_RPC =
  process.env.SONIC_FORK_RPC_URL ??
  process.env.SONIC_CHAINSTACK_RPC ??
  "https://rpc.soniclabs.com";
const BALANCER_VAULT_ABI = [
  "function queryBatchSwap(uint8 kind,tuple(bytes32 poolId,uint256 assetInIndex,uint256 assetOutIndex,uint256 amount,bytes userData)[] swaps,address[] assets,tuple(address sender,bool fromInternalBalance,address recipient,bool toInternalBalance) funds) returns(int256[] assetDeltas)",
];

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
      SONIC_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.id,
        pool,
      ]),
    ).values(),
  ];
}

describe("Sonic review batch at one fixed block", function () {
  this.timeout(180_000);

  const provider = new JsonRpcProvider(SONIC_RPC, 146, {
    batchMaxCount: 1,
    staticNetwork: true,
  });

  it("loads all 24 ICHI sources with exact token, deposit and fee ownership", async function () {
    const snapshots = await concurrentMap(SONIC_REVIEW_MARKETS, 3, async (market) => {
      const load = market.vaultSpec.sourceModel
        ? loadStandardV3IchiVaultSnapshot
        : loadIchiVaultSnapshot;
      try {
        return await load({ provider, ...market.vaultSpec, blockTag: FIXED_BLOCK });
      } catch (error) {
        throw new Error(`${market.id}: ${error.message}`, { cause: error });
      }
    });

    expect(snapshots).to.have.length(24);
    snapshots.forEach((snapshot, index) => {
      const market = SONIC_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: FIXED_BLOCK,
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

  it("loads every independently modeled non-Balancer exit", async function () {
    const pools = uniqueExitPools().filter(
      ({ model }) =>
        model !== "balancer-weighted" && model !== "balancer-gyro-eclp",
    );
    const snapshots = await concurrentMap(pools, 3, (pool) =>
      pool.model === "concentrated-liquidity"
        ? loadConcentratedLiquiditySnapshot({
            provider,
            ...pool,
            blockTag: FIXED_BLOCK,
          })
        : loadConstantProductSnapshot({ provider, ...pool, blockTag: FIXED_BLOCK }),
    );

    expect(snapshots).to.have.length(13);
    snapshots.forEach((snapshot, index) => {
      expect(snapshot.blockNumber).to.equal(FIXED_BLOCK);
      expect(snapshot.model ?? "concentrated-liquidity").to.equal(pools[index].model);
      expect(snapshot.token0.address.toLowerCase()).to.equal(
        pools[index].token0.address.toLowerCase(),
      );
      expect(snapshot.token1.address.toLowerCase()).to.equal(
        pools[index].token1.address.toLowerCase(),
      );
    });
  });

  it("matches the Balancer weighted exit exactly in both directions", async function () {
    const pools = uniqueExitPools().filter(({ model }) => model === "balancer-weighted");
    const checked = await concurrentMap(pools, 3, async (spec) => {
      const snapshot = await loadBalancerWeightedSnapshot({
        provider,
        ...spec,
        blockTag: FIXED_BLOCK,
      });
      const vault = new Contract(spec.vaultAddress, BALANCER_VAULT_ABI, provider);
      const directions = await Promise.all(
        [
          [snapshot.token0, snapshot.token1, snapshot.balance0 / 1_000n],
          [snapshot.token1, snapshot.token0, snapshot.balance1 / 1_000n],
        ].map(async ([tokenIn, tokenOut, amountIn]) => {
          const local = quoteBalancerWeightedExactInput(
            snapshot,
            tokenIn.address,
            amountIn,
          );
          const deltas = await vault.queryBatchSwap.staticCall(
            0,
            [
              {
                poolId: spec.poolId,
                assetInIndex: 0,
                assetOutIndex: 1,
                amount: amountIn,
                userData: "0x",
              },
            ],
            [tokenIn.address, tokenOut.address],
            {
              sender: ZeroAddress,
              fromInternalBalance: false,
              recipient: ZeroAddress,
              toInternalBalance: false,
            },
            { blockTag: FIXED_BLOCK },
          );
          return { local, amountIn, deltas };
        }),
      );
      return { snapshot, directions };
    });

    expect(checked).to.have.length(1);
    for (const { snapshot, directions } of checked) {
      expect(snapshot.blockNumber).to.equal(FIXED_BLOCK);
      for (const { local, amountIn, deltas } of directions) {
        expect(BigInt(deltas[0])).to.equal(amountIn);
        expect(local.amountOut).to.equal(-BigInt(deltas[1]));
      }
    }
  });

  it("matches both Gyro ECLP exits exactly in both directions", async function () {
    const pools = uniqueExitPools().filter(
      ({ model }) => model === "balancer-gyro-eclp",
    );
    const checked = await concurrentMap(pools, 2, async (spec) => {
      const snapshot = await loadBalancerGyroEclpSnapshot({
        provider,
        ...spec,
        blockTag: FIXED_BLOCK,
      });
      const vault = new Contract(spec.vaultAddress, BALANCER_VAULT_ABI, provider);
      const directions = await Promise.all(
        [
          [snapshot.token0, snapshot.token1, snapshot.balance0 / 1_000n],
          [snapshot.token1, snapshot.token0, snapshot.balance1 / 1_000n],
        ].map(async ([tokenIn, tokenOut, amountIn]) => {
          const local = quoteBalancerGyroEclpExactInput(
            snapshot,
            tokenIn.address,
            amountIn,
          );
          const deltas = await vault.queryBatchSwap.staticCall(
            0,
            [
              {
                poolId: spec.poolId,
                assetInIndex: 0,
                assetOutIndex: 1,
                amount: amountIn,
                userData: "0x",
              },
            ],
            [tokenIn.address, tokenOut.address],
            {
              sender: ZeroAddress,
              fromInternalBalance: false,
              recipient: ZeroAddress,
              toInternalBalance: false,
            },
            { blockTag: FIXED_BLOCK },
          );
          return { local, amountIn, deltas };
        }),
      );
      return { snapshot, directions };
    });

    expect(checked).to.have.length(2);
    for (const { snapshot, directions } of checked) {
      expect(snapshot.blockNumber).to.equal(FIXED_BLOCK);
      for (const { local, amountIn, deltas } of directions) {
        expect(BigInt(deltas[0])).to.equal(amountIn);
        expect(local.amountOut).to.equal(-BigInt(deltas[1]));
      }
    }
  });

  it("rejects a Gyro dust exit that the Balancer Vault also refuses", async function () {
    const spec = uniqueExitPools().find(({ id }) => id === "beets-ws-sts");
    const blockTag = 79_643_852;
    const snapshot = await loadBalancerGyroEclpSnapshot({
      provider,
      ...spec,
      blockTag,
    });
    const local = quoteBalancerGyroEclpExactInput(
      snapshot,
      snapshot.token0.address,
      6n,
    );
    expect(local).to.include({ amountOut: 0n, executable: false });

    const vault = new Contract(spec.vaultAddress, BALANCER_VAULT_ABI, provider);
    let failure;
    try {
      await vault.queryBatchSwap.staticCall(
        0,
        [{ poolId: spec.poolId, assetInIndex: 0, assetOutIndex: 1, amount: 6n, userData: "0x" }],
        [snapshot.token0.address, snapshot.token1.address],
        {
          sender: ZeroAddress,
          fromInternalBalance: false,
          recipient: ZeroAddress,
          toInternalBalance: false,
        },
        { blockTag },
      );
    } catch (error) {
      failure = error;
    }
    expect(failure?.code).to.equal("CALL_EXCEPTION");
  });
});
