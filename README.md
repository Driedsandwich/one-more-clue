# One More Clue

A player gives an agent a riddle and a budget. The agent weighs the expected value of each clue against its fixed price, buys useful clues, and gives a final answer. QoreChain Diana enforces what its delegated key can spend.

**Build Before Q-Day · Post-Quantum AI Agents.** “Scoped EVM window; transaction, value, duration and target limits; smart-account spending rules; authenticated messaging.” [Category requirements](https://build.qorechain.io/prizes)

![One More Clue cover](media/cover.png)

## Replay locally

With Node.js 22+ and Foundry installed, run these from the project root.

```sh
npm ci
npm run build
npm test
forge test
npm run viewer
```

Open <http://127.0.0.1:4173>. Choose one of three riddles and step through the decisions, clue purchases, guess and highlighted refusal. **Offline example** identifies the bundled fixtures. To inspect a session recorded on Diana, select **Import replay** and open its JSON file. Recorded hashes link to the native or EVM explorer. Select Testnet in the explorer before opening a receipt.

Regenerate the illustrative logs with `npm run replay`. Capture the four screens and 1600×900 HTML/CSS cover with `npx playwright install chromium` followed by `npm run capture`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an existing Chromium installation.

## How the agent works

Each riddle starts with authored candidate weights and one estimated improvement in solve probability per clue. Confidence is the leading candidate’s share of the remaining weights. Expected clue value is the estimated probability improvement, capped at the remaining uncertainty, multiplied by a 0.50 QOR scoring value. The agent buys only when expected value exceeds 0.05 QOR and the remaining budget covers the price. Revealed clues rule out candidates. The scoring value is an internal utility and has zero payout.

Borrowed Shape illustrates the full flow. The agent starts at 42% confidence, pays 0.05 QOR twice and estimates 80.95% confidence before guessing. The harness then submits one more purchase at exactly the same contract price. Diana’s daily spending rule is the intended source of the refusal.

`runSession` accepts an optional `GuessAdvisor` callback. A caller may connect an LLM to suggest a final answer from the remaining candidates, using only the visible riddle and clues. The CLI uses the deterministic policy with no model service or API key. The callback runs after the spending decision.

| Layer | What to look for on Diana |
| --- | --- |
| Owner EVM window | A hybrid-signed opening with 120 blocks, 1 transaction, 0.05 QOR maximum outflow including the fee cap, and the Clue Shop as its sole destination. The owner calls `visit()` and the receipt shows `ShopVisited`. |
| Smart-account rule | A hybrid-signed link and rule in one transaction. The linked Ed25519 key has EVM permission for 24 hours. The rule sets 0.05 QOR per purchase, 0.10 QOR per UTC day by default, `uqor` as the sole denomination and the shop’s `buyClue` selector as the allowed calldata call. |
| Clue payment | The relayer pays native fees and hybrid-signs the `MsgExecuteEVM` envelope. The agent signs the v2 authorization with its own Ed25519 key and chain nonce. Diana checks the delegated rule on this lane. A paid clue is recorded by the contract as a buyer/session/clue pair, with a `CluePurchased` event and commitment. |
| Clue messaging | QoreSign signs requests and answers with secp256k1 and ML-DSA-87. The session script verifies against the signer’s registered key, then checks the answer text and candidate eliminations against the contract commitment. |
| Refusal | The replay records the committed native transaction, outer code, inner execution status, authenticator nonce and reason when available. Diana can return outer code 0 with inner `success=false`. A rejected purchase unlocks zero clues. |

## Record one Diana session

Use a fresh testnet-only mnemonic from your wallet. Supply it through `QORECHAIN_MNEMONIC` in a private terminal without echo or shell history. For Bash, type the mnemonic at the silent prompt:

```sh
read -rsp 'Diana mnemonic: ' QORECHAIN_MNEMONIC
printf '\n'
export QORECHAIN_MNEMONIC
npm run addresses
```

The command prints three public accounts derived at coin-type 60 indices 0, 1 and 2. Fund each with Diana faucet QOR. About 3 QOR for the player, 2 QOR for the relayer and 1 QOR for the shop signer are reasonable starting balances for setup and one demo. The agent’s Ed25519 public key stays unfunded. [Diana faucet and connection details](https://docs.qorechain.io/getting-started/connecting-to-testnet/)

```sh
forge build
npm run deploy
npm run window
npm run link
npm run session -- borrowed-shape
npm run revoke
unset QORECHAIN_MNEMONIC
```

- `deploy` registers the player’s ML-DSA-87 key and opens a one-transaction deployment window. Diana requires an unscoped window for contract creation. The script closes it after the deployment attempt. `window` opens the separate shop-scoped window and uses its slot for `visit()`. Run these commands sequentially.
- `link` registers the other messaging keys and writes the spending rule with the authenticator link. The default daily budget is 100,000 uqor. Use `npm run link -- 50000` before the first link for a one-clue budget. The script verifies the configured rule before a session. Use a dedicated player account because linking replaces the account-level rule list.
- `session` accepts `borrowed-shape`, `paper-orbit` or `last-passenger`. Start with an unused daily allowance. It writes public evidence incrementally to `runs/<session-id>.json` and exits successfully when a committed limit refusal is captured. Checks near midnight keep the comparison within the same UTC allowance period. Repeated sessions share the daily cap.
- If a broadcast times out, look up any printed transaction hash before retrying. The setup file `.diana/state.json` contains public metadata and the `.diana/running` directory prevents overlapping local commands. A stopped process can leave that empty directory behind.
- `revoke` uses the player’s hybrid signature to disable the linked key. The repo ignores the session output and local setup data. For a public submission, intentionally copy the chosen replay into `media/` after reviewing it.

## Submission evidence

The Diana deployment, receipts and public addresses are pending the first funded run. List the player, relayer and shop-signer `qor1` addresses on the project page, plus the shop’s deployed EVM address in the project description. The relay account submits the clue transactions. Include the deployment, scoped opening, owner visit, link, two successful purchases and refusal transaction hashes in the submitted README or replay. The project page checks kits by package name and features by transactions from listed addresses. [Builder FAQ](https://build.qorechain.io/faq)

Use [the cover](media/cover.png), [video script](docs/VIDEO_SCRIPT.md) and [AI workflow](AI_USAGE.md). The [narrated preview](media/demo-preview.mp4) illustrates the offline replay. The script includes the takes that require Diana receipts. The submission closes on 2 December 2026 at 23:59 UTC. [Official rules](https://build.qorechain.io/rules)

## Credits

- [QoreChain SDK](https://github.com/qorechain/qorechain-sdk) and [QoreChain EVM kit](https://docs.qorechain.io/developer-tools/chain-dev-sdk/) provide the Diana clients, hybrid signer, window bounds and authenticator APIs. [QoreSign](https://github.com/qorechain/qoresign) provides authenticated messaging. Both the SDK and QoreSign use the transitive [QoreChain PQC bindings](https://github.com/qorechain/qorechain-pqc).
- The official [authenticator-spend example](https://github.com/qorechain/qorechain-sdk/tree/ca43a4649897a01499311448e33d6c129718ee51/examples/authenticator-spend) informed the local Ed25519 wallet adapter and relayer-ready message. The [Workshop 2 bill-paying agent](https://github.com/qorechain/build-before-qday/tree/e8e7b93a6094ee4b5f01ad8af660d51c3e5b1d67/workshop-2/02-pq-agent) informed the role split and inner-result verification. This project adapts those patterns to fixed-price EVM calls, clue commitments and riddle decisions.
- [CosmJS Stargate](https://github.com/cosmos/cosmjs) broadcasts native transactions and returns committed responses. [Noble Curves](https://github.com/paulmillr/noble-curves) implements the Ed25519 agent signatures. [viem](https://viem.sh/) provides the EVM client and ABI tools.
- [Solidity](https://soliditylang.org/) and [Foundry](https://getfoundry.sh/) build and test the shop. [TypeScript](https://www.typescriptlang.org/), [Node.js](https://nodejs.org/) and [@types/node](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node) support the agent and local tools. [Playwright](https://playwright.dev/) checks the plain HTML/CSS/JavaScript viewer and captures the cover and screenshots.

- The offline preview uses [Piper](https://github.com/OHF-Voice/piper1-gpl), the [LJ Speech voice model](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/en/en_US/ljspeech/medium/MODEL_CARD) and [FFmpeg](https://ffmpeg.org/).

[MIT license](LICENSE) · [Threat model](docs/THREAT_MODEL.md) · [API notes](NOTES.md) · [Verification evidence](docs/VERIFICATION.md)
