import { expect } from "chai";
import { network } from "hardhat";

import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  FLARE_REVIEW_MARKETS,
  flareExecutorConfiguration,
} from "../src/config/markets/flareReviewMarkets.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";

const { ethers, networkHelpers } = await network.create();

const ADDRESSES = Object.freeze({
  vault: "0x490E3982E534c22D8324496aF88368c10e587aB9",
  sourcePool: "0x19228319d394D871E78e428286418c5dF3b9d857",
  wflr: "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d",
  usdt0: "0xe7cd86e13AC4309349F30B3435a9d337750fC82D",
  lenderPool: "0x589689984a06E4640593eDec64e415c415940C7F",
  sparkExitPool: "0x63873f0d7165689022FeEf1B77428DF357b33dcf",
  sparkRouter: "0x8a1E35F5c98C4E85B36B7B253222eE17773b2781",
  enosysExitPool: "0x3C2a7B76795E58829FAAa034486D417dd0155162",
  enosysRouter: "0x5FD34090E9b195d8482Ad3CC63dB078534F1b113",
  stflr: "0x0988C6ba244A90C07a917ebE609eB3264bE716fF",
  stflrLenderPool: "0x321621bF87037ff2f6438530B5F0F11C8837aD22",
  stflrExitPool: "0x0C7E900F7a649aa8dC21a3EBbfE685596066adDA",
});

const TOKEN_ABI = [
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "function transfer(address,uint256) returns(bool)",
];
const WFLR_ABI = [...TOKEN_ABI, "function deposit() payable"];
const VAULT_ABI = [
  ...TOKEN_ABI,
  "function deposit(uint256 amount0, uint256 amount1, address receiver) returns(uint256 shares)",
  "function withdraw(uint256 shares, address receiver) returns(uint256 amount0, uint256 amount1)",
  "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
  "event Withdraw(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
];
const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns(uint256 amountOut)",
];

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

async function deployFixture() {
  const [owner, operator] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiPoolFlashExecutor",
    [
      owner.address,
      operator.address,
      {
        expectedChainId: 14,
        vaultAddress: ADDRESSES.vault,
        sourcePoolAddress: ADDRESSES.sourcePool,
        depositTokenIndex: 0,
        entrySwap: false,
        sequentialExit: false,
        lenderPoolAddress: ADDRESSES.lenderPool,
        lenderProtocol: 0,
        expectedLenderFee: 500,
        expectedLenderPluginAddress: ethers.ZeroAddress,
        expectedLenderPoolCodeHash:
          "0x129a0a204ee1333cd738d825a7dc1b1e556174d14f71a295ff216a827e237dcb",
        primaryExitPoolAddress: ADDRESSES.sparkExitPool,
        primaryExitRouterAddress: ADDRESSES.sparkRouter,
        expectedPrimaryExitRouterCodeHash:
          "0x3c60d44293548379e6d73664853c83ac82f98e3da639dae0c87c1ad03e69b17b",
        primaryExitProtocol: 0,
        expectedPrimaryExitRouteKey: 500,
        primaryExitIntermediateToken: ethers.ZeroAddress,
        primaryFirstPoolDeployer: ethers.ZeroAddress,
        primarySecondPoolDeployer: ethers.ZeroAddress,
        secondaryExitPoolAddress: ADDRESSES.enosysExitPool,
        secondaryExitRouterAddress: ADDRESSES.enosysRouter,
        expectedSecondaryExitRouterCodeHash:
          "0xd986f2767661b3fae2f930b2e8d84cd6960b18b7586cb6b0c44e5e2032afbf82",
        secondaryExitProtocol: 0,
        expectedSecondaryExitRouteKey: 3_000,
        secondaryExitIntermediateToken: ethers.ZeroAddress,
        secondaryFirstPoolDeployer: ethers.ZeroAddress,
        secondarySecondPoolDeployer: ethers.ZeroAddress,
        sequentialIntermediateToken: ethers.ZeroAddress,
      },
    ],
    owner,
  );
  await executor.waitForDeployment();
  return {
    executor,
    owner,
    operator,
    wflr: await ethers.getContractAt(WFLR_ABI, ADDRESSES.wflr),
    usdt0: await ethers.getContractAt(TOKEN_ABI, ADDRESSES.usdt0),
    vault: await ethers.getContractAt(VAULT_ABI, ADDRESSES.vault),
    router: await ethers.getContractAt(ROUTER_ABI, ADDRESSES.sparkRouter),
  };
}

async function moveSparkExitPrice({ owner, wflr, router }) {
  const amount = ethers.parseEther("500000");
  await networkHelpers.setBalance(owner.address, ethers.parseEther("1000000"));
  await (await wflr.connect(owner).deposit({ value: amount })).wait();
  await (await wflr.connect(owner).approve(ADDRESSES.sparkRouter, amount)).wait();
  await (
    await router.connect(owner).exactInputSingle({
      tokenIn: ADDRESSES.wflr,
      tokenOut: ADDRESSES.usdt0,
      fee: 500,
      recipient: owner.address,
      deadline: await deadlineAfter(),
      amountIn: amount,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    })
  ).wait();
}

