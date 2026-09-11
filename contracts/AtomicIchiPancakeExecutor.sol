// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AtomicIchiPancakeRoute} from "./AtomicIchiPancakeRoute.sol";

/// @notice Owned-capital control implementation for the reviewed Base route.
/// @dev No deployment of this prototype is authorized. The caller chooses a
///      minimum USDC surplus large enough to cover externally paid gas.
contract AtomicIchiPancakeExecutor is AtomicIchiPancakeRoute {
    using SafeERC20 for IERC20;

    event Executed(
        address indexed operator,
        uint256 amountInUSDC,
        uint256 shares,
        uint256 wethSold,
        uint256 swapOutputUSDC,
        uint256 surplusUSDC
    );

    constructor(
        address initialOwner,
        address initialOperator
    ) AtomicIchiPancakeRoute(initialOwner, initialOperator) {}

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
        _validateExecution(amountInUSDC, deadline);
        StartingBalances memory starting = _startingBalances();

        usdc.safeTransferFrom(msg.sender, address(this), amountInUSDC);
        RouteResult memory result = _executeRoute(
            amountInUSDC,
            minimumSurplusUSDC,
            deadline,
            starting
        );

        uint256 payoutUSDC = result.finalUSDC - starting.usdc;
        surplusUSDC = payoutUSDC - amountInUSDC;
        usdc.safeTransfer(msg.sender, payoutUSDC);
        _requireBalance(usdc, starting.usdc);

        emit Executed(
            msg.sender,
            amountInUSDC,
            result.shares,
            result.wethReceived,
            result.swapOutputUSDC,
            surplusUSDC
        );
    }
}
