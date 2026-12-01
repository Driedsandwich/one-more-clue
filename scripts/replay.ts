import { writeFile } from "node:fs/promises";
import { keccak256, toBytes } from "viem";
import { CHAIN_ID } from "../src/messages.js";
import { DEFAULT_BUDGET_UQOR, PRICE_UQOR } from "../src/policy.js";
import { getRiddle } from "../src/riddles.js";
import { clueCommitment, catalog } from "../src/shop.js";
import { DEFAULT_SOLVE_VALUE_UQOR, offerFor, runSession, type SessionLog } from "../src/session.js";

for (const id of ["borrowed-shape", "paper-orbit", "last-passenger"]) {
  const riddle = getRiddle(id);
  const budget = DEFAULT_BUDGET_UQOR;
  const log: SessionLog = {
    schema: "one-more-clue/replay/v1", source: "illustrative", chainId: CHAIN_ID,
    sessionId: keccak256(toBytes("one-more-clue/illustrative/" + id)),
    offer: offerFor(riddle), budgetUqor: budget, dailyLimitUqor: budget,
    solveValueUqor: DEFAULT_SOLVE_VALUE_UQOR, events: [],
  };
  const commitments = new Map(catalog().map(({ id, commitment }) => [id, commitment]));
  let spent = 0;
  await runSession({
    log, probe: true, grade: (guess) => guess === riddle.correctAnswer,
    async record() {},
    transport: {
      async exchange() { return undefined; },
      async pay(_sessionId, clue) {
        if (spent + PRICE_UQOR > budget) {
          return { outcome: "limit-refused", valueUqor: PRICE_UQOR, reason: "Daily uqor allowance exhausted." };
        }
        const commitment = commitments.get(clue);
        if (!commitment) throw new Error("Missing fixture commitment.");
        spent += PRICE_UQOR;
        return { outcome: "paid", commitment, valueUqor: PRICE_UQOR, reason: "Illustrative fixed-price purchase." };
      },
      async reveal(_sessionId, number, id, payment) {
        const clue = riddle.clues[number - 1];
        if (!clue || clueCommitment(id, clue) !== payment.commitment) throw new Error("Invalid fixture clue.");
        return { clue };
      },
    },
  });
  await writeFile(new URL("../../viewer/" + id + ".json", import.meta.url), JSON.stringify(log, null, 2) + "\n");
  console.log(id + "  " + log.events.map((event) => event.kind).join(" → "));
}