async function deployStflrFixture() {
  const [owner, operator] = await ethers.getSigners();
  const market = FLARE_REVIEW_MARKETS.find(
    ({ id }) => id === "flare-stflr-wflr",
  );
  const executor = await ethers.deployContract(
    "AtomicIchiPoolFlashExecutor",
    [owner.address, operator.address, flareExecutorConfiguration(market)],
    owner,
  );
  await executor.waitForDeployment();
  return {
    executor,
    owner,
    operator,
    stflr: await ethers.getContractAt(TOKEN_ABI, ADDRESSES.stflr),
    wflr: await ethers.getContractAt(TOKEN_ABI, ADDRESSES.wflr),
    vault: await ethers.getContractAt(VAULT_ABI, market.vaultSpec.vaultAddress),
    router: await ethers.getContractAt(ROUTER_ABI, ADDRESSES.sparkRouter),
  };
}

async function moveStflrExitPrice({ owner, stflr, router }) {
  const amount = ethers.parseEther("50000");
  await networkHelpers.impersonateAccount(ADDRESSES.stflrLenderPool);
  await networkHelpers.setBalance(
    ADDRESSES.stflrLenderPool,
    ethers.parseEther("10"),
  );
  const donor = await ethers.getSigner(ADDRESSES.stflrLenderPool);
  await (await stflr.connect(donor).transfer(owner.address, amount)).wait();
  await (await stflr.connect(owner).approve(ADDRESSES.sparkRouter, amount)).wait();
  await (
    await router.connect(owner).exactInputSingle({
      tokenIn: ADDRESSES.stflr,
      tokenOut: ADDRESSES.wflr,
      fee: 500,
      recipient: owner.address,
      deadline: await deadlineAfter(),
      amountIn: amount,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    })
  ).wait();
}

function executedEvent(executor, receipt) {
  return receipt.logs
    .map((log) => {
      try {
        return executor.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === "Executed");
}

function parsedEvent(contract, receipt, name) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === name);
}

function errorPpm(predicted, actual) {
  if (actual === 0n) return predicted === 0n ? 0n : 1_000_000n;
  const difference = predicted >= actual ? predicted - actual : actual - predicted;
  return (difference * 1_000_000n) / actual;
}

