# Verification

Checks were run locally on 1 December 2026, using Node 26.13.0, Foundry 1.10.0, Solidity 0.8.30, Playwright 1.61.1 and installed Chromium.

| Tier | Status | Command, exit code and short output |
| --- | --- | --- |
| T1 | Done | `npm run build` → **0**, `tsc -p tsconfig.json`. `npm test` → **0**, 7 passed, covering deterministic policy, offline hybrid message verification and tampering, SDK message encoding and inner receipt decoding. `forge test --use "$SOLC_BIN"` with the local Solidity 0.8.30 binary → **0**, 6 passed. |
| T1 missing-secret behavior | Done | `env -u QORECHAIN_MNEMONIC node dist/scripts/diana.js <command>` → **1** for `addresses`, `deploy`, `window`, `link`, `session` and `revoke`. Each prints “Set QORECHAIN_MNEMONIC in the environment with your fresh Diana testnet-only mnemonic.” No state or run directory was created. |
| T2 | Done | `npm run capture` with `PLAYWRIGHT_CHROMIUM_EXECUTABLE` set to installed Chromium → **0**, four 1600×900 screen captures and a 1600×900 cover. Replay navigation, good and bad JSON imports, both explorer link formats and mobile width passed. `ffmpeg -hide_banner -nostats -i media/demo-preview.mp4 -f null -` → **0**, decoded the 1:34.56 narrated offline preview. README, MIT license, AI usage, threat model and 2:12 video script included. |
| T3 | Done | `npm run replay` → **0**, Borrowed Shape, Paper Orbit and Last Passenger each produced `opened → purchase → purchase → guess → refusal`. `npm test` also checks nine distinct clue IDs and all three candidate sets. |
| T4 | Done | `npm run capture` → **0**, selected the spending-limit step and confirmed the 0.00 QOR balance, then captured `media/limit-refusal.png`. The fixture is visually marked as illustrative. A separate browser assertion checks the inner-failure display and receipt link using an in-memory fixture. |

The funded Diana deployment, registration, window, link, session and revocation have **not run**. The on-chain refusal, testnet addresses, public GitHub publication and final take with actual receipts are pending. The preview and bundled replays illustrate the workflows.
