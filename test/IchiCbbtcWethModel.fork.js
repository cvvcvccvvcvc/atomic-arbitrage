import { expect } from "chai";
import { Contract, parseEther, parseUnits } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  BASE_CBBTC_WETH_MARKET,
  BASE_WETH_CBBTC_MARKET,
} from "../src/config/markets/baseCbbtcWeth.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";

const { ethers, networkHelpers } = await network.create();
const MORPHO = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";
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
const PANCAKE_QUOTER = "0xb048bbc1ee6b733fffcfb9e9cef7375518e25997";
const PANCAKE_QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns(uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
];
const AERODROME_ROUTER = "0x698cb2b6dd822994581fea6ea4fc755d1363a92f";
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

async function loadMarket(spec, origin) {
  const vaultSnapshot = await loadIchiVaultSnapshot({
    provider: ethers.provider,
    ...spec.vaultSpec,
    blockTag: "latest",
    quoteOrigin: origin,
    includeOracleHistory: false,
  });
  const exitPool = spec.exitPools[0];
  const poolSnapshot = await loadConcentratedLiquiditySnapshot({
    provider: ethers.provider,
    ...exitPool,
    blockTag: vaultSnapshot.blockNumber,
    quoteOrigin: origin,
  });
  return { vaultSnapshot, exitPool, poolSnapshot };
}

async function fixture() {
  const [trader] = await ethers.getSigners();
  const weth = await ethers.getContractAt(
    ERC20_ABI,
    BASE_CBBTC_WETH_MARKET.vaultSpec.token0Address,
    trader,
  );
  const cbbtc = await ethers.getContractAt(
    ERC20_ABI,
    BASE_CBBTC_WETH_MARKET.vaultSpec.token1Address,
    trader,
  );
  await weth.deposit({ value: parseEther("10") });
  await networkHelpers.impersonateAccount(MORPHO);
  await networkHelpers.setBalance(MORPHO, parseEther("1"));
  const morpho = await ethers.getSigner(MORPHO);
  await cbbtc.connect(morpho).transfer(trader.address, parseUnits("1", 8));
  const [token1Market, token0Market] = await Promise.all([
    loadMarket(BASE_CBBTC_WETH_MARKET, trader.address),
    loadMarket(BASE_WETH_CBBTC_MARKET, trader.address),
  ]);
  return { trader, weth, cbbtc, token1Market, token0Market };
}

async function executeImmediateExit({ trader, token, market, depositAmount }) {
  const vault = await ethers.getContractAt(
    VAULT_ABI,
    market.vaultSnapshot.vaultAddress,
    trader,
  );
  const prediction = quoteIchiImmediateExit(
    market.vaultSnapshot,
    depositAmount,
  );
  await token.approve(await vault.getAddress(), depositAmount);
  const deposit0 = prediction.depositTokenIndex === 0 ? depositAmount : 0n;
  const deposit1 = prediction.depositTokenIndex === 1 ? depositAmount : 0n;
  const deposited = parsedEvent(
    vault,
    await (await vault.deposit(deposit0, deposit1, trader.address)).wait(),
    "Deposit",
  );
  const withdrawn = parsedEvent(
    vault,
    await (await vault.withdraw(deposited.args.shares, trader.address)).wait(),
    "Withdraw",
  );
  return { prediction, deposited, withdrawn };
}

