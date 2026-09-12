import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

const ADDRESSES = Object.freeze({
  vault: "0x0c9be6df4e114d5cb04cbb934172be1fcc5526c6",
  sourcePool: "0x82dbe18346a8656dbb5e76f74bf3ae279cc16b29",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  weth: "0x4200000000000000000000000000000000000006",
  morpho: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
  pancakeRouter: "0x1b81d678ffb9c0263b24a97847620c99d213eb14",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
});

const STATIC_EXECUTION_TARGETS = [
  ADDRESSES.vault,
  "0x106937fc03212a762be17d529893a32e47ba13a1",
  ADDRESSES.morpho,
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
];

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

const USDC = (value) => ethers.parseUnits(value, 6);
const FORK_CASE = process.env.FORK_CASE ?? "max";

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

async function deployFlashFixture() {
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
  const executor = await ethers.deployContract(
    "AtomicIchiPancakeMorphoExecutor",
    [owner.address, operator.address],
    owner,
  );
  await executor.waitForDeployment();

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

async function deployComparisonFixture() {
  const fixture = await deployFlashFixture();
  const ownedExecutor = await ethers.deployContract(
    "AtomicIchiPancakeExecutor",
    [fixture.owner.address, fixture.operator.address],
    fixture.owner,
  );
  await ownedExecutor.waitForDeployment();

  await networkHelpers.impersonateAccount(ADDRESSES.morpho);
  await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
  const morphoSigner = await ethers.getSigner(ADDRESSES.morpho);
  await fixture.usdc
    .connect(morphoSigner)
    .transfer(fixture.operator.address, USDC("20000"));
  await fixture.usdc
    .connect(fixture.operator)
    .approve(await ownedExecutor.getAddress(), USDC("20000"));

  return { ...fixture, ownedExecutor };
}

async function marketState(fixture) {
  const executorAddress = await fixture.executor.getAddress();
  const [vaultTotals, pancakeSlot0, pancakeLiquidity] = await Promise.all([
    fixture.vaultState.getTotalAmounts(),
    fixture.pancakeState.slot0(),
    fixture.pancakeState.liquidity(),
  ]);
  return {
    morphoUSDC: await fixture.usdc.balanceOf(ADDRESSES.morpho),
    executorUSDC: await fixture.usdc.balanceOf(executorAddress),
    executorWETH: await fixture.weth.balanceOf(executorAddress),
    executorShares: await fixture.vaultState.balanceOf(executorAddress),
    vaultTotals: [...vaultTotals],
    pancakeSlot0: [...pancakeSlot0],
    pancakeLiquidity,
    flashPhase: await fixture.executor.flashPhase(),
    activeRequestHash: await fixture.executor.activeRequestHash(),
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

async function traceCall(from, to, data) {
  return ethers.provider.send("debug_traceCall", [
    { from, to, data },
    "latest",
    { disableMemory: true, disableStorage: true, disableStack: true },
  ]);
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

describe("AtomicIchiPancakeMorphoExecutor on the Base fork", function () {
  it("repays Morpho exactly and pays only the surplus to an unfunded operator", async function () {
    const fixture = await networkHelpers.loadFixture(deployFlashFixture);
    const { executor, operator, usdc, weth, vaultState } = fixture;
    const executorAddress = await executor.getAddress();
    const amount = USDC("5000");
    const deadline = await deadlineAfter();
    const quotedSurplus = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 0, deadline);

    expect(await usdc.balanceOf(operator.address)).to.equal(0n);
    expect(quotedSurplus).to.be.greaterThan(0n);
    const morphoBefore = await usdc.balanceOf(ADDRESSES.morpho);
    const transaction = await executor
      .connect(operator)
      .executeFlash(amount, quotedSurplus, deadline);
    const receipt = await transaction.wait();
    const executed = executedEvent(executor, receipt);
    expect(executed).not.to.equal(undefined);
    const callTargets = await executionCallTargets(transaction.hash);
    const expectedTargets = [
      ...STATIC_EXECUTION_TARGETS,
      executorAddress.toLowerCase(),
    ].sort();

    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: FORK_CASE,
          funding: "morpho",
          depositUSDC: "5000",
          wethSold: ethers.formatEther(executed.args.wethSold),
          swapOutputUSDC: ethers.formatUnits(executed.args.swapOutputUSDC, 6),
          surplusUSDC: ethers.formatUnits(quotedSurplus, 6),
          gasUsed: receipt.gasUsed.toString(),
          callTargets,
        }),
      );
    }

    expect(await usdc.balanceOf(operator.address)).to.equal(quotedSurplus);
    expect(await usdc.balanceOf(ADDRESSES.morpho)).to.equal(morphoBefore);
    expect(await usdc.balanceOf(executorAddress)).to.equal(0n);
    expect(await weth.balanceOf(executorAddress)).to.equal(0n);
    expect(await vaultState.balanceOf(executorAddress)).to.equal(0n);
    expect(await usdc.allowance(executorAddress, ADDRESSES.morpho)).to.equal(0n);
    expect(await usdc.allowance(executorAddress, ADDRESSES.vault)).to.equal(0n);
    expect(
      await weth.allowance(executorAddress, ADDRESSES.pancakeRouter),
    ).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
    expect(receipt.gasUsed).to.be.lessThan(1_200_000n);
    expect(callTargets).to.deep.equal(expectedTargets);
  });

  it("matches the owned-capital surplus exactly for 2k, 3k and 5k", async function () {
    const { executor, ownedExecutor, operator } =
      await networkHelpers.loadFixture(deployComparisonFixture);
    const deadline = await deadlineAfter();

    for (const size of ["2000", "3000", "5000"]) {
      const amount = USDC(size);
      const [flashSurplus, ownedSurplus] = await Promise.all([
        executor.connect(operator).executeFlash.staticCall(amount, 0, deadline),
        ownedExecutor.connect(operator).execute.staticCall(amount, 0, deadline),
      ]);
      expect(flashSurplus, `${size} USDC`).to.equal(ownedSurplus);
    }
  });

  it("executes candidate sizes from one fork state", async function () {
    const { executor, operator } =
      await networkHelpers.loadFixture(deployFlashFixture);
    const deadline = await deadlineAfter();

    for (const size of ["2000", "3000", "5000"]) {
      const stateSnapshot = await networkHelpers.takeSnapshot();
      const amount = USDC(size);
      const quotedSurplus = await executor
        .connect(operator)
        .executeFlash.staticCall(amount, 0, deadline);
      const transaction = await executor
        .connect(operator)
        .executeFlash(amount, quotedSurplus, deadline);
      const receipt = await transaction.wait();
      const executed = executedEvent(executor, receipt);
      expect(executed).not.to.equal(undefined);
      expect(executed.args.surplusUSDC).to.equal(quotedSurplus);

      if (process.env.REPORT_FORK_METRICS === "1") {
        console.log(
          JSON.stringify({
            forkCase: FORK_CASE,
            funding: "morpho",
            depositUSDC: size,
            shares: executed.args.shares.toString(),
            wethSold: ethers.formatEther(executed.args.wethSold),
            swapOutputUSDC: ethers.formatUnits(
              executed.args.swapOutputUSDC,
              6,
            ),
            surplusUSDC: ethers.formatUnits(quotedSurplus, 6),
            gasUsed: receipt.gasUsed.toString(),
          }),
        );
      }
      await stateSnapshot.restore();
    }
  });

  it("measures the incremental flash success and revert gas", async function () {
    const { executor, ownedExecutor, operator } =
      await networkHelpers.loadFixture(deployComparisonFixture);
    const amount = USDC("5000");
    const deadline = await deadlineAfter();
    const flashAddress = await executor.getAddress();
    const ownedAddress = await ownedExecutor.getAddress();
    const flashSuccess = await traceCall(
      operator.address,
      flashAddress,
      executor.interface.encodeFunctionData("executeFlash", [amount, 0, deadline]),
    );
    const ownedSuccess = await traceCall(
      operator.address,
      ownedAddress,
      ownedExecutor.interface.encodeFunctionData("execute", [amount, 0, deadline]),
    );
    const flashRevert = await traceCall(
      operator.address,
      flashAddress,
      executor.interface.encodeFunctionData("executeFlash", [
        amount,
        USDC("1000"),
        deadline,
      ]),
    );
    const ownedRevert = await traceCall(
      operator.address,
      ownedAddress,
      ownedExecutor.interface.encodeFunctionData("execute", [
        amount,
        USDC("1000"),
        deadline,
      ]),
    );
    const flashSuccessGas = BigInt(flashSuccess.gas);
    const ownedSuccessGas = BigInt(ownedSuccess.gas);
    const flashRevertGas = BigInt(flashRevert.gas);
    const ownedRevertGas = BigInt(ownedRevert.gas);

    expect(flashSuccess.failed).to.equal(false);
    expect(ownedSuccess.failed).to.equal(false);
    expect(flashRevert.failed).to.equal(true);
    expect(ownedRevert.failed).to.equal(true);
    expect(flashSuccessGas).to.be.greaterThan(ownedSuccessGas);
    expect(flashSuccessGas - ownedSuccessGas).to.be.lessThan(300_000n);
    expect(flashRevertGas).to.be.lessThan(1_200_000n);

    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: FORK_CASE,
          depositUSDC: "5000",
          ownedSuccessGas: ownedSuccessGas.toString(),
          flashSuccessGas: flashSuccessGas.toString(),
          incrementalSuccessGas: (flashSuccessGas - ownedSuccessGas).toString(),
          ownedRevertGas: ownedRevertGas.toString(),
          flashRevertGas: flashRevertGas.toString(),
          incrementalRevertGas: (flashRevertGas - ownedRevertGas).toString(),
        }),
      );
    }
  });

  it("treats one base unit above the exact flash quote as unprofitable", async function () {
    const { executor, operator } =
      await networkHelpers.loadFixture(deployFlashFixture);
    const amount = USDC("3000");
    const deadline = await deadlineAfter();
    const exactSurplus = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 0, deadline);

    await expect(
      executor
        .connect(operator)
        .executeFlash.staticCall(amount, exactSurplus + 1n, deadline),
    ).to.revert(ethers);
  });

  it("preserves pre-existing USDC, WETH and Vault shares", async function () {
    const fixture = await networkHelpers.loadFixture(deployFlashFixture);
    const { executor, owner, operator, usdc, weth, vaultState } = fixture;
    const executorAddress = await executor.getAddress();
    const morphoBeforeDust = await usdc.balanceOf(ADDRESSES.morpho);

    await networkHelpers.impersonateAccount(ADDRESSES.morpho);
    await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
    const morphoSigner = await ethers.getSigner(ADDRESSES.morpho);
    const usdcDust = 137n;
    await usdc.connect(morphoSigner).transfer(executorAddress, usdcDust);

    const wethDust = 10_000n;
    const wrappedWeth = await ethers.getContractAt(
      [...ERC20_ABI, "function deposit() payable"],
      ADDRESSES.weth,
    );
    await wrappedWeth.connect(owner).deposit({ value: wethDust });
    await weth.connect(owner).transfer(executorAddress, wethDust);

    await usdc.connect(morphoSigner).transfer(operator.address, USDC("10"));
    await usdc.connect(operator).approve(ADDRESSES.vault, USDC("10"));
    await vaultState.connect(operator).deposit(0, USDC("10"), operator.address);
    const shareDust = await vaultState.balanceOf(operator.address);
    await vaultState.connect(operator).transfer(executorAddress, shareDust);

    const deadline = await deadlineAfter();
    const surplus = await executor
      .connect(operator)
      .executeFlash.staticCall(USDC("2000"), 0, deadline);
    await executor.connect(operator).executeFlash(USDC("2000"), surplus, deadline);

    expect(await usdc.balanceOf(executorAddress)).to.equal(usdcDust);
    expect(await weth.balanceOf(executorAddress)).to.equal(wethDust);
    expect(await vaultState.balanceOf(executorAddress)).to.equal(shareDust);
    expect(await usdc.balanceOf(ADDRESSES.morpho)).to.equal(
      morphoBeforeDust - usdcDust - USDC("10"),
    );
  });

  it("rejects direct and out-of-phase callbacks", async function () {
    const { executor, outsider } =
      await networkHelpers.loadFixture(deployFlashFixture);

    await expect(
      executor.connect(outsider).onMorphoFlashLoan(1, "0x"),
    )
      .to.be.revertedWithCustomError(executor, "InvalidFlashCallback")
      .withArgs(outsider.address);

    await networkHelpers.impersonateAccount(ADDRESSES.morpho);
    await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
    const morphoSigner = await ethers.getSigner(ADDRESSES.morpho);
    await expect(executor.connect(morphoSigner).onMorphoFlashLoan(1, "0x"))
      .to.be.revertedWithCustomError(executor, "InvalidFlashPhase")
      .withArgs(1n, 0n);
  });

  it("fails atomically when Morpho has less USDC than requested", async function () {
    const fixture = await networkHelpers.loadFixture(deployFlashFixture);
    const { executor, operator, outsider, usdc } = fixture;
    const morphoBalance = await usdc.balanceOf(ADDRESSES.morpho);

    await networkHelpers.impersonateAccount(ADDRESSES.morpho);
    await networkHelpers.setBalance(ADDRESSES.morpho, ethers.parseEther("1"));
    const morphoSigner = await ethers.getSigner(ADDRESSES.morpho);
    await usdc
      .connect(morphoSigner)
      .transfer(outsider.address, morphoBalance - USDC("1000"));
    const before = await marketState(fixture);

    await expect(
      executor
        .connect(operator)
        .executeFlash(USDC("2000"), 0, await deadlineAfter()),
    ).to.revert(ethers);
    expect(await marketState(fixture)).to.deep.equal(before);
  });

  it("fully reverts lender, Vault and Pancake state on unattainable profit", async function () {
    const fixture = await networkHelpers.loadFixture(deployFlashFixture);
    const { executor, operator } = fixture;
    const before = await marketState(fixture);
    const blockBeforeRevert = await ethers.provider.getBlockNumber();

    await expect(
      executor
        .connect(operator)
        .executeFlash(USDC("5000"), USDC("1000"), await deadlineAfter(), {
          gasLimit: 1_700_000,
        }),
    ).to.revert(ethers);

    expect(await ethers.provider.getBlockNumber()).to.equal(
      blockBeforeRevert + 1,
    );
    expect(await marketState(fixture)).to.deep.equal(before);
  });

  it("rejects unauthorized, expired, zero-amount and paused execution", async function () {
    const { executor, owner, operator, outsider } =
      await networkHelpers.loadFixture(deployFlashFixture);
    const deadline = await deadlineAfter();

    await expect(
      executor.connect(outsider).executeFlash(USDC("1"), 0, deadline),
    )
      .to.be.revertedWithCustomError(executor, "OnlyOperator")
      .withArgs(outsider.address);
    await expect(executor.connect(operator).executeFlash(0, 0, deadline))
      .to.be.revertedWithCustomError(executor, "ZeroAmount");
    await expect(executor.connect(operator).executeFlash(USDC("1"), 0, 0))
      .to.be.revertedWithCustomError(executor, "DeadlineExpired");

    await executor.connect(owner).pause();
    await expect(
      executor.connect(operator).executeFlash(USDC("1"), 0, deadline),
    ).to.be.revertedWithCustomError(executor, "EnforcedPause");
  });

  it("binds flash funding to the reviewed Morpho deployment", async function () {
    const { executor } = await networkHelpers.loadFixture(deployFlashFixture);

    expect((await executor.morpho()).toLowerCase()).to.equal(ADDRESSES.morpho);
    expect((await executor.usdc()).toLowerCase()).to.equal(ADDRESSES.usdc);
    expect((await executor.vault()).toLowerCase()).to.equal(ADDRESSES.vault);
    expect((await executor.pancakePool()).toLowerCase()).to.equal(
      ADDRESSES.pancakePool,
    );
  });
});
