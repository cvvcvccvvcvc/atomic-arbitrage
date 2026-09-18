import { expect } from "chai";
import { network } from "hardhat";

import {
  SONIC_REVIEW_MARKETS,
  sonicPoolFlashExecutorConfiguration,
} from "../src/config/markets/sonicReviewMarkets.js";

const { ethers, networkHelpers } = await network.create();

const MARKET = SONIC_REVIEW_MARKETS.find(
  ({ id }) => id === "sonic-swapx-usdc-ws",
);
const CONFIGURATION = sonicPoolFlashExecutorConfiguration(MARKET);
const USDC = "0x29219dd400f2Bf60E5a23d13Be72B486D4038894";
const WS = "0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38";
const BALANCER_VAULT = "0xBA12222222228d8Ba445958a75a0704d566BF2C8";
const TOKEN_ABI = [
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "function transfer(address,uint256) returns(bool)",
];
const SHADOW_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,int24 tickSpacing,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns(uint256 amountOut)",
];

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

async function fixture() {
  const [owner, operator] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiPoolFlashExecutor",
    [owner.address, operator.address, CONFIGURATION],
    owner,
  );
  await executor.waitForDeployment();
  return {
    executor,
    owner,
    operator,
    usdc: await ethers.getContractAt(TOKEN_ABI, USDC),
    ws: await ethers.getContractAt(TOKEN_ABI, WS),
    vault: await ethers.getContractAt(TOKEN_ABI, MARKET.vaultSpec.vaultAddress),
    router: await ethers.getContractAt(
      SHADOW_ROUTER_ABI,
      CONFIGURATION.primaryExitRouterAddress,
    ),
  };
}

async function moveExitPrice({ owner, usdc, router }) {
  const amount = 30_000n * 10n ** 6n;
  await networkHelpers.impersonateAccount(BALANCER_VAULT);
  await networkHelpers.setBalance(BALANCER_VAULT, ethers.parseEther("10"));
  const donor = await ethers.getSigner(BALANCER_VAULT);
  await (await usdc.connect(donor).transfer(owner.address, amount)).wait();
  await (
    await usdc
      .connect(owner)
      .approve(CONFIGURATION.primaryExitRouterAddress, amount)
  ).wait();
  await (
    await router.connect(owner).exactInputSingle({
      tokenIn: USDC,
      tokenOut: WS,
      tickSpacing: CONFIGURATION.expectedPrimaryExitRouteKey,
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

describe("AtomicIchiPoolFlashExecutor on the Sonic fork", function () {
  this.timeout(180_000);

  it("completes zero-fee Silo flash, Vault cycle, Shadow exit and repayment", async function () {
    const state = await networkHelpers.loadFixture(fixture);
    const { executor, owner, operator, usdc, ws, vault, router } = state;
    await moveExitPrice({ owner, usdc, router });

    const executorAddress = await executor.getAddress();
    const amount = 5_000n * 10n ** 6n;
    const deadline = await deadlineAfter();
    const quotedProfit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1_000_000, 1, deadline);
    expect(quotedProfit).to.be.greaterThan(0n);

    const lenderBefore = await usdc.balanceOf(CONFIGURATION.lenderPoolAddress);
    const receipt = await (
      await executor
        .connect(operator)
        .executeFlash(amount, 1_000_000, quotedProfit, deadline)
    ).wait();
    const executed = executedEvent(executor, receipt);

    expect(executed.args.flashFee).to.equal(0n);
    expect(executed.args.profit).to.equal(quotedProfit);
    expect(await usdc.balanceOf(CONFIGURATION.lenderPoolAddress)).to.equal(
      lenderBefore,
    );
    expect(await usdc.balanceOf(operator.address)).to.equal(quotedProfit);
    expect(await usdc.balanceOf(executorAddress)).to.equal(0n);
    expect(await ws.balanceOf(executorAddress)).to.equal(0n);
    expect(await vault.balanceOf(executorAddress)).to.equal(0n);
    expect(
      await usdc.allowance(executorAddress, MARKET.vaultSpec.vaultAddress),
    ).to.equal(0n);
    expect(
      await usdc.allowance(executorAddress, CONFIGURATION.lenderPoolAddress),
    ).to.equal(0n);
    expect(
      await ws.allowance(executorAddress, CONFIGURATION.primaryExitRouterAddress),
    ).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
    expect(receipt.gasUsed).to.be.lessThan(3_000_000n);
  });
});
