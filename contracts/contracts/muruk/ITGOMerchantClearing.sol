// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// Funded test settlements. The approved payment reference is supplied by the payment adapter.
contract ITGOMerchantClearing is Ownable {
    using SafeERC20 for IERC20;
    IERC20 public immutable asset;
    mapping(uint256 => address) public merchant;
    struct Payment { address recipient; uint64 due; uint8 status; uint256 amount; }
    mapping(bytes32 => Payment) public payments;
    event Accepted(bytes32 indexed ref, uint256 indexed shop, address recipient, uint256 amount, uint64 due);
    event Paid(bytes32 indexed ref, address indexed recipient, uint256 amount);
    event Cancelled(bytes32 indexed ref);
    error InvalidPayment();
    constructor(address token, address operator) Ownable(operator) {
        if(token.code.length == 0) revert InvalidPayment();
        asset = IERC20(token);
    }
    function setMerchant(uint256 shop,address recipient) external onlyOwner {
        if(shop==0 || recipient==address(0)) revert InvalidPayment();
        merchant[shop]=recipient;
    }
    function accept(bytes32 ref,uint256 shop,uint256 amount) external onlyOwner {
        address recipient = merchant[shop];
        if(ref==bytes32(0) || recipient==address(0) || amount==0 || payments[ref].status!=0) revert InvalidPayment();
        uint64 due=uint64((block.timestamp / 1 hours + 1) * 1 hours);
        payments[ref]=Payment(recipient,due,1,amount);
        asset.safeTransferFrom(msg.sender,address(this),amount);
        emit Accepted(ref,shop,recipient,amount,due);
    }
    function cancel(bytes32 ref) external onlyOwner {
        Payment storage payment=payments[ref];
        if(payment.status!=1) revert InvalidPayment();
        payment.status=3;
        asset.safeTransfer(owner(),payment.amount);
        emit Cancelled(ref);
    }
    function settle(bytes32 ref) external {
        Payment storage payment=payments[ref];
        if(payment.status!=1 || block.timestamp<payment.due) revert InvalidPayment();
        payment.status=2;
        asset.safeTransfer(payment.recipient,payment.amount);
        emit Paid(ref,payment.recipient,payment.amount);
    }
}
