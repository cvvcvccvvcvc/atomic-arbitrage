import { expect } from "chai";
import { JsonRpcProvider } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { optimizeIchiToken1Deposit } from "../src/domain/ichiDepositOptimizer.js";
import { quoteIchiToken1ImmediateExit } from "../src/domain/ichiImmediateExit.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";

const { ethers, networkHelpers } = await network.create();
const FORK_CASE = process.env.FORK_CASE ?? "max";
const FORK_BLOCKS = Object.freeze({
  max: 51_130_466,
  p99: 51_129_509,
  negative: 51_147_726,
});
const FORK_BLOCK = Number(process.env.FORK_BLOCK ?? FORK_BLOCKS[FORK_CASE]);

const ADDRESSES = Object.freeze({
  vault: "0x0c9be6df4e114d5cb04cbb934172be1fcc5526c6",
  sourcePool: "0x82dbe18346a8656dbb5e76f74bf3ae279cc16b29",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  weth: "0x4200000000000000000000000000000000000006",
  morpho: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
});

const ERC20_ABI = [
  "function deposit() payable",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const VAULT_ABI = [
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function totalSupply() view returns (uint256)",
  "function deposit1Max() view returns (uint256)",
  "function baseLower() view returns (int24)",
  "function baseUpper() view returns (int24)",
  "function limitLower() view returns (int24)",
  "function limitUpper() view returns (int24)",
  "function twapPeriod() view returns (uint32)",
  "function auxTwapPeriod() view returns (uint32)",
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
  "function getBasePosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function getLimitPosition() view returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function deposit(uint256 deposit0, uint256 deposit1, address receiver) returns (uint256 shares)",
  "function withdraw(uint256 shares, address receiver) returns (uint256 amount0, uint256 amount1)",
  "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
  "event Withdraw(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
];
const ALGEBRA_POOL_ABI = [
  "function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)",
  "function plugin() view returns (address)",
];
const ORACLE_ABI = [
  "function getTimepoints(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint88[] volatilityCumulatives)",
];

const USDC = (value) => ethers.parseUnits(value, 6);

function parsedEvent(contract, receipt, eventName) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === eventName);
}

function consultTick(tickCumulatives, period) {
  const delta = BigInt(tickCumulatives[1]) - BigInt(tickCumulatives[0]);
  const divisor = BigInt(period);
  let tick = delta / divisor;
  if (delta < 0n && delta % divisor !== 0n) tick -= 1n;
  return Number(tick);
}

function absoluteDifference(left, right) {
  return left >= right ? left - right : right - left;
}

function errorPpm(predicted, actual) {
  if (actual === 0n) return predicted === 0n ? 0n : 1_000_000n;
  return (absoluteDifference(predicted, actual) * 1_000_000n) / actual;
}

async function fixture() {
  const [trader] = await ethers.getSigners();
  const usdc = await ethers.getContractAt(ERC20_ABI, ADDRESSES.usdc, trader);
  const weth = await ethers.getContractAt(ERC20_ABI, ADDRESSES.weth, trader);
  const vault = await ethers.getContractAt(VAULT_ABI, ADDRESSES.vault, trader);
  const sourcePool = await ethers.getContractAt(
    ALGEBRA_POOL_ABI,
    ADDRESSES.sourcePool,
    trader,
  );
  const swapActor = await ethers.deployContract("AlgebraSwapTestActor", [
    ADDRESSES.sourcePool,
  ]);
  await swapActor.waitForDeployment();
  const executor = await ethers.deployContract(
    "AtomicIchiPancakeMorphoExecutor",
    [trader.address, trader.address],
  );
  await executor.waitForDeployment();

  await networkHelpers.impersonateAccount(ADDRESSES.morpho);
  await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
  const morpho = await ethers.getSigner(ADDRESSES.morpho);
  await usdc.connect(morpho).transfer(trader.address, USDC("20000"));
  await usdc.approve(ADDRESSES.vault, USDC("20000"));
  await weth.deposit({ value: ethers.parseEther("1") });
  await weth.approve(await swapActor.getAddress(), ethers.parseEther("1"));
  const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
    staticNetwork: true,
  });
  const pancakeSnapshot = await loadConcentratedLiquiditySnapshot({
    provider: upstream,
    poolAddress: ADDRESSES.pancakePool,
    protocol: "pancake-v3",
    blockTag: FORK_BLOCK,
    quoteOrigin: trader.address,
    wordRadius: 1,
  });

  return {
    trader,
    usdc,
    weth,
    vault,
    sourcePool,
    swapActor,
    executor,
    pancakeSnapshot,
    modelSnapshot: await readModelSnapshot({
      trader,
      usdc,
      weth,
      vault,
      sourcePool,
    }),
  };
}

