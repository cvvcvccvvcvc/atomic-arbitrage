// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3156FlashBorrower} from "@openzeppelin/contracts/interfaces/IERC3156FlashBorrower.sol";
import {IERC3156FlashLender} from "@openzeppelin/contracts/interfaces/IERC3156FlashLender.sol";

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
import {IUniswapV3SwapRouter02} from "./interfaces/IUniswapV3SwapRouter02.sol";
import {
    ISlipstreamSwapRouter,
    IRamsesV3SwapRouter,
    IRamsesV3Factory
} from "./interfaces/ISlipstreamSwapRouter.sol";
import {IAlgebraIntegralSwapRouter} from "./interfaces/IAlgebraIntegralSwapRouter.sol";
import {ISolidlyPair} from "./interfaces/ISolidlyPair.sol";
import {
    IUniswapV2Factory,
    IUniswapV2Router02
} from "./interfaces/IUniswapV2Router02.sol";
import {
    IBalancerV2Pool,
    IBalancerV2Vault
} from "./interfaces/IBalancerV2Vault.sol";
import {
    IAaveV3Pool,
    IAaveV3FlashLoanSimpleReceiver
} from "./interfaces/IAaveV3Pool.sol";

/// @notice Restricted ICHI immediate-exit executor funded by one supported pool flash.
/// @dev One deployment is bound to one Vault, lender and either a reviewed
///      direct split or one immutable two-hop Algebra Integral exit.
contract AtomicIchiPoolFlashExecutor is
    IUniswapV3FlashCallback,
    IAlgebraFlashCallback,
    IAaveV3FlashLoanSimpleReceiver,
    IERC3156FlashBorrower,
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
        AlgebraIntegral,
        AaveV3,
        Erc3156
    }

    enum ExitProtocol {
        UniswapV3Fee,
        SlipstreamTickSpacing,
        AlgebraIntegralPath,
        SolidlyPair,
        BalancerV2,
        AlgebraIntegralSingle,
        UniswapV2Router02,
        UniswapV3Router02
    }

    struct Configuration {
        uint256 expectedChainId;
        bytes32 expectedPrimaryExitRouterCodeHash;
        bytes32 expectedSecondaryExitRouterCodeHash;
        bytes32 expectedLenderPoolCodeHash;
        address vaultAddress;
        uint8 depositTokenIndex;
        bool entrySwap;
        bool sequentialExit;
        LenderProtocol lenderProtocol;
        uint24 expectedLenderFee;
        address expectedLenderPluginAddress;
        ExitProtocol primaryExitProtocol;
        ExitProtocol secondaryExitProtocol;
        uint24 expectedPrimaryExitRouteKey;
        uint24 expectedSecondaryExitRouteKey;
        address primaryExitIntermediateToken;
        address primaryFirstPoolDeployer;
        address primarySecondPoolDeployer;
        address secondaryExitIntermediateToken;
        address secondaryFirstPoolDeployer;
        address secondarySecondPoolDeployer;
        address sequentialIntermediateToken;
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
        uint256 intermediate;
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
        ExitProtocol protocol;
        uint24 routeKey;
        address intermediateToken;
        address firstPoolDeployer;
        address secondPoolDeployer;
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
    bool public immutable entrySwap;
    bool public immutable sequentialExit;
    IERC20 public immutable sequentialIntermediateToken;
    IUniswapV3Pool public immutable lenderPool;
    LenderProtocol public immutable lenderProtocol;
    uint24 public immutable lenderFee;
    IUniswapV3Pool public immutable primaryExitPool;
    IUniswapV3SwapRouter public immutable primaryExitRouter;
    ExitProtocol public immutable primaryExitProtocol;
    uint24 public immutable primaryExitRouteKey;
    address public immutable primaryExitIntermediateToken;
    address public immutable primaryFirstPoolDeployer;
    address public immutable primarySecondPoolDeployer;
    IUniswapV3Pool public immutable secondaryExitPool;
    IUniswapV3SwapRouter public immutable secondaryExitRouter;
    ExitProtocol public immutable secondaryExitProtocol;
    uint24 public immutable secondaryExitRouteKey;
    address public immutable secondaryExitIntermediateToken;
    address public immutable secondaryFirstPoolDeployer;
    address public immutable secondarySecondPoolDeployer;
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
        address checkedFlash = config.entrySwap ? checkedPaired : checkedDeposit;
        IUniswapV3Pool checkedLender = IUniswapV3Pool(config.lenderPoolAddress);
        if (
            config.lenderPoolAddress == config.sourcePoolAddress ||
            config.lenderPoolAddress.codehash != config.expectedLenderPoolCodeHash
        ) revert InvalidPool();
        if (config.lenderProtocol == LenderProtocol.UniswapV3) {
            if (
                !_matchesToken(checkedLender, checkedFlash) ||
                checkedLender.fee() != config.expectedLenderFee ||
                config.expectedLenderPluginAddress != address(0)
            ) revert InvalidPool();
        } else if (config.lenderProtocol == LenderProtocol.AlgebraIntegral) {
            if (
                !_matchesToken(checkedLender, checkedFlash) ||
                config.expectedLenderFee != 100 ||
                config.expectedLenderPluginAddress == address(0) ||
                IAlgebraIntegralPool(config.lenderPoolAddress).plugin() !=
                config.expectedLenderPluginAddress
            ) revert InvalidPool();
        } else if (config.lenderProtocol == LenderProtocol.AaveV3) {
            if (
                config.expectedLenderPluginAddress != address(0) ||
                IAaveV3Pool(config.lenderPoolAddress).FLASHLOAN_PREMIUM_TOTAL() !=
                config.expectedLenderFee
            ) revert InvalidPool();
        } else {
            IERC3156FlashLender checkedErc3156 = IERC3156FlashLender(
                config.lenderPoolAddress
            );
            uint256 maximumFlash = checkedErc3156.maxFlashLoan(checkedFlash);
            if (
                config.expectedLenderPluginAddress != address(0) ||
                config.expectedLenderFee != 0 ||
                maximumFlash == 0 ||
                checkedErc3156.flashFee(checkedFlash, maximumFlash) != 0
            ) revert InvalidPool();
        }

        bool checkedSequential = config.sequentialExit;
        // Sequential mode assigns this binding inside the required-secondary
        // branch; every path without that assignment reverts below.
        // slither-disable-next-line uninitialized-local
        ExitBinding memory primary;
        if (!checkedSequential) {
            primary = _validatePrimaryExit(
                config,
                checkedDeposit,
                checkedPaired
            );
        }
        bool checkedHasSecondary = config.secondaryExitPoolAddress != address(0);
        // Solidity zero-initializes the absent optional binding; constructor
        // validation below rejects every partially populated alternative.
        // slither-disable-next-line uninitialized-local
        ExitBinding memory secondary;
        if (checkedHasSecondary) {
            if (config.entrySwap) revert InvalidRoute();
            if (config.secondaryExitRouterAddress == address(0)) revert InvalidRoute();
            if (checkedSequential) {
                if (
                    config.sequentialIntermediateToken == address(0) ||
                    config.sequentialIntermediateToken == checkedDeposit ||
                    config.sequentialIntermediateToken == checkedPaired
                ) revert InvalidRoute();
                primary = _validatePrimaryExit(
                    config,
                    config.sequentialIntermediateToken,
                    checkedPaired
                );
                secondary = _validateSecondaryExit(
                    config,
                    checkedDeposit,
                    config.sequentialIntermediateToken
                );
            } else {
                if (config.sequentialIntermediateToken != address(0)) {
                    revert InvalidRoute();
                }
                secondary = _validateSecondaryExit(
                    config,
                    checkedDeposit,
                    checkedPaired
                );
            }
        } else if (
            checkedSequential ||
            config.sequentialIntermediateToken != address(0) ||
            config.secondaryExitRouterAddress != address(0) ||
            config.expectedSecondaryExitRouterCodeHash != bytes32(0) ||
            config.expectedSecondaryExitRouteKey != 0 ||
            config.secondaryExitIntermediateToken != address(0) ||
            config.secondaryFirstPoolDeployer != address(0) ||
            config.secondarySecondPoolDeployer != address(0) ||
            config.secondaryExitProtocol != ExitProtocol.UniswapV3Fee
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
        entrySwap = config.entrySwap;
        sequentialExit = checkedSequential;
        sequentialIntermediateToken = IERC20(config.sequentialIntermediateToken);
        depositToken = IERC20(checkedDeposit);
        pairedToken = IERC20(checkedPaired);
        lenderPool = checkedLender;
        lenderProtocol = config.lenderProtocol;
        lenderFee = config.expectedLenderFee;
        primaryExitPool = primary.pool;
        primaryExitRouter = primary.router;
        primaryExitProtocol = primary.protocol;
        primaryExitRouteKey = primary.routeKey;
        primaryExitIntermediateToken = primary.intermediateToken;
        primaryFirstPoolDeployer = primary.firstPoolDeployer;
        primarySecondPoolDeployer = primary.secondPoolDeployer;
        secondaryExitPool = secondary.pool;
        secondaryExitRouter = secondary.router;
        secondaryExitProtocol = secondary.protocol;
        secondaryExitRouteKey = secondary.routeKey;
        secondaryExitIntermediateToken = secondary.intermediateToken;
        secondaryFirstPoolDeployer = secondary.firstPoolDeployer;
        secondarySecondPoolDeployer = secondary.secondPoolDeployer;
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

        IERC20 flashToken = _flashToken();
        bool depositIsToken0;
        if (lenderProtocol == LenderProtocol.UniswapV3) {
            depositIsToken0 = lenderPool.token0() == address(flashToken);
            lenderPool.flash(
                address(this),
                depositIsToken0 ? amount : 0,
                depositIsToken0 ? 0 : amount,
                callbackData
            );
        } else if (lenderProtocol == LenderProtocol.AlgebraIntegral) {
            depositIsToken0 = lenderPool.token0() == address(flashToken);
            IAlgebraIntegralPool(address(lenderPool)).flash(
                address(this),
                depositIsToken0 ? amount : 0,
                depositIsToken0 ? 0 : amount,
                callbackData
            );
        } else if (lenderProtocol == LenderProtocol.AaveV3) {
            IAaveV3Pool(address(lenderPool)).flashLoanSimple(
                address(this),
                address(flashToken),
                amount,
                callbackData,
                0
            );
        } else {
            bool accepted = IERC3156FlashLender(address(lenderPool)).flashLoan(
                this,
                address(flashToken),
                amount,
                callbackData
            );
            if (!accepted) revert InvalidFlashContext();
        }

        _requirePhase(FlashPhase.CallbackComplete);
        delete activeRequestHash;
        flashPhase = FlashPhase.Idle;

        uint256 startingFlashBalance = entrySwap
            ? starting.paired
            : starting.deposit;
        uint256 finalBalance = flashToken.balanceOf(address(this));
        uint256 requiredBalance = startingFlashBalance + minimumProfit;
        if (finalBalance < requiredBalance) {
            revert Unprofitable(requiredBalance, finalBalance);
        }
        profit = finalBalance - startingFlashBalance;
        flashToken.safeTransfer(msg.sender, profit);
        _requireBalance(depositToken, starting.deposit);
        _requireBalance(pairedToken, starting.paired);
        _requireBalance(vaultShares, starting.shares);
        if (sequentialExit) {
            _requireBalance(sequentialIntermediateToken, starting.intermediate);
        }
        _requireZeroAllowance(depositToken, address(vault));
        _requireZeroAllowance(flashToken, address(lenderPool));
        _requireZeroAllowance(depositToken, address(primaryExitRouter));
        _requireZeroAllowance(pairedToken, address(primaryExitRouter));
        if (hasSecondaryExit) {
            _requireZeroAllowance(depositToken, address(secondaryExitRouter));
            _requireZeroAllowance(pairedToken, address(secondaryExitRouter));
            if (sequentialExit) {
                _requireZeroAllowance(
                    sequentialIntermediateToken,
                    address(primaryExitRouter)
                );
                _requireZeroAllowance(
                    sequentialIntermediateToken,
                    address(secondaryExitRouter)
                );
            }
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

    // Both callbacks run inside executeFlash's nonReentrant frame. Before any
    // route call they require the one expected lender, request hash and
    // Requested phase, then change the phase to Executing. A nested callback
    // therefore fails before another external call; the post-call phase write
    // and event are the intended completion of that single callback.
    // slither-disable-start reentrancy-no-eth,reentrancy-events
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external returns (bool) {
        if (
            lenderProtocol != LenderProtocol.AaveV3 ||
            msg.sender != address(lenderPool) ||
            initiator != address(this) ||
            asset != address(_flashToken())
        ) revert InvalidFlashCallback(msg.sender);
        _requirePhase(FlashPhase.Requested);
        if (keccak256(params) != activeRequestHash) revert InvalidFlashContext();
        FlashRequest memory request = abi.decode(params, (FlashRequest));
        if (amount != request.amount) {
            revert FlashAmountMismatch(request.amount, amount);
        }
        uint256 expectedPremium = _aavePremium(request.amount);
        if (premium != expectedPremium) {
            revert FlashFeeMismatch(expectedPremium, premium);
        }
        IERC20 flashToken = _flashToken();
        uint256 expectedBalance = _startingFlashBalance(request.starting) +
            request.amount;
        uint256 actualBalance = flashToken.balanceOf(address(this));
        if (actualBalance != expectedBalance) {
            revert FlashAmountMismatch(expectedBalance, actualBalance);
        }

        flashPhase = FlashPhase.Executing;
        RouteResult memory result = _executeRoute(request, premium);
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
        return true;
    }

    function onFlashLoan(
        address initiator,
        address token,
        uint256 amount,
        uint256 fee,
        bytes calldata data
    ) external returns (bytes32) {
        if (
            lenderProtocol != LenderProtocol.Erc3156 ||
            msg.sender != address(lenderPool) ||
            initiator != address(this) ||
            token != address(_flashToken())
        ) revert InvalidFlashCallback(msg.sender);
        _requirePhase(FlashPhase.Requested);
        if (keccak256(data) != activeRequestHash) revert InvalidFlashContext();
        FlashRequest memory request = abi.decode(data, (FlashRequest));
        if (amount != request.amount) {
            revert FlashAmountMismatch(request.amount, amount);
        }
        uint256 expectedFee = IERC3156FlashLender(address(lenderPool)).flashFee(
            token,
            amount
        );
        if (fee != expectedFee || fee != lenderFee) {
            revert FlashFeeMismatch(lenderFee, fee);
        }
        IERC20 flashToken = _flashToken();
        uint256 expectedBalance = _startingFlashBalance(request.starting) +
            request.amount;
        uint256 actualBalance = flashToken.balanceOf(address(this));
        if (actualBalance != expectedBalance) {
            revert FlashAmountMismatch(expectedBalance, actualBalance);
        }

        flashPhase = FlashPhase.Executing;
        RouteResult memory result = _executeRoute(request, fee);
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
        return keccak256("ERC3156FlashBorrower.onFlashLoan");
    }
    // slither-disable-end reentrancy-no-eth,reentrancy-events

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
        if (entrySwap) return _executeEntrySwapRoute(request, actualFee);
        return _executeDirectRoute(request, actualFee);
    }

    function _executeDirectRoute(
        FlashRequest memory request,
        uint256 actualFee
    ) private returns (RouteResult memory result) {
        result.flashFee = actualFee;
        (result.shares, result.pairedSold) = _depositAndWithdraw(
            request.amount,
            request.starting
        );
        if (sequentialExit) {
            result.swapOutput = _swapSequential(
                result.pairedSold,
                request.deadline
            );
            _requireBalance(
                sequentialIntermediateToken,
                request.starting.intermediate
            );
        } else {
            uint256 primaryAmount = Math.mulDiv(
                result.pairedSold,
                request.primarySharePpm,
                SHARE_SCALE
            );
            result.swapOutput = _swapPrimary(
                primaryAmount,
                request.deadline,
                false,
                0
            );
            uint256 secondaryAmount = result.pairedSold - primaryAmount;
            if (secondaryAmount != 0) {
                result.swapOutput += _swapSecondary(
                    secondaryAmount,
                    request.deadline,
                    false,
                    0
                );
            }
        }
        _requireBalance(pairedToken, request.starting.paired);

        uint256 repayment = request.amount + actualFee;
        uint256 requiredBeforeRepayment =
            request.starting.deposit + repayment + request.minimumProfit;
        uint256 beforeRepayment = depositToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        _repayLender(depositToken, repayment);
        result.profit = beforeRepayment - repayment - request.starting.deposit;
    }

    function _executeEntrySwapRoute(
        FlashRequest memory request,
        uint256 actualFee
    ) private returns (RouteResult memory result) {
        result.flashFee = actualFee;
        uint256 depositAmount = _swapPrimary(
            request.amount,
            request.deadline,
            false,
            1
        );
        _requireDepositLimit(depositAmount);
        (result.shares, result.pairedSold) = _depositAndWithdraw(
            depositAmount,
            request.starting
        );

        uint256 repayment = request.amount + actualFee;
        uint256 requiredBeforeRepayment =
            request.starting.paired + repayment + request.minimumProfit;
        uint256 pairedBeforeSwap = pairedToken.balanceOf(address(this));
        uint256 minimumSwapOutput = requiredBeforeRepayment > pairedBeforeSwap
            ? requiredBeforeRepayment - pairedBeforeSwap
            : 0;
        uint256 depositBalance = depositToken.balanceOf(address(this));
        if (depositBalance < request.starting.deposit) {
            revert ResidualBalance(
                address(depositToken),
                request.starting.deposit,
                depositBalance
            );
        }
        uint256 returnedDeposit = depositBalance - request.starting.deposit;
        if (returnedDeposit != 0) {
            result.swapOutput = _swapPrimary(
                returnedDeposit,
                request.deadline,
                true,
                minimumSwapOutput
            );
        }
        _requireBalance(depositToken, request.starting.deposit);

        uint256 beforeRepayment = pairedToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        _repayLender(pairedToken, repayment);
        result.profit = beforeRepayment - repayment - request.starting.paired;
    }

    function _repayLender(IERC20 token, uint256 amount) private {
        if (
            lenderProtocol == LenderProtocol.AaveV3 ||
            lenderProtocol == LenderProtocol.Erc3156
        ) {
            token.forceApprove(address(lenderPool), amount);
        } else {
            token.safeTransfer(address(lenderPool), amount);
        }
    }

    function _aavePremium(uint256 amount) private view returns (uint256) {
        return Math.mulDiv(
            amount,
            lenderFee,
            10_000,
            Math.Rounding.Ceil
        );
    }

    function _validateFlashFunding(
        FlashRequest memory request,
        uint256 fee0,
        uint256 fee1
    ) private view returns (uint256 actualFee) {
        IERC20 flashToken = _flashToken();
        bool depositIsToken0 = lenderPool.token0() == address(flashToken);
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
        uint256 expectedBalance = _startingFlashBalance(request.starting) +
            request.amount;
        uint256 actualBalance = flashToken.balanceOf(address(this));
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
        // Zero is the Vault's explicit failure sentinel for minted shares.
        // slither-disable-next-line incorrect-equality
        if (shares == 0) revert NoSharesMinted();

        uint256 token0Before = IERC20(vault.token0()).balanceOf(address(this));
        uint256 token1Before = IERC20(vault.token1()).balanceOf(address(this));
        (uint256 reported0, uint256 reported1) = vault.withdraw(
            shares,
            address(this)
        );
        uint256 received0 = IERC20(vault.token0()).balanceOf(address(this)) - token0Before;
        uint256 received1 = IERC20(vault.token1()).balanceOf(address(this)) - token1Before;
        // Exact equality is the Vault accounting invariant, not authorization.
        if (reported0 != received0 || reported1 != received1) {
            revert WithdrawalMismatch(reported0, received0, reported1, received1);
        }
        _requireBalance(vaultShares, starting.shares);
        uint256 pairedAfter = pairedToken.balanceOf(address(this));
        if (pairedAfter <= starting.paired) revert NoPairedTokenReceived();
        pairedReceived = pairedAfter - starting.paired;
    }
    // slither-disable-end reentrancy-balance

    function _swapPrimary(
        uint256 amount,
        uint256 deadline,
        bool reverse,
        uint256 minimumOutput
    ) private returns (uint256) {
        ExitBinding memory binding = ExitBinding({
            pool: primaryExitPool,
            router: primaryExitRouter,
            protocol: primaryExitProtocol,
            routeKey: primaryExitRouteKey,
            intermediateToken: primaryExitIntermediateToken,
            firstPoolDeployer: primaryFirstPoolDeployer,
            secondPoolDeployer: primarySecondPoolDeployer
        });
        return
            _swap(
                binding,
                reverse ? depositToken : pairedToken,
                reverse ? pairedToken : depositToken,
                amount,
                deadline,
                minimumOutput
            );
    }

    function _swapSecondary(
        uint256 amount,
        uint256 deadline,
        bool reverse,
        uint256 minimumOutput
    ) private returns (uint256) {
        ExitBinding memory binding = ExitBinding({
            pool: secondaryExitPool,
            router: secondaryExitRouter,
            protocol: secondaryExitProtocol,
            routeKey: secondaryExitRouteKey,
            intermediateToken: secondaryExitIntermediateToken,
            firstPoolDeployer: secondaryFirstPoolDeployer,
            secondPoolDeployer: secondarySecondPoolDeployer
        });
        return
            _swap(
                binding,
                reverse ? depositToken : pairedToken,
                reverse ? pairedToken : depositToken,
                amount,
                deadline,
                minimumOutput
            );
    }

    function _swapSequential(
        uint256 amount,
        uint256 deadline
    ) private returns (uint256) {
        ExitBinding memory primary = ExitBinding({
            pool: primaryExitPool,
            router: primaryExitRouter,
            protocol: primaryExitProtocol,
            routeKey: primaryExitRouteKey,
            intermediateToken: primaryExitIntermediateToken,
            firstPoolDeployer: primaryFirstPoolDeployer,
            secondPoolDeployer: primarySecondPoolDeployer
        });
        uint256 intermediateAmount = _swap(
            primary,
            pairedToken,
            sequentialIntermediateToken,
            amount,
            deadline,
            1
        );
        ExitBinding memory secondary = ExitBinding({
            pool: secondaryExitPool,
            router: secondaryExitRouter,
            protocol: secondaryExitProtocol,
            routeKey: secondaryExitRouteKey,
            intermediateToken: secondaryExitIntermediateToken,
            firstPoolDeployer: secondaryFirstPoolDeployer,
            secondPoolDeployer: secondarySecondPoolDeployer
        });
        return
            _swap(
                secondary,
                sequentialIntermediateToken,
                depositToken,
                intermediateAmount,
                deadline,
                0
            );
    }

    // All route calls stay inside executeFlash's nonReentrant frame after the
    // authenticated lender callback advances to Executing. Settlement uses the
    // post-call balance delta rather than trusting a router return value.
    // slither-disable-start reentrancy-balance
    function _swap(
        ExitBinding memory binding,
        IERC20 inputToken,
        IERC20 outputToken,
        uint256 amount,
        uint256 deadline,
        uint256 minimumOutput
    ) private returns (uint256 output) {
        // Equality to zero selects the intentional empty side of a split; it is
        // not an authorization, price, or accounting equality.
        // slither-disable-next-line incorrect-equality
        if (amount == 0) return 0;
        uint256 outputBefore = outputToken.balanceOf(address(this));
        if (binding.protocol == ExitProtocol.SolidlyPair) {
            ISolidlyPair pair = ISolidlyPair(address(binding.pool));
            output = pair.getAmountOut(amount, address(inputToken));
            if (output < minimumOutput) {
                revert Unprofitable(minimumOutput, output);
            }
            inputToken.safeTransfer(address(pair), amount);
            bool outputIsToken0 = pair.token0() == address(outputToken);
            pair.swap(
                outputIsToken0 ? output : 0,
                outputIsToken0 ? 0 : output,
                address(this),
                bytes("")
            );
        } else if (binding.protocol == ExitProtocol.BalancerV2) {
            IBalancerV2Pool pool = IBalancerV2Pool(address(binding.pool));
            inputToken.forceApprove(address(binding.router), amount);
            output = IBalancerV2Vault(address(binding.router)).swap(
                IBalancerV2Vault.SingleSwap({
                    poolId: pool.getPoolId(),
                    kind: IBalancerV2Vault.SwapKind.GIVEN_IN,
                    assetIn: address(inputToken),
                    assetOut: address(outputToken),
                    amount: amount,
                    userData: bytes("")
                }),
                IBalancerV2Vault.FundManagement({
                    sender: address(this),
                    fromInternalBalance: false,
                    recipient: payable(address(this)),
                    toInternalBalance: false
                }),
                minimumOutput,
                deadline
            );
            inputToken.forceApprove(address(binding.router), 0);
        } else {
            inputToken.forceApprove(address(binding.router), amount);
        if (binding.protocol == ExitProtocol.UniswapV3Fee) {
            output = binding.router.exactInputSingle(
                IUniswapV3SwapRouter.ExactInputSingleParams({
                    tokenIn: address(inputToken),
                    tokenOut: address(outputToken),
                    fee: binding.routeKey,
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
        } else if (binding.protocol == ExitProtocol.SlipstreamTickSpacing) {
            output = ISlipstreamSwapRouter(address(binding.router)).exactInputSingle(
                ISlipstreamSwapRouter.ExactInputSingleParams({
                    tokenIn: address(inputToken),
                    tokenOut: address(outputToken),
                    tickSpacing: int24(uint24(binding.routeKey)),
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
        } else if (binding.protocol == ExitProtocol.UniswapV2Router02) {
            address[] memory path = new address[](2);
            path[0] = address(inputToken);
            path[1] = address(outputToken);
            uint256[] memory amounts = IUniswapV2Router02(
                address(binding.router)
            ).swapExactTokensForTokens(
                    amount,
                    minimumOutput,
                    path,
                    address(this),
                    deadline
                );
            output = amounts[amounts.length - 1];
        } else if (binding.protocol == ExitProtocol.UniswapV3Router02) {
            output = IUniswapV3SwapRouter02(address(binding.router))
                .exactInputSingle(
                    IUniswapV3SwapRouter02.ExactInputSingleParams({
                        tokenIn: address(inputToken),
                        tokenOut: address(outputToken),
                        fee: binding.routeKey,
                        recipient: address(this),
                        amountIn: amount,
                        amountOutMinimum: minimumOutput,
                        sqrtPriceLimitX96: 0
                    })
                );
        } else if (binding.protocol == ExitProtocol.AlgebraIntegralPath) {
            output = IAlgebraIntegralSwapRouter(address(binding.router)).exactInput(
                IAlgebraIntegralSwapRouter.ExactInputParams({
                    path: address(inputToken) == address(depositToken)
                        ? abi.encodePacked(
                            address(inputToken),
                            binding.secondPoolDeployer,
                            binding.intermediateToken,
                            binding.firstPoolDeployer,
                            address(outputToken)
                        )
                        : abi.encodePacked(
                            address(inputToken),
                            binding.firstPoolDeployer,
                            binding.intermediateToken,
                            binding.secondPoolDeployer,
                            address(outputToken)
                        ),
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput
                })
            );
        } else {
            output = IAlgebraIntegralSwapRouter(address(binding.router)).exactInput(
                IAlgebraIntegralSwapRouter.ExactInputParams({
                    path: abi.encodePacked(
                        address(inputToken),
                        address(outputToken)
                    ),
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput
                })
            );
        }
            inputToken.forceApprove(address(binding.router), 0);
        }
        uint256 outputAfter = outputToken.balanceOf(address(this));
        if (outputAfter < outputBefore) {
            revert ResidualBalance(address(outputToken), outputBefore, outputAfter);
        }
        uint256 actualOutput = outputAfter - outputBefore;
        if (actualOutput < minimumOutput) {
            revert Unprofitable(minimumOutput, actualOutput);
        }
        return actualOutput;
    }
    // slither-disable-end reentrancy-balance

    function _validateExecution(
        uint256 amount,
        uint32 primarySharePpm,
        uint256 minimumProfit,
        uint256 deadline
    ) private view {
        if (amount == 0 || minimumProfit == 0) revert ZeroAmount();
        if (primarySharePpm > SHARE_SCALE) revert InvalidShare(primarySharePpm);
        if ((!hasSecondaryExit || sequentialExit) && primarySharePpm != SHARE_SCALE) {
            revert InvalidShare(primarySharePpm);
        }
        // Timestamp is only an expiry guard and cannot increase executor profit.
        // slither-disable-next-line timestamp
        if (block.timestamp > deadline) {
            revert DeadlineExpired(deadline, block.timestamp);
        }
        if (entrySwap && primarySharePpm != SHARE_SCALE) {
            revert InvalidShare(primarySharePpm);
        }
        if (!entrySwap) _requireDepositLimit(amount);
    }

    function _requireDepositLimit(uint256 amount) private view {
        uint256 limit = depositTokenIndex == 0
            ? vault.deposit0Max()
            : vault.deposit1Max();
        if (amount >= limit) revert DepositLimitExceeded(amount, limit);
    }

    function _startingBalances() private view returns (StartingBalances memory) {
        return StartingBalances({
            deposit: depositToken.balanceOf(address(this)),
            paired: pairedToken.balanceOf(address(this)),
            shares: vaultShares.balanceOf(address(this)),
            intermediate: sequentialExit
                ? sequentialIntermediateToken.balanceOf(address(this))
                : 0
        });
    }

    function _flashToken() private view returns (IERC20) {
        return entrySwap ? pairedToken : depositToken;
    }

    function _startingFlashBalance(
        StartingBalances memory starting
    ) private view returns (uint256) {
        return entrySwap ? starting.paired : starting.deposit;
    }

    function _validateExit(
        address poolAddress,
        address routerAddress,
        bytes32 expectedRouterCodeHash,
        ExitProtocol protocol,
        uint24 expectedRouteKey,
        address intermediateToken,
        address firstPoolDeployer,
        address secondPoolDeployer,
        address checkedDeposit,
        address checkedPaired
    ) private view returns (ExitBinding memory binding) {
        if (poolAddress == address(0) || routerAddress == address(0)) {
            revert InvalidAddress();
        }
        binding.pool = IUniswapV3Pool(poolAddress);
        binding.router = IUniswapV3SwapRouter(routerAddress);
        binding.protocol = protocol;
        binding.routeKey = expectedRouteKey;
        binding.intermediateToken = intermediateToken;
        binding.firstPoolDeployer = firstPoolDeployer;
        binding.secondPoolDeployer = secondPoolDeployer;
        if (routerAddress.codehash != expectedRouterCodeHash) revert InvalidPool();
        if (protocol == ExitProtocol.UniswapV3Fee) {
            if (
                intermediateToken != address(0) ||
                firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0) ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
                binding.pool.fee() != expectedRouteKey
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.SlipstreamTickSpacing) {
            bool usesRamsesDeployer = firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0);
            if (
                intermediateToken != address(0) ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
                expectedRouteKey > uint24(type(int24).max) ||
                binding.pool.tickSpacing() != int24(uint24(expectedRouteKey))
            ) revert InvalidPool();
            if (usesRamsesDeployer) {
                if (
                    firstPoolDeployer == address(0) ||
                    secondPoolDeployer == address(0) ||
                    IRamsesV3SwapRouter(routerAddress).deployer() !=
                    firstPoolDeployer ||
                    binding.pool.factory() != secondPoolDeployer ||
                    IRamsesV3Factory(secondPoolDeployer).getPool(
                        checkedDeposit,
                        checkedPaired,
                        int24(uint24(expectedRouteKey))
                    ) != poolAddress
                ) revert InvalidPool();
            } else if (
                ISlipstreamSwapRouter(routerAddress).factory() !=
                binding.pool.factory()
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.AlgebraIntegralPath) {
            // Algebra Integral encodes each hop as token/deployer/token. This
            // executor intentionally admits one immutable two-hop route only.
            if (
                expectedRouteKey != 0 ||
                intermediateToken == address(0) ||
                intermediateToken == checkedPaired ||
                intermediateToken == checkedDeposit ||
                !_matchesPair(binding.pool, checkedPaired, intermediateToken)
            ) revert InvalidRoute();
        } else if (protocol == ExitProtocol.SolidlyPair) {
            if (
                intermediateToken != address(0) ||
                firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0) ||
                poolAddress != routerAddress ||
                expectedRouteKey > 1 ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
                ISolidlyPair(poolAddress).stable() != (expectedRouteKey == 1)
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.BalancerV2) {
            IBalancerV2Pool balancerPool = IBalancerV2Pool(poolAddress);
            if (
                intermediateToken != address(0) ||
                firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0) ||
                poolAddress == routerAddress ||
                expectedRouteKey != 0 ||
                balancerPool.getVault() != routerAddress
            ) revert InvalidPool();
            // Only token identity is part of the immutable route binding; live
            // balances and last-change metadata are intentionally irrelevant.
            // slither-disable-next-line unused-return
            (address[] memory tokens, , ) = IBalancerV2Vault(routerAddress)
                .getPoolTokens(balancerPool.getPoolId());
            if (
                tokens.length != 2 ||
                !((tokens[0] == checkedDeposit && tokens[1] == checkedPaired) ||
                    (tokens[0] == checkedPaired && tokens[1] == checkedDeposit))
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.AlgebraIntegralSingle) {
            if (
                expectedRouteKey != 0 ||
                intermediateToken != address(0) ||
                firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0) ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired)
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.UniswapV2Router02) {
            if (
                intermediateToken != address(0) ||
                firstPoolDeployer == address(0) ||
                secondPoolDeployer != address(0) ||
                poolAddress == routerAddress ||
                expectedRouteKey != 0 ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
                IUniswapV2Router02(routerAddress).factory() !=
                firstPoolDeployer ||
                IUniswapV2Factory(firstPoolDeployer).getPair(
                    checkedDeposit,
                    checkedPaired
                ) != poolAddress
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.UniswapV3Router02) {
            if (
                intermediateToken != address(0) ||
                firstPoolDeployer != address(0) ||
                secondPoolDeployer != address(0) ||
                !_matchesPair(binding.pool, checkedDeposit, checkedPaired) ||
                binding.pool.fee() != expectedRouteKey ||
                IUniswapV3SwapRouter02(routerAddress).factory() !=
                binding.pool.factory()
            ) revert InvalidPool();
        } else {
            revert InvalidRoute();
        }
    }

    function _validatePrimaryExit(
        Configuration memory config,
        address checkedDeposit,
        address checkedPaired
    ) private view returns (ExitBinding memory) {
        return
            _validateExit(
                config.primaryExitPoolAddress,
                config.primaryExitRouterAddress,
                config.expectedPrimaryExitRouterCodeHash,
                config.primaryExitProtocol,
                config.expectedPrimaryExitRouteKey,
                config.primaryExitIntermediateToken,
                config.primaryFirstPoolDeployer,
                config.primarySecondPoolDeployer,
                checkedDeposit,
                checkedPaired
            );
    }

    function _validateSecondaryExit(
        Configuration memory config,
        address checkedDeposit,
        address checkedPaired
    ) private view returns (ExitBinding memory) {
        return
            _validateExit(
                config.secondaryExitPoolAddress,
                config.secondaryExitRouterAddress,
                config.expectedSecondaryExitRouterCodeHash,
                config.secondaryExitProtocol,
                config.expectedSecondaryExitRouteKey,
                config.secondaryExitIntermediateToken,
                config.secondaryFirstPoolDeployer,
                config.secondarySecondPoolDeployer,
                checkedDeposit,
                checkedPaired
            );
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
