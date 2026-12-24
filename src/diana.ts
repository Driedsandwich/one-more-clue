import { StargateClient } from "@cosmjs/stargate";
import { ed25519 } from "@noble/curves/ed25519";
import { evmWindowCost, qorechainTestnet } from "@qorechain/evm";
import { verifyMessageWithChain } from "@qorechain/qoresign/network";
import {
  buildPhantomExecuteEvm, buildRegisterPqcKeyMsg, closeEvmWindowMsg, createClient,
  decodeAuthenticatorExecutions, decodeTxError, deriveUnifiedAccount, EthNativeSigner,
  fetchAuthNonce, fetchPqcStatus, isRegisteredPqcKey, openEvmWindowMsg, signAuthenticatorLinkEd25519, signProofOfPossession,
  type EncodeObject, type UnifiedAccount,
} from "@qorechain/sdk";
import { createHmac } from "node:crypto";
import { createPublicClient, createWalletClient, hexToBytes, http, type Address, type Chain, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { assertMessageContext, authenticate, CHAIN_ID, type MessageBody, type MessageSigner } from "./messages.js";
import { PRICE_UQOR } from "./policy.js";
import { PRICE_WEI, purchaseData, shopAbi } from "./shop.js";
import type { Payment } from "./session.js";

export const REST = "https://api-testnet.qore.host";
const RPC = "https://rpc-testnet.qore.host";
const EVM = "https://evm-testnet.qore.host";

export const chain = createClient({ network: "testnet", endpoints: { rest: REST, rpc: RPC, evmRpc: EVM } });
// The chain type in @qorechain/evm 0.14.0 differs from viem 2.58; the value is the same.
const evmChain = qorechainTestnet as unknown as Chain;
export const evm = createPublicClient({ chain: evmChain, transport: http(EVM, { timeout: 10_000 }) });

export function evmWallet(account: UnifiedAccount) {
  return createWalletClient({
    account: privateKeyToAccount(account.privateKey as Hex),
    chain: evmChain, transport: http(EVM, { timeout: 10_000, retryCount: 0 }),
  });
}

export async function deriveActors(mnemonic: string) {
  const [player, relayer, shop] = await Promise.all([0, 1, 2].map((index) => deriveUnifiedAccount(mnemonic, index)));
  if (!player || !relayer || !shop) throw new Error("Could not derive the Diana roles.");
  // The public BIP-39 test vector's index-0 EVM address. Online commands reject it.
  if (player.evm.toLowerCase() === "0x9858effd232b4033e47d90003d41ec34ecaeda94") {
    throw new Error("Use a fresh, testnet-only account. The public test vector is for offline tests.");
  }
  return { player, relayer, shop, agent: edAuthenticator(player.cosmos, relayer) };
}

export function edAuthenticator(owner: string, relayer: UnifiedAccount) {
  const agentSeed = createHmac("sha256", hexToBytes(relayer.privateKey as Hex))
    .update("one-more-clue/ed25519/v1|" + CHAIN_ID + "|" + owner).digest();
  const publicKey = ed25519.getPublicKey(agentSeed);
  return {
    publicKey,
    async signMessage(data: Uint8Array) { return ed25519.sign(data, agentSeed); },
    linkProof() {
      return signAuthenticatorLinkEd25519({ chainId: CHAIN_ID, account: owner, privateKey: agentSeed });
    },
  };
}

export function messageIdentity(account: UnifiedAccount): MessageSigner {
  return {
    address: account.cosmos,
    classicalKey: {
      type: "eth_secp256k1",
      publicKey: hexToBytes(account.publicKey as Hex),
      privateKey: hexToBytes(account.privateKey as Hex),
    },
    pqKey: account.pqc,
  };
}

export async function signAndVerifyMessage(body: MessageBody, identity: MessageSigner) {
  const envelope = authenticate(body, identity);
  const data = assertMessageContext(envelope, identity.address, body);
  const status = await verifyMessageWithChain({
    rest: REST, chainId: CHAIN_ID, signer: identity.address, data,
    signature: envelope.signature, requirePq: true,
  });
  if (!status.possessionProven) throw new Error("The registered message key has no on-chain proof of possession.");
  return envelope;
}

export async function connectDiana() {
  const transport = await StargateClient.connect(RPC);
  try {
    const [nativeId, evmId] = await Promise.all([transport.getChainId(), evm.getChainId()]);
    if (nativeId !== CHAIN_ID || evmId !== 9800) throw new Error("Diana chain ID check failed.");
    return transport;
  } catch (error) {
    transport.disconnect();
    throw error;
  }
}

interface BaseAccount {
  account_number: string;
  sequence: string;
}

export async function broadcast(
  transport: StargateClient,
  account: UnifiedAccount,
  messages: readonly EncodeObject[],
  memo: string,
  gas = 800_000,
  signMode: "hybrid" | "classical" = "hybrid",
) {
  const result = await chain.rest.get<{ account: BaseAccount & { base_account?: BaseAccount } }>(
    "/cosmos/auth/v1beta1/accounts/" + account.cosmos,
  );
  const base = result.account.base_account ?? result.account;
  const signer = new EthNativeSigner(account, { rest: REST, signMode });
  const signBytesVersion = signMode === "hybrid" ? await signer.resolveSignBytesVersion(CHAIN_ID) : undefined;
  const { txRawBytes } = signer.sign({
    chainId: CHAIN_ID, accountNumber: BigInt(base.account_number), sequence: BigInt(base.sequence),
    signBytesVersion, messages, memo,
    fee: { amount: [{ denom: "uqor", amount: String(Math.ceil(gas * 0.15)) }], gas: String(gas) },
  });
  return transport.broadcastTx(txRawBytes, 35_000, 1_000);
}

export async function deliveredFailure(transactionHash: string, code: number) {
  try {
    const { tx_response: tx } = await chain.rest.get<{ tx_response: { codespace: string; raw_log: string } }>(
      "/cosmos/tx/v1beta1/txs/" + transactionHash,
    );
    return decodeTxError({ code, codespace: tx.codespace, rawLog: tx.raw_log, txHash: transactionHash });
  } catch {
    return decodeTxError({ code, txHash: transactionHash });
  }
}

export async function requireDelivered(result: Awaited<ReturnType<typeof broadcast>>, action: string) {
  if (result.code !== 0) {
    const error = await deliveredFailure(result.transactionHash, result.code);
    throw new Error(action + " refused by Diana (" + error.codespace + "/" + error.code + "). Tx " + result.transactionHash);
  }
  console.log(action + "  " + result.transactionHash);
  return result.transactionHash;
}

export async function ensureRegistered(transport: StargateClient, account: UnifiedAccount) {
  const status = await fetchPqcStatus({ rest: REST, address: account.cosmos });
  if (status.registered) {
    if (!isRegisteredPqcKey(status, account.pqc.publicKey) || status.possessionProven !== true) {
      throw new Error("Existing ML-DSA registration differs or lacks a possession proof for " + account.cosmos + ".");
    }
    return;
  }
  const proofOfPossession = signProofOfPossession({ chainId: CHAIN_ID, account: account.cosmos, keypair: account.pqc });
  const message = buildRegisterPqcKeyMsg(account.cosmos, {
    pqcKeypair: account.pqc, ecdsaPubkey: hexToBytes(account.publicKey as Hex), proofOfPossession,
  });
  await requireDelivered(await broadcast(transport, account, [message], "Register Clue Shop role", 850_000, "classical"), "Register ML-DSA-87");
}

export async function openWindow(
  transport: StargateClient, owner: UnifiedAccount, bounds: { blocks: number; maxTxs: number; maxValueUqor: number },
  target?: Address,
) {
  const message = openEvmWindowMsg({
    sender: owner.cosmos, blocks: bounds.blocks, maxTxs: bounds.maxTxs, maxValue: String(bounds.maxValueUqor),
    allowedTargets: target ? [target] : undefined,
  });
  return requireDelivered(await broadcast(transport, owner, [message], "Open Clue Shop EVM window"), target ? "Scoped EVM window" : "Deployment EVM window");
}

export async function closeWindow(transport: StargateClient, owner: UnifiedAccount) {
  const message = closeEvmWindowMsg(owner.cosmos);
  return requireDelivered(await broadcast(transport, owner, [message], "Close Clue Shop EVM window"), "Close EVM window");
}

export async function legacyGas(gas: bigint) {
  const gasPrice = (await evm.getGasPrice()) * 2n;
  return { gas, gasPrice, worstCostUqor: evmWindowCost({ gas, maxFeePerGas: gasPrice }) };
}

export function classifyPurchase(result: {
  outerCode: number; kind?: string; innerSuccess?: boolean; reason?: string;
}): Payment["outcome"] {
  if (result.outerCode !== 0) return result.kind === "spending_limit_exceeded" ? "limit-refused" : "failed";
  if (result.innerSuccess === true) return "paid";
  if (result.innerSuccess === false && /(?:spending limit|daily limit|per[- ]tx limit)/i.test(result.reason ?? "")) {
    return "limit-refused";
  }
  return "failed";
}

export async function buyOnDiana(
  transport: StargateClient, owner: string, ownerEvm: Address, relayer: UnifiedAccount,
  agent: Awaited<ReturnType<typeof deriveActors>>["agent"], shop: Address,
  sessionId: Hex, id: Hex,
): Promise<Payment> {
  const { nonce, linked } = await fetchAuthNonce({ rest: REST, address: owner, pubkey: agent.publicKey });
  if (!linked) throw new Error("The agent key is not linked on Diana. Run npm run link.");
  const message = await buildPhantomExecuteEvm({
    wallet: agent, relayer: relayer.cosmos, chainId: CHAIN_ID, account: owner, to: shop,
    value: String(PRICE_WEI), data: purchaseData(sessionId, id), gasLimit: 120_000, nonce, digestVersion: "v2",
  });
  // Skip simulation so a spending-rule refusal reaches delivery.
  const tx = await broadcast(transport, relayer, [message], "One More Clue purchase");
  const hybridVerified = tx.events.some((event) => event.type === "pqc_hybrid_verify" &&
    event.attributes.some(({ key, value }) => key === "status" && value === "verified") &&
    event.attributes.some(({ key, value }) => key === "address" && value === relayer.cosmos));
  const base = {
    valueUqor: PRICE_UQOR, txHash: tx.transactionHash, height: String(tx.height),
    outerCode: tx.code, nonce: String(nonce), hybridVerified,
  };
  if (tx.code !== 0) {
    const error = await deliveredFailure(tx.transactionHash, tx.code);
    return { ...base, outcome: classifyPurchase({ outerCode: tx.code, kind: error.kind }), reason: error.message };
  }
  const [inner] = decodeAuthenticatorExecutions(tx, [message]);
  const evidence = { ...base, innerSuccess: inner?.success, reason: inner?.reason || inner?.vmError || "Missing inner execution result." };
  const outcome = classifyPurchase(evidence);
  if (outcome !== "paid") return { ...evidence, outcome };

  try {
    const [bought, commitment] = await Promise.all([
      evm.readContract({ abi: shopAbi, address: shop, functionName: "purchased", args: [ownerEvm, sessionId, id] }),
      evm.readContract({ abi: shopAbi, address: shop, functionName: "clueHash", args: [id] }),
    ]);
    if (bought) return { ...evidence, outcome, reason: "Committed execution and shop purchase confirmed.", commitment };
  } catch {
    // Preserve the committed payment evidence even when the read endpoint fails.
  }
  return { ...evidence, outcome, reason: "Payment committed. The shop receipt could not be verified." };
}
