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

/// @notice Restricted prototype for one ICHI USDC deposit and one Pancake V3 exit.
/// @dev No deployment of this prototype is authorized. The caller chooses a
///      minimum USDC surplus large enough to cover externally paid gas.
contract AtomicIchiPancakeExecutor is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct StartingBalances {
        uint256 usdc;
        uint256 weth;
        uint256 shares;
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

    event Executed(
        address indexed operator,
        uint256 amountInUSDC,
        uint256 shares,
        uint256 wethSold,
        uint256 swapOutputUSDC,
        uint256 surplusUSDC
    );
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
    address private constant USDC_ADDRESS =
        0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address private constant WETH_ADDRESS =
        0x4200000000000000000000000000000000000006;
    address private constant VAULT_ADDRESS =
        0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6;
    address private constant SOURCE_POOL_ADDRESS =
        0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29;
    address private constant PANCAKE_ROUTER_ADDRESS =
        0x1b81D678ffb9C0263b24A97847620C99d213eB14;
    address private constant PANCAKE_POOL_ADDRESS =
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
        if (
            !tokenPairMatches ||
            checkedPool.factory() != checkedRouter.factory()
        ) revert InvalidPancakePool();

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

    /// @notice Execute the complete Vault purchase and Pancake exit atomically.
    /// @param amountInUSDC Exact USDC principal pulled from the operator.
    /// @param minimumSurplusUSDC Required pre-gas USDC surplus. The caller must
    ///        include its conservative gas budget in this amount.
    /// @param deadline Last valid block timestamp for both this call and the swap.
    /// @return surplusUSDC USDC returned above the principal.
    function execute(
        uint256 amountInUSDC,
        uint256 minimumSurplusUSDC,
        uint256 deadline
    ) external onlyOperator whenNotPaused nonReentrant returns (uint256 surplusUSDC) {
        if (amountInUSDC == 0) revert ZeroAmount();
        // A bounded timestamp is the intended replay guard for the router call.
        // slither-disable-next-line timestamp
        if (block.timestamp > deadline) {
            revert DeadlineExpired(deadline, block.timestamp);
        }

        uint256 depositLimit = vault.deposit1Max();
        if (amountInUSDC > depositLimit) {
            revert DepositLimitExceeded(amountInUSDC, depositLimit);
        }

        StartingBalances memory starting = StartingBalances({
            usdc: usdc.balanceOf(address(this)),
            weth: weth.balanceOf(address(this)),
            shares: vaultShares.balanceOf(address(this))
        });

        usdc.safeTransferFrom(msg.sender, address(this), amountInUSDC);
        // The entry point is nonReentrant and all external addresses are fixed.
        // slither-disable-next-line reentrancy-balance
        (uint256 shares, uint256 wethReceived) = _depositAndWithdraw(
            amountInUSDC,
            starting.weth,
            starting.shares
        );

        uint256 requiredFinalUSDC = starting.usdc +
            amountInUSDC +
            minimumSurplusUSDC;
        // The entry point is nonReentrant and all external addresses are fixed.
        // slither-disable-next-line reentrancy-balance
        uint256 swapOutputUSDC = _sellAllWeth(
            wethReceived,
            requiredFinalUSDC,
            deadline
        );

        _requireBalance(weth, starting.weth);
        uint256 finalUSDC = usdc.balanceOf(address(this));
        if (finalUSDC < requiredFinalUSDC) {
            revert Unprofitable(requiredFinalUSDC, finalUSDC);
        }

        uint256 payoutUSDC = finalUSDC - starting.usdc;
        surplusUSDC = payoutUSDC - amountInUSDC;
        usdc.safeTransfer(msg.sender, payoutUSDC);
        _requireBalance(usdc, starting.usdc);

        emit Executed(
            msg.sender,
            amountInUSDC,
            shares,
            wethReceived,
            swapOutputUSDC,
            surplusUSDC
        );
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
        // execute() owns the only call path and holds its nonReentrant guard.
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

    function _requireBalance(IERC20 token, uint256 expected) private view {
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
