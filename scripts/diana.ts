import { BroadcastTxError, type StargateClient } from "@cosmjs/stargate";
import {
  fetchAuthenticators, fetchEvmWindow, fetchSpendingRules, linkAuthenticatorMsgs, revokeAuthenticatorMsg,
} from "@qorechain/sdk";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { decodeEventLog, getAddress, isHex, keccak256, toBytes, type Address, type Hex } from "viem";
import {
  broadcast, buyOnDiana, chain, closeWindow, connectDiana, deriveActors, ensureRegistered, evm,
  evmWallet, legacyGas, messageIdentity, openWindow, requireDelivered, REST, signAndVerifyMessage,
} from "../src/diana.js";
import { CHAIN_ID } from "../src/messages.js";
import { DEFAULT_BUDGET_UQOR, PRICE_UQOR } from "../src/policy.js";
import { getRiddle } from "../src/riddles.js";
import { BUY_SELECTOR, catalog, PRICE_WEI, shopAbi } from "../src/shop.js";
import { DEFAULT_SOLVE_VALUE_UQOR, offerFor, runSession, type SessionLog } from "../src/session.js";

const root = new URL("../../", import.meta.url);
const stateDir = new URL(".diana/", root);
const stateFile = new URL("state.json", stateDir);
const lock = new URL("running/", stateDir);
const SCOPED_WINDOW = { blocks: 120, maxTxs: 1, maxValueUqor: 50_000 };
const RULE = "one-more-clue";

interface State {
  player: string;
  contract: Address;
  deploymentTx: Hex;
  window?: { windowTx: string; visitTx: Hex };
  link?: { linkTx: string; dailyLimitUqor: number; expires: string };
}

type Actors = Awaited<ReturnType<typeof deriveActors>>;
type Action = (transport: StargateClient, actors: Actors, argument: string | undefined) => Promise<void>;