describe("AtomicIchiPoolFlashExecutor on the Flare fork", function () {
  this.timeout(180_000);

  it("keeps the complete transaction behind the final positive-profit gate", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    await expect(
      executor.connect(operator).executeFlash(
        ethers.parseEther("100000"),
        1_000_000,
        ethers.parseEther("100000000"),
        await deadlineAfter(),
      ),
    ).to.be.revertedWithCustomError(executor, "Unprofitable");
  });

  it("deploys an immutable executor for every reviewed Flare direction", async function () {
    const [owner, operator] = await ethers.getSigners();
    for (const market of FLARE_REVIEW_MARKETS) {
      const executor = await ethers.deployContract(
        "AtomicIchiPoolFlashExecutor",
        [owner.address, operator.address, flareExecutorConfiguration(market)],
        owner,
      );
      await executor.waitForDeployment();
      expect(await executor.vault()).to.equal(market.vaultSpec.vaultAddress);
      expect(await executor.depositTokenIndex()).to.equal(
        BigInt(market.vaultSpec.expectedDepositTokenIndex),
      );
    }
  });

  it("rejects unauthorized, malformed and out-of-phase requests", async function () {
    const { executor, owner, operator } = await networkHelpers.loadFixture(
      deployFixture,
    );
    const deadline = await deadlineAfter();
    await expect(
      executor.connect(owner).executeFlash(1, 1_000_000, 1, deadline),
    ).to.be.revertedWithCustomError(executor, "OnlyOperator");
    await expect(
      executor.connect(operator).executeFlash(0, 1_000_000, 1, deadline),
    ).to.be.revertedWithCustomError(executor, "ZeroAmount");
    await expect(
      executor.connect(operator).executeFlash(1, 1_000_001, 1, deadline),
    ).to.be.revertedWithCustomError(executor, "InvalidShare");
    await expect(
      executor.connect(operator).executeFlash(1, 1_000_000, 0, deadline),
    ).to.be.revertedWithCustomError(executor, "ZeroAmount");
    await expect(
      executor.connect(operator).uniswapV3FlashCallback(0, 0, "0x"),
    ).to.be.revertedWithCustomError(executor, "InvalidFlashCallback");
    await expect(
      executor.connect(operator).algebraFlashCallback(0, 0, "0x"),
    ).to.be.revertedWithCustomError(executor, "InvalidFlashCallback");
  });

  it("matches the real legacy Vault deposit and immediate withdraw", async function () {
    const { owner, wflr, vault } = await networkHelpers.loadFixture(deployFixture);
    const market = FLARE_REVIEW_MARKETS.find(
      ({ id }) => id === "flare-wflr-usdt0",
    );
    const amount = ethers.parseEther("100000");
    await networkHelpers.setBalance(owner.address, ethers.parseEther("200000"));
    await (await wflr.connect(owner).deposit({ value: amount })).wait();

    const snapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...market.vaultSpec,
      blockTag: "latest",
      quoteOrigin: owner.address,
      includeOracleHistory: false,
    });
    const prediction = quoteIchiImmediateExit(snapshot, amount);

    await (await wflr.connect(owner).approve(ADDRESSES.vault, amount)).wait();
    const deposited = parsedEvent(
      vault,
      await (await vault.connect(owner).deposit(amount, 0, owner.address)).wait(),
      "Deposit",
    );
    const withdrawn = parsedEvent(
      vault,
      await (
        await vault.connect(owner).withdraw(deposited.args.shares, owner.address)
      ).wait(),
      "Withdraw",
    );

    expect(errorPpm(prediction.shares, deposited.args.shares)).to.be.lessThan(
      1_000n,
    );
    expect(errorPpm(prediction.amount0, withdrawn.args.amount0)).to.be.lessThan(
      1_000n,
    );
    expect(errorPpm(prediction.amount1, withdrawn.args.amount1)).to.be.lessThan(
      1_000n,
    );
  });

  it("completes flash, deposit, withdraw, exit and repayment with no residual capital", async function () {
    const fixture = await networkHelpers.loadFixture(deployFixture);
    const { executor, owner, operator, wflr, usdt0, vault, router } = fixture;
    await moveSparkExitPrice({ owner, wflr, router });

    const executorAddress = await executor.getAddress();
    const amount = ethers.parseEther("100000");
    const deadline = await deadlineAfter();
    const quotedProfit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 500_000, 1, deadline);
    expect(quotedProfit).to.be.greaterThan(0n);

    const lenderBefore = await wflr.balanceOf(ADDRESSES.lenderPool);
    const transaction = await executor
      .connect(operator)
      .executeFlash(amount, 500_000, quotedProfit, deadline);
    const receipt = await transaction.wait();
    const executed = executedEvent(executor, receipt);

    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          network: "flare",
          market: "wflr-usdt0",
          depositWflr: ethers.formatEther(amount),
          primarySharePpm: 500_000,
          flashFeeWflr: ethers.formatEther(executed.args.flashFee),
          profitWflr: ethers.formatEther(quotedProfit),
          gasUsed: receipt.gasUsed.toString(),
        }),
      );
    }

    expect(executed).not.to.equal(undefined);
    expect(executed.args.amount).to.equal(amount);
    expect(executed.args.flashFee).to.equal(ethers.parseEther("50"));
    expect(executed.args.profit).to.equal(quotedProfit);
    expect(await wflr.balanceOf(operator.address)).to.equal(quotedProfit);
    expect(await wflr.balanceOf(ADDRESSES.lenderPool)).to.equal(
      lenderBefore + executed.args.flashFee,
    );
    expect(await wflr.balanceOf(executorAddress)).to.equal(0n);
    expect(await usdt0.balanceOf(executorAddress)).to.equal(0n);
    expect(await vault.balanceOf(executorAddress)).to.equal(0n);
    expect(await wflr.allowance(executorAddress, ADDRESSES.vault)).to.equal(0n);
    expect(await usdt0.allowance(executorAddress, ADDRESSES.sparkRouter)).to.equal(0n);
    expect(await usdt0.allowance(executorAddress, ADDRESSES.enosysRouter)).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
    expect(receipt.gasUsed).to.be.lessThan(2_500_000n);
  });

  it("completes the same invariant with an Algebra Integral flash lender", async function () {
    const fixture = await networkHelpers.loadFixture(deployStflrFixture);
    const { executor, owner, operator, stflr, wflr, vault, router } = fixture;
    await moveStflrExitPrice({ owner, stflr, router });

    const executorAddress = await executor.getAddress();
    const amount = ethers.parseEther("10000");
    const deadline = await deadlineAfter();
    const quotedProfit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1_000_000, 1, deadline);
    expect(quotedProfit).to.be.greaterThan(0n);

    const lenderBefore = await stflr.balanceOf(ADDRESSES.stflrLenderPool);
    const receipt = await (
      await executor
        .connect(operator)
        .executeFlash(amount, 1_000_000, quotedProfit, deadline)
    ).wait();
    const executed = executedEvent(executor, receipt);

    expect(executed.args.flashFee).to.equal(ethers.parseEther("1"));
    expect(executed.args.profit).to.equal(quotedProfit);
    expect(await stflr.balanceOf(ADDRESSES.stflrLenderPool)).to.equal(
      lenderBefore + executed.args.flashFee,
    );
    expect(await stflr.balanceOf(executorAddress)).to.equal(0n);
    expect(await wflr.balanceOf(executorAddress)).to.equal(0n);
    expect(await vault.balanceOf(executorAddress)).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
  });
});
