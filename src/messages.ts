import { signMessage, verifyMessage, type ClassicalKey, type MessageSignature } from "@qorechain/qoresign";

export const CHAIN_ID = "qorechain-diana";
export type MessageKind = "player-session" | "clue-request" | "clue-answer" | "final-guess";

export interface MessageBody {
  kind: MessageKind;
  sessionId: string;
  clueNumber: number;
  fields: unknown[];
}

export interface Envelope {
  signer: string;
  body: MessageBody;
  signature: MessageSignature;
}

export interface MessageSigner {
  address: string;
  classicalKey: ClassicalKey;
  pqKey: { secretKey: Uint8Array; publicKey: Uint8Array };
}

export function messageBytes(body: MessageBody): Uint8Array {
  return new TextEncoder().encode(JSON.stringify([
    "one-more-clue/message/v1", body.kind, body.sessionId, body.clueNumber, body.fields,
  ]));
}

export function authenticate(body: MessageBody, identity: MessageSigner): Envelope {
  const signer = identity.address;
  const signature = signMessage({
    chainId: CHAIN_ID, signer, data: messageBytes(body),
    classicalKey: identity.classicalKey, pqKey: identity.pqKey,
  });
  return { signer, body, signature };
}

export function assertMessageContext(envelope: Envelope, expectedSigner: string, expectedBody: MessageBody): Uint8Array {
  const data = messageBytes(envelope.body);
  const expectedData = messageBytes(expectedBody);
  if (envelope.signer !== expectedSigner || !Buffer.from(data).equals(expectedData)) {
    throw new Error("Signed message does not match the expected signer, session, step and payload.");
  }
  return data;
}

export function verifyOffline(envelope: Envelope, identity: Pick<MessageSigner, "address" | "pqKey">, expectedBody: MessageBody): void {
  verifyMessage({
    chainId: CHAIN_ID, signer: identity.address, data: assertMessageContext(envelope, identity.address, expectedBody),
    signature: envelope.signature, pqPublicKey: identity.pqKey.publicKey, requirePq: true,
  });
}
