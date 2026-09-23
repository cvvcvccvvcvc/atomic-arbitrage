import { expect } from "chai";
import { network } from "hardhat";

import {
  BSC_REVIEW_MARKETS_BY_ID,
  bscPoolFlashExecutorConfiguration,
} from "../src/config/markets/bscReviewMarkets.js";
import { callPreparedTransientExecution } from "../src/adapters/evm/transientRestrictedExecutor.js";

const { ethers, networkHelpers } = await network.create();

const market = BSC_REVIEW_MARKETS_BY_ID["bsc-wbnb-usdt-a"];
const configuration = bscPoolFlashExecutorConfiguration(market);
const wbnbBtcbMarket = BSC_REVIEW_MARKETS_BY_ID["bsc-wbnb-btcb"];
const btcbWbnbMarket = BSC_REVIEW_MARKETS_BY_ID["bsc-btcb-wbnb"];
const usdtEthMarket = BSC_REVIEW_MARKETS_BY_ID["bsc-usdt-eth"];
const usdtTheMarket = BSC_REVIEW_MARKETS_BY_ID["bsc-usdt-the"];
const ethWbnbMarket = BSC_REVIEW_MARKETS_BY_ID["bsc-eth-wbnb"];
const WBNB = market.vaultSpec.token1Address;
const USDT = market.vaultSpec.token0Address;
const BTCB = wbnbBtcbMarket.vaultSpec.token0Address;
const ETH = usdtEthMarket.vaultSpec.token0Address;
const THE = usdtTheMarket.vaultSpec.token1Address;
const TOKEN_ABI = [
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "function transfer(address,uint256) returns(bool)",
];
const WBNB_ABI = [...TOKEN_ABI, "function deposit() payable"];
const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns(uint256 amountOut)",
];
const SOLIDLY_PAIR_ABI = [
  "function token0() view returns(address)",
  "function getAmountOut(uint256,address) view returns(uint256)",
  "function swap(uint256,uint256,address,bytes)",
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
  await swapPancake({
    owner,
    router,
    tokenIn: wbnb,
    tokenOutAddress: USDT,
    fee: market.exitPools[0].expectedFeePips,
    amount,
  });
}

async function swapPancake({
  owner,
  router,
  tokenIn,
  tokenOutAddress,
  fee,
  amount,
}) {
  await (await tokenIn.connect(owner).approve(await router.getAddress(), amount)).wait();
  await (
    await router.connect(owner).exactInputSingle({
      tokenIn: await tokenIn.getAddress(),
      tokenOut: tokenOutAddress,
      fee,
      recipient: owner.address,
      deadline: await deadlineAfter(),
      amountIn: amount,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    })
  ).wait();
}

async function calibrationFixture() {
  const [owner, operator] = await ethers.getSigners();
  const executors = {};
  for (const selected of [
    wbnbBtcbMarket,
    btcbWbnbMarket,
    usdtEthMarket,
    usdtTheMarket,
    ethWbnbMarket,
  ]) {
    const executor = await ethers.deployContract(
      "AtomicIchiPoolFlashExecutor",
      [owner.address, operator.address, bscPoolFlashExecutorConfiguration(selected)],
      owner,
    );
    await executor.waitForDeployment();
    executors[selected.id] = executor;
  }
  await networkHelpers.setBalance(owner.address, ethers.parseEther("2000"));
  const wbnb = await ethers.getContractAt(WBNB_ABI, WBNB);
  await (await wbnb.connect(owner).deposit({ value: ethers.parseEther("1000") })).wait();
  return {
    owner,
    operator,
    executors,
    wbnb,
    btcb: await ethers.getContractAt(TOKEN_ABI, BTCB),
    usdt: await ethers.getContractAt(TOKEN_ABI, USDT),
    eth: await ethers.getContractAt(TOKEN_ABI, ETH),
    the: await ethers.getContractAt(TOKEN_ABI, THE),
    router: await ethers.getContractAt(
      ROUTER_ABI,
      wbnbBtcbMarket.exitPools[0].routerAddress,
    ),
  };
}

