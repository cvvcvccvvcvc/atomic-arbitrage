import { expect } from "chai";
import { Contract, JsonRpcProvider, parseEther } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  BASE_USDC_WETH_MARKET,
  BASE_WETH_USDC_MARKET,
} from "../src/config/markets/baseWethUsdc.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";
import { planLocalIchiExitCandidate } from "../src/app/services/planLocalIchiPancakeCandidate.js";

const { ethers } = await network.create();
const FORK_BLOCK = 51_130_466;
const ERC20_ABI = [
  "function deposit() payable",
  "function approve(address spender, uint256 amount) returns(bool)",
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

describe("Base WETH/USDC inverse ICHI model on fork", function () {
  it("matches the real token0 Vault and Pancake exit", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_WETH_USDC_MARKET;
    const weth = await ethers.getContractAt(ERC20_ABI, spec.vaultSpec.token0Address);
    const vault = await ethers.getContractAt(VAULT_ABI, spec.vaultSpec.vaultAddress);
    await weth.deposit({ value: parseEther("10") });
    const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
      staticNetwork: true,
      batchMaxCount: 1,
    });

    const snapshot = await loadIchiVaultSnapshot({
      provider: upstream,
      ...spec.vaultSpec,
      blockTag: FORK_BLOCK,
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    const poolSnapshots = await Promise.all(
      spec.exitPools.map((pool) =>
        loadConcentratedLiquiditySnapshot({
          provider: upstream,
          ...pool,
          blockTag: snapshot.blockNumber,
          quoteOrigin: trader.address,
        }),
      ),
    );
    expect(poolSnapshots.map(({ feePips }) => feePips)).to.deep.equal([100, 80]);

    const depositAmount = parseEther("5");
    const prediction = quoteIchiImmediateExit(snapshot, depositAmount);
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

    const pancake = poolSnapshots[0];
    const local = await quoteConcentratedLiquidityExactInput(
      pancake,
      spec.vaultSpec.token1Address,
      withdrawn.args.amount1,
    );
    const quoter = new Contract(PANCAKE_QUOTER, PANCAKE_QUOTER_ABI, ethers.provider);
    const chain = await quoter.quoteExactInputSingle.staticCall({
      tokenIn: spec.vaultSpec.token1Address,
      tokenOut: spec.vaultSpec.token0Address,
      amountIn: withdrawn.args.amount1,
      fee: pancake.feePips,
      sqrtPriceLimitX96: 0,
    });
    expect(local.amountOut).to.equal(chain.amountOut);
    expect(local.sqrtPriceX96After).to.equal(chain.sqrtPriceX96After);
    upstream.destroy();
  });

  it("loads the opposite USDC-deposit descriptor on the same pools", async function () {
    const [trader] = await ethers.getSigners();
    const spec = BASE_USDC_WETH_MARKET;
    const snapshot = await loadIchiVaultSnapshot({
      provider: ethers.provider,
      ...spec.vaultSpec,
      blockTag: "latest",
      quoteOrigin: trader.address,
      includeOracleHistory: false,
    });
    expect(snapshot.depositTokenIndex).to.equal(1);
    expect(snapshot.token0.toLowerCase()).to.equal(
      BASE_WETH_USDC_MARKET.vaultSpec.token0Address.toLowerCase(),
    );
    expect(snapshot.token1.toLowerCase()).to.equal(
      BASE_WETH_USDC_MARKET.vaultSpec.token1Address.toLowerCase(),
    );
    const exit = await loadConcentratedLiquiditySnapshot({
      provider: ethers.provider,
      ...spec.exitPools[0],
      blockTag: snapshot.blockNumber,
      quoteOrigin: trader.address,
    });
    const immediate = quoteIchiImmediateExit(snapshot, 5_000_000_000n);
    const quote = await quoteConcentratedLiquidityExactInput(
      exit,
      spec.vaultSpec.token0Address,
      immediate.amount0,
    );
    expect(quote.amountOut).to.be.greaterThan(0n);
  });

  it("bounds the WETH search to loaded Aerodrome liquidity", async function () {
    const spec = BASE_WETH_USDC_MARKET;
    const blockTag = 51_313_990;
    const upstream = new JsonRpcProvider(process.env.BASE_RPC_URL, 8453, {
      staticNetwork: true,
      batchMaxCount: 1,
    });
    try {
      const vaultSnapshot = await loadIchiVaultSnapshot({
        provider: upstream,
        ...spec.vaultSpec,
        blockTag,
        includeOracleHistory: false,
      });
      const poolSpec = spec.exitPools.find(({ id }) => id === "aerodrome-0.8bp");
      const poolSnapshot = await loadConcentratedLiquiditySnapshot({
        provider: upstream,
        ...poolSpec,
        blockTag,
      });
      const marketView = {
        vaultSnapshot,
        pools: [{ id: poolSpec.id, ...poolSnapshot }],
        quoteExactInput: (_poolId, tokenIn, amountIn) =>
          quoteConcentratedLiquidityExactInput(poolSnapshot, tokenIn, amountIn),
      };
      const plan = await planLocalIchiExitCandidate({
        marketView,
        depositTokenIndex: spec.vaultSpec.expectedDepositTokenIndex,
        minimumDeposit: spec.sizing.minimumDeposit,
        maximumDeposit: spec.sizing.maximumDeposit,
        depositResolution: spec.sizing.depositResolution,
        fixedCostDepositToken: spec.conservativeCost.amount,
        proportionalCostBps: 0,
        poolId: poolSpec.id,
        quoteCapacityFromError: (error) =>
          error?.name === "IncompleteTickSnapshot"
            ? error.maximumAmountIn
            : null,
      });
      expect(plan.quoteCapacityLimited).to.equal(true);
      expect(plan.effectiveMaximumDepositBaseUnits).to.be.lessThan(
        spec.sizing.maximumDeposit,
      );
      expect(plan.candidate.amount).to.equal(spec.sizing.minimumDeposit);
    } finally {
      upstream.destroy();
    }
  });
});
