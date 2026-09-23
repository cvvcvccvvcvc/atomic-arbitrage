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
  cbxrpVault: "0xb50e046c23ab67101bfdacac5d9e14217d95b8fc",
  cbxrpSourcePool: "0xEE58348059c9AD6aC345be79C399da0c200627eD",
  aerodromeRouter: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F",
  aerodromeCbxrpPool: "0xb90fe999be6869af0afc557dccfbe169ea3403d6",
  wolfVault: "0x13b4AB6b3D78487F5511cA98d08C6722223eB9c4",
  wolfSourcePool: "0x363D5FAaEA0cdd277f8F7E6578dcEfbFB4A17520",
  uniswapRouter02: "0x2626664c2603336E57B271c5C0b26F421741e481",
  uniswapWolfPool: "0x62952aA2b466017eaabE06420c672eB3E152Df58",
  mcadeVault: "0x07d39186f4fb67e6ac856133b9149403e4769fc5",
  mcadeEntryVault: "0x6cf7164b93b1f99aa2045918fe4f23961ac81a5f",
  mcadeSourcePool: "0x6fae4c404be7bdd12492385498f8c6e5177e4532",
  aerodromeMcadePair: "0x2b4a56fc7f4b78b7e27801df979d350afdfa26b5",
  mcade: "0xc48823ec67720a04a9dfd8c7d109b2c3d6622094",
});