async function readModelSnapshot({ trader, usdc, weth, vault, sourcePool }) {

  const [
    token0,
    token1,
    totalSupply,
    deposit1Max,
    baseLower,
    baseUpper,
    limitLower,
    limitUpper,
    twapPeriod,
    auxTwapPeriod,
    totals,
    basePosition,
    limitPosition,
    globalState,
    pluginAddress,
    free0,
    free1,
  ] = await Promise.all([
    vault.token0(),
    vault.token1(),
    vault.totalSupply(),
    vault.deposit1Max(),
    vault.baseLower(),
    vault.baseUpper(),
    vault.limitLower(),
    vault.limitUpper(),
    vault.twapPeriod(),
    vault.auxTwapPeriod(),
    vault.getTotalAmounts(),
    vault.getBasePosition(),
    vault.getLimitPosition(),
    sourcePool.globalState(),
    sourcePool.plugin(),
    weth.balanceOf(ADDRESSES.vault),
    usdc.balanceOf(ADDRESSES.vault),
  ]);
  expect(token0.toLowerCase()).to.equal(ADDRESSES.weth);
  expect(token1.toLowerCase()).to.equal(ADDRESSES.usdc);
  expect(globalState.unlocked).to.equal(true);

  const oracle = await ethers.getContractAt(ORACLE_ABI, pluginAddress, trader);
  const [twapData, auxTwapData] = await Promise.all([
    oracle.getTimepoints([Number(twapPeriod), 0]),
    Number(auxTwapPeriod) > 0
      ? oracle.getTimepoints([Number(auxTwapPeriod), 0])
      : Promise.resolve(null),
  ]);
  const twapTick = consultTick(twapData.tickCumulatives, Number(twapPeriod));
  const auxTwapTick = auxTwapData
    ? consultTick(auxTwapData.tickCumulatives, Number(auxTwapPeriod))
    : twapTick;

  return {
      token0,
      token1,
      deposit1Max: BigInt(deposit1Max),
      totalSupply: BigInt(totalSupply),
      total0: BigInt(totals.total0),
      total1: BigInt(totals.total1),
      free0: BigInt(free0),
      free1: BigInt(free1),
      sqrtPriceX96: BigInt(globalState.price),
      spotTick: Number(globalState.tick),
      twapTick,
      auxTwapTick,
      basePosition: {
        tickLower: Number(baseLower),
        tickUpper: Number(baseUpper),
        liquidity: BigInt(basePosition.liquidity),
      },
      limitPosition: {
        tickLower: Number(limitLower),
        tickUpper: Number(limitUpper),
        liquidity: BigInt(limitPosition.liquidity),
      },
  };
}

async function executeAndMeasure({ trader, vault, modelSnapshot, size }) {
  const deposit = USDC(size);
  const predicted = quoteIchiToken1ImmediateExit(modelSnapshot, deposit);
  const depositReceipt = await (
    await vault.deposit(0, deposit, trader.address)
  ).wait();
  const deposited = parsedEvent(vault, depositReceipt, "Deposit");
  expect(deposited).not.to.equal(undefined);
  const withdrawReceipt = await (
    await vault.withdraw(deposited.args.shares, trader.address)
  ).wait();
  const withdrawn = parsedEvent(vault, withdrawReceipt, "Withdraw");
  expect(withdrawn).not.to.equal(undefined);

  return {
    forkCase: FORK_CASE,
    depositUSDC: size,
    predictedShares: predicted.shares.toString(),
    actualShares: deposited.args.shares.toString(),
    shareErrorPpm: errorPpm(predicted.shares, deposited.args.shares).toString(),
    predictedWETH: ethers.formatEther(predicted.amount0),
    actualWETH: ethers.formatEther(withdrawn.args.amount0),
    wethErrorPpm: errorPpm(predicted.amount0, withdrawn.args.amount0).toString(),
    predictedUSDC: ethers.formatUnits(predicted.amount1, 6),
    actualUSDC: ethers.formatUnits(withdrawn.args.amount1, 6),
    usdcErrorPpm: errorPpm(predicted.amount1, withdrawn.args.amount1).toString(),
  };
}

