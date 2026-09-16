// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IICHIVault} from "./interfaces/IICHIVault.sol";
import {
    IUniswapV3Pool,
    IUniswapV3FlashCallback
} from "./interfaces/IUniswapV3Pool.sol";
import {
    IAlgebraIntegralPool,
    IAlgebraFlashCallback
} from "./interfaces/IAlgebraIntegralPool.sol";
import {IUniswapV3SwapRouter} from "./interfaces/IUniswapV3SwapRouter.sol";

/// @notice Restricted ICHI immediate-exit executor funded by one supported pool flash.
/// @dev One deployment is bound to one Vault, lender and at most two direct exits.
contract AtomicIchiPoolFlashExecutor is
    IUniswapV3FlashCallback,
    IAlgebraFlashCallback,
    Ownable,
    Pausable,
    ReentrancyGuard
{
    using SafeERC20 for IERC20;

    uint256 public constant SHARE_SCALE = 1_000_000;
    uint256 private constant FEE_PIPS_SCALE = 1_000_000;

    enum FlashPhase {
        Idle,
        Requested,
        Executing,
        CallbackComplete
    }

    enum LenderProtocol {
        UniswapV3,
        AlgebraIntegral
    }

    struct Configuration {
        uint256 expectedChainId;
        bytes32 expectedPrimaryExitRouterCodeHash;
        bytes32 expectedSecondaryExitRouterCodeHash;
        bytes32 expectedLenderPoolCodeHash;
        address vaultAddress;
        uint8 depositTokenIndex;
        LenderProtocol lenderProtocol;
        uint24 expectedLenderFee;
        address expectedLenderPluginAddress;
        uint24 expectedPrimaryExitFee;
        uint24 expectedSecondaryExitFee;
        address sourcePoolAddress;
        address lenderPoolAddress;
        address primaryExitPoolAddress;
        address primaryExitRouterAddress;
        address secondaryExitPoolAddress;
        address secondaryExitRouterAddress;
    }

    struct StartingBalances {
        uint256 deposit;
        uint256 paired;
        uint256 shares;
    }

    struct FlashRequest {
        address operator;
        uint32 primarySharePpm;
        uint256 amount;
        uint256 minimumProfit;
        uint256 deadline;
        StartingBalances starting;
    }

    struct ExitBinding {
        IUniswapV3Pool pool;
        IUniswapV3SwapRouter router;
        uint24 fee;
    }

    struct RouteResult {
        uint256 flashFee;
        uint256 shares;
        uint256 pairedSold;
        uint256 swapOutput;
        uint256 profit;
    }

    error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
    error DepositLimitExceeded(uint256 amount, uint256 limit);
    error FlashAmountMismatch(uint256 expected, uint256 actual);
    error FlashFeeMismatch(uint256 expected, uint256 actual);
    error InvalidAddress();
    error InvalidDepositSide(uint8 index);
    error InvalidFlashCallback(address caller);
    error InvalidFlashContext();
    error InvalidFlashPhase(FlashPhase expected, FlashPhase actual);
    error InvalidPool();
    error InvalidRoute();
    error InvalidShare(uint256 sharePpm);
    error InvalidVault();
    error NoPairedTokenReceived();
    error NoSharesMinted();
    error OnlyOperator(address caller);
    error ResidualAllowance(address token, address spender, uint256 allowance);
    error ResidualBalance(address token, uint256 expected, uint256 actual);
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
        uint256 flashFee,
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
    IUniswapV3Pool public immutable lenderPool;
    LenderProtocol public immutable lenderProtocol;
    uint24 public immutable lenderFee;
    IUniswapV3Pool public immutable primaryExitPool;
    IUniswapV3SwapRouter public immutable primaryExitRouter;
    uint24 public immutable primaryExitFee;
    IUniswapV3Pool public immutable secondaryExitPool;
    IUniswapV3SwapRouter public immutable secondaryExitRouter;
    uint24 public immutable secondaryExitFee;
    bool public immutable hasSecondaryExit;

    address public operator;
    FlashPhase public flashPhase;
    bytes32 public activeRequestHash;

    modifier onlyOperator() {
        if (msg.sender != operator) revert OnlyOperator(msg.sender);
        _;
    }

    // One constructor owns the complete immutable trust boundary. Splitting the
    // checks into helpers would not reduce reachable conditions or review scope.
    // slither-disable-next-line cyclomatic-complexity
    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) Ownable(initialOwner) {
        if (block.chainid != config.expectedChainId) {
            revert WrongChain(config.expectedChainId, block.chainid);
        }
        if (initialOperator == address(0) || config.sourcePoolAddress == address(0)) {
            revert InvalidAddress();
        }
        if (config.depositTokenIndex > 1) {
            revert InvalidDepositSide(config.depositTokenIndex);
        }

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
        IUniswapV3Pool checkedLender = IUniswapV3Pool(config.lenderPoolAddress);
        if (
            config.lenderPoolAddress == config.sourcePoolAddress ||
            !_matchesToken(checkedLender, checkedDeposit) ||
            config.lenderPoolAddress.codehash != config.expectedLenderPoolCodeHash
        ) revert InvalidPool();
        if (config.lenderProtocol == LenderProtocol.UniswapV3) {
            if (
                checkedLender.fee() != config.expectedLenderFee ||
                config.expectedLenderPluginAddress != address(0)
            ) revert InvalidPool();
        } else {
            if (
                config.expectedLenderFee != 100 ||
                config.expectedLenderPluginAddress == address(0) ||
                IAlgebraIntegralPool(config.lenderPoolAddress).plugin() !=
                config.expectedLenderPluginAddress
            ) revert InvalidPool();
        }

        ExitBinding memory primary = _validateExit(
            config.primaryExitPoolAddress,
            config.primaryExitRouterAddress,
            config.expectedPrimaryExitRouterCodeHash,
            config.expectedPrimaryExitFee,
            checkedDeposit,
            checkedPaired
        );
        bool checkedHasSecondary = config.secondaryExitPoolAddress != address(0);
        // Solidity zero-initializes the absent optional binding; constructor
        // validation below rejects every partially populated alternative.
        // slither-disable-next-line uninitialized-local
        ExitBinding memory secondary;
        if (checkedHasSecondary) {
            if (config.secondaryExitRouterAddress == address(0)) revert InvalidRoute();
            secondary = _validateExit(
                config.secondaryExitPoolAddress,
                config.secondaryExitRouterAddress,
                config.expectedSecondaryExitRouterCodeHash,
                config.expectedSecondaryExitFee,
                checkedDeposit,
                checkedPaired
            );
        } else if (
            config.secondaryExitRouterAddress != address(0) ||
            config.expectedSecondaryExitRouterCodeHash != bytes32(0) ||
            config.expectedSecondaryExitFee != 0
        ) revert InvalidRoute();
        if (
            config.lenderPoolAddress == config.primaryExitPoolAddress ||
            config.primaryExitPoolAddress == config.sourcePoolAddress ||
            (checkedHasSecondary &&
                (config.lenderPoolAddress == config.secondaryExitPoolAddress ||
                    config.secondaryExitPoolAddress == config.sourcePoolAddress ||
                    config.secondaryExitPoolAddress == config.primaryExitPoolAddress))
        ) revert InvalidRoute();

        vault = checkedVault;
        vaultShares = IERC20(config.vaultAddress);
        sourcePool = config.sourcePoolAddress;
        depositTokenIndex = config.depositTokenIndex;
        depositToken = IERC20(checkedDeposit);
        pairedToken = IERC20(checkedPaired);
        lenderPool = checkedLender;
        lenderProtocol = config.lenderProtocol;
        lenderFee = config.expectedLenderFee;
        primaryExitPool = primary.pool;
        primaryExitRouter = primary.router;
        primaryExitFee = primary.fee;
        secondaryExitPool = secondary.pool;
        secondaryExitRouter = secondary.router;
        secondaryExitFee = secondary.fee;
        hasSecondaryExit = checkedHasSecondary;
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

    // The lender call must reenter through one reviewed callback. nonReentrant
    // blocks the public entry, while lender identity, phase and request hash
    // bind that callback. Starting balances are intentionally compared after it.
    // slither-disable-start reentrancy-balance,reentrancy-no-eth,reentrancy-benign
    function executeFlash(
        uint256 amount,
        uint32 primarySharePpm,
        uint256 minimumProfit,
        uint256 deadline
    ) external onlyOperator whenNotPaused nonReentrant returns (uint256 profit) {
        _validateExecution(amount, primarySharePpm, minimumProfit, deadline);
        _requirePhase(FlashPhase.Idle);

        StartingBalances memory starting = _startingBalances();
        FlashRequest memory request = FlashRequest({
            operator: msg.sender,
            amount: amount,
            primarySharePpm: primarySharePpm,
            minimumProfit: minimumProfit,
            deadline: deadline,
            starting: starting
        });
        bytes memory callbackData = abi.encode(request);
        activeRequestHash = keccak256(callbackData);
        flashPhase = FlashPhase.Requested;

        bool depositIsToken0 = lenderPool.token0() == address(depositToken);
        if (lenderProtocol == LenderProtocol.UniswapV3) {
            lenderPool.flash(
                address(this),
                depositIsToken0 ? amount : 0,
                depositIsToken0 ? 0 : amount,
                callbackData
            );
        } else {
            IAlgebraIntegralPool(address(lenderPool)).flash(
                address(this),
                depositIsToken0 ? amount : 0,
                depositIsToken0 ? 0 : amount,
                callbackData
            );
        }

        _requirePhase(FlashPhase.CallbackComplete);
        delete activeRequestHash;
        flashPhase = FlashPhase.Idle;

        uint256 finalBalance = depositToken.balanceOf(address(this));
        uint256 requiredBalance = starting.deposit + minimumProfit;
        if (finalBalance < requiredBalance) {
            revert Unprofitable(requiredBalance, finalBalance);
        }
        profit = finalBalance - starting.deposit;
        depositToken.safeTransfer(msg.sender, profit);
        _requireBalance(depositToken, starting.deposit);
        _requireBalance(pairedToken, starting.paired);
        _requireBalance(vaultShares, starting.shares);
        _requireZeroAllowance(depositToken, address(vault));
        _requireZeroAllowance(pairedToken, address(primaryExitRouter));
        if (hasSecondaryExit) {
            _requireZeroAllowance(pairedToken, address(secondaryExitRouter));
        }
    }
    // slither-disable-end reentrancy-balance,reentrancy-no-eth,reentrancy-benign

    function uniswapV3FlashCallback(
        uint256 fee0,
        uint256 fee1,
        bytes calldata data
    ) external {
        if (lenderProtocol != LenderProtocol.UniswapV3) {
            revert InvalidFlashCallback(msg.sender);
        }
        _completeFlash(fee0, fee1, data);
    }

    function algebraFlashCallback(
        uint256 fee0,
        uint256 fee1,
        bytes calldata data
    ) external {
        if (lenderProtocol != LenderProtocol.AlgebraIntegral) {
            revert InvalidFlashCallback(msg.sender);
        }
        _completeFlash(fee0, fee1, data);
    }

    // Route calls occur only after the callback phase changes to Executing;
    // another lender callback therefore fails before reaching an external call.
    // The event is emitted only after every route invariant has passed.
    // slither-disable-start reentrancy-no-eth,reentrancy-events
    function _completeFlash(
        uint256 fee0,
        uint256 fee1,
        bytes calldata data
    ) private {
        if (msg.sender != address(lenderPool)) {
            revert InvalidFlashCallback(msg.sender);
        }
        _requirePhase(FlashPhase.Requested);
        if (keccak256(data) != activeRequestHash) revert InvalidFlashContext();
        FlashRequest memory request = abi.decode(data, (FlashRequest));

        uint256 actualFee = _validateFlashFunding(request, fee0, fee1);
        flashPhase = FlashPhase.Executing;
        RouteResult memory result = _executeRoute(request, actualFee);
        flashPhase = FlashPhase.CallbackComplete;

        emit Executed(
            request.operator,
            request.amount,
            result.flashFee,
            result.shares,
            result.pairedSold,
            result.swapOutput,
            result.profit
        );
    }
    // slither-disable-end reentrancy-no-eth,reentrancy-events

    function _executeRoute(
        FlashRequest memory request,
        uint256 actualFee
    ) private returns (RouteResult memory result) {
        result.flashFee = actualFee;
        (result.shares, result.pairedSold) = _depositAndWithdraw(
            request.amount,
            request.starting
        );
        uint256 primaryAmount = Math.mulDiv(
            result.pairedSold,
            request.primarySharePpm,
            SHARE_SCALE
        );
        result.swapOutput = _swap(
            primaryExitRouter,
            primaryExitFee,
            primaryAmount,
            request.deadline
        );
        uint256 secondaryAmount = result.pairedSold - primaryAmount;
        if (secondaryAmount != 0) {
            result.swapOutput += _swap(
                secondaryExitRouter,
                secondaryExitFee,
                secondaryAmount,
                request.deadline
            );
        }
        _requireBalance(pairedToken, request.starting.paired);

        uint256 repayment = request.amount + actualFee;
        uint256 requiredBeforeRepayment =
            request.starting.deposit + repayment + request.minimumProfit;
        uint256 beforeRepayment = depositToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        depositToken.safeTransfer(address(lenderPool), repayment);
        result.profit = beforeRepayment - repayment - request.starting.deposit;
    }

    function _validateFlashFunding(
        FlashRequest memory request,
        uint256 fee0,
        uint256 fee1
    ) private view returns (uint256 actualFee) {
        bool depositIsToken0 = lenderPool.token0() == address(depositToken);
        actualFee = depositIsToken0 ? fee0 : fee1;
        uint256 otherFee = depositIsToken0 ? fee1 : fee0;
        if (otherFee != 0) revert FlashFeeMismatch(0, otherFee);
        uint256 expectedFee = Math.mulDiv(
            request.amount,
            lenderFee,
            FEE_PIPS_SCALE,
            Math.Rounding.Ceil
        );
        if (actualFee != expectedFee) {
            revert FlashFeeMismatch(expectedFee, actualFee);
        }
        uint256 expectedBalance = request.starting.deposit + request.amount;
        uint256 actualBalance = depositToken.balanceOf(address(this));
        if (actualBalance != expectedBalance) {
            revert FlashAmountMismatch(expectedBalance, actualBalance);
        }
    }

    // Balance deltas deliberately bracket the immutable Vault call and verify
    // its reported outputs. The enclosing public entry is nonReentrant and the
    // callback phase is already Executing.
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
        IUniswapV3SwapRouter router,
        uint24 fee,
        uint256 amount,
        uint256 deadline
    ) private returns (uint256 output) {
        // Equality to zero selects the intentional empty side of a split; it is
        // not an authorization, price, or accounting equality.
        // slither-disable-next-line incorrect-equality
        if (amount == 0) return 0;
        pairedToken.forceApprove(address(router), amount);
        output = router.exactInputSingle(
            IUniswapV3SwapRouter.ExactInputSingleParams({
                tokenIn: address(pairedToken),
                tokenOut: address(depositToken),
                fee: fee,
                recipient: address(this),
                deadline: deadline,
                amountIn: amount,
                amountOutMinimum: 0,
                sqrtPriceLimitX96: 0
            })
        );
        pairedToken.forceApprove(address(router), 0);
    }

    function _validateExecution(
        uint256 amount,
        uint32 primarySharePpm,
        uint256 minimumProfit,
        uint256 deadline
    ) private view {
        if (amount == 0 || minimumProfit == 0) revert ZeroAmount();
        if (primarySharePpm > SHARE_SCALE) revert InvalidShare(primarySharePpm);
        if (!hasSecondaryExit && primarySharePpm != SHARE_SCALE) {
            revert InvalidShare(primarySharePpm);
        }
        // Timestamp is only an expiry guard and cannot increase executor profit.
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
            shares: vaultShares.balanceOf(address(this))
        });
    }

    function _validateExit(
        address poolAddress,
        address routerAddress,
        bytes32 expectedRouterCodeHash,
        uint24 expectedFee,
        address checkedDeposit,
        address checkedPaired
    ) private view returns (ExitBinding memory binding) {
        if (poolAddress == address(0) || routerAddress == address(0)) {
            revert InvalidAddress();
        }
        binding.pool = IUniswapV3Pool(poolAddress);
        binding.router = IUniswapV3SwapRouter(routerAddress);
        binding.fee = expectedFee;
        if (
            !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
            binding.pool.fee() != expectedFee ||
            routerAddress.codehash != expectedRouterCodeHash
        ) revert InvalidPool();
    }

    function _matchesToken(
        IUniswapV3Pool pool,
        address token
    ) private view returns (bool) {
        return pool.token0() == token || pool.token1() == token;
    }

    function _matchesPair(
        IUniswapV3Pool pool,
        address first,
        address second
    ) private view returns (bool) {
        address token0 = pool.token0();
        address token1 = pool.token1();
        return
            (token0 == first && token1 == second) ||
            (token0 == second && token1 == first);
    }

    function _requirePhase(FlashPhase expected) private view {
        FlashPhase actual = flashPhase;
        if (actual != expected) revert InvalidFlashPhase(expected, actual);
    }

    function _requireBalance(IERC20 token, uint256 expected) private view {
        uint256 actual = token.balanceOf(address(this));
        if (actual != expected) {
            revert ResidualBalance(address(token), expected, actual);
        }
    }

    function _requireZeroAllowance(IERC20 token, address spender) private view {
        uint256 allowance = token.allowance(address(this), spender);
        if (allowance != 0) {
            revert ResidualAllowance(address(token), spender, allowance);
        }
    }

    function recoverToken(IERC20 token) external onlyOwner whenPaused nonReentrant {
        uint256 amount = token.balanceOf(address(this));
        token.safeTransfer(owner(), amount);
        emit TokenRecovered(address(token), amount);
    }
}
