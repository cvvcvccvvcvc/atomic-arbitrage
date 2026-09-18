// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ISolidlyPair {
    function token0() external view returns (address);

    function token1() external view returns (address);

    function stable() external view returns (bool);

    function getAmountOut(
        uint256 amountIn,
        address tokenIn
    ) external view returns (uint256 amountOut);

    function swap(
        uint256 amount0Out,
        uint256 amount1Out,
        address to,
        bytes calldata data
    ) external;
}
