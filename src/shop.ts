import { encodeFunctionData, keccak256, parseAbi, toBytes, toFunctionSelector, type Hex } from "viem";
import { PRICE_UQOR } from "./policy.js";
import { riddles, type Clue } from "./riddles.js";

export const PRICE_WEI = BigInt(PRICE_UQOR) * 10n ** 12n;
export const shopAbi = parseAbi([
  "constructor(address seller_, bytes32[] ids, bytes32[] hashes)",
  "function PRICE() view returns (uint256)",
  "function seller() view returns (address)",
  "function clueHash(bytes32 clueId) view returns (bytes32)",
  "function purchased(address buyer, bytes32 sessionId, bytes32 clueId) view returns (bool)",
  "function buyClue(bytes32 sessionId, bytes32 clueId) payable",
  "function visit()",
  "event ShopVisited(address indexed visitor)",
]);

export const BUY_SELECTOR = toFunctionSelector("buyClue(bytes32,bytes32)");

export function clueId(riddleId: string, number: number): Hex {
  return keccak256(toBytes(riddleId + "/" + number));
}

export function clueCommitment(id: Hex, clue: Clue): Hex {
  return keccak256(toBytes(JSON.stringify(["one-more-clue/clue/v1", id, clue.text, clue.eliminates])));
}

export function purchaseData(sessionId: Hex, id: Hex): Uint8Array {
  return toBytes(encodeFunctionData({ abi: shopAbi, functionName: "buyClue", args: [sessionId, id] }));
}

export function catalog() {
  return riddles.flatMap((riddle) => riddle.clues.map((clue, index) => {
    const id = clueId(riddle.id, index + 1);
    return { id, commitment: clueCommitment(id, clue) };
  }));
}
