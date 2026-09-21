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
import {IUniswapV3SwapRouter} from "./interfaces/IUniswapV3SwapRouter.sol";
import {IUniswapV3SwapRouter02} from "./interfaces/IUniswapV3SwapRouter02.sol";
import {ISlipstreamSwapRouter} from "./interfaces/ISlipstreamSwapRouter.sol";
import {ISolidlyPair} from "./interfaces/ISolidlyPair.sol";
import {
    IAlgebraIntegralPool,
    IAlgebraSwapCallback
} from "./interfaces/IAlgebraIntegralPool.sol";
import {
    IUniswapV2Factory,
    IUniswapV2Router02
} from "./interfaces/IUniswapV2Router02.sol";

/// @notice Restricted Morpho-funded ICHI cycle over one reviewed reversible route.
/// @dev One deployment is bound to one chain, Vault, Morpho instance and route.
contract AtomicIchiMorphoV3Executor is
    IMorphoFlashLoanCallback,
    IAlgebraSwapCallback,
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
        AlgebraIntegralPool,
        UniswapV2Router02SupportingFeeOnTransfer
    }

    struct Configuration {
        uint256 expectedChainId;
        bytes32 expectedMorphoCodeHash;
        bytes32 expectedExitPoolCodeHash;
        bytes32 expectedExitRouterCodeHash;
        bytes32 expectedSecondExitPoolCodeHash;
        bytes32 expectedSecondExitRouterCodeHash;
        address vaultAddress;
        uint8 depositTokenIndex;
        bool entrySwap;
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

    struct ExitBinding {
        IUniswapV3Pool pool;
        IUniswapV3SwapRouter router;
        ExitProtocol protocol;
        uint24 routeKey;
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
    error InvalidSwapCallback(address caller);
    error InvalidSwapInput(address token, uint256 maximum, uint256 actual);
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

    uint160 private constant MIN_SQRT_RATIO = 4295128739;
    uint160 private constant MAX_SQRT_RATIO =
        1461446703485210103287273052203988822378723970342;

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
    IUniswapV3Pool public immutable exitPool;
    IUniswapV3SwapRouter public immutable exitRouter;
    ExitProtocol public immutable exitProtocol;
    uint24 public immutable exitRouteKey;
    address public immutable exitIntermediateToken;
    IUniswapV3Pool public immutable secondExitPool;
    IUniswapV3SwapRouter public immutable secondExitRouter;
    ExitProtocol public immutable secondExitProtocol;
    uint24 public immutable secondExitRouteKey;
    bool public immutable hasSecondExit;
    bool public immutable entrySwap;

    address public operator;
    FlashPhase public flashPhase;
    bytes32 public activeRequestHash;

    modifier onlyOperator() {
        if (msg.sender != operator) revert OnlyOperator(msg.sender);
        _;
    }

    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) Ownable(initialOwner) {
        if (block.chainid != config.expectedChainId) {
            revert WrongChain(config.expectedChainId, block.chainid);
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

        address primaryOutput = checkedHasSecondExit
            ? config.exitIntermediateToken
            : checkedDeposit;
        ExitBinding memory primary = _validatePrimaryExit(
            config,
            checkedPaired,
            primaryOutput
        );
        // Solidity zero-initializes the absent optional binding; constructor
        // validation above rejects every partially populated alternative.
        // slither-disable-next-line uninitialized-local
        ExitBinding memory secondary;
        if (checkedHasSecondExit) {
            secondary = _validateSecondaryExit(config, checkedDeposit);
        }

        depositToken = IERC20(checkedDeposit);
        pairedToken = IERC20(checkedPaired);
        vaultShares = IERC20(config.vaultAddress);
        vault = checkedVault;
        sourcePool = config.sourcePoolAddress;
        depositTokenIndex = config.depositTokenIndex;
        morpho = IMorpho(config.morphoAddress);
        exitPool = primary.pool;
        exitRouter = primary.router;
        exitProtocol = primary.protocol;
        exitRouteKey = primary.routeKey;
        exitIntermediateToken = config.exitIntermediateToken;
        secondExitPool = secondary.pool;
        secondExitRouter = secondary.router;
        secondExitProtocol = secondary.protocol;
        secondExitRouteKey = secondary.routeKey;
        hasSecondExit = checkedHasSecondExit;
        entrySwap = config.entrySwap;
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

    // The only intended reentry is Morpho's authenticated callback. The public
    // entry remains nonReentrant and the callback is bound to one request hash.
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
        IERC20 flashToken = _flashToken();
        uint256 morphoBalanceBefore = flashToken.balanceOf(address(morpho));
        activeRequestHash = keccak256(callbackData);
        flashPhase = FlashPhase.Requested;

        morpho.flashLoan(address(flashToken), amount, callbackData);

        _requirePhase(FlashPhase.CallbackComplete);
        if (flashToken.balanceOf(address(morpho)) != morphoBalanceBefore) {
            revert FlashBalanceMismatch(
                morphoBalanceBefore,
                flashToken.balanceOf(address(morpho))
            );
        }
        _requireZeroAllowance(flashToken, address(morpho));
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
        _requireCleanState(starting);
    }
    // slither-disable-end reentrancy-balance,reentrancy-no-eth,reentrancy-benign

    // This callback runs inside executeFlash's nonReentrant frame. It binds the
    // sole Morpho caller and request hash, then changes the phase before any
    // route call, so a nested callback fails before another external effect.
    // The post-call phase write and event complete that authenticated callback.
    // slither-disable-start reentrancy-no-eth,reentrancy-events
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert InvalidFlashCallback(msg.sender);
        _requirePhase(FlashPhase.Requested);
        if (keccak256(data) != activeRequestHash) revert InvalidFlashContext();
        FlashRequest memory request = abi.decode(data, (FlashRequest));
        if (assets != request.amount) {
            revert FlashAmountMismatch(request.amount, assets);
        }
        IERC20 flashToken = _flashToken();
        uint256 expectedBalance = (entrySwap
            ? request.starting.paired
            : request.starting.deposit) + assets;
        uint256 actualBalance = flashToken.balanceOf(address(this));
        if (actualBalance != expectedBalance) {
            revert FlashAmountMismatch(expectedBalance, actualBalance);
        }

        flashPhase = FlashPhase.Executing;
        RouteResult memory result = _executeRoute(request);
        flashToken.forceApprove(address(morpho), assets);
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

    /// @dev The Algebra pool is immutable and bytecode-pinned in the constructor.
    /// The callback remains inside the authenticated Morpho execution phase and
    /// may pull no more paired token than the exact-input swap requested.
    function algebraSwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata data
    ) external {
        bool primaryCallback =
            exitProtocol == ExitProtocol.AlgebraIntegralPool &&
            msg.sender == address(exitPool);
        bool secondaryCallback =
            hasSecondExit &&
            secondExitProtocol == ExitProtocol.AlgebraIntegralPool &&
            msg.sender == address(secondExitPool);
        if (!primaryCallback && !secondaryCallback) {
            revert InvalidSwapCallback(msg.sender);
        }
        _requirePhase(FlashPhase.Executing);

        (address expectedInput, uint256 maximumInput) = abi.decode(
            data,
            (address, uint256)
        );
        IUniswapV3Pool callbackPool = primaryCallback
            ? exitPool
            : secondExitPool;
        // Both locals are assigned by one valid one-sided delta branch; every
        // other delta shape reverts before either value can be observed.
        // slither-disable-next-line uninitialized-local
        address inputToken;
        // slither-disable-next-line uninitialized-local
        uint256 actualInput;
        if (amount0Delta > 0 && amount1Delta <= 0) {
            inputToken = callbackPool.token0();
            actualInput = uint256(amount0Delta);
        } else if (amount1Delta > 0 && amount0Delta <= 0) {
            inputToken = callbackPool.token1();
            actualInput = uint256(amount1Delta);
        } else {
            revert InvalidSwapInput(address(0), maximumInput, 0);
        }
        if (
            inputToken != expectedInput ||
            actualInput == 0 ||
            actualInput > maximumInput
        ) {
            revert InvalidSwapInput(inputToken, maximumInput, actualInput);
        }
        IERC20(inputToken).safeTransfer(msg.sender, actualInput);
    }

    function _executeRoute(
        FlashRequest memory request
    ) private returns (RouteResult memory result) {
        if (entrySwap) return _executeEntrySwapRoute(request);
        return _executeDirectDepositRoute(request);
    }

    function _executeDirectDepositRoute(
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
        result.swapOutput = _swapRoute(
            result.pairedSold,
            minimumSwapOutput,
            request.deadline,
            false
        );
        _requireBalance(pairedToken, request.starting.paired);

        uint256 beforeRepayment = depositToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        result.profitBeforeRepayment =
            beforeRepayment - request.amount - request.starting.deposit;
    }

    function _executeEntrySwapRoute(
        FlashRequest memory request
    ) private returns (RouteResult memory result) {
        uint256 depositAmount = _swapRoute(
            request.amount,
            1,
            request.deadline,
            false
        );
        _requireDepositLimit(depositAmount);
        (result.shares, result.pairedSold) = _depositAndWithdraw(
            depositAmount,
            request.starting
        );

        uint256 requiredBeforeRepayment =
            request.starting.paired + request.amount + request.minimumProfit;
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
            result.swapOutput = _swapRoute(
                returnedDeposit,
                minimumSwapOutput,
                request.deadline,
                true
            );
        }
        _requireBalance(depositToken, request.starting.deposit);

        uint256 beforeRepayment = pairedToken.balanceOf(address(this));
        if (beforeRepayment < requiredBeforeRepayment) {
            revert Unprofitable(requiredBeforeRepayment, beforeRepayment);
        }
        result.profitBeforeRepayment =
            beforeRepayment - request.amount - request.starting.paired;
    }

    // Balance deltas bracket the immutable Vault call and verify its report.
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

    function _swapRoute(
        uint256 amount,
        uint256 minimumOutput,
        uint256 deadline,
        bool reverse
    ) private returns (uint256 output) {
        if (!hasSecondExit) {
            return
                _swapHop(
                    exitPool,
                    exitRouter,
                    exitProtocol,
                    exitRouteKey,
                    reverse ? depositToken : pairedToken,
                    reverse ? pairedToken : depositToken,
                    amount,
                    minimumOutput,
                    deadline
                );
        }
        IERC20 intermediate = IERC20(exitIntermediateToken);
        if (!reverse) {
            uint256 forwardIntermediateOutput = _swapHop(
                exitPool,
                exitRouter,
                exitProtocol,
                exitRouteKey,
                pairedToken,
                intermediate,
                amount,
                1,
                deadline
            );
            return
                _swapHop(
                    secondExitPool,
                    secondExitRouter,
                    secondExitProtocol,
                    secondExitRouteKey,
                    intermediate,
                    depositToken,
                    forwardIntermediateOutput,
                    minimumOutput,
                    deadline
                );
        }
        uint256 intermediateOutput = _swapHop(
            secondExitPool,
            secondExitRouter,
            secondExitProtocol,
            secondExitRouteKey,
            depositToken,
            intermediate,
            amount,
            1,
            deadline
        );
        return
            _swapHop(
                exitPool,
                exitRouter,
                exitProtocol,
                exitRouteKey,
                intermediate,
                pairedToken,
                intermediateOutput,
                minimumOutput,
                deadline
            );
    }

    // All route calls stay inside executeFlash's nonReentrant frame. The only
    // permitted swap callback also requires the immutable pool and Executing
    // phase; output is checked from the post-call balance delta.
    // slither-disable-start reentrancy-balance
    function _swapHop(
        IUniswapV3Pool pool,
        IUniswapV3SwapRouter router,
        ExitProtocol protocol,
        uint24 routeKey,
        IERC20 inputToken,
        IERC20 outputToken,
        uint256 amount,
        uint256 minimumOutput,
        uint256 deadline
    ) private returns (uint256 output) {
        uint256 outputBefore = outputToken.balanceOf(address(this));
        if (protocol == ExitProtocol.SolidlyPair) {
            ISolidlyPair pair = ISolidlyPair(address(pool));
            output = pair.getAmountOut(amount, address(inputToken));
            if (output < minimumOutput) {
                revert SwapOutputTooLow(minimumOutput, output);
            }
            inputToken.safeTransfer(address(pair), amount);
            bool outputIsToken0 = pair.token0() == address(outputToken);
            pair.swap(
                outputIsToken0 ? output : 0,
                outputIsToken0 ? 0 : output,
                address(this),
                bytes("")
            );
        } else if (protocol == ExitProtocol.AlgebraIntegralPool) {
            bool zeroToOne = pool.token0() == address(inputToken);
            // Algebra's signed return values are not the settlement boundary;
            // the exact ERC20 balance delta below is.
            // slither-disable-next-line unused-return
            IAlgebraIntegralPool(address(pool)).swap(
                address(this),
                zeroToOne,
                int256(amount),
                zeroToOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
                abi.encode(address(inputToken), amount)
            );
        } else {
            inputToken.forceApprove(address(router), amount);
            if (protocol == ExitProtocol.UniswapV3Fee) {
                output = router.exactInputSingle(
                IUniswapV3SwapRouter.ExactInputSingleParams({
                    tokenIn: address(inputToken),
                    tokenOut: address(outputToken),
                    fee: routeKey,
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
            } else if (protocol == ExitProtocol.SlipstreamTickSpacing) {
                output = ISlipstreamSwapRouter(address(router)).exactInputSingle(
                ISlipstreamSwapRouter.ExactInputSingleParams({
                    tokenIn: address(inputToken),
                    tokenOut: address(outputToken),
                    tickSpacing: int24(uint24(routeKey)),
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
            } else if (protocol == ExitProtocol.UniswapV3Router02) {
                output = IUniswapV3SwapRouter02(address(router)).exactInputSingle(
                IUniswapV3SwapRouter02.ExactInputSingleParams({
                    tokenIn: address(inputToken),
                    tokenOut: address(outputToken),
                    fee: routeKey,
                    recipient: address(this),
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
            } else if (protocol == ExitProtocol.UniswapV2Router02) {
                address[] memory path = new address[](2);
                path[0] = address(inputToken);
                path[1] = address(outputToken);
                uint256[] memory amounts = IUniswapV2Router02(address(router))
                    .swapExactTokensForTokens(
                        amount,
                        minimumOutput,
                        path,
                        address(this),
                        deadline
                    );
                output = amounts[amounts.length - 1];
            } else {
                address[] memory path = new address[](2);
                path[0] = address(inputToken);
                path[1] = address(outputToken);
                IUniswapV2Router02(address(router))
                    .swapExactTokensForTokensSupportingFeeOnTransferTokens(
                        amount,
                        minimumOutput,
                        path,
                        address(this),
                        deadline
                    );
            }
            inputToken.forceApprove(address(router), 0);
        }
        uint256 actualOutput = outputToken.balanceOf(address(this)) - outputBefore;
        if (actualOutput < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, actualOutput);
        }
        return actualOutput;
    }
    // slither-disable-end reentrancy-balance

    function _validateExecution(
        uint256 amount,
        uint256 minimumProfit,
        uint256 deadline
    ) private view {
        if (amount == 0 || minimumProfit == 0) revert ZeroAmount();
        // Timestamp is only an expiry guard and cannot increase executor profit.
        // slither-disable-next-line timestamp
        if (block.timestamp > deadline) {
            revert DeadlineExpired(deadline, block.timestamp);
        }
        if (!entrySwap) _requireDepositLimit(amount);
    }

    function _requireDepositLimit(uint256 amount) private view {
        uint256 limit = depositTokenIndex == 0
            ? vault.deposit0Max()
            : vault.deposit1Max();
        if (amount >= limit) revert DepositLimitExceeded(amount, limit);
    }

    function _flashToken() private view returns (IERC20) {
        return entrySwap ? pairedToken : depositToken;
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

    function _validateExit(
        address poolAddress,
        address routerAddress,
        bytes32 expectedPoolCodeHash,
        bytes32 expectedRouterCodeHash,
        ExitProtocol protocol,
        uint24 expectedRouteKey,
        address inputToken,
        address outputToken
    ) private view returns (ExitBinding memory binding) {
        if (poolAddress == address(0) || routerAddress == address(0)) {
            revert InvalidAddress();
        }
        binding.pool = IUniswapV3Pool(poolAddress);
        binding.router = IUniswapV3SwapRouter(routerAddress);
        binding.protocol = protocol;
        binding.routeKey = expectedRouteKey;
        if (
            poolAddress.codehash != expectedPoolCodeHash ||
            routerAddress.codehash != expectedRouterCodeHash ||
            !_matchesPair(binding.pool, inputToken, outputToken)
        ) revert InvalidPool();
        if (protocol == ExitProtocol.UniswapV3Fee) {
            if (
                binding.pool.fee() != expectedRouteKey ||
                binding.pool.factory() != binding.router.factory()
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.SlipstreamTickSpacing) {
            if (
                expectedRouteKey > uint24(type(int24).max) ||
                binding.pool.tickSpacing() != int24(uint24(expectedRouteKey))
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.UniswapV3Router02) {
            if (
                binding.pool.fee() != expectedRouteKey ||
                binding.pool.factory() !=
                IUniswapV3SwapRouter02(routerAddress).factory()
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.SolidlyPair) {
            if (
                poolAddress != routerAddress ||
                expectedPoolCodeHash != expectedRouterCodeHash ||
                expectedRouteKey > 1 ||
                ISolidlyPair(poolAddress).stable() != (expectedRouteKey == 1)
            ) revert InvalidPool();
        } else if (protocol == ExitProtocol.AlgebraIntegralPool) {
            if (
                poolAddress != routerAddress ||
                expectedPoolCodeHash != expectedRouterCodeHash ||
                expectedRouteKey != 0 ||
                binding.pool.factory() == address(0)
            ) revert InvalidPool();
        } else if (
            protocol == ExitProtocol.UniswapV2Router02 ||
            protocol == ExitProtocol.UniswapV2Router02SupportingFeeOnTransfer
        ) {
            address factory = IUniswapV2Router02(routerAddress).factory();
            if (
                expectedRouteKey != 3_000 ||
                IUniswapV2Factory(factory).getPair(inputToken, outputToken) !=
                poolAddress
            ) revert InvalidPool();
        } else {
            revert InvalidRoute();
        }
    }

    function _validatePrimaryExit(
        Configuration memory config,
        address inputToken,
        address outputToken
    ) private view returns (ExitBinding memory) {
        return
            _validateExit(
                config.exitPoolAddress,
                config.exitRouterAddress,
                config.expectedExitPoolCodeHash,
                config.expectedExitRouterCodeHash,
                config.exitProtocol,
                config.expectedExitRouteKey,
                inputToken,
                outputToken
            );
    }

    function _validateSecondaryExit(
        Configuration memory config,
        address outputToken
    ) private view returns (ExitBinding memory) {
        return
            _validateExit(
                config.secondExitPoolAddress,
                config.secondExitRouterAddress,
                config.expectedSecondExitPoolCodeHash,
                config.expectedSecondExitRouterCodeHash,
                config.secondExitProtocol,
                config.expectedSecondExitRouteKey,
                config.exitIntermediateToken,
                outputToken
            );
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

    function _requireCleanState(StartingBalances memory starting) private view {
        _requireBalance(depositToken, starting.deposit);
        _requireBalance(pairedToken, starting.paired);
        if (hasSecondExit) {
            _requireBalance(
                IERC20(exitIntermediateToken),
                starting.intermediate
            );
            _requireZeroAllowance(
                IERC20(exitIntermediateToken),
                address(secondExitRouter)
            );
            _requireZeroAllowance(
                IERC20(exitIntermediateToken),
                address(exitRouter)
            );
        }
        _requireBalance(vaultShares, starting.shares);
        _requireZeroAllowance(depositToken, address(vault));
        _requireZeroAllowance(pairedToken, address(exitRouter));
        _requireZeroAllowance(depositToken, address(exitRouter));
        if (hasSecondExit) {
            _requireZeroAllowance(depositToken, address(secondExitRouter));
            _requireZeroAllowance(pairedToken, address(secondExitRouter));
        }
        _requireZeroAllowance(depositToken, address(morpho));
        _requireZeroAllowance(pairedToken, address(morpho));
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
