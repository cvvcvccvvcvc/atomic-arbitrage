import { Interface } from "ethers";

import { decodeConcentratedLiquidityLog } from "./concentratedLiquidityLogDecoder.js";

const VAULT_EVENTS = new Interface([
  "event Affiliate(address indexed sender, address affiliate)",
  "event AmmFeeRecipient(address indexed sender, address ammFeeRecipient)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
  "event CollectFees(address indexed sender, uint256 feeAmount0, uint256 feeAmount1)",
  "event DeployICHIVault(address indexed sender, address indexed pool, bool allowToken0, bool allowToken1, address owner, uint256 twapPeriod)",
  "event Deposit(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
  "event DepositMax(address indexed sender, uint256 deposit0Max, uint256 deposit1Max)",
  "event Hysteresis(address indexed sender, uint256 hysteresis)",
  "event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)",
  "event Rebalance(int24 tick, uint256 totalAmount0, uint256 totalAmount1, uint256 feeAmount0, uint256 feeAmount1, uint256 totalSupply)",
  "event RewardsCollected(uint256 reward, uint256 bonusReward)",
  "event SetAuxTwapPeriod(address sender, uint32 newAuxTwapPeriod)",
  "event SetTwapPeriod(address sender, uint32 newTwapPeriod)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event Withdraw(address indexed sender, address indexed to, uint256 shares, uint256 amount0, uint256 amount1)",
]);
const SOURCE_POOL_EVENTS = new Interface([
  "event Burn(address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1)",
  "event Burn(address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1, uint24 pluginFee)",
  "event BurnFee(address indexed owner, uint24 pluginFee)",
  "event Collect(address indexed owner, address recipient, int24 indexed bottomTick, int24 indexed topTick, uint128 amount0, uint128 amount1)",
  "event CommunityFee(uint16 communityFeeNew)",
  "event CommunityVault(address newCommunityVault)",
  "event ExcessTokens(uint256 amount0, uint256 amount1)",
  "event Fee(uint16 fee)",
  "event Flash(address indexed sender, address indexed recipient, uint256 amount0, uint256 amount1, uint256 paid0, uint256 paid1)",
  "event Initialize(uint160 price, int24 tick)",
  "event Mint(address sender, address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1)",
  "event Plugin(address newPluginAddress)",
  "event PluginConfig(uint8 newPluginConfig)",
  "event Skim(address indexed to, uint256 amount0, uint256 amount1)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 price, uint128 liquidity, int24 tick)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 price, uint128 liquidity, int24 tick, uint24 overrideFee, uint24 pluginFee)",
  "event SwapFee(address indexed sender, uint24 overrideFee, uint24 pluginFee)",
  "event TickSpacing(int24 newTickSpacing)",
]);
const STANDARD_SOURCE_POOL_EVENTS = new Interface([
  "event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
  "event Collect(address indexed owner, address recipient, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount0, uint128 amount1)",
  "event CollectProtocol(address indexed sender, address indexed recipient, uint128 amount0, uint128 amount1)",
  "event Flash(address indexed sender, address indexed recipient, uint256 amount0, uint256 amount1, uint256 paid0, uint256 paid1)",
  "event IncreaseObservationCardinalityNext(uint16 observationCardinalityNextOld, uint16 observationCardinalityNextNew)",
  "event Initialize(uint160 sqrtPriceX96, int24 tick)",
  "event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)",
  "event SetFeeProtocol(uint32 feeProtocol0Old, uint32 feeProtocol1Old, uint32 feeProtocol0New, uint32 feeProtocol1New)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)",
]);
const TOKEN_EVENTS = new Interface([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

function order(log) {
  return {
    transactionIndex: Number(log.transactionIndex ?? 0),
    logIndex: Number(log.index ?? log.logIndex ?? 0),
  };
}

function invalidate(log, reason) {
  return { kind: "invalidate", reason, ...order(log) };
}

function parse(iface, log) {
  try {
    return iface.parseLog(log);
  } catch {
    return null;
  }
}

function decodeVaultLog(log, snapshot) {
  const event = parse(VAULT_EVENTS, log);
  if (!event) return invalidate(log, "unknown ICHI Vault event");
  if (event.name === "Deposit") {
    if (snapshot.feeAccrual) {
      return invalidate(log, "ICHI Vault Deposit reset LP fee checkpoints");
    }
    return {
      kind: "vaultDeposit",
      shares: BigInt(event.args.shares),
      amount0: BigInt(event.args.amount0),
      amount1: BigInt(event.args.amount1),
      ...order(log),
    };
  }
  if (event.name === "DepositMax") {
    return {
      kind: "depositMax",
      deposit0Max: BigInt(event.args.deposit0Max),
      deposit1Max: BigInt(event.args.deposit1Max),
      ...order(log),
    };
  }
  if (event.name === "Approval" || event.name === "Transfer") return null;
  return invalidate(log, `ICHI Vault ${event.name} requires a reload`);
}

function decodeAlgebraSourcePoolLog(log, vaultAddress) {
  const event = parse(SOURCE_POOL_EVENTS, log);
  if (!event) return invalidate(log, "unknown Hydrex source-pool event");
  if (event.name === "Swap") {
    const decoded = decodeConcentratedLiquidityLog(log);
    if (!decoded) return invalidate(log, "cannot decode Hydrex Swap");
    return { ...decoded, kind: "sourceSwap" };
  }
  if (["Mint", "Burn", "Collect"].includes(event.name)) {
    if (event.args.owner.toLowerCase() === vaultAddress.toLowerCase()) {
      if (
        event.name === "Burn" &&
        BigInt(event.args.liquidityAmount) === 0n &&
        BigInt(event.args.amount0) === 0n &&
        BigInt(event.args.amount1) === 0n
      ) {
        return null;
      }
      return invalidate(
        log,
        `Hydrex ${event.name} changed an ICHI Vault position`,
      );
    }
    return null;
  }
  if (
    event.name === "Fee" ||
    event.name === "SwapFee" ||
    event.name === "BurnFee"
  ) {
    return null;
  }
  return invalidate(log, `Hydrex ${event.name} requires a reload`);
}

function decodeStandardSourcePoolLog(log, snapshot) {
  const event = parse(STANDARD_SOURCE_POOL_EVENTS, log);
  if (!event) return invalidate(log, "unknown standard V3 source-pool event");
  if (event.name === "Swap") {
    const decoded = decodeConcentratedLiquidityLog(log);
    if (!decoded) return invalidate(log, "cannot decode standard V3 Swap");
    return { ...decoded, kind: "sourceSwap" };
  }
  if (event.name === "Flash") {
    return { kind: "sourceFeeAccrual", ...order(log) };
  }
  if (event.name === "Burn") {
    if (
      BigInt(event.args.amount) === 0n &&
      BigInt(event.args.amount0) === 0n &&
      BigInt(event.args.amount1) === 0n
    ) {
      return null;
    }
    if (
      snapshot.feeAccrual?.type === "standard-v3-address" &&
      event.args.owner.toLowerCase() === snapshot.vaultAddress.toLowerCase()
    ) {
      return invalidate(log, "standard V3 Burn changed an ICHI Vault position");
    }
    return null;
  }
  if (event.name === "Mint") {
    if (
      snapshot.feeAccrual?.type === "standard-v3-address" &&
      event.args.owner.toLowerCase() === snapshot.vaultAddress.toLowerCase()
    ) {
      return invalidate(log, "standard V3 Mint changed an ICHI Vault position");
    }
    return null;
  }
  if (event.name === "Collect") {
    if (
      snapshot.feeAccrual?.type === "standard-v3-address" &&
      event.args.owner.toLowerCase() === snapshot.vaultAddress.toLowerCase()
    ) {
      return invalidate(log, "standard V3 Collect reset ICHI fee checkpoints");
    }
    return null;
  }
  if (
    event.name === "IncreaseObservationCardinalityNext" ||
    event.name === "SetFeeProtocol" ||
    event.name === "CollectProtocol"
  ) {
    return null;
  }
  return invalidate(log, `standard V3 ${event.name} requires a reload`);
}

function decodeTokenLog(log, snapshot) {
  const event = parse(TOKEN_EVENTS, log);
  if (!event || event.name !== "Transfer") return null;
  const from = event.args.from;
  const to = event.args.to;
  const vault = snapshot.vaultAddress.toLowerCase();
  if (from.toLowerCase() !== vault && to.toLowerCase() !== vault) return null;
  return {
    kind: "tokenTransfer",
    token: log.address,
    from,
    to,
    value: BigInt(event.args.value),
    ...order(log),
  };
}

/** Normalizes only events that can change the local ICHI pricing snapshot. */
export function decodeIchiVaultStateLog(log, snapshot) {
  const address = log.address.toLowerCase();
  if (address === snapshot.vaultAddress.toLowerCase()) {
    return decodeVaultLog(log, snapshot);
  }
  if (address === snapshot.sourcePoolAddress.toLowerCase()) {
    return snapshot.sourcePoolModel
      ? decodeStandardSourcePoolLog(log, snapshot)
      : decodeAlgebraSourcePoolLog(log, snapshot.vaultAddress);
  }
  if (
    snapshot.sourcePluginAddress &&
    address === snapshot.sourcePluginAddress.toLowerCase()
  ) {
    return invalidate(log, "Hydrex oracle plugin configuration changed");
  }
  if (
    snapshot.sourcePluginBeaconAddress &&
    address === snapshot.sourcePluginBeaconAddress.toLowerCase()
  ) {
    return invalidate(log, "Hydrex oracle plugin implementation changed");
  }
  if (
    snapshot.feeAccrual?.vaultFactoryAddress &&
    address === snapshot.feeAccrual.vaultFactoryAddress.toLowerCase()
  ) {
    return invalidate(log, "ICHI Vault fee configuration changed");
  }
  if (
    address === snapshot.token0.toLowerCase() ||
    address === snapshot.token1.toLowerCase()
  ) {
    return decodeTokenLog(log, snapshot);
  }
  return invalidate(log, `log from unexpected address ${log.address}`);
}
