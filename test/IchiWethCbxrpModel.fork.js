import { expect } from "chai";
import { Contract, parseEther, parseUnits } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  BASE_CBXRP_WETH_MARKET,
  BASE_WETH_CBXRP_MARKET,
} from "../src/config/markets/baseWethCbxrp.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";

const { ethers } = await network.create();
const MORPHO = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";
const AERODROME_ROUTER = "0x698cb2b6dd822994581fea6ea4fc755d1363a92f";
const ERC20_ABI = [
  "function deposit() payable",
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
const AERODROME_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns(uint256 amountOut)",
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

describe("Base WETH/cbXRP ICHI model on fork", function () {
  this.timeout(300_000);

  it("matches the token0 Vault cycle and selected Aerodrome exit", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_WETH_CBXRP_MARKET;
    const weth = await ethers.getContractAt(
      ERC20_ABI,
      spec.vaultSpec.token0Address,
      trader,
    );
    const cbxrp = await ethers.getContractAt(
      ERC20_ABI,
      spec.vaultSpec.token1Address,
      trader,
    );
    const vault = await ethers.getContractAt(
      VAULT_ABI,
      spec.vaultSpec.vaultAddress,
      trader,
    );
    expect(await weth.balanceOf(MORPHO)).to.be.greaterThan(
      spec.sizing.maximumDeposit,
    );

    const depositAmount = parseEther("5");
    await weth.deposit({ value: depositAmount });
    const vaultSnapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...spec.vaultSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    const prediction = quoteIchiImmediateExit(vaultSnapshot, depositAmount);
    await weth.approve(await vault.getAddress(), depositAmount);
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

    await cbxrp.approve(AERODROME_ROUTER, ethers.MaxUint256);
    const exitPool = spec.exitPools[0];
    const poolSnapshot = await loadConcentratedLiquiditySnapshot({
      provider: ethers.provider,
      ...exitPool,
      blockTag: "latest",
      quoteOrigin: trader.address,
    });
    const local = await quoteConcentratedLiquidityExactInput(
      poolSnapshot,
      spec.vaultSpec.token1Address,
      withdrawn.args.amount1,
    );
    const router = new Contract(
      AERODROME_ROUTER,
      AERODROME_ROUTER_ABI,
      trader,
    );
    const latest = await ethers.provider.getBlock("latest");
    const chain = await router.exactInputSingle.staticCall({
      tokenIn: spec.vaultSpec.token1Address,
      tokenOut: spec.vaultSpec.token0Address,
      tickSpacing: poolSnapshot.tickSpacing,
      recipient: trader.address,
      deadline: latest.timestamp + 600,
      amountIn: withdrawn.args.amount1,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    });
    expect(local.amountOut).to.equal(chain);
  });

  it("matches the opposite cbXRP-deposit Vault and Aerodrome exit", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_CBXRP_WETH_MARKET;
    const weth = await ethers.getContractAt(
      ERC20_ABI,
      spec.vaultSpec.token0Address,
      trader,
    );
    const cbxrp = await ethers.getContractAt(
      ERC20_ABI,
      spec.vaultSpec.token1Address,
      trader,
    );
    const vault = await ethers.getContractAt(
      VAULT_ABI,
      spec.vaultSpec.vaultAddress,
      trader,
    );
    expect(await cbxrp.balanceOf(MORPHO)).to.be.greaterThan(
      spec.sizing.maximumDeposit,
    );

    const depositAmount = parseUnits("1000", 6);
    await ethers.provider.send("hardhat_setBalance", [
      MORPHO,
      "0xDE0B6B3A7640000",
    ]);
    await ethers.provider.send("hardhat_impersonateAccount", [MORPHO]);
    const morpho = await ethers.getSigner(MORPHO);
    await (await cbxrp.connect(morpho).transfer(trader.address, depositAmount)).wait();

    const vaultSnapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...spec.vaultSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    const prediction = quoteIchiImmediateExit(vaultSnapshot, depositAmount);
    await cbxrp.approve(await vault.getAddress(), depositAmount);
    const deposited = parsedEvent(
      vault,
      await (await vault.deposit(0, depositAmount, trader.address)).wait(),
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

    await weth.approve(AERODROME_ROUTER, ethers.MaxUint256);
    const exitPool = spec.exitPools[0];
    const poolSnapshot = await loadConcentratedLiquiditySnapshot({
      provider: ethers.provider,
      ...exitPool,
      blockTag: "latest",
      quoteOrigin: trader.address,
    });
    const local = await quoteConcentratedLiquidityExactInput(
      poolSnapshot,
      spec.vaultSpec.token0Address,
      withdrawn.args.amount0,
    );
    const router = new Contract(
      AERODROME_ROUTER,
      AERODROME_ROUTER_ABI,
      trader,
    );
    const latest = await ethers.provider.getBlock("latest");
    const chain = await router.exactInputSingle.staticCall({
      tokenIn: spec.vaultSpec.token0Address,
      tokenOut: spec.vaultSpec.token1Address,
      tickSpacing: poolSnapshot.tickSpacing,
      recipient: trader.address,
      deadline: latest.timestamp + 600,
      amountIn: withdrawn.args.amount0,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    });
    expect(local.amountOut).to.equal(chain);
  });
});
