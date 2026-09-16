import { expect } from "chai";
import { Interface } from "ethers";

import { BalancerV2ReplicaSet } from "../src/app/services/balancerV2ReplicaSet.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";
const POOL = "0x0000000000000000000000000000000000000010";
const VAULT = "0x0000000000000000000000000000000000000020";
const POOL_ID = `0x${"10".repeat(32)}`;
const blocks = new Map([
  [100, { number: 100, hash: "0x100", parentHash: "0x099" }],
  [101, { number: 101, hash: "0x101", parentHash: "0x100" }],
]);
const vaultInterface = new Interface([
  "event Swap(bytes32 indexed poolId,address indexed tokenIn,address indexed tokenOut,uint256 amountIn,uint256 amountOut)",
  "event PoolBalanceChanged(bytes32 indexed poolId,address indexed liquidityProvider,address[] tokens,int256[] deltas,uint256[] protocolFeeAmounts)",
  "event PoolBalanceManaged(bytes32 indexed poolId,address indexed assetManager,address indexed token,int256 cashDelta,int256 managedDelta)",
]);
const poolInterface = new Interface([
  "event SwapFeePercentageChanged(uint256 swapFeePercentage)",
]);

function rawLog(iface, name, args, address, index) {
  const encoded = iface.encodeEventLog(iface.getEvent(name), args);
  return {
    address,
    topics: encoded.topics,
    data: encoded.data,
    blockNumber: 101,
    transactionIndex: 0,
    index,
  };
}

function snapshot() {
  return Object.freeze({
    model: "balancer-weighted",
    protocol: "beets-balancer-v2",
    poolAddress: POOL,
    vaultAddress: VAULT,
    poolId: POOL_ID,
    blockNumber: 100,
    blockHash: "0x100",
    parentHash: "0x099",
    token0: Object.freeze({ address: TOKEN0, decimals: 18 }),
    token1: Object.freeze({ address: TOKEN1, decimals: 18 }),
    balance0: 1_000n,
    balance1: 2_000n,
    normalizedWeight0: 500_000_000_000_000_000n,
    normalizedWeight1: 500_000_000_000_000_000n,
    scalingFactor0: 1_000_000_000_000_000_000n,
    scalingFactor1: 1_000_000_000_000_000_000n,
    swapFeePercentage: 1_000_000_000_000_000n,
  });
}

describe("Balancer V2 replica set", function () {
  it("applies Vault swaps, joins/exits, asset management, and fee changes locally", async function () {
    const provider = {
      async getBlock(tag) {
        return blocks.get(Number(tag));
      },
    };
    const replica = new BalancerV2ReplicaSet({
      provider,
      pools: [
        {
          id: "beets",
          model: "balancer-weighted",
          protocol: "beets-balancer-v2",
          poolAddress: POOL,
        },
      ],
      async loadBalancerWeightedSnapshot() {
        return snapshot();
      },
    });
    await replica.bootstrap(100);
    await replica.commitBlock({
      block: blocks.get(101),
      logs: [
        rawLog(
          vaultInterface,
          "Swap",
          [POOL_ID, TOKEN0, TOKEN1, 100n, 50n],
          VAULT,
          0,
        ),
        rawLog(
          vaultInterface,
          "PoolBalanceChanged",
          [
            POOL_ID,
            "0x0000000000000000000000000000000000000030",
            [TOKEN0, TOKEN1],
            [10n, -20n],
            [1n, 2n],
          ],
          VAULT,
          1,
        ),
        rawLog(
          vaultInterface,
          "PoolBalanceManaged",
          [
            POOL_ID,
            "0x0000000000000000000000000000000000000040",
            TOKEN0,
            3n,
            -1n,
          ],
          VAULT,
          2,
        ),
        rawLog(
          poolInterface,
          "SwapFeePercentageChanged",
          [4_000_000_000_000_000n],
          POOL,
          3,
        ),
      ],
    });

    expect(replica.readView().pools[0]).to.include({
      balance0: 1_111n,
      balance1: 1_928n,
      feePips: 4_000,
    });
  });
});
