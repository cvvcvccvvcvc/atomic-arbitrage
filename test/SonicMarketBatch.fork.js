import { expect } from "chai";
import {
  Contract,
  Interface,
  JsonRpcProvider,
  ZeroAddress,
  keccak256,
} from "ethers";

import { loadBalancerWeightedSnapshot } from "../src/adapters/evm/loadBalancerWeightedSnapshot.js";
import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { SONIC_REVIEW_MARKETS } from "../src/config/markets/sonicReviewMarkets.js";
import { quoteBalancerWeightedExactInput } from "../src/domain/balancerWeighted.js";

const FIXED_BLOCK = 79_286_023;
const SONIC_RPC =
  process.env.SONIC_FORK_RPC_URL ??
  process.env.SONIC_CHAINSTACK_RPC ??
  "https://rpc.soniclabs.com";
const BALANCER_VAULT_ABI = [
  "function queryBatchSwap(uint8 kind,tuple(bytes32 poolId,uint256 assetInIndex,uint256 assetOutIndex,uint256 amount,bytes userData)[] swaps,address[] assets,tuple(address sender,bool fromInternalBalance,address recipient,bool toInternalBalance) funds) returns(int256[] assetDeltas)",
  "function getPoolTokens(bytes32 poolId) view returns(address[] tokens,uint256[] balances,uint256 lastChangeBlock)",
];
const BALANCER_POOL_ABI = [
  "function getPoolId() view returns(bytes32)",
  "function getVault() view returns(address)",
  "function getSwapFeePercentage() view returns(uint256)",
];
const GYRO_INTERFACE = new Interface(["function getECLPParams() view"]);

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

  it("identifies both Gyro ECLP exits without substituting weighted math", async function () {
    const pools = uniqueExitPools().filter(
      ({ model }) => model === "balancer-gyro-eclp",
    );
    const checked = await concurrentMap(pools, 2, async (spec) => {
      const pool = new Contract(spec.poolAddress, BALANCER_POOL_ABI, provider);
      const vault = new Contract(spec.vaultAddress, BALANCER_VAULT_ABI, provider);
      const options = { blockTag: FIXED_BLOCK };
      const [code, poolId, vaultAddress, fee, state, eclpParams] =
        await Promise.all([
          provider.getCode(spec.poolAddress, FIXED_BLOCK),
          pool.getPoolId(options),
          pool.getVault(options),
          pool.getSwapFeePercentage(options),
          vault.getPoolTokens(spec.poolId, options),
          provider.call(
            {
              to: spec.poolAddress,
              data: GYRO_INTERFACE.encodeFunctionData("getECLPParams"),
            },
            FIXED_BLOCK,
          ),
        ]);
      return { spec, code, poolId, vaultAddress, fee, state, eclpParams };
    });

    expect(checked).to.have.length(2);
    for (const { spec, code, poolId, vaultAddress, fee, state, eclpParams } of checked) {
      expect(keccak256(code).toLowerCase()).to.equal(
        spec.expectedPoolCodeHash.toLowerCase(),
      );
      expect(poolId.toLowerCase()).to.equal(spec.poolId.toLowerCase());
      expect(vaultAddress.toLowerCase()).to.equal(spec.vaultAddress.toLowerCase());
      expect(BigInt(fee)).to.equal(BigInt(spec.feePips) * 10n ** 12n);
      expect(state.tokens.map((address) => address.toLowerCase())).to.deep.equal([
        spec.token0.address.toLowerCase(),
        spec.token1.address.toLowerCase(),
      ]);
      expect(state.balances.every((balance) => BigInt(balance) > 0n)).to.equal(true);
      expect(eclpParams.length).to.be.greaterThan(2);
    }
  });
});
