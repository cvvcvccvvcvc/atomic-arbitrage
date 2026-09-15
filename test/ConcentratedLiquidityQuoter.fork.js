import { expect } from "chai";
import { Contract, JsonRpcProvider } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { advanceConcentratedLiquiditySnapshot } from "../src/adapters/evm/advanceConcentratedLiquiditySnapshot.js";
import { ConcentratedLiquidityReplicaSet } from "../src/app/services/concentratedLiquidityReplicaSet.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { optimizeTwoPoolSplit } from "../src/domain/twoPoolSplitOptimizer.js";

const { ethers, networkHelpers } = await network.create();
const FORK_BLOCK = Number(process.env.FORK_BLOCK ?? 51_130_466);
const UPDATE_BLOCK = 51_130_466;
const CANDIDATE_WETH = (process.env.CANDIDATE_WETH ?? "0.3").split(",");

const ADDRESSES = Object.freeze({
  weth: "0x4200000000000000000000000000000000000006",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  morpho: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
  pancakeQuoter: "0xb048bbc1ee6b733fffcfb9e9cef7375518e25997",
  aerodromePool: "0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd",
  aerodromeRouter: "0x698cb2b6dd822994581fea6ea4fc755d1363a92f",
});

const WETH_ABI = [
  "function deposit() payable",
  "function approve(address spender, uint256 amount) returns (bool)",
];
const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const PANCAKE_QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
];
const AERODROME_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)",
];

async function fixture() {
  const [trader] = await ethers.getSigners();
  const weth = await ethers.getContractAt(WETH_ABI, ADDRESSES.weth, trader);
  const usdc = await ethers.getContractAt(ERC20_ABI, ADDRESSES.usdc, trader);
  const aerodromeRouter = await ethers.getContractAt(
    AERODROME_ROUTER_ABI,
    ADDRESSES.aerodromeRouter,
    trader,
  );
  await weth.deposit({ value: ethers.parseEther("2") });
  await networkHelpers.impersonateAccount(ADDRESSES.morpho);
  await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
  const morpho = await ethers.getSigner(ADDRESSES.morpho);
  await usdc.connect(morpho).transfer(trader.address, ethers.parseUnits("20000", 6));
  await weth.approve(ADDRESSES.aerodromeRouter, ethers.MaxUint256);
  await usdc.approve(ADDRESSES.aerodromeRouter, ethers.MaxUint256);
  const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
    staticNetwork: true,
  });
  const pancake = await loadConcentratedLiquiditySnapshot({
    provider: upstream,
    poolAddress: ADDRESSES.pancakePool,
    protocol: "pancake-v3",
    blockTag: FORK_BLOCK,
    quoteOrigin: trader.address,
    wordRadius: 1,
  });
  const aerodrome = await loadConcentratedLiquiditySnapshot({
    provider: upstream,
    poolAddress: ADDRESSES.aerodromePool,
    protocol: "aerodrome-slipstream",
    blockTag: FORK_BLOCK,
    quoteOrigin: trader.address,
    wordRadius: 1,
  });
  return { trader, pancake, aerodrome, aerodromeRouter, upstream };
}

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

