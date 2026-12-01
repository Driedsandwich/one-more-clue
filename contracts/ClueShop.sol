// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

contract ClueShop {
    uint256 public constant PRICE = 0.05 ether;
    address payable public immutable seller;

    mapping(bytes32 clueId => bytes32 commitment) public clueHash;
    mapping(address buyer => mapping(bytes32 sessionId => mapping(bytes32 clueId => bool))) public purchased;

    event CluePurchased(address indexed buyer, bytes32 indexed sessionId, bytes32 indexed clueId, bytes32 clueHash);
    event ShopVisited(address indexed visitor);

    error InvalidCatalog();
    error WrongPrice();
    error InvalidSession();
    error UnknownClue();
    error AlreadyPurchased();
    error SellerOnly();
    error WithdrawalFailed();

    constructor(address payable seller_, bytes32[] memory ids, bytes32[] memory hashes) {
        if (seller_ == address(0) || ids.length == 0 || ids.length != hashes.length) revert InvalidCatalog();
        seller = seller_;
        for (uint256 i; i < ids.length; ++i) {
            if (ids[i] == bytes32(0) || hashes[i] == bytes32(0) || clueHash[ids[i]] != bytes32(0)) {
                revert InvalidCatalog();
            }
            clueHash[ids[i]] = hashes[i];
        }
    }

    function buyClue(bytes32 sessionId, bytes32 clueId) external payable {
        if (msg.value != PRICE) revert WrongPrice();
        if (sessionId == bytes32(0)) revert InvalidSession();
        bytes32 commitment = clueHash[clueId];
        if (commitment == bytes32(0)) revert UnknownClue();
        if (purchased[msg.sender][sessionId][clueId]) revert AlreadyPurchased();

        purchased[msg.sender][sessionId][clueId] = true;
        emit CluePurchased(msg.sender, sessionId, clueId, commitment);
    }

    function visit() external {
        emit ShopVisited(msg.sender);
    }

    function withdraw() external {
        if (msg.sender != seller) revert SellerOnly();
        (bool ok,) = seller.call{value: address(this).balance}("");
        if (!ok) revert WithdrawalFailed();
    }
}
