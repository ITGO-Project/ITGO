// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
import {UpDishDemoUnits} from "./UpDishDemoUnits.sol";

/// Opt-in to a test offering. The units contract enforces Dojang, the cap and a unique allocation.
/// No purchase consideration, token approval, or private investment data is sent to this contract.
contract ITGOParticipation {
    UpDishDemoUnits public immutable units;

    constructor(address scroll, bytes32 attester, uint256 tokenId, uint256 cap) {
        units = new UpDishDemoUnits(address(this), scroll, attester, tokenId, cap);
    }

    function participate() external {
        bytes32 allocation = keccak256(abi.encode(block.chainid, address(this), msg.sender));
        units.mintAllocation(allocation, msg.sender, units.offeringTokenId(), 1);
    }
}
