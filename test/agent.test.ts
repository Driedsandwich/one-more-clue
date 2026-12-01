import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, PRICE_UQOR } from "../src/policy.js";
import { riddles } from "../src/riddles.js";
import { catalog, clueCommitment, clueId } from "../src/shop.js";
import { CHAIN_ID } from "../src/messages.js";
import { DEFAULT_SOLVE_VALUE_UQOR, offerFor, runSession, type SessionLog } from "../src/session.js";

test("policy buys when a clue is affordable and expected value exceeds the fixed price", () => {
  const result = decide([{ answer: "a", weight: 6 }, { answer: "b", weight: 4 }], 2_000, PRICE_UQOR, 300_000);
  assert.equal(result.action, "buy");
  assert.equal(result.confidenceBps, 6_000);
  assert.equal(result.expectedValueUqor, 60_000);
});

test("policy guesses when unaffordable, low-value or out of clues", () => {
  const candidates = [{ answer: "first", weight: 1 }, { answer: "second", weight: 1 }];
  assert.equal(decide(candidates, 2_000, PRICE_UQOR - 1, 300_000).action, "guess");
  assert.equal(decide(candidates, 1_000, PRICE_UQOR, 500_000).action, "guess");
  assert.equal(decide(candidates, undefined, PRICE_UQOR, 500_000).guess, "first");
  assert.equal(decide(candidates, 9_000, PRICE_UQOR, 500_000).gainBps, 5_000);
});

test("the three riddles have distinct clue commitments and consistent candidate sets", () => {
  const entries = catalog();
  assert.equal(entries.length, 9);
  assert.equal(new Set(entries.map(({ id }) => id)).size, 9);
  for (const riddle of riddles) {
    assert.equal(riddle.clues.length, riddle.expectedGainsBps.length);
    assert.ok(riddle.candidates.some((candidate) => candidate.answer === riddle.correctAnswer));
    assert.ok(riddle.clues.every((clue) => !clue.eliminates.includes(riddle.correctAnswer)));
  }
});

test("the normal policy buys two clues then guesses, and a separate call reaches the limit probe", async () => {
  const riddle = riddles[0]!;
  const log: SessionLog = {
    schema: "one-more-clue/replay/v1", source: "illustrative", chainId: CHAIN_ID,
    sessionId: clueId("test-session", 1), offer: offerFor(riddle),
    solveValueUqor: DEFAULT_SOLVE_VALUE_UQOR, budgetUqor: 100_000, dailyLimitUqor: 100_000, events: [],
  };
  const attempts: string[] = [];
  const requestTypes: unknown[] = [];
  await runSession({
    log, probe: true, grade: (guess) => guess === riddle.correctAnswer,
    async record() {},
    async advisor() { return "Outside the available candidates"; },
    transport: {
      async exchange(_role, body) {
        if (body.kind === "clue-request") requestTypes.push(body.fields.at(-1));
        return undefined;
      },
      async pay(_sessionId, id) {
        attempts.push(id);
        const clue = riddle.clues[attempts.length - 1]!;
        return attempts.length < 3
          ? { outcome: "paid", reason: "fixture", valueUqor: PRICE_UQOR, commitment: clueCommitment(id, clue) }
          : { outcome: "limit-refused", reason: "fixture", valueUqor: PRICE_UQOR };
      },
      async reveal(_sessionId, number) { return { clue: riddle.clues[number - 1]! }; },
    },
  });
  assert.deepEqual(log.events.map((event) => event.kind), ["opened", "purchase", "purchase", "guess", "refusal"]);
  assert.deepEqual(requestTypes, ["policy", "policy", "limit-probe"]);
  assert.equal(log.events[3]?.solved, true);
  assert.equal(log.events[4]?.remainingUqor, 0);
  assert.equal(attempts.length, 3);
});
