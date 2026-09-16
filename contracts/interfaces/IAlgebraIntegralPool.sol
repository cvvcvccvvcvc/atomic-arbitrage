// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IAlgebraIntegralPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function plugin() external view returns (address);

    function flash(
        address recipient,
        uint256 amount0,
        uint256 amount1,
        bytes calldata data
    ) external;
}

interface IAlgebraFlashCallback {
    function algebraFlashCallback(
        uint256 fee0,
        uint256 fee1,
        bytes calldata data
    ) external;
}
