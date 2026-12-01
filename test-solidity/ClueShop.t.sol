// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ClueShop} from "../contracts/ClueShop.sol";

interface Vm {
    function deal(address who, uint256 balance) external;
    function expectRevert(bytes4 selector) external;
    function expectEmit(bool topic1, bool topic2, bool topic3, bool data, address emitter) external;
    function prank(address sender) external;
}

contract ClueShopTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant CLUE = keccak256("borrowed-shape/1");
    bytes32 private constant HASH = keccak256("a public test commitment");
    bytes32 private constant SESSION = keccak256("session one");
    address payable private constant SELLER = payable(address(0x53));
    ClueShop private shop;
    uint256 private price;

    event CluePurchased(address indexed buyer, bytes32 indexed sessionId, bytes32 indexed clueId, bytes32 clueHash);
    event ShopVisited(address indexed visitor);

    function setUp() public {
        bytes32[] memory ids = new bytes32[](1);
        bytes32[] memory hashes = new bytes32[](1);
        ids[0] = CLUE;
        hashes[0] = HASH;
        shop = new ClueShop(SELLER, ids, hashes);
        price = shop.PRICE();
        vm.deal(address(this), 1 ether);
    }

    function testExactPaymentCommitsBuyerSessionClueAndHash() public {
        vm.expectEmit(true, true, true, true, address(shop));
        emit CluePurchased(address(this), SESSION, CLUE, HASH);
        shop.buyClue{value: price}(SESSION, CLUE);

        require(shop.clueHash(CLUE) == HASH);
        require(shop.purchased(address(this), SESSION, CLUE));
        require(address(shop).balance == price);
    }

    function testWrongPriceRevertsOnBothSides() public {
        vm.expectRevert(ClueShop.WrongPrice.selector);
        shop.buyClue{value: price - 1}(SESSION, CLUE);
        vm.expectRevert(ClueShop.WrongPrice.selector);
        shop.buyClue{value: price + 1}(SESSION, CLUE);
        require(address(shop).balance == 0);
    }

    function testUnknownClueAndEmptySessionRevert() public {
        vm.expectRevert(ClueShop.UnknownClue.selector);
        shop.buyClue{value: price}(SESSION, bytes32(uint256(7)));
        vm.expectRevert(ClueShop.InvalidSession.selector);
        shop.buyClue{value: price}(bytes32(0), CLUE);
    }

    function testReplayRejectedAndAnotherSessionCanBuy() public {
        shop.buyClue{value: price}(SESSION, CLUE);
        vm.expectRevert(ClueShop.AlreadyPurchased.selector);
        shop.buyClue{value: price}(SESSION, CLUE);
        shop.buyClue{value: price}(keccak256("session two"), CLUE);
        require(address(shop).balance == 2 * price);
    }

    function testOnlySellerWithdraws() public {
        shop.buyClue{value: price}(SESSION, CLUE);
        vm.expectRevert(ClueShop.SellerOnly.selector);
        shop.withdraw();
        uint256 beforeBalance = SELLER.balance;
        vm.prank(SELLER);
        shop.withdraw();
        require(SELLER.balance == beforeBalance + price);
        require(address(shop).balance == 0);
    }

    function testVisitEmitsWithoutTakingCluePayment() public {
        vm.expectEmit(true, false, false, true, address(shop));
        emit ShopVisited(address(this));
        shop.visit();
        require(address(shop).balance == 0);
    }
}
