// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IICHIVault} from "./interfaces/IICHIVault.sol";
import {IPancakeV3Pool} from "./interfaces/IPancakeV3Pool.sol";
import {IPancakeV3SwapRouter} from "./interfaces/IPancakeV3SwapRouter.sol";

/// @notice Shared, restricted implementation of the reviewed Base ICHI route.
/// @dev Funding-specific executors own entry, repayment and payout semantics.
abstract contract AtomicIchiPancakeRoute is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct StartingBalances {
        uint256 usdc;
        uint256 weth;
        uint256 shares;
    }

    struct RouteResult {
        uint256 shares;
        uint256 wethReceived;
        uint256 swapOutputUSDC;
        uint256 finalUSDC;
    }

    error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
    error DepositLimitExceeded(uint256 amount, uint256 limit);
    error InvalidAddress();
    error InvalidPancakePool();
    error InvalidVault();
    error NoSharesMinted();
    error NoWethReceived();
    error OnlyOperator(address caller);
    error ResidualBalance(address token, uint256 expected, uint256 actual);
    error Unprofitable(uint256 requiredBalance, uint256 actualBalance);
    error WithdrawalMismatch(
        uint256 reportedWETH,
        uint256 receivedWETH,
        uint256 reportedUSDC,
        uint256 receivedUSDC
    );
    error WrongChain(uint256 expected, uint256 actual);
    error ZeroAmount();

    event OperatorChanged(address indexed previousOperator, address indexed newOperator);
    event TokenRecovered(address indexed token, uint256 amount);

    IERC20 public immutable usdc;
    IERC20 public immutable weth;
    IERC20 public immutable vaultShares;
    IICHIVault public immutable vault;
    address public immutable sourcePool;
    IPancakeV3SwapRouter public immutable pancakeRouter;
    IPancakeV3Pool public immutable pancakePool;
    uint24 public immutable pancakePoolFee;

    address public operator;

    uint256 public constant BASE_CHAIN_ID = 8453;
    address internal constant USDC_ADDRESS =
        0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address internal constant WETH_ADDRESS =
        0x4200000000000000000000000000000000000006;
    address internal constant VAULT_ADDRESS =
        0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6;
    address internal constant SOURCE_POOL_ADDRESS =
        0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29;
    address internal constant PANCAKE_ROUTER_ADDRESS =
        0x1b81D678ffb9C0263b24A97847620C99d213eB14;
    address internal constant PANCAKE_POOL_ADDRESS =
        0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38;

    modifier onlyOperator() {
        if (msg.sender != operator) revert OnlyOperator(msg.sender);
        _;
    }

    constructor(address initialOwner, address initialOperator) Ownable(initialOwner) {
        if (block.chainid != BASE_CHAIN_ID) {
            revert WrongChain(BASE_CHAIN_ID, block.chainid);
        }
        if (initialOperator == address(0)) revert InvalidAddress();

        IICHIVault checkedVault = IICHIVault(VAULT_ADDRESS);
        if (
            checkedVault.token0() != WETH_ADDRESS ||
            checkedVault.token1() != USDC_ADDRESS ||
            checkedVault.pool() != SOURCE_POOL_ADDRESS ||
            checkedVault.allowToken0() ||
            !checkedVault.allowToken1()
        ) revert InvalidVault();

        IPancakeV3SwapRouter checkedRouter = IPancakeV3SwapRouter(
            PANCAKE_ROUTER_ADDRESS
        );
        IPancakeV3Pool checkedPool = IPancakeV3Pool(PANCAKE_POOL_ADDRESS);
        address poolToken0 = checkedPool.token0();
        address poolToken1 = checkedPool.token1();
        bool tokenPairMatches =
            (poolToken0 == WETH_ADDRESS && poolToken1 == USDC_ADDRESS) ||
            (poolToken0 == USDC_ADDRESS && poolToken1 == WETH_ADDRESS);
        if (!tokenPairMatches || checkedPool.factory() != checkedRouter.factory()) {
            revert InvalidPancakePool();
        }

        usdc = IERC20(USDC_ADDRESS);
        weth = IERC20(WETH_ADDRESS);
        vaultShares = IERC20(VAULT_ADDRESS);
        vault = checkedVault;
        sourcePool = SOURCE_POOL_ADDRESS;
        pancakeRouter = checkedRouter;
        pancakePool = checkedPool;
        pancakePoolFee = checkedPool.fee();
        operator = initialOperator;
    }

    function setOperator(address newOperator) external onlyOwner {
        if (newOperator == address(0)) revert InvalidAddress();
        address previousOperator = operator;
        operator = newOperator;
        emit OperatorChanged(previousOperator, newOperator);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function _validateExecution(uint256 amountInUSDC, uint256 deadline) internal view {
        if (amountInUSDC == 0) revert ZeroAmount();
        // A bounded timestamp is the intended replay guard for the router call.
        // slither-disable-next-line timestamp
        if (block.timestamp > deadline) {
            revert DeadlineExpired(deadline, block.timestamp);
        }

        uint256 depositLimit = vault.deposit1Max();
        // ICHIVault validates deposits with a strict `< deposit1Max` bound.
        // Reject equality here before funding is pulled or a flash loan starts.
        if (amountInUSDC >= depositLimit) {
            revert DepositLimitExceeded(amountInUSDC, depositLimit);
        }
    }

    function _startingBalances() internal view returns (StartingBalances memory) {
        return
            StartingBalances({
                usdc: usdc.balanceOf(address(this)),
                weth: weth.balanceOf(address(this)),
                shares: vaultShares.balanceOf(address(this))
            });
    }

    function _executeRoute(
        uint256 amountInUSDC,
        uint256 minimumSurplusUSDC,
        uint256 deadline,
        StartingBalances memory starting
    ) internal returns (RouteResult memory result) {
        (result.shares, result.wethReceived) = _depositAndWithdraw(
            amountInUSDC,
            starting.weth,
            starting.shares
        );

        uint256 requiredFinalUSDC = starting.usdc +
            amountInUSDC +
            minimumSurplusUSDC;
        // Entry guards and the fixed route prevent a nested execution path.
        // slither-disable-next-line reentrancy-balance
        result.swapOutputUSDC = _sellAllWeth(
            result.wethReceived,
            requiredFinalUSDC,
            deadline
        );

        _requireBalance(weth, starting.weth);
        result.finalUSDC = usdc.balanceOf(address(this));
        if (result.finalUSDC < requiredFinalUSDC) {
            revert Unprofitable(requiredFinalUSDC, result.finalUSDC);
        }
    }

    function _depositAndWithdraw(
        uint256 amountInUSDC,
        uint256 startingWETH,
        uint256 startingShares
    ) private returns (uint256 shares, uint256 wethReceived) {
        usdc.forceApprove(address(vault), amountInUSDC);
        shares = vault.deposit(0, amountInUSDC, address(this));
        usdc.forceApprove(address(vault), 0);
        if (shares == 0) revert NoSharesMinted();

        uint256 usdcBeforeWithdraw = usdc.balanceOf(address(this));
        // Funding entry points own the only route call paths and guard reentrancy.
        // slither-disable-next-line reentrancy-balance
        (uint256 reportedWETH, uint256 reportedUSDC) = vault.withdraw(
            shares,
            address(this)
        );
        _requireBalance(vaultShares, startingShares);

        uint256 wethAfterWithdraw = weth.balanceOf(address(this));
        if (wethAfterWithdraw <= startingWETH) revert NoWethReceived();
        wethReceived = wethAfterWithdraw - startingWETH;
        uint256 receivedUSDC = usdc.balanceOf(address(this)) - usdcBeforeWithdraw;
        if (reportedWETH != wethReceived || reportedUSDC != receivedUSDC) {
            revert WithdrawalMismatch(
                reportedWETH,
                wethReceived,
                reportedUSDC,
                receivedUSDC
            );
        }
    }

    function _sellAllWeth(
        uint256 wethAmount,
        uint256 requiredFinalUSDC,
        uint256 deadline
    ) private returns (uint256 swapOutputUSDC) {
        uint256 usdcBeforeSwap = usdc.balanceOf(address(this));
        uint256 minimumSwapOutput = requiredFinalUSDC > usdcBeforeSwap
            ? requiredFinalUSDC - usdcBeforeSwap
            : 0;

        weth.forceApprove(address(pancakeRouter), wethAmount);
        swapOutputUSDC = pancakeRouter.exactInputSingle(
            IPancakeV3SwapRouter.ExactInputSingleParams({
                tokenIn: address(weth),
                tokenOut: address(usdc),
                fee: pancakePoolFee,
                recipient: address(this),
                deadline: deadline,
                amountIn: wethAmount,
                amountOutMinimum: minimumSwapOutput,
                sqrtPriceLimitX96: 0
            })
        );
        weth.forceApprove(address(pancakeRouter), 0);
    }

    function _requireBalance(IERC20 token, uint256 expected) internal view {
        uint256 actual = token.balanceOf(address(this));
        if (actual != expected) {
            revert ResidualBalance(address(token), expected, actual);
        }
    }

    function recoverToken(IERC20 token) external onlyOwner whenPaused nonReentrant {
        uint256 amount = token.balanceOf(address(this));
        token.safeTransfer(owner(), amount);
        emit TokenRecovered(address(token), amount);
    }
}
