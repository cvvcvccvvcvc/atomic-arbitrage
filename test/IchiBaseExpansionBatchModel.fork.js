import { expect } from "chai";
import { Contract, MaxUint256, parseEther } from "ethers";
import { network } from "hardhat";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { quoteConcentratedLiquidityExactInput } from "../src/domain/concentratedLiquidity.js";
import { loadConstantProductSnapshot } from "../src/adapters/evm/loadConstantProductSnapshot.js";
import { quoteConstantProductExactInput } from "../src/domain/constantProduct.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import { loadStandardV3IchiVaultSnapshot } from "../src/adapters/evm/loadStandardV3IchiVaultSnapshot.js";
import { quoteIchiImmediateExit } from "../src/domain/ichiImmediateExit.js";
import {
  exactInputRoutes,
  quoteExactInputRoute,
} from "../src/domain/exactInputRoute.js";
import { BASE_USDC_DAI_MARKET } from "../src/config/markets/baseUsdcDai.js";
import {
  BASE_BNKR_WETH_MARKET,
  BASE_WETH_BNKR_MARKET,
} from "../src/config/markets/baseWethBnkr.js";
import {
  BASE_FACY_WETH_MARKET,
  BASE_WETH_FACY_MARKET,
} from "../src/config/markets/baseWethFacy.js";
import { BASE_WETH_WEETH_MARKET } from "../src/config/markets/baseWethWeeth.js";
import { BASE_WETH_WOLF_MARKET } from "../src/config/markets/baseWethWolf.js";
import { BASE_USDC_KIBBLE_MARKET } from "../src/config/markets/baseUsdcKibble.js";
import { BASE_CBBTC_KIBBLE_MARKET } from "../src/config/markets/baseCbbtcKibble.js";
import { BASE_USDC_WTCOIN_MARKET } from "../src/config/markets/baseUsdcWtcoin.js";
import {
  BASE_CBLTC_WETH_MARKET,
  BASE_WETH_CBLTC_MARKET,
} from "../src/config/markets/baseWethCbltc.js";
import { BASE_WETH_TIBBIR_MARKET } from "../src/config/markets/baseWethTibbir.js";
import {
  BASE_VIRTUAL_WETH_MARKET,
  BASE_WETH_VIRTUAL_MARKET,
} from "../src/config/markets/baseWethVirtual.js";
import { BASE_VIRTUAL_CEO_MARKET } from "../src/config/markets/baseVirtualCeo.js";
import { BASE_USDC_MRDN_MARKET } from "../src/config/markets/baseUsdcMrdn.js";
import { BASE_WETH_CBADA_MARKET } from "../src/config/markets/baseWethCbada.js";
import { BASE_WETH_DEXTF_MARKET } from "../src/config/markets/baseWethDextf.js";
import { BASE_VVV_USDC_MARKET } from "../src/config/markets/baseUsdcVvv.js";
import { BASE_WMTX_WETH_MARKET } from "../src/config/markets/baseWethWmtx.js";
import { BASE_EURC_WETH_MARKET } from "../src/config/markets/baseWethEurc.js";
import { BASE_KTA_WETH_MARKET } from "../src/config/markets/baseWethKta.js";
import { BASE_WSTETH_WETH_MARKET } from "../src/config/markets/baseWethWsteth.js";
import { BASE_CBDOGE_WETH_MARKET } from "../src/config/markets/baseWethCbdoge.js";
import {
  BASE_TREBLE_USDC_WETH_MARKET,
  BASE_TREBLE_WETH_USDC_MARKET,
} from "../src/config/markets/baseTrebleWethUsdc.js";
import { BASE_WETH_AIXBT_MARKET } from "../src/config/markets/baseWethAixbt.js";
import { BASE_WETH_USDC_QUICKSWAP_MARKET } from "../src/config/markets/baseWethUsdcQuickswap.js";
import { BASE_WETH_DEGEN_MARKET } from "../src/config/markets/baseWethDegen.js";
import { BASE_USDC_WTCOIN_AERODROME_V2_MARKET } from "../src/config/markets/baseUsdcWtcoinAerodromeV2.js";