const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
];
const TRANSFER_ERC20_ABI = [
  ...ERC20_ABI,
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const SOLIDLY_PAIR_ABI = ["function sync()"];
const NO_SECOND_EXIT = Object.freeze({
  expectedSecondExitPoolCodeHash: ethers.ZeroHash,
  expectedSecondExitRouterCodeHash: ethers.ZeroHash,
  exitIntermediateToken: ethers.ZeroAddress,
  secondExitProtocol: 0,
  expectedSecondExitRouteKey: 0,
  secondExitPoolAddress: ethers.ZeroAddress,
  secondExitRouterAddress: ethers.ZeroAddress,
  entrySwap: false,
});

const USDC = (value) => ethers.parseUnits(value, 6);

async function codeHash(address) {
  return ethers.keccak256(await ethers.provider.getCode(address));
}

async function deadlineAfter(seconds = 600) {
  const latest = await ethers.provider.getBlock("latest");
  return BigInt(latest.timestamp + seconds);
}

async function configuration() {
  const [expectedMorphoCodeHash, expectedExitPoolCodeHash, expectedExitRouterCodeHash] =
    await Promise.all([
      codeHash(ADDRESSES.morpho),
      codeHash(ADDRESSES.pancakePool),
      codeHash(ADDRESSES.pancakeRouter),
    ]);
  return {
    ...NO_SECOND_EXIT,
    expectedChainId: 8453,
    expectedMorphoCodeHash,
    expectedExitPoolCodeHash,
    expectedExitRouterCodeHash,
    vaultAddress: ADDRESSES.vault,
    depositTokenIndex: 1,
    exitProtocol: 0,
    expectedExitRouteKey: 100,
    sourcePoolAddress: ADDRESSES.sourcePool,
    morphoAddress: ADDRESSES.morpho,
    exitPoolAddress: ADDRESSES.pancakePool,
    exitRouterAddress: ADDRESSES.pancakeRouter,
  };
}

async function slipstreamConfiguration() {
  const [expectedMorphoCodeHash, expectedExitPoolCodeHash, expectedExitRouterCodeHash] =
    await Promise.all([
      codeHash(ADDRESSES.morpho),
      codeHash(ADDRESSES.aerodromeCbxrpPool),
      codeHash(ADDRESSES.aerodromeRouter),
    ]);
  return {
    ...NO_SECOND_EXIT,
    expectedChainId: 8453,
    expectedMorphoCodeHash,
    expectedExitPoolCodeHash,
    expectedExitRouterCodeHash,
    vaultAddress: ADDRESSES.cbxrpVault,
    depositTokenIndex: 0,
    exitProtocol: 1,
    expectedExitRouteKey: 100,
    sourcePoolAddress: ADDRESSES.cbxrpSourcePool,
    morphoAddress: ADDRESSES.morpho,
    exitPoolAddress: ADDRESSES.aerodromeCbxrpPool,
    exitRouterAddress: ADDRESSES.aerodromeRouter,
  };
}

async function router02Configuration() {
  const [expectedMorphoCodeHash, expectedExitPoolCodeHash, expectedExitRouterCodeHash] =
    await Promise.all([
      codeHash(ADDRESSES.morpho),
      codeHash(ADDRESSES.uniswapWolfPool),
      codeHash(ADDRESSES.uniswapRouter02),
    ]);
  return {
    ...NO_SECOND_EXIT,
    expectedChainId: 8453,
    expectedMorphoCodeHash,
    expectedExitPoolCodeHash,
    expectedExitRouterCodeHash,
    vaultAddress: ADDRESSES.wolfVault,
    depositTokenIndex: 0,
    exitProtocol: 2,
    expectedExitRouteKey: 100,
    sourcePoolAddress: ADDRESSES.wolfSourcePool,
    morphoAddress: ADDRESSES.morpho,
    exitPoolAddress: ADDRESSES.uniswapWolfPool,
    exitRouterAddress: ADDRESSES.uniswapRouter02,
  };
}

async function solidlyConfiguration() {
  const [expectedMorphoCodeHash, expectedExitPoolCodeHash] = await Promise.all([
    codeHash(ADDRESSES.morpho),
    codeHash(ADDRESSES.aerodromeMcadePair),
  ]);
  return {
    ...NO_SECOND_EXIT,
    expectedChainId: 8453,
    expectedMorphoCodeHash,
    expectedExitPoolCodeHash,
    expectedExitRouterCodeHash: expectedExitPoolCodeHash,
    vaultAddress: ADDRESSES.mcadeVault,
    depositTokenIndex: 0,
    exitProtocol: 3,
    expectedExitRouteKey: 0,
    sourcePoolAddress: ADDRESSES.mcadeSourcePool,
    morphoAddress: ADDRESSES.morpho,
    exitPoolAddress: ADDRESSES.aerodromeMcadePair,
    exitRouterAddress: ADDRESSES.aerodromeMcadePair,
  };
}

async function solidlyEntryConfiguration() {
  return {
    ...(await solidlyConfiguration()),
    vaultAddress: ADDRESSES.mcadeEntryVault,
    depositTokenIndex: 1,
    entrySwap: true,
  };
}

async function deployFixture() {
  const [owner, operator] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiMorphoV3Executor",
    [owner.address, operator.address, await configuration()],
    owner,
  );
  await executor.waitForDeployment();
  return {
    executor,
    owner,
    operator,
    usdc: await ethers.getContractAt(ERC20_ABI, ADDRESSES.usdc),
    weth: await ethers.getContractAt(ERC20_ABI, ADDRESSES.weth),
    vaultShares: await ethers.getContractAt(ERC20_ABI, ADDRESSES.vault),
  };
}

async function solidlyExecutionFixture() {
  const [owner, operator, sink] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiMorphoV3Executor",
    [owner.address, operator.address, await solidlyConfiguration()],
    owner,
  );
  await executor.waitForDeployment();

  await networkHelpers.impersonateAccount(ADDRESSES.aerodromeMcadePair);
  await networkHelpers.setBalance(
    ADDRESSES.aerodromeMcadePair,
    ethers.parseEther("1"),
  );
  const pairSigner = await ethers.getSigner(ADDRESSES.aerodromeMcadePair);
  const mcade = await ethers.getContractAt(
    TRANSFER_ERC20_ABI,
    ADDRESSES.mcade,
  );
  const pair = await ethers.getContractAt(
    SOLIDLY_PAIR_ABI,
    ADDRESSES.aerodromeMcadePair,
  );
  const pairedBalance = await mcade.balanceOf(ADDRESSES.aerodromeMcadePair);
  await (
    await mcade
      .connect(pairSigner)
      .transfer(sink.address, (pairedBalance * 9n) / 10n)
  ).wait();
  await (await pair.sync()).wait();
  await networkHelpers.stopImpersonatingAccount(ADDRESSES.aerodromeMcadePair);

  return {
    executor,
    operator,
    mcade,
    weth: await ethers.getContractAt(ERC20_ABI, ADDRESSES.weth),
    vaultShares: await ethers.getContractAt(ERC20_ABI, ADDRESSES.mcadeVault),
  };
}

