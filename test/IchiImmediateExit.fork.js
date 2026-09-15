import { expect } from "chai";
import { network } from "hardhat";

import { advanceIchiVaultSnapshot } from "../src/adapters/evm/advanceIchiVaultSnapshot.js";
import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { decodeConcentratedLiquidityLog } from "../src/adapters/evm/concentratedLiquidityLogDecoder.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { ConcentratedLiquidityReplicaSet } from "../src/app/services/concentratedLiquidityReplicaSet.js";
import { IchiExitMarketReplicaSet } from "../src/app/services/ichiExitMarketReplicaSet.js";
import { IchiVaultReplica } from "../src/app/services/ichiVaultReplica.js";
import { optimizeIchiToken1Deposit } from "../src/domain/ichiDepositOptimizer.js";
import { quoteIchiToken1ImmediateExit } from "../src/domain/ichiImmediateExit.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";

const { ethers, networkHelpers } = await network.create();
const FORK_CASE = process.env.FORK_CASE ?? "max";

const ADDRESSES = Object.freeze({
  vault: "0x0c9be6df4e114d5cb04cbb934172be1fcc5526c6",
  sourcePool: "0x82dbe18346a8656dbb5e76f74bf3ae279cc16b29",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  weth: "0x4200000000000000000000000000000000000006",
  morpho: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
  aerodromePool: "0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd",
  sourcePlugin: "0xf5cbff5c671379836c431ee0941feb42b1d0e0dd",
  sourcePluginBeacon: "0x106937fc03212a762be17d529893a32e47ba13a1",
  sourcePluginImplementation: "0xaf11628e68e8bd45375560e549ab8411fa034d4f",
});

