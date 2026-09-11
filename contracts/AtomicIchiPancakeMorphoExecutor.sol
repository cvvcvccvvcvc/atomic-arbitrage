// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AtomicIchiPancakeRoute} from "./AtomicIchiPancakeRoute.sol";
import {IMorpho, IMorphoFlashLoanCallback} from "./interfaces/IMorpho.sol";

/// @notice Morpho-funded experiment for the reviewed Base ICHI/Pancake route.
/// @dev The executor never needs operator USDC principal. Gas remains external.
contract AtomicIchiPancakeMorphoExecutor is
    AtomicIchiPancakeRoute,
    IMorphoFlashLoanCallback
{
    using SafeERC20 for IERC20;

    enum FlashPhase {
        Idle,
        Requested,
        Executing,
        CallbackComplete
    }

    struct FlashRequest {
        address operator;
        uint256 amountInUSDC;
        uint256 minimumSurplusUSDC;
        uint256 deadline;
        StartingBalances starting;
    }

    error FlashAmountMismatch(uint256 expected, uint256 actual);
    error FlashBalanceMismatch(uint256 expected, uint256 actual);
    error InvalidFlashCallback(address caller);
    error InvalidFlashContext();
    error InvalidFlashPhase(FlashPhase expected, FlashPhase actual);
    error InvalidMorpho();
    error ResidualAllowance(address token, address spender, uint256 allowance);

    event Executed(
        address indexed operator,
        uint256 amountInUSDC,
        uint256 shares,
        uint256 wethSold,
        uint256 swapOutputUSDC,
        uint256 surplusUSDC
    );

    IMorpho public immutable morpho;
    FlashPhase public flashPhase;
    bytes32 public activeRequestHash;

    address private constant MORPHO_ADDRESS =
        0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;

    constructor(
        address initialOwner,
        address initialOperator
    ) AtomicIchiPancakeRoute(initialOwner, initialOperator) {
        if (MORPHO_ADDRESS.code.length == 0) revert InvalidMorpho();
        morpho = IMorpho(MORPHO_ADDRESS);
    }

    /// @notice Borrow USDC from Morpho and atomically execute the reviewed route.
    /// @param amountInUSDC Exact fee-free USDC principal requested from Morpho.
    /// @param minimumSurplusUSDC Required pre-gas surplus after Morpho repayment.
    /// @param deadline Last valid block timestamp for this call and the swap.
    /// @return surplusUSDC USDC paid to the operator after principal repayment.
    function executeFlash(
        uint256 amountInUSDC,
        uint256 minimumSurplusUSDC,
        uint256 deadline
    ) external onlyOperator whenNotPaused nonReentrant returns (uint256 surplusUSDC) {
        _validateExecution(amountInUSDC, deadline);
        _requirePhase(FlashPhase.Idle);

        StartingBalances memory starting = _startingBalances();
        FlashRequest memory request = FlashRequest({
            operator: msg.sender,
            amountInUSDC: amountInUSDC,
            minimumSurplusUSDC: minimumSurplusUSDC,
            deadline: deadline,
            starting: starting
        });
        bytes memory callbackData = abi.encode(request);
        uint256 morphoBalanceBefore = usdc.balanceOf(address(morpho));

        activeRequestHash = keccak256(callbackData);
        flashPhase = FlashPhase.Requested;
        // The callback is the intended reentry. nonReentrant blocks a second
        // entry, while callback origin, phase and context bind the allowed path.
        // slither-disable-next-line reentrancy-balance,reentrancy-no-eth,reentrancy-benign
        morpho.flashLoan(address(usdc), amountInUSDC, callbackData);

        _requirePhase(FlashPhase.CallbackComplete);
        uint256 morphoBalanceAfter = usdc.balanceOf(address(morpho));
        if (morphoBalanceAfter != morphoBalanceBefore) {
            revert FlashBalanceMismatch(morphoBalanceBefore, morphoBalanceAfter);
        }
        uint256 morphoAllowance = usdc.allowance(address(this), address(morpho));
        if (morphoAllowance != 0) {
            revert ResidualAllowance(address(usdc), address(morpho), morphoAllowance);
        }

        delete activeRequestHash;
        flashPhase = FlashPhase.Idle;

        uint256 finalUSDC = usdc.balanceOf(address(this));
        uint256 requiredFinalUSDC = starting.usdc + minimumSurplusUSDC;
        if (finalUSDC < requiredFinalUSDC) {
            revert Unprofitable(requiredFinalUSDC, finalUSDC);
        }
        surplusUSDC = finalUSDC - starting.usdc;
        if (surplusUSDC != 0) usdc.safeTransfer(msg.sender, surplusUSDC);
        _requireBalance(usdc, starting.usdc);
    }

    /// @inheritdoc IMorphoFlashLoanCallback
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert InvalidFlashCallback(msg.sender);
        _requirePhase(FlashPhase.Requested);
        if (keccak256(data) != activeRequestHash) revert InvalidFlashContext();

        FlashRequest memory request = abi.decode(data, (FlashRequest));
        if (request.amountInUSDC != assets) {
            revert FlashAmountMismatch(request.amountInUSDC, assets);
        }

        flashPhase = FlashPhase.Executing;
        // Only fixed Vault/router/token addresses are reachable, and another
        // callback cannot pass both the Morpho-origin and Executing-phase gates.
        // slither-disable-next-line reentrancy-no-eth,reentrancy-events
        RouteResult memory result = _executeRoute(
            assets,
            request.minimumSurplusUSDC,
            request.deadline,
            request.starting
        );
        uint256 surplusUSDC = result.finalUSDC - request.starting.usdc - assets;

        usdc.forceApprove(address(morpho), assets);
        flashPhase = FlashPhase.CallbackComplete;

        emit Executed(
            request.operator,
            assets,
            result.shares,
            result.wethReceived,
            result.swapOutputUSDC,
            surplusUSDC
        );
    }

    function _requirePhase(FlashPhase expected) private view {
        FlashPhase actual = flashPhase;
        if (actual != expected) revert InvalidFlashPhase(expected, actual);
    }
}