async function solidlyEntryExecutionFixture() {
  const [owner, operator, sink] = await ethers.getSigners();
  const executor = await ethers.deployContract(
    "AtomicIchiMorphoV3Executor",
    [owner.address, operator.address, await solidlyEntryConfiguration()],
    owner,
  );
  await executor.waitForDeployment();

  await networkHelpers.impersonateAccount(ADDRESSES.aerodromeMcadePair);
  await networkHelpers.setBalance(
    ADDRESSES.aerodromeMcadePair,
    ethers.parseEther("1"),
  );
  const pairSigner = await ethers.getSigner(ADDRESSES.aerodromeMcadePair);
  const weth = await ethers.getContractAt(TRANSFER_ERC20_ABI, ADDRESSES.weth);
  const pair = await ethers.getContractAt(
    SOLIDLY_PAIR_ABI,
    ADDRESSES.aerodromeMcadePair,
  );
  const pairedBalance = await weth.balanceOf(ADDRESSES.aerodromeMcadePair);
  await (
    await weth
      .connect(pairSigner)
      .transfer(sink.address, (pairedBalance * 9n) / 10n)
  ).wait();
  await (await pair.sync()).wait();
  await networkHelpers.stopImpersonatingAccount(ADDRESSES.aerodromeMcadePair);

  return {
    executor,
    operator,
    mcade: await ethers.getContractAt(ERC20_ABI, ADDRESSES.mcade),
    weth,
    vaultShares: await ethers.getContractAt(
      ERC20_ABI,
      ADDRESSES.mcadeEntryVault,
    ),
  };
}

