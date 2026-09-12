// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IAlgebraPoolForTest {
    function token0() external view returns (address);
    function token1() external view returns (address);

    function swap(
        address recipient,
        bool zeroToOne,
        int256 amountRequired,
        uint160 limitSqrtPrice,
        bytes calldata data
    ) external returns (int256 amount0, int256 amount1);
}

/// @dev Fork-only actor used to create unpoked fee growth in the source pool.
contract AlgebraSwapTestActor {
    using SafeERC20 for IERC20;

    error InvalidPoolCallback(address caller);
    error InvalidToken(address token);

    uint160 private constant MIN_SQRT_RATIO = 4295128739;
    uint160 private constant MAX_SQRT_RATIO =
        1461446703485210103287273052203988822378723970342;

    IAlgebraPoolForTest public immutable pool;
    IERC20 public immutable token0;
    IERC20 public immutable token1;

    constructor(address poolAddress) {
        pool = IAlgebraPoolForTest(poolAddress);
        token0 = IERC20(pool.token0());
        token1 = IERC20(pool.token1());
    }

    function swapExactInput(
        address tokenIn,
        uint256 amountIn,
        address recipient
    ) external returns (int256 amount0, int256 amount1) {
        bool zeroToOne = tokenIn == address(token0);
        if (!zeroToOne && tokenIn != address(token1)) {
            revert InvalidToken(tokenIn);
        }
        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        return
            pool.swap(
                recipient,
                zeroToOne,
                int256(amountIn),
                zeroToOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
                bytes("")
            );
    }

    function algebraSwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata
    ) external {
        if (msg.sender != address(pool)) revert InvalidPoolCallback(msg.sender);
        if (amount0Delta > 0) {
            token0.safeTransfer(msg.sender, uint256(amount0Delta));
        }
        if (amount1Delta > 0) {
            token1.safeTransfer(msg.sender, uint256(amount1Delta));
        }
    }
}