describe("local ICHI immediate-exit model on the Base fork", function () {
  it("bounds its candidate-selection error against real deposit and withdraw", async function () {
    const { trader, vault, modelSnapshot } =
      await networkHelpers.loadFixture(fixture);

    for (const size of ["2000", "3000", "5000"]) {
      const stateSnapshot = await networkHelpers.takeSnapshot();
      const metrics = await executeAndMeasure({
        trader,
        vault,
        modelSnapshot,
        size,
      });
      if (process.env.REPORT_ICHI_MODEL === "1") console.log(JSON.stringify(metrics));

      // The view snapshot omits fees accrued since the last position poke. The
      // model only selects a size; a full executor simulation remains required.
      expect(BigInt(metrics.shareErrorPpm)).to.be.lessThan(1_000n);
      expect(BigInt(metrics.wethErrorPpm)).to.be.lessThan(1_000n);
      expect(BigInt(metrics.usdcErrorPpm)).to.be.lessThan(1_000n);
      await stateSnapshot.restore();
    }
  });

  it("measures the stale-fee error after an unpoked Hydrex swap", async function () {
    const fixtureState = await networkHelpers.loadFixture(fixture);
    const { trader, vault, swapActor } = fixtureState;
    await swapActor.swapExactInput(
      ADDRESSES.weth,
      ethers.parseEther("0.01"),
      trader.address,
    );
    const modelSnapshot = await readModelSnapshot(fixtureState);
    const metrics = await executeAndMeasure({
      trader,
      vault,
      modelSnapshot,
      size: "3000",
    });
    if (process.env.REPORT_ICHI_MODEL === "1") {
      console.log(JSON.stringify({ ...metrics, scenario: "unpoked-source-fees" }));
    }

    expect(BigInt(metrics.shareErrorPpm)).to.be.lessThan(100n);
    expect(BigInt(metrics.wethErrorPpm)).to.be.lessThan(100n);
    expect(BigInt(metrics.usdcErrorPpm)).to.be.lessThan(100n);
  });

  it("matches the complete executor when selecting a deposit", async function () {
    const { trader, executor, modelSnapshot, pancakeSnapshot } =
      await networkHelpers.loadFixture(fixture);
    const quoteToken0Exit = async (amountIn) =>
      (
        await quoteConcentratedLiquidityExactInput(
          pancakeSnapshot,
          ADDRESSES.weth,
          amountIn,
        )
      ).amountOut;
    const maximumDeposit =
      modelSnapshot.deposit1Max - 1n < USDC("5000")
        ? modelSnapshot.deposit1Max - 1n
        : USDC("5000");
    const durations = [];
    let result;
    for (let index = 0; index < 100; index += 1) {
      const started = performance.now();
      result = await optimizeIchiToken1Deposit({
        vaultSnapshot: modelSnapshot,
        quoteToken0Exit,
        minimumDeposit: USDC("100"),
        maximumDeposit,
        depositResolution: USDC("1"),
      });
      durations.push(performance.now() - started);
    }
    const deadline = BigInt((await ethers.provider.getBlock("latest")).timestamp + 600);
    let exactSurplus = null;
    if (result.selected === null) {
      expect(result.optimum.netProfit).to.be.lessThan(0n);
      await expect(
        executor
          .connect(trader)
          .executeFlash.staticCall(result.optimum.deposit1, 0, deadline),
      ).to.revert(ethers);
    } else {
      exactSurplus = await executor
        .connect(trader)
        .executeFlash.staticCall(result.selected.deposit1, 0, deadline);
      expect(result.selected.grossProfit).to.equal(exactSurplus);
    }
    expect(result.quoteCalls).to.be.lessThan(40);

    durations.sort((left, right) => left - right);
    const p50 = durations[Math.floor(durations.length * 0.5)];
    const p99 = durations[Math.floor(durations.length * 0.99)];
    expect(p99).to.be.lessThan(50);
    if (process.env.REPORT_ICHI_MODEL === "1") {
      console.log(
        JSON.stringify({
          forkCase: FORK_CASE,
          scenario: "local-deposit-optimizer",
          selectedDepositUSDC: result.selected
            ? ethers.formatUnits(result.selected.deposit1, 6)
            : null,
          optimumDepositUSDC: ethers.formatUnits(result.optimum.deposit1, 6),
          modeledGrossProfitUSDC: ethers.formatUnits(
            result.optimum.grossProfit,
            6,
          ),
          exactGrossProfitUSDC:
            exactSurplus === null ? null : ethers.formatUnits(exactSurplus, 6),
          evaluatedCandidates: result.evaluatedCandidates,
          latencyP50Ms: Number(p50.toFixed(3)),
          latencyP99Ms: Number(p99.toFixed(3)),
        }),
      );
    }
  });
});
