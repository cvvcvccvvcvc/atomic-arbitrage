// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {
    AtomicIchiMorphoV3HyperAlgebraBase
} from "./AtomicIchiMorphoV3HyperAlgebraBase.sol";

/// @notice Compact HyperEVM executor for one reviewed direct Algebra exit.
contract AtomicIchiMorphoV3HyperAlgebraExecutor is
    AtomicIchiMorphoV3HyperAlgebraBase
{
    constructor(
        address initialOwner,
        address initialOperator,
        Configuration memory config
    ) AtomicIchiMorphoV3HyperAlgebraBase(initialOwner, initialOperator, config) {
        if (hasSecondExit) revert InvalidRoute();
    }

    // The immutable pool is called inside the authenticated execution phase.
    // slither-disable-start reentrancy-balance
    function _swap(
        uint256 amount,
        uint256 minimumOutput,
        uint256
    ) internal override returns (uint256) {
        return _swapAlgebra(pairedToken, depositToken, amount, minimumOutput);
    }
    // slither-disable-end reentrancy-balance

    function _requireRouteCleanState() internal view override {
        _requireZeroAllowance(pairedToken, address(exitPool));
    }
}