const { ethers, networkHelpers } = await network.create();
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
const HYDREX_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn, address tokenOut, address deployer, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 limitSqrtPrice)) payable returns(uint256 amountOut)",
];
const CONSTANT_PRODUCT_POOL_ABI = [
  "function getAmountOut(uint256 amountIn, address tokenIn) view returns(uint256)",
  "function getReserves() view returns(uint112 reserve0, uint112 reserve1, uint32 timestamp)",
  "function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes data)",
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
  if (pool.model === "volatile-constant-product") {
    if (pool.poolStyle === "uniswap-v2") {
      const input = await ethers.getContractAt(ERC20_ABI, tokenIn, trader);
      const output = await ethers.getContractAt(ERC20_ABI, tokenOut, trader);
      const pair = new Contract(
        pool.poolAddress,
        CONSTANT_PRODUCT_POOL_ABI,
        trader,
      );
      const beforeInput = await input.balanceOf(pool.poolAddress);
      const beforeOutput = await output.balanceOf(trader.address);
      await (await input.transfer(pool.poolAddress, amountIn)).wait();
      const receivedInput =
        (await input.balanceOf(pool.poolAddress)) - beforeInput;
      const untaxed = quoteConstantProductExactInput(
        { ...pool, inputTransferFeeToken: null, inputTransferFeePips: 0 },
        tokenIn,
        receivedInput,
      );
      const zeroForOne =
        tokenIn.toLowerCase() === pool.token0.address.toLowerCase();
      await (
        await pair.swap(
          zeroForOne ? 0n : untaxed.amountOut,
          zeroForOne ? untaxed.amountOut : 0n,
          trader.address,
          "0x",
        )
      ).wait();
      return (await output.balanceOf(trader.address)) - beforeOutput;
    }
    const contract = new Contract(
      pool.poolAddress,
      CONSTANT_PRODUCT_POOL_ABI,
      ethers.provider,
    );
    return contract.getAmountOut(amountIn, tokenIn);
  }
  if (pool.protocol === "aerodrome-slipstream") {
    const routerAddress = pool.routerAddress ?? AERODROME_ROUTER;
    const router = new Contract(
      routerAddress,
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
  if (pool.protocol === "hydrex-algebra") {
    const router = new Contract(
      pool.routerAddress,
      HYDREX_ROUTER_ABI,
      trader,
    );
    const latest = await ethers.provider.getBlock("latest");
    return router.exactInputSingle.staticCall({
      tokenIn,
      tokenOut,
      deployer: ethers.ZeroAddress,
      recipient: trader.address,
      deadline: latest.timestamp + 600,
      amountIn,
      amountOutMinimum: 0,
      limitSqrtPrice: 0,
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

  const loadVaultSnapshot = spec.vaultSpec.sourceModel
    ? loadStandardV3IchiVaultSnapshot
    : loadIchiVaultSnapshot;
  const vaultSnapshot = await loadVaultSnapshot({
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
  const amountIn = withdrawnAmounts[pairedTokenIndex];
  expect(amountIn).to.be.greaterThan(0n);
  const configuredRoutes =
    spec.exitRoutes ??
    spec.exitPools.map((pool) => ({
      id: pool.id,
      poolIds: [pool.id],
      tokenPath: [tokens[pairedTokenIndex], tokens[depositTokenIndex]],
    }));
  const specsById = new Map(spec.exitPools.map((pool) => [pool.id, pool]));

  const needsIntermediateWeth = configuredRoutes.some((route) =>
    route.tokenPath?.slice(1, -1).some((token) => token.toLowerCase() === WETH.toLowerCase()),
  );
  if (needsIntermediateWeth) {
    const weth = await ethers.getContractAt(ERC20_ABI, WETH, trader);
    await (await weth.deposit({ value: parseEther("100") })).wait();
  }
  for (const route of configuredRoutes) {
    for (let index = 0; index < route.poolIds.length; index += 1) {
      const exitSpec = specsById.get(route.poolIds[index]);
      if (
        exitSpec.protocol !== "aerodrome-slipstream" &&
        exitSpec.protocol !== "hydrex-algebra"
      ) {
        continue;
      }
      const tokenIn = await ethers.getContractAt(
        ERC20_ABI,
        route.tokenPath[index],
        trader,
      );
      await (
        await tokenIn.approve(
          exitSpec.routerAddress ?? AERODROME_ROUTER,
          MaxUint256,
        )
      ).wait();
    }
  }

  const loadedPools = [];
  for (const exitSpec of spec.exitPools) {
    const snapshot =
      exitSpec.model === "volatile-constant-product"
        ? await loadConstantProductSnapshot({
            provider: ethers.provider,
            ...exitSpec,
            blockTag: "latest",
            quoteOrigin: trader.address,
          })
        : await loadConcentratedLiquiditySnapshot({
            provider: ethers.provider,
            ...exitSpec,
            blockTag: "latest",
            quoteOrigin: trader.address,
          });
    loadedPools.push({ ...exitSpec, ...snapshot });
  }
  const poolsById = new Map(loadedPools.map((pool) => [pool.id, pool]));
  const routes = exactInputRoutes({
    routes: spec.exitRoutes ?? null,
    pools: loadedPools,
    tokenInAddress: tokens[pairedTokenIndex],
    tokenOutAddress: tokens[depositTokenIndex],
  });

  for (const route of routes) {
    let local;
    let chainAmount = amountIn;
    try {
      local = await quoteExactInputRoute({
        route,
        tokenInAddress: tokens[pairedTokenIndex],
        amountIn,
        quotePoolExactInput: async (poolId, tokenIn, hopAmountIn) => {
          const pool = poolsById.get(poolId);
          return pool.model === "volatile-constant-product"
            ? quoteConstantProductExactInput(pool, tokenIn, hopAmountIn)
            : quoteConcentratedLiquidityExactInput(pool, tokenIn, hopAmountIn);
        },
      });
      for (let index = 0; index < route.poolIds.length; index += 1) {
        chainAmount = await exactExitQuote({
          trader,
          pool: poolsById.get(route.poolIds[index]),
          tokenIn: route.tokenPath[index],
          tokenOut: route.tokenPath[index + 1],
          amountIn: chainAmount,
        });
      }
    } catch (error) {
      error.message = `${route.id}: ${error.message}`;
      throw error;
    }
    expect(local.amountOut, route.id).to.equal(chainAmount);
  }
}

describe("Base expansion markets on fork", function () {
  this.timeout(300_000);

  async function cleanForkFixture() {
    return {};
  }

  const cases = [
    ["USDC/DAI", BASE_USDC_DAI_MARKET, 1_000_000_000n],
    ["WETH/weETH", BASE_WETH_WEETH_MARKET, parseEther("0.5")],
    ["WETH/WOLF", BASE_WETH_WOLF_MARKET, parseEther("0.5")],
    ["WETH/BNKR", BASE_WETH_BNKR_MARKET, parseEther("0.5")],
    ["BNKR/WETH", BASE_BNKR_WETH_MARKET, parseEther("100")],
    ["WETH/FACY", BASE_WETH_FACY_MARKET, parseEther("0.5")],
    ["FACY/WETH", BASE_FACY_WETH_MARKET, parseEther("100")],
    ["USDC/KIBBLE", BASE_USDC_KIBBLE_MARKET, 100_000_000n],
    ["cbBTC/KIBBLE", BASE_CBBTC_KIBBLE_MARKET, 10_000_000n],
    ["USDC/wtCOIN", BASE_USDC_WTCOIN_MARKET, 100_000_000n],
    ["WETH/VIRTUAL", BASE_WETH_VIRTUAL_MARKET, parseEther("0.1")],
    ["WETH/TIBBIR", BASE_WETH_TIBBIR_MARKET, parseEther("0.1")],
    ["WETH/cbLTC", BASE_WETH_CBLTC_MARKET, parseEther("0.1")],
    ["WETH/DEXTF", BASE_WETH_DEXTF_MARKET, parseEther("0.05")],
    ["WETH/cbADA", BASE_WETH_CBADA_MARKET, parseEther("0.05")],
    ["USDC/MRDN", BASE_USDC_MRDN_MARKET, 10_000_000n],
    ["VVV/USDC", BASE_VVV_USDC_MARKET, parseEther("10")],
    ["VIRTUAL/WETH", BASE_VIRTUAL_WETH_MARKET, parseEther("100")],
    ["VIRTUAL/CEO", BASE_VIRTUAL_CEO_MARKET, parseEther("100")],
    ["WMTX/WETH", BASE_WMTX_WETH_MARKET, 1_000_000_000n],
    ["EURC/WETH", BASE_EURC_WETH_MARKET, 100_000_000n],
    ["KTA/WETH", BASE_KTA_WETH_MARKET, parseEther("100")],
    ["wstETH/WETH", BASE_WSTETH_WETH_MARKET, parseEther("0.1")],
    ["cbDOGE/WETH", BASE_CBDOGE_WETH_MARKET, 100_000_000_000n],
    ["cbLTC/WETH", BASE_CBLTC_WETH_MARKET, 100_000_000n],
    ["Treble USDC/WETH", BASE_TREBLE_USDC_WETH_MARKET, 1_000_000_000n],
    ["Treble WETH/USDC", BASE_TREBLE_WETH_USDC_MARKET, parseEther("0.1")],
    ["WETH/AIXBT", BASE_WETH_AIXBT_MARKET, parseEther("0.1")],
    [
      "QuickSwap WETH/USDC",
      BASE_WETH_USDC_QUICKSWAP_MARKET,
      parseEther("0.1"),
    ],
    ["Pancake WETH/DEGEN", BASE_WETH_DEGEN_MARKET, parseEther("0.1")],
    [
      "AerodromeV2 USDC/wtCOIN",
      BASE_USDC_WTCOIN_AERODROME_V2_MARKET,
      100_000_000n,
    ],
  ];

  for (const [label, spec, amount] of cases) {
    it(`matches the real ${label} Vault cycle and selected exit`, async function () {
      await networkHelpers.loadFixture(cleanForkFixture);
      await assertVaultCycleAndExit(spec, amount);
    });
  }
});
