// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
/// Explicitly local rehearsal issuer for the separate investment chain.
contract TravelTestAttester {
    address public immutable issuer = msg.sender;
    mapping(address => mapping(bytes32 => bool)) public isVerified;
    constructor() { require(block.chainid == 31338, "local rehearsal only"); }
    function attest(address account,bytes32 key) external {
        require(msg.sender == issuer);
        isVerified[account][key] = true;
    }
}
