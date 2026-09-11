import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

const ADDRESSES = Object.freeze({
  vault: "0x0c9be6df4e114d5cb04cbb934172be1fcc5526c6",
  sourcePool: "0x82dbe18346a8656dbb5e76f74bf3ae279cc16b29",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  weth: "0x4200000000000000000000000000000000000006",
  pancakeRouter: "0x1b81d678ffb9c0263b24a97847620c99d213eb14",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
  usdcHolder: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
});

const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const VAULT_STATE_ABI = [
  ...ERC20_ABI,
  "function deposit(uint256 deposit0, uint256 deposit1, address receiver) returns (uint256 shares)",
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
];
const PANCAKE_STATE_ABI = [
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
];
const PANCAKE_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
];

const EXPECTED_EXECUTION_TARGETS = [
  ADDRESSES.vault,
  "0x106937fc03212a762be17d529893a32e47ba13a1",
  ADDRESSES.pancakeRouter,
  "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
  ADDRESSES.weth,
  "0x4cb52ea0096606e7843754936944a860e6f12cb6",
  ADDRESSES.pancakePool,
  ADDRESSES.sourcePool,
  ADDRESSES.usdc,
  "0x84b649a38db561d55cb2ff1a3cfa7001ce15100b",
  "0x908f898dbd7081399a4beca3745827488080a15f",
  "0xaf11628e68e8bd45375560e549ab8411fa034d4f",
  "0xbdf6fb38529abc97a9ac407f856e73769dacd597",
  "0xc6a2db661d5a5690172d8eb0a7dea2d3008665a3",
  "0xf5cbff5c671379836c431ee0941feb42b1d0e0dd",
].sort();

const USDC = (value) => ethers.parseUnits(value, 6);
const FORK_CASE = process.env.FORK_CASE ?? "max";

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

async function deployFixture() {
  const [owner, operator, outsider] = await ethers.getSigners();
  const usdc = await ethers.getContractAt(ERC20_ABI, ADDRESSES.usdc);
  const weth = await ethers.getContractAt(ERC20_ABI, ADDRESSES.weth);
  const vaultState = await ethers.getContractAt(
    VAULT_STATE_ABI,
    ADDRESSES.vault,
  );
  const pancakeState = await ethers.getContractAt(
    PANCAKE_STATE_ABI,
    ADDRESSES.pancakePool,
  );

  await networkHelpers.impersonateAccount(ADDRESSES.usdcHolder);
  await networkHelpers.setBalance(ADDRESSES.usdcHolder, ethers.parseEther("1"));
  const usdcHolder = await ethers.getSigner(ADDRESSES.usdcHolder);
  await usdc.connect(usdcHolder).transfer(operator.address, USDC("20000"));

  const executor = await ethers.deployContract(
    "AtomicIchiPancakeExecutor",
    [owner.address, operator.address],
    owner,
  );
  await executor.waitForDeployment();
  await usdc.connect(operator).approve(await executor.getAddress(), USDC("20000"));

  return {
    executor,
    owner,
    operator,
    outsider,
    usdc,
    weth,
    vaultState,
    pancakeState,
  };
}

async function marketState(fixture) {
  const executorAddress = await fixture.executor.getAddress();
  const [vaultTotals, pancakeSlot0, pancakeLiquidity] = await Promise.all([
    fixture.vaultState.getTotalAmounts(),
    fixture.pancakeState.slot0(),
    fixture.pancakeState.liquidity(),
  ]);
  return {
    executorUSDC: await fixture.usdc.balanceOf(executorAddress),
    executorWETH: await fixture.weth.balanceOf(executorAddress),
    executorShares: await fixture.vaultState.runner.provider.call({
      to: ADDRESSES.vault,
      data: fixture.vaultState.interface.encodeFunctionData("balanceOf", [
        executorAddress,
      ]),
    }),
    vaultTotals: [...vaultTotals],
    pancakeSlot0: [...pancakeSlot0],
    pancakeLiquidity,
  };
}

async function executionCallTargets(transactionHash) {
  const trace = await ethers.provider.send("debug_traceTransaction", [
    transactionHash,
    { disableMemory: true, disableStorage: true },
  ]);
  return [
    ...new Set(
      trace.structLogs
        .filter((step) =>
          ["CALL", "CALLCODE", "DELEGATECALL", "STATICCALL"].includes(
            step.op,
          ),
        )
        .map((step) => {
          const rawTarget = String(step.stack.at(-2)).replace(/^0x/, "");
          return `0x${rawTarget.padStart(40, "0").slice(-40)}`.toLowerCase();
        }),
    ),
  ].sort();
}

