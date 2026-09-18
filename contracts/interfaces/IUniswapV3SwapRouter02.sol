// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Uniswap SwapRouter02 V3 entrypoint. Unlike the original V3 router,
/// the exact-input struct has no deadline field.
interface IUniswapV3SwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function factory() external view returns (address);

    function exactInputSingle(
        ExactInputSingleParams calldata params
    ) external payable returns (uint256 amountOut);
}
