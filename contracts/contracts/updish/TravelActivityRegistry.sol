// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// A publisher attests to successful source-chain coupon receipts used by this cafe offering.
contract TravelActivityRegistry is Ownable {
    uint256 public immutable sourceChain;
    address public immutable coupon;
    address public immutable offering;
    uint256 public immutable shop;
    mapping(bytes32 sourceKey => bytes32 evidenceHash) public records;
    mapping(bytes32 sourceKey => uint256 blockNumber) public recordedAt;
    uint256 public uses;
    error InvalidActivity();
    event Recorded(bytes32 indexed sourceTx, uint32 indexed logIndex, bytes32 sourceBlockHash,
        uint64 sourceHeight, uint256 gross, uint256 discount);

    constructor(uint256 sourceId, address sourceCoupon, address gateway, uint256 store, address publisher)
        Ownable(publisher) {
        if (sourceId == 0 || sourceId == block.chainid || sourceCoupon == address(0) ||
            gateway.code.length == 0 || store == 0) revert InvalidActivity();
        sourceChain=sourceId; coupon=sourceCoupon; offering=gateway; shop=store;
    }

    function record(bytes32 txHash, uint32 index, bytes32 blockHash, uint64 height, uint256 gross, uint256 discount)
        external onlyOwner {
        if (txHash==bytes32(0) || blockHash==bytes32(0) || height==0 || discount==0 || discount>gross)
            revert InvalidActivity();
        bytes32 key=keccak256(abi.encode(txHash,index));
        bytes32 digest=keccak256(abi.encode(blockHash,height,gross,discount));
        if (records[key]!=bytes32(0)) {
            if (records[key]!=digest) revert InvalidActivity();
            return;
        }
        records[key]=digest;
        recordedAt[key]=block.number;
        uses++;
        emit Recorded(txHash,index,blockHash,height,gross,discount);
    }
}