describe("AtomicIchiPancakeExecutor on the Base fork", function () {
  it("executes the exact cycle profitably and leaves no executor inventory", async function () {
    const fixture = await networkHelpers.loadFixture(deployFixture);
    const { executor, operator, usdc, weth } = fixture;
    const amount = USDC("5000");
    const deadline = await deadlineAfter();
    const quotedSurplus = await executor
      .connect(operator)
      .execute.staticCall(amount, 0, deadline);

    expect(quotedSurplus).to.be.greaterThan(0n);
    const operatorBefore = await usdc.balanceOf(operator.address);
    const transaction = await executor
      .connect(operator)
      .execute(amount, quotedSurplus, deadline);
    const receipt = await transaction.wait();
    const callTargets = await executionCallTargets(transaction.hash);

    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: FORK_CASE,
          depositUSDC: "5000",
          surplusUSDC: ethers.formatUnits(quotedSurplus, 6),
          gasUsed: receipt.gasUsed.toString(),
          callTargets,
        }),
      );
    }

    expect(await usdc.balanceOf(operator.address)).to.equal(
      operatorBefore + quotedSurplus,
    );
    expect(await usdc.balanceOf(await executor.getAddress())).to.equal(0n);
    expect(await weth.balanceOf(await executor.getAddress())).to.equal(0n);
    expect(
      await fixture.vaultState.balanceOf(await executor.getAddress()),
    ).to.equal(0n);
    expect(
      await weth.allowance(
        await executor.getAddress(),
        ADDRESSES.pancakeRouter,
      ),
    ).to.equal(0n);
    expect(
      await usdc.allowance(await executor.getAddress(), ADDRESSES.vault),
    ).to.equal(0n);
    expect(receipt.gasUsed).to.be.lessThan(1_000_000n);
    expect(callTargets).to.deep.equal(EXPECTED_EXECUTION_TARGETS);
  });

  it("quotes positive surplus for the researched 2k, 3k and 5k sizes", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    const deadline = await deadlineAfter();

    for (const size of ["2000", "3000", "5000"]) {
      const surplus = await executor
        .connect(operator)
        .execute.staticCall(USDC(size), 0, deadline);
      expect(surplus, `${size} USDC`).to.be.greaterThan(0n);
      if (process.env.REPORT_FORK_METRICS === "1") {
        console.log(
          JSON.stringify({
            forkCase: FORK_CASE,
            depositUSDC: size,
            surplusUSDC: ethers.formatUnits(surplus, 6),
          }),
        );
      }
    }
  });

  it("rejects the previous quote after its own trade changes the state", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    const amount = USDC("5000");
    const firstDeadline = await deadlineAfter();
    const firstSurplus = await executor
      .connect(operator)
      .execute.staticCall(amount, 0, firstDeadline);

    await executor.connect(operator).execute(amount, firstSurplus, firstDeadline);
    await expect(
      executor
        .connect(operator)
        .execute.staticCall(amount, firstSurplus, await deadlineAfter()),
    ).to.revert(ethers);
  });

  it("treats one base unit above the exact quote as unprofitable", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    const amount = USDC("3000");
    const deadline = await deadlineAfter();
    const exactSurplus = await executor
      .connect(operator)
      .execute.staticCall(amount, 0, deadline);

    await expect(
      executor
        .connect(operator)
        .execute.staticCall(amount, exactSurplus + 1n, deadline),
    ).to.revert(ethers);
  });

  it("keeps pre-existing USDC, WETH and Vault shares separate", async function () {
    const { executor, owner, operator, usdc, weth, vaultState } =
      await networkHelpers.loadFixture(deployFixture);
    const executorAddress = await executor.getAddress();
    const usdcDust = 137n;
    const wethDust = 10_000n;
    const wrappedWeth = await ethers.getContractAt(
      [...ERC20_ABI, "function deposit() payable"],
      ADDRESSES.weth,
    );
    await usdc.connect(operator).transfer(executorAddress, usdcDust);
    await wrappedWeth.connect(owner).deposit({ value: wethDust });
    await weth.connect(owner).transfer(executorAddress, wethDust);
    await usdc.connect(operator).approve(ADDRESSES.vault, USDC("10"));
    await vaultState
      .connect(operator)
      .deposit(0, USDC("10"), operator.address);
    const shareDust = await vaultState.balanceOf(operator.address);
    expect(shareDust).to.be.greaterThan(0n);
    await vaultState.connect(operator).transfer(executorAddress, shareDust);

    const deadline = await deadlineAfter();
    const surplus = await executor
      .connect(operator)
      .execute.staticCall(USDC("2000"), 0, deadline);
    await executor.connect(operator).execute(USDC("2000"), surplus, deadline);

    expect(await usdc.balanceOf(executorAddress)).to.equal(usdcDust);
    expect(await weth.balanceOf(executorAddress)).to.equal(wethDust);
    expect(await vaultState.balanceOf(executorAddress)).to.equal(shareDust);
  });

  it("reverts a stale quote after an adverse Pancake tick change", async function () {
    const { executor, owner, operator, usdc, weth, pancakeState } =
      await networkHelpers.loadFixture(deployFixture);
    const amount = USDC("5000");
    const quoteDeadline = await deadlineAfter();
    const staleSurplus = await executor
      .connect(operator)
      .execute.staticCall(amount, 0, quoteDeadline);
    const executorAddress = await executor.getAddress();
    const executorUSDCBefore = await usdc.balanceOf(executorAddress);
    const tickBefore = (await pancakeState.slot0()).tick;

    const wrappedWeth = await ethers.getContractAt(
      [...ERC20_ABI, "function deposit() payable"],
      ADDRESSES.weth,
    );
    const router = await ethers.getContractAt(
      PANCAKE_ROUTER_ABI,
      ADDRESSES.pancakeRouter,
    );
    const adverseAmount = ethers.parseEther("10");
    await wrappedWeth.connect(owner).deposit({ value: adverseAmount });
    await weth.connect(owner).approve(ADDRESSES.pancakeRouter, adverseAmount);
    await router.connect(owner).exactInputSingle({
      tokenIn: ADDRESSES.weth,
      tokenOut: ADDRESSES.usdc,
      fee: 100,
      recipient: owner.address,
      deadline: await deadlineAfter(),
      amountIn: adverseAmount,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    });
    const tickAfterExternalSwap = (await pancakeState.slot0()).tick;
    expect(tickAfterExternalSwap).to.be.lessThan(tickBefore);

    const blockBeforeRevert = await ethers.provider.getBlockNumber();
    await expect(
      executor
        .connect(operator)
        .execute(amount, staleSurplus, await deadlineAfter(), {
          gasLimit: 1_500_000,
        }),
    ).to.revert(ethers);
    expect(await ethers.provider.getBlockNumber()).to.equal(
      blockBeforeRevert + 1,
    );
    expect((await pancakeState.slot0()).tick).to.equal(tickAfterExternalSwap);
    expect(await usdc.balanceOf(executorAddress)).to.equal(executorUSDCBefore);
    expect(await weth.balanceOf(executorAddress)).to.equal(0n);
  });

  it("measures bounded gas for a reverted high-profit call", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    const transaction = {
      from: operator.address,
      to: await executor.getAddress(),
      data: executor.interface.encodeFunctionData("execute", [
        USDC("5000"),
        USDC("1000"),
        await deadlineAfter(),
      ]),
    };
    const trace = await ethers.provider.send("debug_traceCall", [
      transaction,
      "latest",
      { disableMemory: true, disableStorage: true, disableStack: true },
    ]);
    const revertGas = BigInt(trace.gas);

    expect(trace.failed).to.equal(true);
    expect(revertGas).to.be.lessThan(1_000_000n);
    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: FORK_CASE,
          revertedMinProfitUSDC: "1000",
          gasUsed: revertGas.toString(),
        }),
      );
    }
  });

  it("checks the live Vault deposit limit before pulling principal", async function () {
    const { executor, operator, vaultState } =
      await networkHelpers.loadFixture(deployFixture);
    const vault = await ethers.getContractAt(
      ["function deposit1Max() view returns (uint256)"],
      await executor.vault(),
    );
    const depositLimit = await vault.deposit1Max();

    await expect(
      executor
        .connect(operator)
        .execute(depositLimit + 1n, 0, await deadlineAfter()),
    )
      .to.be.revertedWithCustomError(executor, "DepositLimitExceeded")
      .withArgs(depositLimit + 1n, depositLimit);
    expect(await vaultState.balanceOf(await executor.getAddress())).to.equal(0n);
  });

  it("does not pull funds when the operator allowance is missing", async function () {
    const { executor, operator, usdc } =
      await networkHelpers.loadFixture(deployFixture);
    const operatorBefore = await usdc.balanceOf(operator.address);
    await usdc.connect(operator).approve(await executor.getAddress(), 0);

    await expect(
      executor
        .connect(operator)
        .execute(USDC("2000"), 0, await deadlineAfter()),
    ).to.revert(ethers);
    expect(await usdc.balanceOf(operator.address)).to.equal(operatorBefore);
    expect(await usdc.balanceOf(await executor.getAddress())).to.equal(0n);
  });

  it("fully reverts Vault and Pancake state when min surplus is unattainable", async function () {
    const fixture = await networkHelpers.loadFixture(deployFixture);
    const { executor, operator } = fixture;
    const before = await marketState(fixture);
    const blockBeforeRevert = await ethers.provider.getBlockNumber();

    await expect(
      executor
        .connect(operator)
        .execute(USDC("5000"), USDC("1000"), await deadlineAfter(), {
          gasLimit: 1_500_000,
        }),
    ).to.revert(ethers);

    expect(await ethers.provider.getBlockNumber()).to.equal(
      blockBeforeRevert + 1,
    );
    expect(await marketState(fixture)).to.deep.equal(before);
  });

  it("rejects unauthorized, expired, zero-amount and paused execution", async function () {
    const { executor, owner, operator, outsider } =
      await networkHelpers.loadFixture(deployFixture);
    const deadline = await deadlineAfter();

    await expect(
      executor.connect(outsider).execute(USDC("1"), 0, deadline),
    )
      .to.be.revertedWithCustomError(executor, "OnlyOperator")
      .withArgs(outsider.address);
    await expect(executor.connect(operator).execute(0, 0, deadline))
      .to.be.revertedWithCustomError(executor, "ZeroAmount");
    await expect(executor.connect(operator).execute(USDC("1"), 0, 0))
      .to.be.revertedWithCustomError(executor, "DeadlineExpired");

    await executor.connect(owner).pause();
    await expect(
      executor.connect(operator).execute(USDC("1"), 0, deadline),
    ).to.be.revertedWithCustomError(executor, "EnforcedPause");
  });

  it("allows only the owner to change the operator and recover while paused", async function () {
    const { executor, owner, operator, outsider, usdc } =
      await networkHelpers.loadFixture(deployFixture);
    const executorAddress = await executor.getAddress();
    const dust = 731n;
    await usdc.connect(operator).transfer(executorAddress, dust);

    await expect(
      executor.connect(outsider).setOperator(outsider.address),
    ).to.be.revertedWithCustomError(executor, "OwnableUnauthorizedAccount");
    await expect(
      executor.connect(owner).setOperator(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(executor, "InvalidAddress");
    await expect(executor.connect(owner).recoverToken(ADDRESSES.usdc))
      .to.be.revertedWithCustomError(executor, "ExpectedPause");

    await executor.connect(owner).setOperator(outsider.address);
    expect(await executor.operator()).to.equal(outsider.address);
    await executor.connect(owner).pause();
    await expect(
      executor.connect(outsider).recoverToken(ADDRESSES.usdc),
    ).to.be.revertedWithCustomError(executor, "OwnableUnauthorizedAccount");
    const ownerBefore = await usdc.balanceOf(owner.address);
    await executor.connect(owner).recoverToken(ADDRESSES.usdc);
    expect(await usdc.balanceOf(owner.address)).to.equal(ownerBefore + dust);
    expect(await usdc.balanceOf(executorAddress)).to.equal(0n);
  });

  it("binds the executor to the reviewed Base route", async function () {
    const { executor } = await networkHelpers.loadFixture(deployFixture);

    expect(await executor.BASE_CHAIN_ID()).to.equal(8453n);
    expect((await executor.usdc()).toLowerCase()).to.equal(ADDRESSES.usdc);
    expect((await executor.weth()).toLowerCase()).to.equal(ADDRESSES.weth);
    expect((await executor.vault()).toLowerCase()).to.equal(ADDRESSES.vault);
    expect((await executor.sourcePool()).toLowerCase()).to.equal(
      ADDRESSES.sourcePool,
    );
    expect((await executor.pancakeRouter()).toLowerCase()).to.equal(
      ADDRESSES.pancakeRouter,
    );
    expect((await executor.pancakePool()).toLowerCase()).to.equal(
      ADDRESSES.pancakePool,
    );
  });
});
