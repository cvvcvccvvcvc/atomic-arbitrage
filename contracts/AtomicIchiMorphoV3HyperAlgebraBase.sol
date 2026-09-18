// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AtomicIchiMorphoV3HyperBase} from "./AtomicIchiMorphoV3HyperBase.sol";
import {IUniswapV3Pool} from "./interfaces/IUniswapV3Pool.sol";
import {
    IAlgebraIntegralPool,
    IAlgebraSwapCallback
} from "./interfaces/IAlgebraIntegralPool.sol";

/// @dev Shared authenticated Algebra callback and exact-input balance check.
abstract contract AtomicIchiMorphoV3HyperAlgebraBase is
    AtomicIchiMorphoV3HyperBase,
    IAlgebraSwapCallback
{
    using SafeERC20 for IERC20;

    uint160 private constant MIN_SQRT_RATIO = 4295128739;
    uint160 private constant MAX_SQRT_RATIO =
        1461446703485210103287273052203988822378723970342;

    error InvalidSwapCallback(address caller);
    error InvalidSwapInput(address token, uint256 maximum, uint256 actual);

    IUniswapV3Pool internal immutable exitPool;

    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) AtomicIchiMorphoV3HyperBase(initialOwner, initialOperator, config) {
        address primaryOutput = hasSecondExit
            ? config.exitIntermediateToken
            : address(depositToken);
        if (
            config.exitProtocol != ExitProtocol.AlgebraIntegralPool ||
            config.exitPoolAddress != config.exitRouterAddress ||
            config.expectedExitPoolCodeHash !=
            config.expectedExitRouterCodeHash ||
            config.expectedExitRouteKey != 0 ||
            config.exitPoolAddress.codehash !=
            config.expectedExitPoolCodeHash ||
            !_matchesPair(
                config.exitPoolAddress,
                address(pairedToken),
                primaryOutput
            ) ||
            IUniswapV3Pool(config.exitPoolAddress).factory() == address(0)
        ) revert InvalidPool();
        exitPool = IUniswapV3Pool(config.exitPoolAddress);
    }

    function algebraSwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata data
    ) external {
        if (msg.sender != address(exitPool)) {
            revert InvalidSwapCallback(msg.sender);
        }
        _requirePhase(FlashPhase.Executing);

        (address expectedInput, uint256 maximumInput) = abi.decode(
            data,
            (address, uint256)
        );
        address inputToken = address(0);
        uint256 actualInput = 0;
        if (amount0Delta > 0 && amount1Delta <= 0) {
            inputToken = exitPool.token0();
            actualInput = uint256(amount0Delta);
        } else if (amount1Delta > 0 && amount0Delta <= 0) {
            inputToken = exitPool.token1();
            actualInput = uint256(amount1Delta);
        } else {
            revert InvalidSwapInput(address(0), maximumInput, 0);
        }
        if (
            inputToken != expectedInput ||
            actualInput == 0 ||
            actualInput > maximumInput
        ) revert InvalidSwapInput(inputToken, maximumInput, actualInput);
        IERC20(inputToken).safeTransfer(msg.sender, actualInput);
    }

    // The immutable pool is called inside the authenticated execution phase;
    // its callback accepts only that pool and caps the exact token input.
    // slither-disable-start reentrancy-balance
    function _swapAlgebra(
        IERC20 inputToken,
        IERC20 outputToken,
        uint256 amount,
        uint256 minimumOutput
    ) internal returns (uint256 output) {
        uint256 outputBefore = outputToken.balanceOf(address(this));
        bool zeroToOne = exitPool.token0() == address(inputToken);
        (int256 amount0Delta, int256 amount1Delta) = IAlgebraIntegralPool(
            address(exitPool)
        ).swap(
            address(this),
            zeroToOne,
            int256(amount),
            zeroToOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
            abi.encode(address(inputToken), amount)
        );
        int256 outputDelta = zeroToOne ? amount1Delta : amount0Delta;
        uint256 reportedOutput = outputDelta < 0 ? uint256(-outputDelta) : 0;
        output = outputToken.balanceOf(address(this)) - outputBefore;
        if (reportedOutput < minimumOutput || output < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, output);
        }
    }
    // slither-disable-end reentrancy-balance
}
