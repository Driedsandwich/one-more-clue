import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyMessage } from "@qorechain/qoresign";
import {
  buildPhantomExecuteEvm, decodeAuthenticatorExecutions, deriveUnifiedAccount,
  linkAuthenticatorMsgs, openEvmWindowMsg, qorechainRegistry,
} from "@qorechain/sdk";
import { classifyPurchase, edAuthenticator, messageIdentity } from "../src/diana.js";
import { assertMessageContext, authenticate, CHAIN_ID, messageBytes, verifyOffline, type MessageBody } from "../src/messages.js";
import { BUY_SELECTOR, clueId, PRICE_WEI, purchaseData } from "../src/shop.js";

// The documented public BIP-39 derivation vector. These accounts are offline fixtures.
const vector = [...Array<string>(11).fill("abandon"), "about"].join(" ");
const identities = async () => Promise.all([0, 1, 2].map((index) => deriveUnifiedAccount(vector, index)));
const body: MessageBody = {
  kind: "clue-request", sessionId: clueId("session", 1), clueNumber: 1, fields: ["borrowed-shape", "50000"],
};

test("public vector signs and verifies requests and answers under independent roles", async () => {
  const [owner, relayer, shop] = await identities();
  assert.ok(owner && relayer && shop);
  assert.equal(owner.evm.toLowerCase(), "0x9858effd232b4033e47d90003d41ec34ecaeda94");
  const requester = messageIdentity(relayer);
  const seller = messageIdentity(shop);
  const request = authenticate(body, requester);
  const answerBody: MessageBody = { ...body, kind: "clue-answer", fields: ["bound clue and receipt"] };
  const answer = authenticate(answerBody, seller);
  verifyOffline(request, requester, body);
  verifyOffline(answer, seller, answerBody);
  assert.ok(request.signature.pq && answer.signature.pq);
  assert.equal(request.signature.pq.algorithmId, 1);
  assert.equal(Buffer.from(answer.signature.pq.signature, "base64").length, 4627);
  assert.throws(() => assertMessageContext(request, seller.address, body));
  assert.throws(() => assertMessageContext(request, requester.address, { ...body, clueNumber: 2 }));
  assert.throws(() => assertMessageContext(request, requester.address, { ...body, sessionId: "previous" }));
  assert.throws(() => verifyOffline({ ...request, body: { ...body, fields: ["tampered"] } }, requester, { ...body, fields: ["tampered"] }));
  assert.throws(() => verifyOffline({ ...request, signature: { ...request.signature, pq: answer.signature.pq } }, requester, body));
  assert.throws(() => verifyMessage({
    chainId: "qorechain-offline-other", signer: requester.address, data: messageBytes(body),
    signature: request.signature, pqPublicKey: requester.pqKey.publicKey, requirePq: true,
  }));
});

test("SDK registry encodes a bounded link, scoped owner window and relayer EVM message offline", async () => {
  const [owner, relayer, shop] = await identities();
  assert.ok(owner && relayer && shop);
  const agent = edAuthenticator(owner.cosmos, relayer);
  const wallet = qorechainRegistry();
  const link = linkAuthenticatorMsgs({
    owner: owner.cosmos, chainId: CHAIN_ID, ...agent.linkProof(), permissions: ["evm"], expiryUnix: 1_900_000_000,
    spendingRule: {
      id: "fixture", enabled: true, perTxLimit: "50000", dailyLimit: "100000", allowedDenoms: ["uqor"],
      allowedEvmCalls: [shop.evm + "/" + BUY_SELECTOR],
    },
  });
  const window = openEvmWindowMsg({ sender: owner.cosmos, blocks: 120, maxTxs: 1, maxValue: "50000", allowedTargets: [shop.evm] });
  const purchase = await buildPhantomExecuteEvm({
    wallet: agent, account: owner.cosmos, relayer: relayer.cosmos, chainId: CHAIN_ID, to: shop.evm,
    data: purchaseData(clueId("fixture-session", 1), clueId("borrowed-shape", 1)), gasLimit: 120_000,
    value: String(PRICE_WEI), nonce: 0n, digestVersion: "v2",
  });
  assert.deepEqual([...link, window, purchase].map((msg) => msg.typeUrl.split(".").at(-1)), [
    "MsgUpdateSpendingRules", "MsgRegisterAuthenticator", "MsgOpenEVMWindow", "MsgExecuteEVM",
  ]);
  for (const message of [...link, window, purchase]) assert.ok(wallet.encode(message).length > 0);
});

test("code zero with a failed inner EVM message is refused only for spending-limit evidence", () => {
  const typeUrl = "/qorechain.abstractaccount.v1.MsgExecuteEVMResponse";
  const msgResponses = [{ typeUrl, value: new Uint8Array() }]; // protobuf success defaults to false
  const events = [{
    type: "abstractaccount_execution_failed",
    attributes: [{ key: "reason", value: "daily spending limit exceeded" }],
  }];
  const [inner] = decodeAuthenticatorExecutions({ msgResponses, events });
  assert.equal(inner?.success, false);
  assert.equal(classifyPurchase({ outerCode: 0, innerSuccess: inner?.success, reason: inner?.reason }), "limit-refused");
  assert.equal(classifyPurchase({ outerCode: 0, innerSuccess: false, reason: "contract reverted" }), "failed");
  assert.equal(classifyPurchase({ outerCode: 0 }), "failed");
  assert.equal(classifyPurchase({ outerCode: 0, innerSuccess: true }), "paid");
});
