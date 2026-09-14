import { expect } from "chai";
import { Contract } from "ethers";
import { network } from "hardhat";

import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { BASE_WETH_MCADE_MARKET } from "../src/config/markets/baseWethMcade.js";
import { quoteConstantProductExactInput } from "../src/domain/constantProduct.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";

const { ethers } = await network.create();
const MORPHO = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";
const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns(bool)",
  "function balanceOf(address account) view returns(uint256)",
  "function transfer(address recipient, uint256 amount) returns(bool)",
];
const VAULT_ABI = [
  "function deposit(uint256 amount0, uint256 amount1, address receiver) returns(uint256 shares)",
  "function withdraw(uint256 shares, address receiver) returns(uint256 amount0, uint256 amount1)",
  "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
  "event Withdraw(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
];
const POOL_ABI = [
  "function getAmountOut(uint256 amountIn, address tokenIn) view returns(uint256)",
];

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

function errorPpm(predicted, actual) {
  if (actual === 0n) return predicted === 0n ? 0n : 1_000_000n;
  const difference = predicted >= actual ? predicted - actual : actual - predicted;
  return (difference * 1_000_000n) / actual;
}

describe("Base WETH/MCADE ICHI and Aerodrome Classic model on fork", function () {
  this.timeout(300_000);

  it("matches a real Vault cycle and exact Aerodrome volatile output", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_WETH_MCADE_MARKET;
    const amount = 1_000_000_000_000_000_000n;
    const weth = await ethers.getContractAt(ERC20_ABI, spec.vaultSpec.token0Address, trader);
    const vault = await ethers.getContractAt(VAULT_ABI, spec.vaultSpec.vaultAddress, trader);
    expect(await weth.balanceOf(MORPHO)).to.be.greaterThan(amount);
    await ethers.provider.send("hardhat_setBalance", [MORPHO, "0xDE0B6B3A7640000"]);
    await ethers.provider.send("hardhat_impersonateAccount", [MORPHO]);
    await (await weth.connect(await ethers.getSigner(MORPHO)).transfer(trader.address, amount)).wait();

    const vaultSnapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...spec.vaultSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    const prediction = quoteIchiImmediateExit(vaultSnapshot, amount);
    await weth.approve(await vault.getAddress(), amount);
    const deposited = parsedEvent(
      vault,
      await (await vault.deposit(amount, 0n, trader.address)).wait(),
      "Deposit",
    );
    const withdrawn = parsedEvent(
      vault,
      await (await vault.withdraw(deposited.args.shares, trader.address)).wait(),
      "Withdraw",
    );
    expect(errorPpm(prediction.shares, deposited.args.shares)).to.be.lessThan(1_000n);
    expect(errorPpm(prediction.amount0, withdrawn.args.amount0)).to.be.lessThan(1_000n);
    expect(errorPpm(prediction.amount1, withdrawn.args.amount1)).to.be.lessThan(1_000n);

    const exitSpec = spec.exitPools[0];
    const snapshot = await loadConstantProductSnapshot({
      provider: ethers.provider,
      ...exitSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
    });
    const local = quoteConstantProductExactInput(
      snapshot,
      spec.vaultSpec.token1Address,
      withdrawn.args.amount1,
    );
    const pool = new Contract(exitSpec.poolAddress, POOL_ABI, ethers.provider);
    const chain = await pool.getAmountOut(
      withdrawn.args.amount1,
      spec.vaultSpec.token1Address,
    );
    expect(snapshot.feePips).to.equal(3_000);
    expect(local.amountOut).to.equal(chain);
  });
});
