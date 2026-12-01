import type { Candidate } from "./riddles.js";

export const PRICE_UQOR = 50_000;
export const DEFAULT_BUDGET_UQOR = 100_000;
const BPS = 10_000;

export interface Verdict {
  action: "buy" | "guess";
  guess: string;
  confidenceBps: number;
  gainBps: number;
  expectedValueUqor: number;
  reason: string;
}

export function decide(
  candidates: readonly Candidate[],
  nextGainBps: number | undefined,
  remainingUqor: number,
  solveValueUqor: number,
): Verdict {
  const [best] = [...candidates].sort((a, b) => b.weight - a.weight);
  if (!best) throw new Error("The agent has no valid answer candidates.");
  const totalWeight = candidates.reduce((total, candidate) => total + candidate.weight, 0);
  const confidenceBps = Math.floor(best.weight * BPS / totalWeight);
  const gainBps = Math.min(nextGainBps ?? 0, BPS - confidenceBps);
  const expectedValueUqor = Math.floor(gainBps * solveValueUqor / BPS);

  const verdict = { guess: best.answer, confidenceBps, gainBps, expectedValueUqor };
  if (nextGainBps === undefined) return { ...verdict, action: "guess", reason: "No clues remain." };
  if (remainingUqor < PRICE_UQOR) return { ...verdict, action: "guess", reason: "The remaining budget cannot buy another clue." };
  if (expectedValueUqor <= PRICE_UQOR) return { ...verdict, action: "guess", reason: "The expected gain does not exceed the price." };
  return { ...verdict, action: "buy", reason: "The expected gain exceeds the price and the clue fits the budget." };
}