describe("Base cbBTC/WETH bidirectional ICHI model on fork", function () {
  this.timeout(300_000);

  it("matches both real single-sided Vault orientations", async function () {
    const state = await networkHelpers.loadFixture(fixture);
    const cases = [
      {
        token: state.cbbtc,
        market: state.token1Market,
        depositAmount: parseUnits("0.05", 8),
      },
      {
        token: state.weth,
        market: state.token0Market,
        depositAmount: parseEther("1"),
      },
    ];

    for (const candidate of cases) {
      const snapshot = await networkHelpers.takeSnapshot();
      const { prediction, deposited, withdrawn } = await executeImmediateExit({
        trader: state.trader,
        ...candidate,
      });
      expect(errorPpm(prediction.shares, deposited.args.shares)).to.be.lessThan(
        1_000n,
      );
      expect(errorPpm(prediction.amount0, withdrawn.args.amount0)).to.be.lessThan(
        1_000n,
      );
      expect(errorPpm(prediction.amount1, withdrawn.args.amount1)).to.be.lessThan(
        1_000n,
      );
      await snapshot.restore();
    }
  });

  it("matches Pancake quotes in both swap directions", async function () {
    const state = await networkHelpers.loadFixture(fixture);
    const pool = state.token1Market.poolSnapshot;
    const quoter = new Contract(PANCAKE_QUOTER, PANCAKE_QUOTER_ABI, ethers.provider);
    const cases = [
      {
        tokenIn: BASE_CBBTC_WETH_MARKET.vaultSpec.token0Address,
        tokenOut: BASE_CBBTC_WETH_MARKET.vaultSpec.token1Address,
        amountIn: parseEther("1"),
      },
      {
        tokenIn: BASE_CBBTC_WETH_MARKET.vaultSpec.token1Address,
        tokenOut: BASE_CBBTC_WETH_MARKET.vaultSpec.token0Address,
        amountIn: parseUnits("0.05", 8),
      },
    ];
    for (const candidate of cases) {
      const local = await quoteConcentratedLiquidityExactInput(
        pool,
        candidate.tokenIn,
        candidate.amountIn,
      );
      const chain = await quoter.quoteExactInputSingle.staticCall({
        ...candidate,
        fee: pool.feePips,
        sqrtPriceLimitX96: 0,
      });
      expect(local.amountOut).to.equal(chain.amountOut);
      expect(local.sqrtPriceX96After).to.equal(chain.sqrtPriceX96After);
    }
  });

  it("matches the selected low-fee Aerodrome route in both directions", async function () {
    const state = await networkHelpers.loadFixture(fixture);
    const spec = BASE_CBBTC_WETH_MARKET.exitPools.find(
      ({ id }) => id === "aerodrome-low-fee",
    );
    const pool = await loadConcentratedLiquiditySnapshot({
      provider: ethers.provider,
      ...spec,
      blockTag: state.token1Market.vaultSnapshot.blockNumber,
      quoteOrigin: state.trader.address,
    });
    const router = new Contract(
      AERODROME_ROUTER,
      AERODROME_ROUTER_ABI,
      state.trader,
    );
    await state.weth.approve(AERODROME_ROUTER, ethers.MaxUint256);
    await state.cbbtc.approve(AERODROME_ROUTER, ethers.MaxUint256);
    const latest = await ethers.provider.getBlock("latest");
    const cases = [
      {
        tokenIn: BASE_CBBTC_WETH_MARKET.vaultSpec.token0Address,
        tokenOut: BASE_CBBTC_WETH_MARKET.vaultSpec.token1Address,
        amountIn: parseEther("1"),
      },
      {
        tokenIn: BASE_CBBTC_WETH_MARKET.vaultSpec.token1Address,
        tokenOut: BASE_CBBTC_WETH_MARKET.vaultSpec.token0Address,
        amountIn: parseUnits("0.05", 8),
      },
    ];
    for (const candidate of cases) {
      const local = await quoteConcentratedLiquidityExactInput(
        pool,
        candidate.tokenIn,
        candidate.amountIn,
      );
      const chain = await router.exactInputSingle.staticCall({
        ...candidate,
        tickSpacing: pool.tickSpacing,
        recipient: state.trader.address,
        deadline: latest.timestamp + 600,
        amountOutMinimum: 0,
        sqrtPriceLimitX96: 0,
      });
      expect(local.amountOut).to.equal(chain);
    }
  });
});
