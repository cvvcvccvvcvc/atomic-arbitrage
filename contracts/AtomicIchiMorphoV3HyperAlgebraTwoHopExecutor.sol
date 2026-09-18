// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {
    AtomicIchiMorphoV3HyperAlgebraBase
} from "./AtomicIchiMorphoV3HyperAlgebraBase.sol";
import {IUniswapV3Pool} from "./interfaces/IUniswapV3Pool.sol";
import {IUniswapV3SwapRouter} from "./interfaces/IUniswapV3SwapRouter.sol";

/// @notice Compact HyperEVM executor for one reviewed Algebra to V3 exit.
contract AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor is
    AtomicIchiMorphoV3HyperAlgebraBase
{
    using SafeERC20 for IERC20;

    IUniswapV3SwapRouter private immutable secondExitRouter;
    uint24 private immutable secondExitRouteKey;

    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) AtomicIchiMorphoV3HyperAlgebraBase(initialOwner, initialOperator, config) {
        if (
            !hasSecondExit ||
            config.secondExitProtocol != ExitProtocol.UniswapV3Fee
        ) revert InvalidRoute();
        IUniswapV3Pool checkedPool = IUniswapV3Pool(
            config.secondExitPoolAddress
        );
        IUniswapV3SwapRouter checkedRouter = IUniswapV3SwapRouter(
            config.secondExitRouterAddress
        );
        if (
            config.secondExitPoolAddress.codehash !=
            config.expectedSecondExitPoolCodeHash ||
            config.secondExitRouterAddress.codehash !=
            config.expectedSecondExitRouterCodeHash ||
            !_matchesPair(
                config.secondExitPoolAddress,
                config.exitIntermediateToken,
                address(depositToken)
            ) ||
            checkedPool.fee() != config.expectedSecondExitRouteKey ||
            checkedPool.factory() != checkedRouter.factory()
        ) revert InvalidPool();

        secondExitRouter = checkedRouter;
        secondExitRouteKey = config.expectedSecondExitRouteKey;
    }

    // Both immutable exits run inside the authenticated execution phase and
    // their output is verified from post-call balance deltas.
    // slither-disable-start reentrancy-balance
    function _swap(
        uint256 amount,
        uint256 minimumOutput,
        uint256 deadline
    ) internal override returns (uint256 output) {
        IERC20 intermediate = IERC20(exitIntermediateToken);
        uint256 intermediateAmount = _swapAlgebra(
            pairedToken,
            intermediate,
            amount,
            1
        );

        uint256 outputBefore = depositToken.balanceOf(address(this));
        intermediate.forceApprove(address(secondExitRouter), intermediateAmount);
        uint256 reportedOutput = secondExitRouter.exactInputSingle(
            IUniswapV3SwapRouter.ExactInputSingleParams({
                tokenIn: address(intermediate),
                tokenOut: address(depositToken),
                fee: secondExitRouteKey,
                recipient: address(this),
                deadline: deadline,
                amountIn: intermediateAmount,
                amountOutMinimum: minimumOutput,
                sqrtPriceLimitX96: 0
            })
        );
        intermediate.forceApprove(address(secondExitRouter), 0);
        output = depositToken.balanceOf(address(this)) - outputBefore;
        if (reportedOutput < minimumOutput || output < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, output);
        }
    }
    // slither-disable-end reentrancy-balance

    function _requireRouteCleanState() internal view override {
        _requireZeroAllowance(pairedToken, address(exitPool));
        _requireZeroAllowance(
            IERC20(exitIntermediateToken),
            address(secondExitRouter)
        );
    }
}