const ERC20_ABI = [
  "function deposit() payable",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const VAULT_ABI = [
  "function deposit(uint256 deposit0, uint256 deposit1, address receiver) returns (uint256 shares)",
  "function withdraw(uint256 shares, address receiver) returns (uint256 amount0, uint256 amount1)",
  "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
  "event Withdraw(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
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
  const modelSnapshot = await loadIchiVaultSnapshot({
    provider: ethers.provider,
    vaultAddress: ADDRESSES.vault,
    sourcePoolAddress: ADDRESSES.sourcePool,
    sourcePluginAddress: ADDRESSES.sourcePlugin,
    sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
    expectedSourcePluginImplementationAddress:
      ADDRESSES.sourcePluginImplementation,
    token0Address: ADDRESSES.weth,
    token1Address: ADDRESSES.usdc,
    expectedTwapPeriod: 1_200,
    expectedAuxTwapPeriod: 60,
    includeOracleHistory: FORK_CASE === "max",
    blockTag: "latest",
    quoteOrigin: trader.address,
  });
  const pancakeSnapshot = await loadConcentratedLiquiditySnapshot({
    provider: ethers.provider,
    poolAddress: ADDRESSES.pancakePool,
    protocol: "pancake-v3",
    blockTag: "latest",
    quoteOrigin: trader.address,
    wordRadius: 1,
  });

  return {
    trader,
    usdc,
    weth,
    vault,
    swapActor,
    executor,
    pancakeSnapshot,
    modelSnapshot,
  };
}

async function executeAndMeasure({ trader, vault, modelSnapshot, size }) {
  const deposit = USDC(size);
  const predicted = quoteIchiToken1ImmediateExit(modelSnapshot, deposit);
  const depositReceipt = await (
    await vault.deposit(0, deposit, trader.address, { gasLimit: 1_000_000 })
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
  // A cold historical Hardhat fork may lazily fetch many Vault and pool slots.
  this.timeout(300_000);

  it("loads a coherent snapshot of the reviewed Vault descriptor", async function () {
    const { modelSnapshot } = await networkHelpers.loadFixture(fixture);

    expect(modelSnapshot.chainId).to.equal(8453);
    expect(modelSnapshot.blockHash).to.match(/^0x[0-9a-f]{64}$/);
    expect(modelSnapshot.sourceCommunityFee).to.equal(1_000);
    expect(modelSnapshot.sourcePluginBeaconAddress.toLowerCase()).to.equal(
      ADDRESSES.sourcePluginBeacon,
    );
    expect(modelSnapshot.sourcePluginImplementationAddress.toLowerCase()).to.equal(
      ADDRESSES.sourcePluginImplementation,
    );
    expect(modelSnapshot.twapPeriod).to.equal(1_200);
    expect(modelSnapshot.auxTwapPeriod).to.equal(60);
    expect(modelSnapshot.basePosition.liquidity).to.be.greaterThan(0n);
    expect(modelSnapshot.limitPosition.liquidity).to.be.greaterThan(0n);
  });

  it("publishes the real Vault and both exit pools as one fork generation", async function () {
    if (FORK_CASE !== "max") this.skip();
    const [trader] = await ethers.getSigners();
    const vaultReplica = new IchiVaultReplica({
      provider: ethers.provider,
      vaultSpec: {
        vaultAddress: ADDRESSES.vault,
        sourcePoolAddress: ADDRESSES.sourcePool,
        sourcePluginAddress: ADDRESSES.sourcePlugin,
        sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
        expectedSourcePluginImplementationAddress:
          ADDRESSES.sourcePluginImplementation,
        token0Address: ADDRESSES.weth,
        token1Address: ADDRESSES.usdc,
        expectedTwapPeriod: 1_200,
        expectedAuxTwapPeriod: 60,
        quoteOrigin: trader.address,
      },
    });
    const exitPoolsReplica = new ConcentratedLiquidityReplicaSet({
      provider: ethers.provider,
      pools: [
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
      ],
    });
    const market = new IchiExitMarketReplicaSet({
      provider: ethers.provider,
      vaultReplica,
      exitPoolsReplica,
    });
    const header = await ethers.provider.getBlock("latest");

    await market.bootstrap({ number: header.number, hash: header.hash });
    const view = market.readView();
    const exit = view.quoteImmediateExit(USDC("100"));
    const pancake = await view.quoteExactInput(
      "pancake",
      ADDRESSES.weth,
      exit.amount0,
    );
    const aerodrome = await view.quoteExactInput(
      "aerodrome",
      ADDRESSES.weth,
      exit.amount0,
    );

    expect(view.blockNumber).to.equal(header.number);
    expect(view.blockHash).to.equal(header.hash);
    expect(view.pools.map((pool) => pool.id)).to.deep.equal([
      "pancake",
      "aerodrome",
    ]);
    expect(pancake.amountOut).to.be.greaterThan(0n);
    expect(aerodrome.amountOut).to.be.greaterThan(0n);
  });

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
    const swapReceipt = await (
      await swapActor.swapExactInput(
        ADDRESSES.weth,
        ethers.parseEther("0.01"),
        trader.address,
      )
    ).wait();
    const sourceSwaps = swapReceipt.logs
      .filter((log) => log.address.toLowerCase() === ADDRESSES.sourcePool)
      .map(decodeConcentratedLiquidityLog)
      .filter((event) => event?.kind === "swap");
    expect(sourceSwaps).to.have.length(1);
    expect(sourceSwaps[0].sqrtPriceX96).to.be.greaterThan(0n);
    const modelSnapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      vaultAddress: ADDRESSES.vault,
      sourcePoolAddress: ADDRESSES.sourcePool,
      sourcePluginAddress: ADDRESSES.sourcePlugin,
      sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
      expectedSourcePluginImplementationAddress:
        ADDRESSES.sourcePluginImplementation,
      token0Address: ADDRESSES.weth,
      token1Address: ADDRESSES.usdc,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
      includeOracleHistory: FORK_CASE === "max",
      blockTag: "latest",
      quoteOrigin: trader.address,
    });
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

  it("keeps the canonical replica exact across a real Hydrex swap", async function () {
    if (FORK_CASE !== "max") this.skip();
    const { trader, swapActor, modelSnapshot } =
      await networkHelpers.loadFixture(fixture);
    const swapReceipt = await (
      await swapActor.swapExactInput(
        ADDRESSES.weth,
        ethers.parseEther("0.01"),
        trader.address,
      )
    ).wait();
    expect(swapReceipt.blockNumber).to.equal(modelSnapshot.blockNumber + 1);

    const advanced = await advanceIchiVaultSnapshot({
      provider: ethers.provider,
      snapshot: modelSnapshot,
    });
    const fresh = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      vaultAddress: ADDRESSES.vault,
      sourcePoolAddress: ADDRESSES.sourcePool,
      sourcePluginAddress: ADDRESSES.sourcePlugin,
      sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
      expectedSourcePluginImplementationAddress:
        ADDRESSES.sourcePluginImplementation,
      token0Address: ADDRESSES.weth,
      token1Address: ADDRESSES.usdc,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
      blockTag: swapReceipt.blockNumber,
      quoteOrigin: trader.address,
    });

    expect(advanced.blockHash).to.equal(fresh.blockHash);
    expect(advanced.blockTimestamp).to.equal(fresh.blockTimestamp);
    expect(advanced.sqrtPriceX96).to.equal(fresh.sqrtPriceX96);
    expect(advanced.spotTick).to.equal(fresh.spotTick);
    expect(advanced.twapTick).to.equal(fresh.twapTick);
    expect(advanced.auxTwapTick).to.equal(fresh.auxTwapTick);
    expect(advanced.total0).to.equal(fresh.total0);
    expect(advanced.total1).to.equal(fresh.total1);
    expect(advanced.free0).to.equal(fresh.free0);
    expect(advanced.free1).to.equal(fresh.free1);
    expect(advanced.totalSupply).to.equal(fresh.totalSupply);
    expect(advanced.basePosition).to.deep.equal(fresh.basePosition);
    expect(advanced.limitPosition).to.deep.equal(fresh.limitPosition);
  });

  it("keeps the canonical replica exact across an external Vault deposit", async function () {
    if (FORK_CASE !== "max") this.skip();
    const { trader, vault, modelSnapshot } =
      await networkHelpers.loadFixture(fixture);
    const depositReceipt = await (
      await vault.deposit(0, USDC("100"), trader.address, {
        gasLimit: 1_000_000,
      })
    ).wait();
    expect(depositReceipt.blockNumber).to.equal(modelSnapshot.blockNumber + 1);

    const advanced = await advanceIchiVaultSnapshot({
      provider: ethers.provider,
      snapshot: modelSnapshot,
    });
    const fresh = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      vaultAddress: ADDRESSES.vault,
      sourcePoolAddress: ADDRESSES.sourcePool,
      sourcePluginAddress: ADDRESSES.sourcePlugin,
      sourcePluginBeaconAddress: ADDRESSES.sourcePluginBeacon,
      expectedSourcePluginImplementationAddress:
        ADDRESSES.sourcePluginImplementation,
      token0Address: ADDRESSES.weth,
      token1Address: ADDRESSES.usdc,
      expectedTwapPeriod: 1_200,
      expectedAuxTwapPeriod: 60,
      blockTag: depositReceipt.blockNumber,
      quoteOrigin: trader.address,
    });

    expect(advanced.blockHash).to.equal(fresh.blockHash);
    expect(advanced.totalSupply).to.equal(fresh.totalSupply);
    expect(advanced.total0).to.equal(fresh.total0);
    expect(advanced.total1).to.equal(fresh.total1);
    expect(advanced.free0).to.equal(fresh.free0);
    expect(advanced.free1).to.equal(fresh.free1);
    expect(advanced.twapTick).to.equal(fresh.twapTick);
    expect(advanced.auxTwapTick).to.equal(fresh.auxTwapTick);
    expect(advanced.basePosition).to.deep.equal(fresh.basePosition);
    expect(advanced.limitPosition).to.deep.equal(fresh.limitPosition);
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
    let exhaustive = null;
    for (
      let deposit1 = USDC("100");
      deposit1 <= maximumDeposit;
      deposit1 += USDC("1")
    ) {
      const vaultExit = quoteIchiToken1ImmediateExit(modelSnapshot, deposit1);
      const marketOutput = await quoteToken0Exit(vaultExit.amount0);
      const grossProfit = vaultExit.amount1 + marketOutput - deposit1;
      if (exhaustive === null || grossProfit > exhaustive.grossProfit) {
        exhaustive = { deposit1, grossProfit };
      }
    }
    expect(result.optimum.deposit1).to.equal(exhaustive.deposit1);
    expect(result.optimum.grossProfit).to.equal(exhaustive.grossProfit);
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