describe("AtomicIchiMorphoV3Executor on the Base fork", function () {
  it("binds a reviewed Aerodrome Slipstream route by tick spacing", async function () {
    const [owner, operator] = await ethers.getSigners();
    const executor = await ethers.deployContract(
      "AtomicIchiMorphoV3Executor",
      [owner.address, operator.address, await slipstreamConfiguration()],
      owner,
    );
    await executor.waitForDeployment();

    expect(await executor.exitProtocol()).to.equal(1n);
    expect(await executor.exitRouteKey()).to.equal(100n);
    expect(await executor.exitPool()).to.equal(
      ethers.getAddress(ADDRESSES.aerodromeCbxrpPool),
    );
    expect(await executor.exitRouter()).to.equal(
      ethers.getAddress(ADDRESSES.aerodromeRouter),
    );
  });

  it("binds a reviewed Uniswap Router02 route without adding a deadline ABI", async function () {
    const [owner, operator] = await ethers.getSigners();
    const executor = await ethers.deployContract(
      "AtomicIchiMorphoV3Executor",
      [owner.address, operator.address, await router02Configuration()],
      owner,
    );
    await executor.waitForDeployment();

    expect(await executor.exitProtocol()).to.equal(2n);
    expect(await executor.exitRouteKey()).to.equal(100n);
    expect(await executor.exitRouter()).to.equal(
      ethers.getAddress(ADDRESSES.uniswapRouter02),
    );
  });

  it("binds a reviewed Solidly pair and its stable flag", async function () {
    const [owner, operator] = await ethers.getSigners();
    const executor = await ethers.deployContract(
      "AtomicIchiMorphoV3Executor",
      [owner.address, operator.address, await solidlyConfiguration()],
      owner,
    );
    await executor.waitForDeployment();

    expect(await executor.exitProtocol()).to.equal(3n);
    expect(await executor.exitRouteKey()).to.equal(0n);
    expect(await executor.exitPool()).to.equal(
      ethers.getAddress(ADDRESSES.aerodromeMcadePair),
    );
    expect(await executor.exitRouter()).to.equal(
      ethers.getAddress(ADDRESSES.aerodromeMcadePair),
    );
  });

  it("repays Morpho after a full direct Solidly-pair cycle", async function () {
    const { executor, operator, mcade, weth, vaultShares } =
      await networkHelpers.loadFixture(solidlyExecutionFixture);
    const executorAddress = await executor.getAddress();
    const amount = ethers.parseEther("0.01");
    const deadline = await deadlineAfter();
    const profit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1n, deadline);
    expect(profit).to.be.greaterThan(1n);

    const operatorBefore = await weth.balanceOf(operator.address);
    const morphoBefore = await weth.balanceOf(ADDRESSES.morpho);
    const receipt = await (
      await executor.connect(operator).executeFlash(amount, profit, deadline)
    ).wait();
    expect(receipt.status).to.equal(1);
    console.info(`base-weth-mcade synthetic full-route gas: ${receipt.gasUsed}`);

    expect(await weth.balanceOf(operator.address)).to.equal(
      operatorBefore + profit,
    );
    expect(await weth.balanceOf(ADDRESSES.morpho)).to.equal(morphoBefore);
    expect(await weth.balanceOf(executorAddress)).to.equal(0n);
    expect(await mcade.balanceOf(executorAddress)).to.equal(0n);
    expect(await vaultShares.balanceOf(executorAddress)).to.equal(0n);
    expect(
      await mcade.allowance(executorAddress, ADDRESSES.aerodromeMcadePair),
    ).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
  });

  it("repays paired principal after a full reversible entry-swap cycle", async function () {
    const { executor, operator, mcade, weth, vaultShares } =
      await networkHelpers.loadFixture(solidlyEntryExecutionFixture);
    const executorAddress = await executor.getAddress();
    const amount = ethers.parseEther("0.01");
    const deadline = await deadlineAfter();
    const profit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1n, deadline);
    expect(profit).to.be.greaterThan(1n);

    const operatorBefore = await weth.balanceOf(operator.address);
    const morphoBefore = await weth.balanceOf(ADDRESSES.morpho);
    const receipt = await (
      await executor.connect(operator).executeFlash(amount, profit, deadline)
    ).wait();
    expect(receipt.status).to.equal(1);
    console.info(`base-mcade-weth synthetic full-route gas: ${receipt.gasUsed}`);

    expect(await weth.balanceOf(operator.address)).to.equal(
      operatorBefore + profit,
    );
    expect(await weth.balanceOf(ADDRESSES.morpho)).to.equal(morphoBefore);
    expect(await weth.balanceOf(executorAddress)).to.equal(0n);
    expect(await mcade.balanceOf(executorAddress)).to.equal(0n);
    expect(await vaultShares.balanceOf(executorAddress)).to.equal(0n);
    expect(
      await mcade.allowance(executorAddress, ADDRESSES.aerodromeMcadePair),
    ).to.equal(0n);
    expect(
      await weth.allowance(executorAddress, ADDRESSES.aerodromeMcadePair),
    ).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
  });

  it("repays Morpho and leaves no route balances or allowances", async function () {
    const { executor, operator, usdc, weth, vaultShares } =
      await networkHelpers.loadFixture(deployFixture);
    const executorAddress = await executor.getAddress();
    const amount = USDC("5000");
    const deadline = await deadlineAfter();
    const profit = await executor
      .connect(operator)
      .executeFlash.staticCall(amount, 1n, deadline);
    expect(profit).to.be.greaterThan(1n);

    const morphoBefore = await usdc.balanceOf(ADDRESSES.morpho);
    await (await executor.connect(operator).executeFlash(amount, profit, deadline)).wait();

    expect(await usdc.balanceOf(operator.address)).to.equal(profit);
    expect(await usdc.balanceOf(ADDRESSES.morpho)).to.equal(morphoBefore);
    expect(await usdc.balanceOf(executorAddress)).to.equal(0n);
    expect(await weth.balanceOf(executorAddress)).to.equal(0n);
    expect(await vaultShares.balanceOf(executorAddress)).to.equal(0n);
    expect(await usdc.allowance(executorAddress, ADDRESSES.vault)).to.equal(0n);
    expect(await usdc.allowance(executorAddress, ADDRESSES.morpho)).to.equal(0n);
    expect(await weth.allowance(executorAddress, ADDRESSES.pancakeRouter)).to.equal(0n);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
  });

  it("preserves repayment and cleanup invariants across sampled profitable sizes", async function () {
    const { executor, operator, usdc, weth, vaultShares } =
      await networkHelpers.loadFixture(deployFixture);
    const executorAddress = await executor.getAddress();
    const sampledAmounts = [
      2_013_579_246n,
      2_487_103_555n,
      2_991_774_812n,
      3_466_029_731n,
      3_978_615_204n,
      4_503_287_919n,
      4_982_441_063n,
    ];

    for (const amount of sampledAmounts) {
      const snapshot = await networkHelpers.takeSnapshot();
      const deadline = await deadlineAfter();
      const profit = await executor
        .connect(operator)
        .executeFlash.staticCall(amount, 1n, deadline);
      expect(profit, `amount ${amount}`).to.be.greaterThan(1n);
      await expect(
        executor
          .connect(operator)
          .executeFlash.staticCall(amount, profit + 1n, deadline),
      ).to.revert(ethers);

      const operatorBefore = await usdc.balanceOf(operator.address);
      const morphoBefore = await usdc.balanceOf(ADDRESSES.morpho);
      await (
        await executor.connect(operator).executeFlash(amount, profit, deadline)
      ).wait();

      expect(await usdc.balanceOf(operator.address)).to.equal(
        operatorBefore + profit,
      );
      expect(await usdc.balanceOf(ADDRESSES.morpho)).to.equal(morphoBefore);
      expect(await usdc.balanceOf(executorAddress)).to.equal(0n);
      expect(await weth.balanceOf(executorAddress)).to.equal(0n);
      expect(await vaultShares.balanceOf(executorAddress)).to.equal(0n);
      expect(await usdc.allowance(executorAddress, ADDRESSES.vault)).to.equal(0n);
      expect(await usdc.allowance(executorAddress, ADDRESSES.morpho)).to.equal(0n);
      expect(
        await weth.allowance(executorAddress, ADDRESSES.pancakeRouter),
      ).to.equal(0n);
      expect(await executor.flashPhase()).to.equal(0n);
      expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
      await snapshot.restore();
    }
  });

  it("reverts the whole cycle when the final profit floor is too high", async function () {
    const { executor, operator } = await networkHelpers.loadFixture(deployFixture);
    await expect(
      executor
        .connect(operator)
        .executeFlash(USDC("5000"), USDC("10000"), await deadlineAfter()),
    ).to.revert(ethers);
    expect(await executor.flashPhase()).to.equal(0n);
    expect(await executor.activeRequestHash()).to.equal(ethers.ZeroHash);
  });

  it("rejects a mismatched immutable code identity", async function () {
    const [owner, operator] = await ethers.getSigners();
    const config = await configuration();
    await expect(
      ethers.deployContract(
        "AtomicIchiMorphoV3Executor",
        [
          owner.address,
          operator.address,
          { ...config, expectedExitRouterCodeHash: ethers.ZeroHash },
        ],
        owner,
      ),
    ).to.be.revertedWithCustomError(
      await ethers.getContractFactory("AtomicIchiMorphoV3Executor"),
      "InvalidPool",
    );
  });
});
