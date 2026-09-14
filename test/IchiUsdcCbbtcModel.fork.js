import { expect } from "chai";
import { Contract } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { BASE_USDC_CBBTC_MARKET } from "../src/config/markets/baseUsdcCbbtc.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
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
const PANCAKE_QUOTER = "0xb048bbc1ee6b733fffcfb9e9cef7375518e25997";
const PANCAKE_QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns(uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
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

describe("Base USDC/cbBTC ICHI model on fork", function () {
  this.timeout(300_000);

  it("matches the token0 Vault cycle and selected Pancake exit", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_USDC_CBBTC_MARKET;
    const usdc = await ethers.getContractAt(
      ERC20_ABI,
      spec.vaultSpec.token0Address,
      trader,
    );
    const vault = await ethers.getContractAt(
      VAULT_ABI,
      spec.vaultSpec.vaultAddress,
      trader,
    );
    expect(await usdc.balanceOf(MORPHO)).to.be.greaterThan(
      spec.sizing.maximumDeposit,
    );

    const depositAmount = 5_000_000_000n;
    await ethers.provider.send("hardhat_setBalance", [
      MORPHO,
      "0xDE0B6B3A7640000",
    ]);
    await ethers.provider.send("hardhat_impersonateAccount", [MORPHO]);
    const morpho = await ethers.getSigner(MORPHO);
    await (await usdc.connect(morpho).transfer(trader.address, depositAmount)).wait();

    const vaultSnapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...spec.vaultSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    const prediction = quoteIchiImmediateExit(vaultSnapshot, depositAmount);
    await usdc.approve(await vault.getAddress(), depositAmount);
    const deposited = parsedEvent(
      vault,
      await (await vault.deposit(depositAmount, 0, trader.address)).wait(),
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

    const pancake = await loadConcentratedLiquiditySnapshot({
      provider: ethers.provider,
      ...spec.exitPools[0],
      blockTag: "latest",
      quoteOrigin: trader.address,
    });
    const local = await quoteConcentratedLiquidityExactInput(
      pancake,
      spec.vaultSpec.token1Address,
      withdrawn.args.amount1,
    );
    const quoter = new Contract(
      PANCAKE_QUOTER,
      PANCAKE_QUOTER_ABI,
      ethers.provider,
    );
    const chain = await quoter.quoteExactInputSingle.staticCall({
      tokenIn: spec.vaultSpec.token1Address,
      tokenOut: spec.vaultSpec.token0Address,
      amountIn: withdrawn.args.amount1,
      fee: pancake.feePips,
      sqrtPriceLimitX96: 0,
    });
    expect(pancake.feePips).to.equal(100);
    expect(local.amountOut).to.equal(chain.amountOut);
    expect(local.sqrtPriceX96After).to.equal(chain.sqrtPriceX96After);
  });
});
