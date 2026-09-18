// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AtomicIchiMorphoV3HyperBase} from "./AtomicIchiMorphoV3HyperBase.sol";
import {ISolidlyPair} from "./interfaces/ISolidlyPair.sol";

/// @notice Compact HyperEVM executor for a reviewed Solidly-compatible pair.
contract AtomicIchiMorphoV3HyperSolidlyExecutor is AtomicIchiMorphoV3HyperBase {
    using SafeERC20 for IERC20;

    ISolidlyPair public immutable exitPool;
    ISolidlyPair public immutable exitRouter;
    ExitProtocol public immutable exitProtocol;
    uint24 public immutable exitRouteKey;

    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) AtomicIchiMorphoV3HyperBase(initialOwner, initialOperator, config) {
        if (
            hasSecondExit ||
            config.exitProtocol != ExitProtocol.SolidlyPair ||
            config.exitPoolAddress != config.exitRouterAddress ||
            config.expectedExitPoolCodeHash != config.expectedExitRouterCodeHash ||
            config.expectedExitRouteKey > 1 ||
            config.exitPoolAddress.codehash != config.expectedExitPoolCodeHash ||
            !_matchesPair(
                config.exitPoolAddress,
                address(pairedToken),
                address(depositToken)
            )
        ) revert InvalidPool();
        ISolidlyPair checkedPair = ISolidlyPair(config.exitPoolAddress);
        if (checkedPair.stable() != (config.expectedExitRouteKey == 1)) {
            revert InvalidPool();
        }

        exitPool = checkedPair;
        exitRouter = checkedPair;
        exitProtocol = config.exitProtocol;
        exitRouteKey = config.expectedExitRouteKey;
    }

    // The immutable pair is called inside the base contract's authenticated
    // execution phase; output is verified from the post-call balance delta.
    // slither-disable-start reentrancy-balance
    function _swap(
        uint256 amount,
        uint256 minimumOutput,
        uint256
    ) internal override returns (uint256 output) {
        uint256 outputBefore = depositToken.balanceOf(address(this));
        output = exitPool.getAmountOut(amount, address(pairedToken));
        if (output < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, output);
        }
        pairedToken.safeTransfer(address(exitPool), amount);
        bool outputIsToken0 = exitPool.token0() == address(depositToken);
        exitPool.swap(
            outputIsToken0 ? output : 0,
            outputIsToken0 ? 0 : output,
            address(this),
            bytes("")
        );
        uint256 actualOutput = depositToken.balanceOf(address(this)) - outputBefore;
        if (actualOutput < minimumOutput) {
            revert SwapOutputTooLow(minimumOutput, actualOutput);
        }
        return actualOutput;
    }
    // slither-disable-end reentrancy-balance

    function _requireRouteCleanState() internal view override {
        _requireZeroAllowance(pairedToken, address(exitPool));
    }
}
