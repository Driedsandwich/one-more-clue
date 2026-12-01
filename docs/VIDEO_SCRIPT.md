# Demo video script

Target runtime **2:12**. Use a fresh Diana run of Borrowed Shape for the submission. Keep wallet secrets and the terminal’s mnemonic prompt out of the recording. The offline rehearsal uses the same replay with illustrative outcomes.

| Time | On screen | English narration |
| --- | --- | --- |
| 0:00–0:09 | Cover image, then cut to the replay. | “One More Clue gives an agent a riddle and a small testnet budget. The agent decides when another clue is worth paying for.” |
| 0:09–0:28 | Session opened. Point to Borrowed Shape, 0.10 QOR remaining and 0.05 QOR per clue. | “This riddle starts with four possible answers. The agent compares the expected improvement in its chances of solving it with the price of a clue. The default policy is deterministic.” |
| 0:28–0:47 | Step through both purchases. Pause on the clue text, budget and the receipt link for one accepted buy. | “The first clue rules out the shadow. The second points to five toes and a heel. Each clue costs five hundredths of a QOR. Diana records the payment and the shop commits the clue hash.” |
| 0:47–0:58 | Final guess and zero remaining balance. | “With no clue budget left, the agent guesses a footprint in wet sand. The replay shows the reasoning and the amount spent.” |
| 0:58–1:25 | Open the refusal, then the actual Diana transaction. Point to the inner failure and spending-limit reason. | “Now the demonstration submits one more purchase at the valid shop price. The chain refuses it because the daily allowance is exhausted. The outer transaction can still have code zero. The inner execution says the purchase failed, and the shop unlocks no clue.” |
| 1:25–1:52 | Open the setup receipts. Show the scoped window, owner visit and link. Zoom in on the 120 blocks, one slot, 0.05 QOR cap and shop address. | “The owner uses a separate, hybrid-signed window for one shop visit. Diana bounds its time, transaction count, value including fees, and destination. The relayer submits the agent’s purchases on the delegated lane, where the linked key has its own spending rule.” |
| 1:52–2:12 | Show the request and answer proof entries and repository paths for the threat model and tests. End on the cover. | “The request and the shop’s answer are signed with QoreSign and checked against their registered ML-DSA-87 keys. The replay, contract tests and threat model are in the repository.” |

If recording the offline example, say “illustrative replay” at the start. Keep the offline provenance label visible and describe the receipt and verification steps as the intended Diana flow.
