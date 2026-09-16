// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IICHIVault {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function pool() external view returns (address);
    function allowToken0() external view returns (bool);
    function allowToken1() external view returns (bool);
    function deposit0Max() external view returns (uint256);
    function deposit1Max() external view returns (uint256);

    function deposit(
        uint256 deposit0,
        uint256 deposit1,
        address receiver
    ) external returns (uint256 shares);

    function withdraw(
        uint256 shares,
        address receiver
    ) external returns (uint256 amount0, uint256 amount1);
}