async function swapSolidly({ owner, pair, tokenIn, tokenOutAddress, amount }) {
  const output = await pair.getAmountOut(amount, await tokenIn.getAddress());
  expect(output).to.be.greaterThan(0n);
  await (await tokenIn.connect(owner).transfer(await pair.getAddress(), amount)).wait();
  const outputIsToken0 = ethers.getAddress(await pair.token0()) ===
    ethers.getAddress(tokenOutAddress);
  await (
    await pair.connect(owner).swap(
      outputIsToken0 ? output : 0n,
      outputIsToken0 ? 0n : output,
      owner.address,
      "0x",
    )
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

async function executeAndMeasure({
  market: selected,
  executor,
  operator,
  deposit,
  paired,
  amount,
  primarySharePpm = 1_000_000,
}) {
  const executorAddress = await executor.getAddress();
  const operatorBefore = await deposit.balanceOf(operator.address);
  const deadline = await deadlineAfter();
  const quotedProfit = await executor
    .connect(operator)
    .executeFlash.staticCall(amount, primarySharePpm, 1, deadline);
  expect(quotedProfit).to.be.greaterThan(0n);
  const receipt = await (
    await executor.connect(operator).executeFlash(amount, primarySharePpm, quotedProfit, deadline)
  ).wait();
  expect(receipt.status).to.equal(1);
  expect(executedEvent(executor, receipt).args.profit).to.equal(quotedProfit);
  expect(await deposit.balanceOf(operator.address)).to.be.at.least(
    operatorBefore + quotedProfit,
  );
  expect(await deposit.balanceOf(executorAddress)).to.equal(0n);
  expect(await paired.balanceOf(executorAddress)).to.equal(0n);
  expect(await executor.flashPhase()).to.equal(0n);
  const vault = await ethers.getContractAt(TOKEN_ABI, selected.vaultSpec.vaultAddress);
  expect(await vault.balanceOf(executorAddress)).to.equal(0n);
  console.info(`${selected.id} ${primarySharePpm}ppm primary-share full-route gas: ${receipt.gasUsed}`);
}

describe("AtomicIchiPoolFlashExecutor on the BSC fork", function () {
  this.timeout(300_000);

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

  it("completes the WBNB/BTCB route after a local primary-exit price move", async function () {
    const { owner, operator, executors, wbnb, btcb, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner,
      router,
      tokenIn: wbnb,
      tokenOutAddress: BTCB,
      fee: wbnbBtcbMarket.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("800"),
    });

    await executeAndMeasure({
      market: wbnbBtcbMarket,
      executor: executors[wbnbBtcbMarket.id],
      operator,
      deposit: wbnb,
      paired: btcb,
      amount: ethers.parseEther("1"),
    });
  });

  it("rejects a profitable route when its preflight gas ceiling is too low", async function () {
    const { owner, operator, executors, wbnb, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner,
      router,
      tokenIn: wbnb,
      tokenOutAddress: BTCB,
      fee: wbnbBtcbMarket.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("800"),
    });
    const executor = executors[wbnbBtcbMarket.id];
    const executionCall = {
      from: operator.address,
      to: await executor.getAddress(),
      data: executor.interface.encodeFunctionData("executeFlash", [
        ethers.parseEther("1"),
        1_000_000,
        1n,
        await deadlineAfter(),
      ]),
    };
    const preflight = {
      rpcClient: { request: (method, params) => ethers.provider.send(method, params) },
      prepared: {
        mode: "deployed",
        stateOverrides: null,
        executorInterface: executor.interface,
      },
      executionCall,
      blockParameter: "latest",
    };
    const result = await callPreparedTransientExecution({
      ...preflight,
      gasLimit: 1_000_000n,
    });
    expect(result.executable).to.equal(false);
    const ample = await callPreparedTransientExecution({
      ...preflight,
      gasLimit: 2_000_000n,
    });
    expect(ample.executable).to.equal(true);
    expect(
      executor.interface.decodeFunctionResult("executeFlash", ample.returnData)[0],
    ).to.be.greaterThan(0n);
  });

  for (const [name, primarySharePpm, primaryMove, secondaryMove] of [
    ["secondary", 0, "0", "800"],
    ["split", 500_000, "400", "400"],
  ]) {
    it(`completes WBNB/BTCB through the ${name} exit`, async function () {
      const { owner, operator, executors, wbnb, btcb, router } =
        await networkHelpers.loadFixture(calibrationFixture);
      for (const [pool, move] of [
        [wbnbBtcbMarket.exitPools[0], primaryMove],
        [wbnbBtcbMarket.exitPools[1], secondaryMove],
      ]) {
        if (move === "0") continue;
        await swapPancake({
          owner,
          router,
          tokenIn: wbnb,
          tokenOutAddress: BTCB,
          fee: pool.expectedFeePips,
          amount: ethers.parseEther(move),
        });
      }
      await executeAndMeasure({
        market: wbnbBtcbMarket,
        executor: executors[wbnbBtcbMarket.id],
        operator,
        deposit: wbnb,
        paired: btcb,
        amount: ethers.parseEther("1"),
        primarySharePpm,
      });
    });
  }

  for (const priceMoveWbnb of ["200", "800"]) {
    it(`completes BTCB/WBNB after a ${priceMoveWbnb} WBNB exit-price move`, async function () {
      const { owner, operator, executors, wbnb, btcb, router } =
        await networkHelpers.loadFixture(calibrationFixture);
      await swapPancake({
        owner,
        router,
        tokenIn: wbnb,
        tokenOutAddress: BTCB,
        fee: btcbWbnbMarket.exitPools[1].expectedFeePips,
        amount: ethers.parseEther(priceMoveWbnb),
      });
      await swapPancake({
        owner,
        router,
        tokenIn: btcb,
        tokenOutAddress: WBNB,
        fee: btcbWbnbMarket.exitPools[0].expectedFeePips,
        amount: await btcb.balanceOf(owner.address),
      });

      await executeAndMeasure({
        market: btcbWbnbMarket,
        executor: executors[btcbWbnbMarket.id],
        operator,
        deposit: btcb,
        paired: wbnb,
        amount: ethers.parseEther("0.01"),
      });
    });
  }

  it("completes BTCB/WBNB through the secondary exit", async function () {
    const { owner, operator, executors, wbnb, btcb, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner,
      router,
      tokenIn: wbnb,
      tokenOutAddress: BTCB,
      fee: btcbWbnbMarket.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("800"),
    });
    await swapPancake({
      owner,
      router,
      tokenIn: btcb,
      tokenOutAddress: WBNB,
      fee: btcbWbnbMarket.exitPools[1].expectedFeePips,
      amount: await btcb.balanceOf(owner.address),
    });
    await executeAndMeasure({
      market: btcbWbnbMarket,
      executor: executors[btcbWbnbMarket.id],
      operator,
      deposit: btcb,
      paired: wbnb,
      amount: ethers.parseEther("0.01"),
      primarySharePpm: 0,
    });
  });

  it("completes the USDT/ETH route after a local primary-exit price move", async function () {
    const { owner, operator, executors, wbnb, usdt, eth, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner, router, tokenIn: wbnb, tokenOutAddress: USDT,
      fee: market.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("100"),
    });
    await swapPancake({
      owner, router, tokenIn: usdt, tokenOutAddress: ETH,
      fee: usdtEthMarket.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("30000"),
    });
    await executeAndMeasure({
      market: usdtEthMarket,
      executor: executors[usdtEthMarket.id],
      operator,
      deposit: usdt,
      paired: eth,
      amount: ethers.parseEther("500"),
    });
  });

  for (const [name, primarySharePpm, movedExits] of [
    ["secondary", 0, [1]],
    ["split", 500_000, [0, 1]],
  ]) {
    it(`completes USDT/ETH through the ${name} exit`, async function () {
      const { owner, operator, executors, wbnb, usdt, eth, router } =
        await networkHelpers.loadFixture(calibrationFixture);
      await swapPancake({
        owner, router, tokenIn: wbnb, tokenOutAddress: USDT,
        fee: market.exitPools[0].expectedFeePips,
        amount: ethers.parseEther("100"),
      });
      for (const exitIndex of movedExits) {
        await swapPancake({
          owner, router, tokenIn: usdt, tokenOutAddress: ETH,
          fee: usdtEthMarket.exitPools[exitIndex].expectedFeePips,
          amount: ethers.parseEther("30000"),
        });
      }
      await executeAndMeasure({
        market: usdtEthMarket,
        executor: executors[usdtEthMarket.id],
        operator,
        deposit: usdt,
        paired: eth,
        amount: ethers.parseEther("500"),
        primarySharePpm,
      });
    });
  }

  it("completes the USDT/THE route after a local Solidly price move", async function () {
    const { owner, operator, executors, wbnb, usdt, the, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner, router, tokenIn: wbnb, tokenOutAddress: USDT,
      fee: market.exitPools[0].expectedFeePips,
      amount: ethers.parseEther("100"),
    });
    const pair = await ethers.getContractAt(
      SOLIDLY_PAIR_ABI,
      usdtTheMarket.exitPools[0].poolAddress,
    );
    await swapSolidly({
      owner,
      pair,
      tokenIn: usdt,
      tokenOutAddress: THE,
      amount: ethers.parseEther("5000"),
    });
    await executeAndMeasure({
      market: usdtTheMarket,
      executor: executors[usdtTheMarket.id],
      operator,
      deposit: usdt,
      paired: the,
      amount: ethers.parseEther("100"),
    });
  });

  it("completes the ETH/WBNB route after a local primary-exit price move", async function () {
    const { owner, operator, executors, wbnb, eth, router } =
      await networkHelpers.loadFixture(calibrationFixture);
    await swapPancake({
      owner, router, tokenIn: wbnb, tokenOutAddress: ETH,
      fee: ethWbnbMarket.exitPools[1].expectedFeePips,
      amount: ethers.parseEther("200"),
    });
    await swapPancake({
      owner, router, tokenIn: eth, tokenOutAddress: WBNB,
      fee: ethWbnbMarket.exitPools[0].expectedFeePips,
      amount: await eth.balanceOf(owner.address),
    });
    await executeAndMeasure({
      market: ethWbnbMarket,
      executor: executors[ethWbnbMarket.id],
      operator,
      deposit: eth,
      paired: wbnb,
      amount: ethers.parseEther("0.1"),
    });
  });
});
