import { expect } from "chai";
import { Contract, parseEther } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";
import { BASE_USDC_DAI_MARKET } from "../src/config/markets/baseUsdcDai.js";
import { BASE_WETH_BNKR_MARKET } from "../src/config/markets/baseWethBnkr.js";
import { BASE_WETH_FACY_MARKET } from "../src/config/markets/baseWethFacy.js";
import { BASE_WETH_WEETH_MARKET } from "../src/config/markets/baseWethWeeth.js";
import { BASE_WETH_WOLF_MARKET } from "../src/config/markets/baseWethWolf.js";

const { ethers } = await network.create();
const MORPHO = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";
const WETH = "0x4200000000000000000000000000000000000006";
const PANCAKE_QUOTER = "0xb048bbc1ee6b733fffcfb9e9cef7375518e25997";
const UNISWAP_QUOTER = "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a";
const AERODROME_ROUTER = "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5";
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
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns(uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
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

async function fundDepositToken({ trader, token, amount }) {
  if ((await token.getAddress()).toLowerCase() === WETH.toLowerCase()) {
    await (await token.deposit({ value: amount })).wait();
    return;
  }
  expect(await token.balanceOf(MORPHO)).to.be.greaterThan(amount);
  await ethers.provider.send("hardhat_setBalance", [
    MORPHO,
    "0xDE0B6B3A7640000",
  ]);
  await ethers.provider.send("hardhat_impersonateAccount", [MORPHO]);
  await (
    await token.connect(await ethers.getSigner(MORPHO)).transfer(trader.address, amount)
  ).wait();
}

async function exactExitQuote({
  trader,
  pool,
  tokenIn,
  tokenOut,
  amountIn,
}) {
  if (pool.protocol === "aerodrome-slipstream") {
    const token = await ethers.getContractAt(ERC20_ABI, tokenIn, trader);
    await (await token.approve(AERODROME_ROUTER, amountIn)).wait();
    const router = new Contract(
      AERODROME_ROUTER,
      AERODROME_ROUTER_ABI,
      trader,
    );
    const latest = await ethers.provider.getBlock("latest");
    return router.exactInputSingle.staticCall({
      tokenIn,
      tokenOut,
      tickSpacing: pool.tickSpacing,
      recipient: trader.address,
      deadline: latest.timestamp + 600,
      amountIn,
      amountOutMinimum: 0,
      sqrtPriceLimitX96: 0,
    });
  }
  const quoterAddress =
    pool.protocol === "pancake-v3" ? PANCAKE_QUOTER : UNISWAP_QUOTER;
  const quoter = new Contract(quoterAddress, QUOTER_ABI, ethers.provider);
  const quoted = await quoter.quoteExactInputSingle.staticCall({
    tokenIn,
    tokenOut,
    amountIn,
    fee: pool.feePips,
    sqrtPriceLimitX96: 0,
  });
  return quoted.amountOut;
}

async function assertVaultCycleAndExit(spec, depositAmount) {
  const [trader] = await ethers.getSigners();
  const depositTokenIndex = spec.vaultSpec.expectedDepositTokenIndex;
  const pairedTokenIndex = 1 - depositTokenIndex;
  const tokens = [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address];
  const depositToken = await ethers.getContractAt(
    ERC20_ABI,
    tokens[depositTokenIndex],
    trader,
  );
  const vault = await ethers.getContractAt(
    VAULT_ABI,
    spec.vaultSpec.vaultAddress,
    trader,
  );
  await fundDepositToken({ trader, token: depositToken, amount: depositAmount });

  const vaultSnapshot = await loadIchiVaultSnapshot({
    provider: ethers.provider,
    ...spec.vaultSpec,
    blockTag: "latest",
    quoteOrigin: trader.address,
    includeOracleHistory: false,
  });
  const prediction = quoteIchiImmediateExit(vaultSnapshot, depositAmount);
  await (await depositToken.approve(await vault.getAddress(), depositAmount)).wait();
  const depositAmounts = [0n, 0n];
  depositAmounts[depositTokenIndex] = depositAmount;
  const deposited = parsedEvent(
    vault,
    await (await vault.deposit(...depositAmounts, trader.address)).wait(),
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

  const withdrawnAmounts = [withdrawn.args.amount0, withdrawn.args.amount1];
  const pool = await loadConcentratedLiquiditySnapshot({
    provider: ethers.provider,
    ...spec.exitPools[0],
    blockTag: "latest",
    quoteOrigin: trader.address,
  });
  const amountIn = withdrawnAmounts[pairedTokenIndex];
  expect(amountIn).to.be.greaterThan(0n);
  const local = await quoteConcentratedLiquidityExactInput(
    pool,
    tokens[pairedTokenIndex],
    amountIn,
  );
  const chain = await exactExitQuote({
    trader,
    pool,
    tokenIn: tokens[pairedTokenIndex],
    tokenOut: tokens[depositTokenIndex],
    amountIn,
  });
  expect(local.amountOut).to.equal(chain);
}

describe("Base five-market expansion batch on fork", function () {
  this.timeout(300_000);

  const cases = [
    ["USDC/DAI", BASE_USDC_DAI_MARKET, 1_000_000_000n],
    ["WETH/weETH", BASE_WETH_WEETH_MARKET, parseEther("0.5")],
    ["WETH/WOLF", BASE_WETH_WOLF_MARKET, parseEther("0.5")],
    ["WETH/BNKR", BASE_WETH_BNKR_MARKET, parseEther("0.5")],
    ["WETH/FACY", BASE_WETH_FACY_MARKET, parseEther("0.5")],
  ];

  for (const [label, spec, amount] of cases) {
    it(`matches the real ${label} Vault cycle and selected exit`, async function () {
      await assertVaultCycleAndExit(spec, amount);
    });
  }
});
