import type { Hex } from "viem";
import type { Envelope, MessageBody } from "./messages.js";
import { decide, PRICE_UQOR, type Verdict } from "./policy.js";
import type { Candidate, Clue, Riddle } from "./riddles.js";
import { clueCommitment, clueId } from "./shop.js";

export interface Offer {
  id: string;
  title: string;
  prompt: string;
  candidates: Candidate[];
  expectedGainsBps: number[];
}

export function offerFor(riddle: Riddle): Offer {
  const { id, title, prompt, candidates, expectedGainsBps } = riddle;
  return { id, title, prompt, candidates, expectedGainsBps };
}

export interface Payment {
  outcome: "paid" | "limit-refused" | "failed";
  reason: string;
  valueUqor: number;
  txHash?: string;
  height?: string;
  outerCode?: number;
  hybridVerified?: boolean;
  innerSuccess?: boolean;
  nonce?: string;
  commitment?: Hex;
}

export type Role = "player" | "agent" | "shop";

export interface SessionTransport {
  exchange(role: Role, body: MessageBody): Promise<Envelope | undefined>;
  pay(sessionId: Hex, id: Hex): Promise<Payment>;
  reveal(sessionId: Hex, number: number, id: Hex, payment: Payment): Promise<{
    clue: Clue;
    proof?: Envelope;
  }>;
}

export interface SessionEvent {
  kind: "opened" | "purchase" | "guess" | "refusal" | "failure" | "probe-paid";
  remainingUqor: number;
  decision?: Verdict;
  clue?: string;
  clueNumber?: number;
  payment?: Payment;
  guess?: string;
  solved?: boolean;
  messages: Envelope[];
}

export interface SessionLog {
  schema: "one-more-clue/replay/v1";
  source: "illustrative" | "diana-script";
  chainId: "qorechain-diana";
  sessionId: Hex;
  offer: Offer;
  budgetUqor: number;
  solveValueUqor: number;
  dailyLimitUqor: number;
  addresses?: { player: string; relayer: string; shopSigner: string; contract: Hex; agentPublicKey: string };
  setup?: {
    deploymentTx: string;
    linkTx: string;
    windowTx: string;
    visitTx: string;
    window: { blocks: number; maxTxs: number; maxValueUqor: number; target: Hex };
  };
  events: SessionEvent[];
}

export type GuessAdvisor = (input: {
  prompt: string;
  clues: readonly string[];
  candidates: readonly string[];
  proposed: string;
}) => Promise<string>;

export const DEFAULT_SOLVE_VALUE_UQOR = 500_000;

export async function runSession(input: {
  log: SessionLog;
  transport: SessionTransport;
  grade(guess: string): boolean;
  record(event: SessionEvent): Promise<void>;
  probe: boolean;
  advisor?: GuessAdvisor;
}): Promise<void> {
  const { log, transport } = input;
  const { offer, sessionId } = log;
  const clues: string[] = [];
  let candidates = [...offer.candidates];
  let remainingUqor = log.budgetUqor;
  const record = async (event: Omit<SessionEvent, "remainingUqor">) => {
    const snapshot = { ...event, remainingUqor };
    log.events.push(snapshot);
    await input.record(snapshot);
  };
  const messages = (...items: (Envelope | undefined)[]) => items.filter((item): item is Envelope => item !== undefined);

  const accepted = await transport.exchange("player", {
    kind: "player-session", sessionId, clueNumber: 0,
    fields: [offer.id, offer.prompt, offer.candidates.map(({ answer, weight }) => [answer, weight]),
      offer.expectedGainsBps, log.budgetUqor, log.solveValueUqor, log.addresses?.contract ?? null,
      log.dailyLimitUqor, input.probe],
  });
  await record({ kind: "opened", messages: messages(accepted) });

  const buy = async (number: number, use: "policy" | "limit-probe") => {
    const id = clueId(offer.id, number);
    const request = await transport.exchange("agent", {
      kind: "clue-request", sessionId, clueNumber: number,
      fields: [offer.id, id, PRICE_UQOR, log.addresses?.contract ?? null, use],
    });
    return { id, request, payment: await transport.pay(sessionId, id) };
  };

  for (;;) {
    const clueNumber = clues.length + 1;
    const decision = decide(candidates, offer.expectedGainsBps[clues.length], remainingUqor, log.solveValueUqor);
    if (decision.action === "guess") {
      let guess = decision.guess;
      if (input.advisor) {
        const available = candidates.map((candidate) => candidate.answer);
        try {
          const suggestion = await input.advisor({ prompt: offer.prompt, clues: [...clues], candidates: available, proposed: guess });
          if (available.includes(suggestion)) guess = suggestion;
        } catch {
          // An unavailable advisor leaves the deterministic guess in place.
        }
      }
      const signed = await transport.exchange("agent", {
        kind: "final-guess", sessionId, clueNumber: clues.length, fields: [offer.id, guess],
      });
      await record({ kind: "guess", decision, guess, solved: input.grade(guess), messages: messages(signed) });

      const spentUqor = log.budgetUqor - remainingUqor;
      if (input.probe && spentUqor > 0 && remainingUqor < PRICE_UQOR &&
          spentUqor + PRICE_UQOR > log.dailyLimitUqor && clueNumber <= offer.expectedGainsBps.length) {
        // Submit the same valid call the agent normally uses, outside the policy.
        const { request, payment } = await buy(clueNumber, "limit-probe");
        if (payment.outcome === "paid") remainingUqor -= payment.valueUqor;
        const kind = payment.outcome === "limit-refused" ? "refusal" : payment.outcome === "paid" ? "probe-paid" : "failure";
        await record({ kind, clueNumber, payment, messages: messages(request) });
      }
      return;
    }

    const { id, request, payment } = await buy(clueNumber, "policy");
    if (payment.outcome !== "paid") {
      await record({ kind: payment.outcome === "limit-refused" ? "refusal" : "failure", decision, clueNumber, payment, messages: messages(request) });
      return;
    }

    remainingUqor -= payment.valueUqor;
    try {
      const { clue, proof } = await transport.reveal(sessionId, clueNumber, id, payment);
      if (clueCommitment(id, clue) !== payment.commitment) throw new Error("Clue commitment mismatch.");
      const remaining = candidates.filter((candidate) => !clue.eliminates.includes(candidate.answer));
      if (!remaining.length) throw new Error("The clue excluded every candidate.");
      candidates = remaining;
      clues.push(clue.text);
      await record({ kind: "purchase", decision, clueNumber, clue: clue.text, payment, messages: messages(request, proof) });
    } catch {
      await record({
        kind: "failure", decision, clueNumber, payment: { ...payment, reason: "Payment confirmed, but clue authentication or commitment verification failed." },
        messages: messages(request),
      });
      return;
    }
  }
}
