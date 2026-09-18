import { expect } from "chai";
import { network } from "hardhat";

import {
  BSC_REVIEW_MARKETS_BY_ID,
  bscPoolFlashExecutorConfiguration,
} from "../src/config/markets/bscReviewMarkets.js";

const { ethers, networkHelpers } = await network.create();

const market = BSC_REVIEW_MARKETS_BY_ID["bsc-wbnb-usdt-a"];
const configuration = bscPoolFlashExecutorConfiguration(market);
const WBNB = market.vaultSpec.token1Address;
const USDT = market.vaultSpec.token0Address;
const TOKEN_ABI = [
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
];
const WBNB_ABI = [...TOKEN_ABI, "function deposit() payable"];
const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns(uint256 amountOut)",
];

async function deadlineAfter(seconds = 600) {
  return BigInt((await ethers.provider.getBlock("latest")).timestamp + seconds);
}

async function fixture() {
  const [owner, operator] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiPoolFlashExecutor",
    [owner.address, operator.address, configuration],
    owner,
  );
  await executor.waitForDeployment();
  return {
    executor,
    owner,
    operator,
    wbnb: await ethers.getContractAt(WBNB_ABI, WBNB),
    usdt: await ethers.getContractAt(TOKEN_ABI, USDT),
    vault: await ethers.getContractAt(TOKEN_ABI, market.vaultSpec.vaultAddress),
    router: await ethers.getContractAt(
      ROUTER_ABI,
      market.exitPools[0].routerAddress,
    ),
  };
}

async function movePrimaryExitPrice({ owner, wbnb, router }) {
  const amount = ethers.parseEther("1000");
  await networkHelpers.setBalance(owner.address, ethers.parseEther("2000"));
  await (await wbnb.connect(owner).deposit({ value: amount })).wait();
  await (await wbnb.connect(owner).approve(await router.getAddress(), amount)).wait();
  await (
    await router.connect(owner).exactInputSingle({
      tokenIn: WBNB,
      tokenOut: USDT,
      fee: market.exitPools[0].expectedFeePips,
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

describe("AtomicIchiPoolFlashExecutor on the BSC fork", function () {
  this.timeout(180_000);

  it("completes Aave flash, Vault cycle, Pancake exit and repayment", async function () {
    const state = await networkHelpers.loadFixture(fixture);
    const { executor, owner, operator, wbnb, usdt, vault, router } = state;
    await movePrimaryExitPrice({ owner, wbnb, router });

    const executorAddress = await executor.getAddress();
    const amount = ethers.parseEther("10");
    const deadline = await deadlineAfter();
    const quotedProfit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1_000_000, 1, deadline);
    expect(quotedProfit).to.be.greaterThan(0n);

    const receipt = await (
      await executor
        .connect(operator)
        .executeFlash(amount, 1_000_000, quotedProfit, deadline)
    ).wait();
    const executed = executedEvent(executor, receipt);

    expect(executed.args.flashFee).to.equal(ethers.parseEther("0.005"));
    expect(executed.args.profit).to.equal(quotedProfit);
    expect(await wbnb.balanceOf(operator.address)).to.equal(quotedProfit);
    expect(await wbnb.balanceOf(executorAddress)).to.equal(0n);
    expect(await usdt.balanceOf(executorAddress)).to.equal(0n);
    expect(await vault.balanceOf(executorAddress)).to.equal(0n);
    expect(
      await wbnb.allowance(executorAddress, configuration.lenderPoolAddress),
    ).to.equal(0n);
    expect(
      await wbnb.allowance(executorAddress, market.vaultSpec.vaultAddress),
    ).to.equal(0n);
    expect(
      await usdt.allowance(
        executorAddress,
        market.exitPools[0].routerAddress,
      ),
    ).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
    expect(receipt.gasUsed).to.be.lessThan(3_000_000n);
  });
});