async function readState(): Promise<State | undefined> {
  try {
    return JSON.parse(await readFile(stateFile, "utf8")) as State;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeJson(location: URL, value: unknown) {
  const temp = new URL("." + randomUUID() + ".tmp", location);
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n");
  await rename(temp, location);
}

async function requireState(actors: Actors) {
  const state = await readState();
  if (!state) throw new Error("Deploy the Clue Shop first with npm run deploy.");
  if (state.player !== actors.player.cosmos) throw new Error("The supplied account differs from the existing Diana deployment.");
  return state;
}

function addresses(actors: Actors) {
  return {
    chainId: CHAIN_ID, player: actors.player.cosmos, playerEvm: actors.player.evm,
    relayer: actors.relayer.cosmos, relayerEvm: actors.relayer.evm,
    shopSigner: actors.shop.cosmos, shopSignerEvm: actors.shop.evm,
    agentPublicKey: Buffer.from(actors.agent.publicKey).toString("hex"),
  };
}

const deploy: Action = async (transport, actors) => {
  if (await readState()) throw new Error("A deployment is already recorded in .diana/state.json.");
  const build = await readFile(new URL("out/ClueShop.sol/ClueShop.json", root), "utf8").catch(() => {
    throw new Error("Compile the Clue Shop with forge build first.");
  });
  const { bytecode: { object } } = JSON.parse(build) as { bytecode: { object: Hex } };
  if (!isHex(object) || object.length < 4 || object.length % 2 !== 0) throw new Error("Clue Shop bytecode is missing.");
  await ensureRegistered(transport, actors.player);
  const wallet = evmWallet(actors.player);
  const { gas, gasPrice, worstCostUqor } = await legacyGas(1_500_000n);
  await openWindow(transport, actors.player, { blocks: 90, maxTxs: 1, maxValueUqor: Number(worstCostUqor) });
  try {
    const nonce = await evm.getTransactionCount({ address: wallet.account.address, blockTag: "pending" });
    const entries = catalog();
    const hash = await wallet.deployContract({
      abi: shopAbi, bytecode: object, type: "legacy", gas, gasPrice, nonce,
      args: [getAddress(actors.shop.evm), entries.map(({ id }) => id), entries.map(({ commitment }) => commitment)],
    });
    console.log("Clue Shop deployment transaction " + hash);
    const receipt = await evm.waitForTransactionReceipt({ hash, timeout: 35_000, checkReplacement: false });
    if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Clue Shop deployment reverted. Tx " + hash);
    const state: State = { player: actors.player.cosmos, contract: receipt.contractAddress, deploymentTx: hash };
    await writeJson(stateFile, state);
    console.log(JSON.stringify({ ...addresses(actors), ...state }, null, 2));
  } finally {
    await closeWindow(transport, actors.player);
  }
};

const windowAction: Action = async (transport, actors) => {
  const state = await requireState(actors);
  await ensureRegistered(transport, actors.player);
  const wallet = evmWallet(actors.player);
  const { gas, gasPrice, worstCostUqor } = await legacyGas(60_000n);
  if (worstCostUqor > BigInt(SCOPED_WINDOW.maxValueUqor)) throw new Error("Current EVM gas exceeds the scoped cap. Run the window again when gas is lower.");
  const windowTx = await openWindow(transport, actors.player, SCOPED_WINDOW, state.contract);
  try {
    const scope = await fetchEvmWindow({ rest: REST, address: actors.player.cosmos });
    if (!scope.live || scope.maxTxs !== BigInt(SCOPED_WINDOW.maxTxs) ||
        scope.expiryHeight - scope.openedHeight !== BigInt(SCOPED_WINDOW.blocks) ||
        scope.maxValue !== BigInt(SCOPED_WINDOW.maxValueUqor) || scope.allowedTargets.length !== 1 || scope.allowedTargets[0]?.toLowerCase() !== state.contract.toLowerCase()) {
      throw new Error("The opening committed but the scoped window could not be read back. Tx " + windowTx);
    }
    const nonce = await evm.getTransactionCount({ address: wallet.account.address, blockTag: "pending" });
    const visitTx = await wallet.writeContract({
      abi: shopAbi, address: state.contract, functionName: "visit", type: "legacy", gas, gasPrice, nonce,
    });
    console.log("Scoped owner visit transaction " + visitTx);
    const receipt = await evm.waitForTransactionReceipt({ hash: visitTx, timeout: 35_000, checkReplacement: false });
    const visited = receipt.logs.some((log) => {
      if (log.address.toLowerCase() !== state.contract.toLowerCase()) return false;
      try {
        const event = decodeEventLog({ abi: shopAbi, data: log.data, topics: log.topics, eventName: "ShopVisited" });
        return event.args.visitor.toLowerCase() === actors.player.evm.toLowerCase();
      } catch {
        return false;
      }
    });
    if (receipt.status !== "success" || !visited) throw new Error("Could not verify ShopVisited for the owner. Tx " + visitTx);
    await writeJson(stateFile, { ...state, window: { windowTx, visitTx } });
    console.log("Scoped owner visit confirmed. The window had one transaction slot.");
  } catch (error) {
    await closeWindow(transport, actors.player);
    throw error;
  }
};

async function checkModule() {
  const { config } = await chain.rest.getAbstractAccountConfig();
  if (config.enabled !== true) throw new Error("Diana account abstraction is disabled.");
}

function parseLinkedBudget(argument: string | undefined): number {
  const budget = argument === undefined ? DEFAULT_BUDGET_UQOR : Number(argument);
  if (budget !== PRICE_UQOR && budget !== DEFAULT_BUDGET_UQOR) {
    throw new Error("Choose a daily demonstration budget of 50000 or 100000 uqor.");
  }
  return budget;
}

const link: Action = async (transport, actors, argument) => {
  const budget = parseLinkedBudget(argument);
  const state = await requireState(actors);
  if (state.link) throw new Error("An agent link is already recorded. Revoke it before re-linking.");
  await checkModule();
  const address = actors.player.cosmos;
  const keys = await fetchAuthenticators({ rest: REST, address }).catch((error: unknown) => {
    if (error instanceof Error && /HTTP 404\b/.test(error.message)) return [];
    throw error;
  });
  const rules = await fetchSpendingRules({ rest: REST, address }).catch((error: unknown) => {
    if (error instanceof Error && /HTTP 404\b/.test(error.message)) return undefined;
    throw error;
  });
  if (keys.some((key) => !key.revoked) || rules?.rules.some((rule) => rule.id !== RULE) || rules?.authenticatorRules.length) {
    throw new Error("Use a fresh dedicated Diana account. Existing delegation or rules need to be preserved.");
  }
  for (const account of [actors.player, actors.relayer, actors.shop]) await ensureRegistered(transport, account);
  const now = (await evm.getBlock()).timestamp;
  const expiryUnix = now + 86_400n;
  const messages = linkAuthenticatorMsgs({
    owner: address, chainId: CHAIN_ID, ...actors.agent.linkProof(), expiryUnix, permissions: ["evm"], label: RULE,
    spendingRule: {
      id: RULE, enabled: true, perTxLimit: PRICE_UQOR, dailyLimit: budget,
      allowedDenoms: ["uqor"], allowedEvmCalls: [allowedBuy(state.contract)],
    },
  });
  const linkTx = await requireDelivered(await broadcast(transport, actors.player, messages, "Link Clue Shop agent"), "Agent spending rule and link");
  const linked = { linkTx, dailyLimitUqor: budget, expires: expiryUnix.toString() };
  await writeJson(stateFile, { ...state, link: linked });
  await verifyLink(state.contract, actors, budget, now);
  console.log("Diana confirmed the linked key and its rule. Daily cap " + budget + " uqor.");
};

const revoke: Action = async (transport, actors) => {
  const state = await requireState(actors);
  if (!state.link) throw new Error("There is no agent link recorded.");
  const message = revokeAuthenticatorMsg({ owner: actors.player.cosmos, scheme: "ed25519", pubkey: actors.agent.publicKey });
  await requireDelivered(await broadcast(transport, actors.player, [message], "Revoke Clue Shop agent"), "Revoke agent");
  await writeJson(stateFile, { ...state, link: undefined });
};

function allowedBuy(contract: Address) {
  return contract.toLowerCase() + "/" + BUY_SELECTOR.toLowerCase();
}

async function verifyLink(contract: Address, actors: Actors, budget: number, timestamp: bigint) {
  const address = actors.player.cosmos;
  const [result, keys] = await Promise.all([
    fetchSpendingRules({ rest: REST, address }), fetchAuthenticators({ rest: REST, address }),
  ]);
  const pubkey = Buffer.from(actors.agent.publicKey).toString("hex");
  const agent = keys.find((key) => !key.revoked && key.scheme === "ed25519" && key.pubkeyHex.toLowerCase() === pubkey);
  if (!agent || agent.permissions.length !== 1 || agent.permissions[0] !== "evm" || agent.expiryUnix <= timestamp) {
    throw new Error("The recorded agent key is missing, expired, or has unexpected permissions on Diana.");
  }
  const rule = result.authenticatorRules.find((key) => key.pubkeyHex.toLowerCase() === pubkey && key.rule.enabled)?.rule
    ?? result.rules.find((entry) => entry.enabled);
  if (rule?.id !== RULE || rule.perTxLimit !== BigInt(PRICE_UQOR) || rule.dailyLimit !== BigInt(budget) ||
      rule.allowedDenoms.length !== 1 || rule.allowedDenoms[0] !== "uqor" || rule.denomLimits.length !== 0 ||
      rule.allowedEvmCalls.length !== 1 || rule.allowedEvmCalls[0]?.toLowerCase() !== allowedBuy(contract)) {
    throw new Error("The current Diana spending rule differs from the Clue Shop policy.");
  }
}

const session: Action = async (transport, actors, argument) => {
  const state = await requireState(actors);
  const riddle = getRiddle(argument ?? "borrowed-shape");
  if (!state.link || !state.window) throw new Error("Run npm run window and npm run link before the first session.");
  await checkModule();
  const now = (await evm.getBlock()).timestamp;
  const nextDay = (now / 86_400n + 1n) * 86_400n;
  if (nextDay - now <= 300n) throw new Error("Run the demonstration after 00:00 UTC so the daily cap stays in the same day.");
  const budget = state.link.dailyLimitUqor;
  await verifyLink(state.contract, actors, budget, now);
  const [price, seller] = await Promise.all([
    evm.readContract({ abi: shopAbi, address: state.contract, functionName: "PRICE" }),
    evm.readContract({ abi: shopAbi, address: state.contract, functionName: "seller" }),
  ]);
  if (price !== PRICE_WEI || seller.toLowerCase() !== actors.shop.evm.toLowerCase()) {
    throw new Error("The Diana contract has the wrong fixed price or seller.");
  }

  const sessionId = keccak256(toBytes(CHAIN_ID + "/" + actors.player.cosmos + "/" + randomUUID()));
  const runDir = new URL("runs/", root);
  await mkdir(runDir, { recursive: true });
  const fileName = sessionId.slice(2) + ".json";
  const output = new URL(fileName, runDir);
  const log: SessionLog = {
    schema: "one-more-clue/replay/v1", source: "diana-script", chainId: CHAIN_ID,
    sessionId, offer: offerFor(riddle), budgetUqor: budget, solveValueUqor: DEFAULT_SOLVE_VALUE_UQOR, dailyLimitUqor: budget,
    addresses: {
      player: actors.player.cosmos, relayer: actors.relayer.cosmos,
      shopSigner: actors.shop.cosmos, contract: state.contract, agentPublicKey: addresses(actors).agentPublicKey,
    },
    setup: {
      deploymentTx: state.deploymentTx, linkTx: state.link.linkTx, ...state.window,
      window: { ...SCOPED_WINDOW, target: state.contract },
    },
    events: [],
  };
  const identities = { player: messageIdentity(actors.player), agent: messageIdentity(actors.relayer), shop: messageIdentity(actors.shop) };
  await writeJson(output, log);
  console.log("Replay log runs/" + fileName);
  await runSession({
    log, probe: true, grade: (guess) => guess === riddle.correctAnswer,
    async record(event) {
      await writeJson(output, log);
      console.log(event.kind + (event.payment?.txHash ? "  " + event.payment.txHash + "  " + event.payment.reason : ""));
    },
    transport: {
      exchange(role, body) { return signAndVerifyMessage(body, identities[role]); },
      async pay(id, clue) {
        if ((await evm.getBlock()).timestamp >= nextDay - 45n) throw new Error("UTC rollover is too close for a comparable proof.");
        return buyOnDiana(transport, actors.player.cosmos, getAddress(actors.player.evm), actors.relayer, actors.agent, state.contract, id, clue);
      },
      async reveal(id, clueNumber, clue, payment) {
        const reveal = riddle.clues[clueNumber - 1];
        if (!reveal || !payment.commitment || !payment.txHash) throw new Error("The shop requires a verified purchase before revealing a clue.");
        const proof = await signAndVerifyMessage({
          kind: "clue-answer", sessionId: id, clueNumber,
          fields: [riddle.id, state.contract, clue, payment.txHash, payment.commitment, reveal.text, reveal.eliminates],
        }, identities.shop);
        return { clue: reveal, proof };
      },
    },
  });
  if (!log.events.some((event) => event.kind === "refusal" && !event.decision && event.payment?.txHash)) {
    throw new Error("This run ended without a final guess followed by a committed spending-limit probe. See runs/" + fileName + ".");
  }
}

const actions = { deploy, window: windowAction, link, session, revoke };

async function main() {
  const mnemonic = process.env.QORECHAIN_MNEMONIC?.trim();
  if (!mnemonic) throw new Error("Set QORECHAIN_MNEMONIC in the environment with your fresh Diana testnet-only mnemonic.");
  let actors: Actors;
  try {
    actors = await deriveActors(mnemonic);
  } catch {
    throw new Error("Could not use QORECHAIN_MNEMONIC. Supply a valid, fresh testnet-only mnemonic. The public test vector is rejected.");
  }
  const [action, argument, extra] = process.argv.slice(2);
  if (action === "addresses") {
    console.log(JSON.stringify(addresses(actors), null, 2));
    return;
  }
  if (!action || !Object.hasOwn(actions, action) || extra) throw new Error("Choose addresses, deploy, window, link, session, or revoke.");
  await mkdir(stateDir, { recursive: true });
  await mkdir(lock).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new Error("A Diana command holds .diana/running. Remove this empty directory only after verifying that the previous process has stopped.");
    throw error;
  });
  try {
    const transport = await connectDiana();
    try {
      await actions[action as keyof typeof actions](transport, actors, argument);
    } finally {
      transport.disconnect();
    }
  } finally {
    await rmdir(lock);
  }
}

main().catch((error: unknown) => {
  if (error instanceof BroadcastTxError) {
    console.error("Diana rejected the transaction in CheckTx (" + error.codespace + "/" + error.code + ").");
  } else {
    // RPC/wallet errors can embed request data. Only emit the first line of local errors.
    const message = error instanceof Error && error.constructor === Error
      ? error.message.split("\n")[0]
      : undefined;
    console.error(message ?? "Diana command failed. Inspect the public transaction hashes printed above before retrying.");
  }
  process.exitCode = 1;
});
