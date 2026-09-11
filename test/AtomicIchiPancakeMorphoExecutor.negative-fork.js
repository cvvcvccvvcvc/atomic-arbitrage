import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

const ADDRESSES = Object.freeze({
  vault: "0x0c9be6df4e114d5cb04cbb934172be1fcc5526c6",
  usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  weth: "0x4200000000000000000000000000000000000006",
  morpho: "0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb",
  pancakePool: "0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38",
});

const USDC = (value) => ethers.parseUnits(value, 6);
const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
];
const VAULT_STATE_ABI = [
  ...ERC20_ABI,
  "function getTotalAmounts() view returns (uint256 total0, uint256 total1)",
];
const PANCAKE_STATE_ABI = [
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)",
];

describe("AtomicIchiPancakeMorphoExecutor on a negative Base state", function () {
  it("reverts the flash-funded cycle without moving lender or market balances", async function () {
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
    const executor = await ethers.deployContract(
      "AtomicIchiPancakeMorphoExecutor",
      [owner.address, operator.address],
      owner,
    );
    await executor.waitForDeployment();
    const executorAddress = await executor.getAddress();
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest.timestamp + 600);
    const stateBefore = {
      morpho: await usdc.balanceOf(ADDRESSES.morpho),
      operator: await usdc.balanceOf(operator.address),
      executor: await usdc.balanceOf(executorAddress),
      executorWeth: await weth.balanceOf(executorAddress),
      executorShares: await vaultState.balanceOf(executorAddress),
      vaultTotals: [...(await vaultState.getTotalAmounts())],
      pancakeSlot0: [...(await pancakeState.slot0())],
      pancakeLiquidity: await pancakeState.liquidity(),
    };
    const calldata = executor.interface.encodeFunctionData("executeFlash", [
      USDC("5000"),
      0,
      deadline,
    ]);
    const trace = await ethers.provider.send("debug_traceCall", [
      { from: operator.address, to: executorAddress, data: calldata },
      "latest",
      { disableMemory: true, disableStorage: true, disableStack: true },
    ]);

    expect(trace.failed).to.equal(true);
    expect(BigInt(trace.gas)).to.be.lessThan(1_200_000n);
    if (process.env.REPORT_FORK_METRICS === "1") {
      console.log(
        JSON.stringify({
          forkCase: "negative",
          funding: "morpho",
          revertedZeroProfitGasUsed: String(trace.gas),
        }),
      );
    }

    const blockBeforeRevert = await ethers.provider.getBlockNumber();
    await expect(
      executor.connect(operator).executeFlash(USDC("5000"), 0, deadline, {
        gasLimit: 1_700_000,
      }),
    ).to.revert(ethers);
    expect(await ethers.provider.getBlockNumber()).to.equal(
      blockBeforeRevert + 1,
    );
    const stateAfter = {
      morpho: await usdc.balanceOf(ADDRESSES.morpho),
      operator: await usdc.balanceOf(operator.address),
      executor: await usdc.balanceOf(executorAddress),
      executorWeth: await weth.balanceOf(executorAddress),
      executorShares: await vaultState.balanceOf(executorAddress),
      vaultTotals: [...(await vaultState.getTotalAmounts())],
      pancakeSlot0: [...(await pancakeState.slot0())],
      pancakeLiquidity: await pancakeState.liquidity(),
    };
    expect(stateAfter).to.deep.equal(stateBefore);
    expect(await usdc.allowance(executorAddress, ADDRESSES.morpho)).to.equal(0n);
  });
});