describe("local concentrated-liquidity quotes on the Base fork", function () {
  it("matches Pancake QuoterV2 and Aerodrome SwapRouter exactly", async function () {
    const { trader, pancake, aerodrome, aerodromeRouter, upstream } =
      await networkHelpers.loadFixture(fixture);
    const pancakeQuoter = new Contract(
      ADDRESSES.pancakeQuoter,
      PANCAKE_QUOTER_ABI,
      upstream,
    );
    const deadline = await deadlineAfter();

    for (const amount of ["0.01", "0.1", "0.3", "1.0"]) {
      const amountIn = ethers.parseEther(amount);
      const [localPancake, localAerodrome, chainPancake, chainAerodrome] =
        await Promise.all([
          quoteConcentratedLiquidityExactInput(
            pancake,
            ADDRESSES.weth,
            amountIn,
          ),
          quoteConcentratedLiquidityExactInput(
            aerodrome,
            ADDRESSES.weth,
            amountIn,
          ),
          pancakeQuoter.quoteExactInputSingle.staticCall(
            {
              tokenIn: ADDRESSES.weth,
              tokenOut: ADDRESSES.usdc,
              amountIn,
              fee: pancake.feePips,
              sqrtPriceLimitX96: 0,
            },
            { blockTag: FORK_BLOCK },
          ),
          aerodromeRouter.exactInputSingle.staticCall({
            tokenIn: ADDRESSES.weth,
            tokenOut: ADDRESSES.usdc,
            tickSpacing: aerodrome.tickSpacing,
            recipient: trader.address,
            deadline,
            amountIn,
            amountOutMinimum: 0,
            sqrtPriceLimitX96: 0,
          }),
        ]);
      expect(localPancake.amountOut, `Pancake ${amount}`).to.equal(
        chainPancake.amountOut,
      );
      expect(localPancake.sqrtPriceX96After, `Pancake price ${amount}`).to.equal(
        chainPancake.sqrtPriceX96After,
      );
      expect(localAerodrome.amountOut, `Aerodrome ${amount}`).to.equal(
        chainAerodrome,
      );
    }

    for (const amount of ["100", "1000"]) {
      const amountIn = ethers.parseUnits(amount, 6);
      const [localPancake, localAerodrome, chainPancake, chainAerodrome] =
        await Promise.all([
          quoteConcentratedLiquidityExactInput(
            pancake,
            ADDRESSES.usdc,
            amountIn,
          ),
          quoteConcentratedLiquidityExactInput(
            aerodrome,
            ADDRESSES.usdc,
            amountIn,
          ),
          pancakeQuoter.quoteExactInputSingle.staticCall(
            {
              tokenIn: ADDRESSES.usdc,
              tokenOut: ADDRESSES.weth,
              amountIn,
              fee: pancake.feePips,
              sqrtPriceLimitX96: 0,
            },
            { blockTag: FORK_BLOCK },
          ),
          aerodromeRouter.exactInputSingle.staticCall({
            tokenIn: ADDRESSES.usdc,
            tokenOut: ADDRESSES.weth,
            tickSpacing: aerodrome.tickSpacing,
            recipient: trader.address,
            deadline,
            amountIn,
            amountOutMinimum: 0,
            sqrtPriceLimitX96: 0,
          }),
        ]);
      expect(localPancake.amountOut, `Pancake reverse ${amount}`).to.equal(
        chainPancake.amountOut,
      );
      expect(
        localPancake.sqrtPriceX96After,
        `Pancake reverse price ${amount}`,
      ).to.equal(chainPancake.sqrtPriceX96After);
      expect(localAerodrome.amountOut, `Aerodrome reverse ${amount}`).to.equal(
        chainAerodrome,
      );
    }
  });

  it("measures the two-pool split and keeps the $0.05 acceptance gate", async function () {
    const { pancake, aerodrome } = await networkHelpers.loadFixture(fixture);
    for (const amount of CANDIDATE_WETH) {
      const amountIn = ethers.parseEther(amount);
      const started = process.hrtime.bigint();
      const result = await optimizeTwoPoolSplit({
        totalInput: amountIn,
        quoteA: async (candidate) =>
          (
            await quoteConcentratedLiquidityExactInput(
              pancake,
              ADDRESSES.weth,
              candidate,
            )
          ).amountOut,
        quoteB: async (candidate) =>
          (
            await quoteConcentratedLiquidityExactInput(
              aerodrome,
              ADDRESSES.weth,
              candidate,
            )
          ).amountOut,
        inputResolution: 1_000_000_000_000n,
        minimumSplitImprovement: 50_000n,
      });
      const elapsedMicroseconds =
        Number(process.hrtime.bigint() - started) / 1_000;

      if (process.env.REPORT_SPLIT_METRICS === "1") {
        console.log(
          JSON.stringify({
            block: FORK_BLOCK,
            totalWETH: ethers.formatEther(amountIn),
            pancakeWETH: ethers.formatEther(result.optimum.amountA),
            aerodromeWETH: ethers.formatEther(result.optimum.amountB),
            baselineUSDC: ethers.formatUnits(result.baseline.totalOutput, 6),
            optimumUSDC: ethers.formatUnits(result.optimum.totalOutput, 6),
            improvementUSDC: ethers.formatUnits(result.improvement, 6),
            splitAccepted: result.splitAccepted,
            quoteCalls: result.quoteCalls,
            elapsedMicroseconds,
          }),
        );
      }

      expect(result.quoteCalls).to.be.lessThan(100);
      expect(result.selected.totalOutput).to.be.at.least(
        result.baseline.totalOutput,
      );
    }
  });

  it("advances one canonical block and matches a fresh snapshot", async function () {
    const { trader, upstream } = await networkHelpers.loadFixture(fixture);
    const before = await loadConcentratedLiquiditySnapshot({
      provider: upstream,
      poolAddress: ADDRESSES.aerodromePool,
      protocol: "aerodrome-slipstream",
      blockTag: UPDATE_BLOCK - 1,
      quoteOrigin: trader.address,
      wordRadius: 1,
    });
    const [advanced, fresh] = await Promise.all([
      advanceConcentratedLiquiditySnapshot({
        provider: upstream,
        snapshot: before,
      }),
      loadConcentratedLiquiditySnapshot({
        provider: upstream,
        poolAddress: ADDRESSES.aerodromePool,
        protocol: "aerodrome-slipstream",
        blockTag: UPDATE_BLOCK,
        quoteOrigin: trader.address,
        wordRadius: 1,
      }),
    ]);
    expect(advanced.blockHash).to.equal(fresh.blockHash);
    expect(advanced.sqrtPriceX96).not.to.equal(before.sqrtPriceX96);
    expect(advanced.sqrtPriceX96).to.equal(fresh.sqrtPriceX96);
    expect(advanced.tick).to.equal(fresh.tick);
    expect(advanced.liquidity).to.equal(fresh.liquidity);
    expect(advanced.feePips).to.equal(fresh.feePips);

    const amountIn = ethers.parseEther("1");
    const [advancedQuote, freshQuote] = await Promise.all([
      quoteConcentratedLiquidityExactInput(
        advanced,
        ADDRESSES.weth,
        amountIn,
      ),
      quoteConcentratedLiquidityExactInput(
        fresh,
        ADDRESSES.weth,
        amountIn,
      ),
    ]);
    expect(advancedQuote).to.deep.equal(freshQuote);
  });

  it("advances an Algebra Integral tick-table burn at raw tick resolution", async function () {
    const poolAddress = "0xab5d32ff95b58bd5e77de08738a391973ee88c81";
    const codeHash =
      "0x9aae178e8cdf0408ef2b8ac0915fc1f72185f17a9103940b4d70f543ab1549b3";
    const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
      staticNetwork: true,
      batchMaxCount: 1,
    });
    try {
      const before = await loadConcentratedLiquiditySnapshot({
        provider: upstream,
        poolAddress,
        protocol: "hydrex-algebra",
        blockTag: 51_361_530,
        wordRadius: 2,
        expectedPoolCodeHash: codeHash,
      });
      const [advanced, fresh] = await Promise.all([
        advanceConcentratedLiquiditySnapshot({
          provider: upstream,
          snapshot: before,
        }),
        loadConcentratedLiquiditySnapshot({
          provider: upstream,
          poolAddress,
          protocol: "hydrex-algebra",
          blockTag: 51_361_531,
          wordRadius: 2,
          expectedPoolCodeHash: codeHash,
        }),
      ]);

      expect(before.bitmapTickSpacing).to.equal(1);
      expect(before.ticks.get(-224_640)?.liquidityGross).to.equal(
        2_431_149_522_750_115n,
      );
      expect(advanced.blockHash).to.equal(fresh.blockHash);
      expect(advanced.bitmaps).to.deep.equal(fresh.bitmaps);
      expect(advanced.ticks).to.deep.equal(fresh.ticks);
      expect(advanced.liquidity).to.equal(fresh.liquidity);
    } finally {
      upstream.destroy();
    }
  });

  it("keeps Pancake and Aerodrome synchronized across one real block", async function () {
    const [trader] = await ethers.getSigners();
    const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
      staticNetwork: true,
    });
    const pools = [
      {
        id: "pancake",
        poolAddress: ADDRESSES.pancakePool,
        protocol: "pancake-v3",
        quoteOrigin: trader.address,
      },
      {
        id: "aerodrome",
        poolAddress: ADDRESSES.aerodromePool,
        protocol: "aerodrome-slipstream",
        quoteOrigin: trader.address,
      },
    ];
    const replicas = new ConcentratedLiquidityReplicaSet({
      provider: upstream,
      pools,
      defaultWordRadius: 1,
    });
    await replicas.bootstrap(UPDATE_BLOCK - 1);

    const update = await replicas.syncTo(UPDATE_BLOCK);
    const view = replicas.readView();
    const [freshPancake, freshAerodrome] = await Promise.all(
      pools.map((pool) =>
        loadConcentratedLiquiditySnapshot({
          provider: upstream,
          poolAddress: pool.poolAddress,
          protocol: pool.protocol,
          blockTag: UPDATE_BLOCK,
          quoteOrigin: pool.quoteOrigin,
          wordRadius: 1,
        }),
      ),
    );
    const amount = ethers.parseEther("0.3");
    const [replicaPancake, replicaAerodrome, directPancake, directAerodrome] =
      await Promise.all([
        view.quoteExactInput("pancake", ADDRESSES.weth, amount),
        view.quoteExactInput("aerodrome", ADDRESSES.weth, amount),
        quoteConcentratedLiquidityExactInput(freshPancake, ADDRESSES.weth, amount),
        quoteConcentratedLiquidityExactInput(freshAerodrome, ADDRESSES.weth, amount),
      ]);

    expect(update).to.include({ mode: "incremental", blocksApplied: 1 });
    expect(view.blockNumber).to.equal(UPDATE_BLOCK);
    expect(replicaPancake.amountOut).to.equal(directPancake.amountOut);
    expect(replicaAerodrome.amountOut).to.equal(directAerodrome.amountOut);
  });
});
