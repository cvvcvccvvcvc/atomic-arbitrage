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

const USDC = (value) => ethers.parseUnits(value, 6);
const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
  "function transfer(address recipient, uint256 amount) returns (bool)",
];
const VAULT_STATE_ABI = [
  ...ERC20_ABI,
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
];
const PANCAKE_STATE_ABI = [
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
];

describe("AtomicIchiPancakeExecutor on a negative Base state", function () {
  it("reverts the complete cycle when even zero surplus cannot be returned", async function () {
    const [owner, operator] = await ethers.getSigners();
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
    await networkHelpers.setBalance(
      ADDRESSES.usdcHolder,
      ethers.parseEther("1"),
    );
    const holder = await ethers.getSigner(ADDRESSES.usdcHolder);
    await usdc.connect(holder).transfer(operator.address, USDC("6000"));

    const executor = await ethers.deployContract(
      "AtomicIchiPancakeExecutor",
      [owner.address, operator.address],
      owner,
    );
    await executor.waitForDeployment();
    await usdc.connect(operator).approve(await executor.getAddress(), USDC("5000"));
    const latest = await ethers.provider.getBlock("latest");
    const stateBefore = {
      operator: await usdc.balanceOf(operator.address),
      executor: await usdc.balanceOf(await executor.getAddress()),
      executorWeth: await weth.balanceOf(await executor.getAddress()),
      executorShares: await vaultState.balanceOf(await executor.getAddress()),
      vaultTotals: [...(await vaultState.getTotalAmounts())],
      pancakeSlot0: [...(await pancakeState.slot0())],
      pancakeLiquidity: await pancakeState.liquidity(),
    };
    const calldata = executor.interface.encodeFunctionData("execute", [
      USDC("5000"),
      0,
      BigInt(latest.timestamp + 600),
    ]);
    const trace = await ethers.provider.send("debug_traceCall", [
      {
        from: operator.address,
        to: await executor.getAddress(),
        data: calldata,
      },
      "latest",
      { disableMemory: true, disableStorage: true, disableStack: true },
    ]);
    expect(trace.failed).to.equal(true);
    expect(BigInt(trace.gas)).to.be.lessThan(1_000_000n);
    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: "negative",
          revertedZeroProfitGasUsed: String(trace.gas),
        }),
      );
    }

    const blockBeforeRevert = await ethers.provider.getBlockNumber();
    await expect(
      executor
        .connect(operator)
        .execute(USDC("5000"), 0, BigInt(latest.timestamp + 600), {
          gasLimit: 1_500_000,
        }),
    ).to.revert(ethers);
    expect(await ethers.provider.getBlockNumber()).to.equal(
      blockBeforeRevert + 1,
    );
    const stateAfter = {
      operator: await usdc.balanceOf(operator.address),
      executor: await usdc.balanceOf(await executor.getAddress()),
      executorWeth: await weth.balanceOf(await executor.getAddress()),
      executorShares: await vaultState.balanceOf(await executor.getAddress()),
      vaultTotals: [...(await vaultState.getTotalAmounts())],
      pancakeSlot0: [...(await pancakeState.slot0())],
      pancakeLiquidity: await pancakeState.liquidity(),
    };
    expect(stateAfter).to.deep.equal(stateBefore);
  });
});
