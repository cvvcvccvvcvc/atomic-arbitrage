// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Ramses/Shadow-style V3 router keyed by pool tick spacing.
interface ISlipstreamSwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        int24 tickSpacing;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function factory() external view returns (address);

    function exactInputSingle(
        ExactInputSingleParams calldata params
    ) external payable returns (uint256 amountOut);
}

/// @notice Ramses-derived routers expose the pool deployer instead of a factory.
interface IRamsesV3SwapRouter {
    function deployer() external view returns (address);
}

/// @notice Factory lookup used to bind a Ramses-derived pool to its router.
interface IRamsesV3Factory {
    function getPool(
        address tokenA,
        address tokenB,
        int24 tickSpacing
    ) external view returns (address);
}
