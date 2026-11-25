// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
import {UpDishDemoCash} from "../../contracts/updish/UpDishDemoCash.sol";
import {ITGOMerchantClearing} from "../../contracts/muruk/ITGOMerchantClearing.sol";
import {ITGOParticipation} from "../../contracts/updish/ITGOParticipation.sol";
import {TravelActivityRegistry} from "../../contracts/updish/TravelActivityRegistry.sol";
import {MockDojangScroll} from "./DojangEligibility.t.sol";

interface JourneyVm {
    function warp(uint256 timestamp) external;
    function prank(address sender) external;
    function expectRevert() external;
}

contract TravelJourneyTest {
    JourneyVm constant vm = JourneyVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 constant ORDER = keccak256("cafe order");
    bytes32 constant ISSUER = keccak256("designated attester");
    address constant CAFE = address(123);
    address constant VISITOR = address(456);
    UpDishDemoCash asset;
    ITGOMerchantClearing clearing;

    function setUp() public {
        asset = new UpDishDemoCash(address(this));
        clearing = new ITGOMerchantClearing(address(asset),address(this));
        clearing.setMerchant(2,CAFE);
        asset.approve(address(clearing),5000);
    }

    function testNextHourPaysTheOriginalStoreOnce() public {
        vm.warp(13 hours + 27 minutes);
        clearing.accept(ORDER,2,5000);
        require(asset.balanceOf(address(clearing))==5000);
        clearing.setMerchant(2,address(789));
        vm.warp(14 hours - 1);
        vm.expectRevert(); clearing.settle(ORDER);
        vm.warp(14 hours);
        vm.prank(VISITOR); clearing.settle(ORDER);
        require(asset.balanceOf(CAFE)==5000 && asset.balanceOf(address(clearing))==0);
        vm.expectRevert(); clearing.settle(ORDER);
        vm.expectRevert(); clearing.cancel(ORDER);
    }

    function testCancellationReturnsEscrowAndConsumesTheReference() public {
        uint256 opening = asset.balanceOf(address(this));
        clearing.accept(ORDER,2,5000);
        clearing.cancel(ORDER);
        require(asset.balanceOf(address(this))==opening && asset.balanceOf(CAFE)==0);
        vm.expectRevert(); clearing.accept(ORDER,2,5000);
        vm.warp(block.timestamp + 1 hours);
        vm.expectRevert(); clearing.settle(ORDER);
    }

    function testOnlyVerifiedHolderCanJoinOnce() public {
        MockDojangScroll scroll=new MockDojangScroll();
        ITGOParticipation gateway=new ITGOParticipation(address(scroll),ISSUER,2,10);
        vm.expectRevert(); vm.prank(VISITOR); gateway.participate();
        scroll.setVerified(VISITOR,ISSUER,true);
        vm.prank(VISITOR); gateway.participate();
        require(gateway.units().balanceOf(VISITOR,2)==1);
        vm.expectRevert(); vm.prank(VISITOR); gateway.participate();
    }

    function testRepeatedActivityIsOneVisitAndCannotChangeAmounts() public {
        TravelActivityRegistry registry=new TravelActivityRegistry(56357,CAFE,address(asset),2,address(this));
        bytes32 txHash=keccak256("verified coupon receipt");
        bytes32 blockHash=keccak256("source block");
        vm.expectRevert(); vm.prank(VISITOR); registry.record(txHash,3,blockHash,123,6000,1000);
        registry.record(txHash,3,blockHash,123,6000,1000);
        registry.record(txHash,3,blockHash,123,6000,1000);
        require(registry.uses()==1);
        vm.expectRevert(); registry.record(txHash,3,blockHash,123,6000,2000);
    }
}
