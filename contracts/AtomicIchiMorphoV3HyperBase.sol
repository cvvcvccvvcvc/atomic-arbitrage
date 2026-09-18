// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IICHIVault} from "./interfaces/IICHIVault.sol";
import {IMorpho, IMorphoFlashLoanCallback} from "./interfaces/IMorpho.sol";
import {IUniswapV3Pool} from "./interfaces/IUniswapV3Pool.sol";

/// @notice Shared safety boundary for compact HyperEVM Morpho/ICHI executors.
/// @dev Route-family contracts only implement the immutable exit operation.
abstract contract AtomicIchiMorphoV3HyperBase is
    IMorphoFlashLoanCallback,
    Ownable,
    Pausable,
    ReentrancyGuard
{
    using SafeERC20 for IERC20;

    enum FlashPhase {
        Idle,
        Requested,
        Executing,
        CallbackComplete
    }

    enum ExitProtocol {
        UniswapV3Fee,
        SlipstreamTickSpacing,
        UniswapV3Router02,
        SolidlyPair,
        UniswapV2Router02,
        AlgebraIntegralPool
    }

    // Keep this tuple identical to AtomicIchiMorphoV3Executor.Configuration so
    // reviewed bindings cannot change meaning when selecting a compact artifact.
    struct Configuration {
        uint256 expectedChainId;
        bytes32 expectedMorphoCodeHash;
        bytes32 expectedExitPoolCodeHash;
        bytes32 expectedExitRouterCodeHash;
        bytes32 expectedSecondExitPoolCodeHash;
        bytes32 expectedSecondExitRouterCodeHash;
        address vaultAddress;
        uint8 depositTokenIndex;
        ExitProtocol exitProtocol;
        uint24 expectedExitRouteKey;
        address exitIntermediateToken;
        ExitProtocol secondExitProtocol;
        uint24 expectedSecondExitRouteKey;
        address sourcePoolAddress;
        address morphoAddress;
        address exitPoolAddress;
        address exitRouterAddress;
        address secondExitPoolAddress;
        address secondExitRouterAddress;
    }

    struct StartingBalances {
        uint256 deposit;
        uint256 paired;
        uint256 intermediate;
        uint256 shares;
    }

    struct FlashRequest {
        address operator;
        uint256 amount;
        uint256 minimumProfit;
        uint256 deadline;
        StartingBalances starting;
    }

    struct RouteResult {
        uint256 shares;
        uint256 pairedSold;
        uint256 swapOutput;
        uint256 profitBeforeRepayment;
    }

    error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
    error DepositLimitExceeded(uint256 amount, uint256 limit);
    error FlashAmountMismatch(uint256 expected, uint256 actual);
    error FlashBalanceMismatch(uint256 expected, uint256 actual);
    error InvalidAddress();
    error InvalidDepositSide(uint8 index);
    error InvalidFlashCallback(address caller);
    error InvalidFlashContext();
    error InvalidFlashPhase(FlashPhase expected, FlashPhase actual);
    error InvalidMorpho();
    error InvalidPool();
    error InvalidRoute();
    error InvalidVault();
    error NoPairedTokenReceived();
    error NoSharesMinted();
    error OnlyOperator(address caller);
    error ResidualAllowance(address token, address spender, uint256 allowance);
    error ResidualBalance(address token, uint256 expected, uint256 actual);
    error SwapOutputTooLow(uint256 minimum, uint256 actual);
    error Unprofitable(uint256 requiredBalance, uint256 actualBalance);
    error WithdrawalMismatch(
        uint256 reported0,
        uint256 received0,
        uint256 reported1,
        uint256 received1
    );
    error WrongChain(uint256 expected, uint256 actual);
    error ZeroAmount();

    event Executed(
        address indexed operator,
        uint256 amount,
        uint256 shares,
        uint256 pairedSold,
        uint256 swapOutput,
        uint256 profit
    );
    event OperatorChanged(address indexed previousOperator, address indexed newOperator);
    event TokenRecovered(address indexed token, uint256 amount);

    IERC20 public immutable depositToken;
    IERC20 public immutable pairedToken;
    IERC20 public immutable vaultShares;
    IICHIVault public immutable vault;
    address public immutable sourcePool;
    uint8 public immutable depositTokenIndex;
    IMorpho public immutable morpho;
    address public immutable exitIntermediateToken;
    bool public immutable hasSecondExit;

    address public operator;
    FlashPhase public flashPhase;
    bytes32 public activeRequestHash;

    modifier onlyOperator() {
        if (msg.sender != operator) revert OnlyOperator(msg.sender);
        _;
    }

    // Route-shape checks intentionally live at this immutable trust boundary.
    // slither-disable-next-line cyclomatic-complexity
    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) Ownable(initialOwner) {
        if (block.chainid != 999) {
            revert WrongChain(999, block.chainid);
        }
        if (config.expectedChainId != 999) {
            revert WrongChain(999, config.expectedChainId);
        }
        if (
            initialOperator == address(0) ||
            config.vaultAddress == address(0) ||
            config.sourcePoolAddress == address(0) ||
            config.morphoAddress == address(0) ||
            config.exitPoolAddress == address(0) ||
            config.exitRouterAddress == address(0)
        ) revert InvalidAddress();
        if (config.depositTokenIndex > 1) {
            revert InvalidDepositSide(config.depositTokenIndex);
        }
        if (
            config.sourcePoolAddress == config.exitPoolAddress ||
            config.morphoAddress == config.sourcePoolAddress ||
            config.morphoAddress == config.exitPoolAddress
        ) revert InvalidRoute();

        IICHIVault checkedVault = IICHIVault(config.vaultAddress);
        address token0 = checkedVault.token0();
        address token1 = checkedVault.token1();
        if (
            checkedVault.pool() != config.sourcePoolAddress ||
            (config.depositTokenIndex == 0 &&
                (!checkedVault.allowToken0() || checkedVault.allowToken1())) ||
            (config.depositTokenIndex == 1 &&
                (checkedVault.allowToken0() || !checkedVault.allowToken1()))
        ) revert InvalidVault();

        address checkedDeposit = config.depositTokenIndex == 0 ? token0 : token1;
        address checkedPaired = config.depositTokenIndex == 0 ? token1 : token0;
        if (config.morphoAddress.codehash != config.expectedMorphoCodeHash) {
            revert InvalidMorpho();
        }

        bool checkedHasSecondExit = config.secondExitPoolAddress != address(0);
        if (
            checkedHasSecondExit !=
                (config.secondExitRouterAddress != address(0)) ||
            checkedHasSecondExit !=
                (config.expectedSecondExitPoolCodeHash != bytes32(0)) ||
            checkedHasSecondExit !=
                (config.expectedSecondExitRouterCodeHash != bytes32(0))
        ) revert InvalidRoute();
        if (
            !checkedHasSecondExit &&
            (config.exitIntermediateToken != address(0) ||
                config.expectedSecondExitRouteKey != 0 ||
                config.secondExitProtocol != ExitProtocol.UniswapV3Fee)
        ) revert InvalidRoute();
        if (
            checkedHasSecondExit &&
            (config.exitIntermediateToken == address(0) ||
                config.exitIntermediateToken == checkedDeposit ||
                config.exitIntermediateToken == checkedPaired ||
                config.secondExitPoolAddress == config.exitPoolAddress ||
                config.secondExitPoolAddress == config.sourcePoolAddress ||
                config.secondExitPoolAddress == config.morphoAddress)
        ) revert InvalidRoute();

        depositToken = IERC20(checkedDeposit);
        pairedToken = IERC20(checkedPaired);
        vaultShares = IERC20(config.vaultAddress);
        vault = checkedVault;
        sourcePool = config.sourcePoolAddress;
        depositTokenIndex = config.depositTokenIndex;
        morpho = IMorpho(config.morphoAddress);
        exitIntermediateToken = config.exitIntermediateToken;
        hasSecondExit = checkedHasSecondExit;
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

    // The public entry is the only capital-moving entrypoint. The authenticated
    // Morpho callback remains inside this non-reentrant frame.
    // slither-disable-start reentrancy-balance,reentrancy-no-eth,reentrancy-benign
    function executeFlash(
        uint256 amount,
        uint256 minimumProfit,
        uint256 deadline
    ) external onlyOperator whenNotPaused nonReentrant returns (uint256 profit) {
        _validateExecution(amount, minimumProfit, deadline);
        _requirePhase(FlashPhase.Idle);

        StartingBalances memory starting = _startingBalances();
        FlashRequest memory request = FlashRequest({
            operator: msg.sender,
            amount: amount,
            minimumProfit: minimumProfit,
            deadline: deadline,
            starting: starting
        });
        bytes memory callbackData = abi.encode(request);
        uint256 morphoBalanceBefore = depositToken.balanceOf(address(morpho));
        activeRequestHash = keccak256(callbackData);
        flashPhase = FlashPhase.Requested;

        morpho.flashLoan(address(depositToken), amount, callbackData);

        _requirePhase(FlashPhase.CallbackComplete);
        if (depositToken.balanceOf(address(morpho)) != morphoBalanceBefore) {
            revert FlashBalanceMismatch(
                morphoBalanceBefore,
                depositToken.balanceOf(address(morpho))
            );
        }
        _requireZeroAllowance(depositToken, address(morpho));
        delete activeRequestHash;
        flashPhase = FlashPhase.Idle;

        uint256 finalBalance = depositToken.balanceOf(address(this));
        uint256 requiredBalance = starting.deposit + minimumProfit;
        if (finalBalance < requiredBalance) {
            revert Unprofitable(requiredBalance, finalBalance);
        }
        profit = finalBalance - starting.deposit;
        depositToken.safeTransfer(msg.sender, profit);
        _requireCleanState(starting);
    }
    // slither-disable-end reentrancy-balance,reentrancy-no-eth,reentrancy-benign

    // Phase and request-hash checks reject every nested or foreign callback.
    // slither-disable-start reentrancy-no-eth,reentrancy-events
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert InvalidFlashCallback(msg.sender);
        _requirePhase(FlashPhase.Requested);
        if (keccak256(data) != activeRequestHash) revert InvalidFlashContext();
        FlashRequest memory request = abi.decode(data, (FlashRequest));
        if (assets != request.amount) {
            revert FlashAmountMismatch(request.amount, assets);
        }
        uint256 expectedBalance = request.starting.deposit + assets;
        uint256 actualBalance = depositToken.balanceOf(address(this));
        if (actualBalance != expectedBalance) {
            revert FlashAmountMismatch(expectedBalance, actualBalance);
        }

        flashPhase = FlashPhase.Executing;
        RouteResult memory result = _executeRoute(request);
        depositToken.forceApprove(address(morpho), assets);
        flashPhase = FlashPhase.CallbackComplete;

        emit Executed(
            request.operator,
            request.amount,
            result.shares,
            result.pairedSold,
            result.swapOutput,
            result.profitBeforeRepayment
        );
    }
    // slither-disable-end reentrancy-no-eth,reentrancy-events

    function _executeRoute(
        FlashRequest memory request
    ) private returns (RouteResult memory result) {
        (result.shares, result.pairedSold) = _depositAndWithdraw(
            request.amount,
            request.starting
        );
        uint256 requiredBeforeRepayment =
            request.starting.deposit + request.amount + request.minimumProfit;
        uint256 depositBeforeSwap = depositToken.balanceOf(address(this));
        uint256 minimumSwapOutput = requiredBeforeRepayment > depositBeforeSwap
            ? requiredBeforeRepayment - depositBeforeSwap
            : 0;
        result.swapOutput = _swap(
            result.pairedSold,
            minimumSwapOutput,
            request.deadline
        );
        _requireBalance(pairedToken, request.starting.paired);

        uint256 beforeRepayment = depositToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        result.profitBeforeRepayment =
            beforeRepayment - request.amount - request.starting.deposit;
    }

    // Balance deltas deliberately bracket the immutable Vault call.
    // slither-disable-start reentrancy-balance
    function _depositAndWithdraw(
        uint256 amount,
        StartingBalances memory starting
    ) private returns (uint256 shares, uint256 pairedReceived) {
        depositToken.forceApprove(address(vault), amount);
        shares = depositTokenIndex == 0
            ? vault.deposit(amount, 0, address(this))
            : vault.deposit(0, amount, address(this));
        depositToken.forceApprove(address(vault), 0);
        if (shares == 0) revert NoSharesMinted();

        uint256 token0Before = IERC20(vault.token0()).balanceOf(address(this));
        uint256 token1Before = IERC20(vault.token1()).balanceOf(address(this));
        (uint256 reported0, uint256 reported1) = vault.withdraw(
            shares,
            address(this)
        );
        uint256 received0 = IERC20(vault.token0()).balanceOf(address(this)) - token0Before;
        uint256 received1 = IERC20(vault.token1()).balanceOf(address(this)) - token1Before;
        if (reported0 != received0 || reported1 != received1) {
            revert WithdrawalMismatch(reported0, received0, reported1, received1);
        }
        _requireBalance(vaultShares, starting.shares);
        uint256 pairedAfter = pairedToken.balanceOf(address(this));
        if (pairedAfter <= starting.paired) revert NoPairedTokenReceived();
        pairedReceived = pairedAfter - starting.paired;
    }
    // slither-disable-end reentrancy-balance

    function _swap(
        uint256 amount,
        uint256 minimumOutput,
        uint256 deadline
    ) internal virtual returns (uint256 output);

    function _requireRouteCleanState() internal view virtual;

    function _validateExecution(
        uint256 amount,
        uint256 minimumProfit,
        uint256 deadline
    ) private view {
        if (amount == 0 || minimumProfit == 0) revert ZeroAmount();
        // Timestamp is only an expiry guard and cannot increase profit.
        // slither-disable-next-line timestamp
        if (block.timestamp > deadline) {
            revert DeadlineExpired(deadline, block.timestamp);
        }
        uint256 limit = depositTokenIndex == 0
            ? vault.deposit0Max()
            : vault.deposit1Max();
        if (amount >= limit) revert DepositLimitExceeded(amount, limit);
    }

    function _startingBalances() private view returns (StartingBalances memory) {
        return StartingBalances({
            deposit: depositToken.balanceOf(address(this)),
            paired: pairedToken.balanceOf(address(this)),
            intermediate: hasSecondExit
                ? IERC20(exitIntermediateToken).balanceOf(address(this))
                : 0,
            shares: vaultShares.balanceOf(address(this))
        });
    }

    function _requireCleanState(StartingBalances memory starting) private view {
        _requireBalance(depositToken, starting.deposit);
        _requireBalance(pairedToken, starting.paired);
        if (hasSecondExit) {
            _requireBalance(
                IERC20(exitIntermediateToken),
                starting.intermediate
            );
        }
        _requireBalance(vaultShares, starting.shares);
        _requireZeroAllowance(depositToken, address(vault));
        _requireZeroAllowance(depositToken, address(morpho));
        _requireRouteCleanState();
    }

    function _requirePhase(FlashPhase expected) internal view {
        FlashPhase actual = flashPhase;
        if (actual != expected) revert InvalidFlashPhase(expected, actual);
    }

    function _requireBalance(IERC20 token, uint256 expected) internal view {
        uint256 actual = token.balanceOf(address(this));
        if (actual != expected) {
            revert ResidualBalance(address(token), expected, actual);
        }
    }

    function _requireZeroAllowance(IERC20 token, address spender) internal view {
        uint256 allowance = token.allowance(address(this), spender);
        if (allowance != 0) {
            revert ResidualAllowance(address(token), spender, allowance);
        }
    }

    function _matchesPair(
        address pool,
        address first,
        address second
    ) internal view returns (bool) {
        address token0 = IUniswapV3Pool(pool).token0();
        address token1 = IUniswapV3Pool(pool).token1();
        return
            (token0 == first && token1 == second) ||
            (token0 == second && token1 == first);
    }

    function recoverToken(IERC20 token) external onlyOwner whenPaused nonReentrant {
        uint256 amount = token.balanceOf(address(this));
        token.safeTransfer(owner(), amount);
        emit TokenRecovered(address(token), amount);
    }
}
