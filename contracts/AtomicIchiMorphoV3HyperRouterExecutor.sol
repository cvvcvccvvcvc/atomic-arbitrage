// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AtomicIchiMorphoV3HyperBase} from "./AtomicIchiMorphoV3HyperBase.sol";
import {IUniswapV3Pool} from "./interfaces/IUniswapV3Pool.sol";
import {IUniswapV3SwapRouter} from "./interfaces/IUniswapV3SwapRouter.sol";
import {ISlipstreamSwapRouter} from "./interfaces/ISlipstreamSwapRouter.sol";

/// @notice Compact HyperEVM executor for reviewed fee-keyed and tick-keyed V3 routers.
contract AtomicIchiMorphoV3HyperRouterExecutor is AtomicIchiMorphoV3HyperBase {
    using SafeERC20 for IERC20;

    IUniswapV3Pool public immutable exitPool;
    IUniswapV3SwapRouter public immutable exitRouter;
    ExitProtocol public immutable exitProtocol;
    uint24 public immutable exitRouteKey;

    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) AtomicIchiMorphoV3HyperBase(initialOwner, initialOperator, config) {
        if (hasSecondExit) revert InvalidRoute();
        if (
            config.exitProtocol != ExitProtocol.UniswapV3Fee &&
            config.exitProtocol != ExitProtocol.SlipstreamTickSpacing
        ) revert InvalidRoute();
        if (
            config.exitPoolAddress.codehash != config.expectedExitPoolCodeHash ||
            config.exitRouterAddress.codehash != config.expectedExitRouterCodeHash ||
            !_matchesPair(
                config.exitPoolAddress,
                address(pairedToken),
                address(depositToken)
            )
        ) revert InvalidPool();

        IUniswapV3Pool checkedPool = IUniswapV3Pool(config.exitPoolAddress);
        IUniswapV3SwapRouter checkedRouter = IUniswapV3SwapRouter(
            config.exitRouterAddress
        );
        if (config.exitProtocol == ExitProtocol.UniswapV3Fee) {
            if (
                checkedPool.fee() != config.expectedExitRouteKey ||
                checkedPool.factory() != checkedRouter.factory()
            ) revert InvalidPool();
        } else if (
            config.expectedExitRouteKey > uint24(type(int24).max) ||
            checkedPool.tickSpacing() !=
            int24(uint24(config.expectedExitRouteKey))
        ) revert InvalidPool();

        exitPool = checkedPool;
        exitRouter = checkedRouter;
        exitProtocol = config.exitProtocol;
        exitRouteKey = config.expectedExitRouteKey;
    }

    // The immutable router is called inside the base contract's authenticated
    // execution phase; output is verified from the post-call balance delta.
    // slither-disable-start reentrancy-balance
    function _swap(
        uint256 amount,
        uint256 minimumOutput,
        uint256 deadline
    ) internal override returns (uint256 output) {
        uint256 outputBefore = depositToken.balanceOf(address(this));
        pairedToken.forceApprove(address(exitRouter), amount);
        if (exitProtocol == ExitProtocol.UniswapV3Fee) {
            output = exitRouter.exactInputSingle(
                IUniswapV3SwapRouter.ExactInputSingleParams({
                    tokenIn: address(pairedToken),
                    tokenOut: address(depositToken),
                    fee: exitRouteKey,
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
        } else {
            output = ISlipstreamSwapRouter(address(exitRouter)).exactInputSingle(
                ISlipstreamSwapRouter.ExactInputSingleParams({
                    tokenIn: address(pairedToken),
                    tokenOut: address(depositToken),
                    tickSpacing: int24(uint24(exitRouteKey)),
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amount,
                    amountOutMinimum: minimumOutput,
                    sqrtPriceLimitX96: 0
                })
            );
        }
        pairedToken.forceApprove(address(exitRouter), 0);
        uint256 actualOutput = depositToken.balanceOf(address(this)) - outputBefore;
        if (actualOutput < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, actualOutput);
        }
        return actualOutput;
    }
    // slither-disable-end reentrancy-balance

    function _requireRouteCleanState() internal view override {
        _requireZeroAllowance(pairedToken, address(exitRouter));
    }
}
