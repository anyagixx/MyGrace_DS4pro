# Phase-13 decisions — receipts, mutation proofs and security design

**Phase:** 13 · **UC:** UC-024 · **Date:** 2026-12-29 · **Status:** closed — red proof and receipt recorded; Phase-13 frozen; v4.34.0 release pending CI

## Context
The operator approved adapting three ideas from DeadInternetStudios/100x-engineer-skill (MIT, v0.2.0) through MyGRACE's plan/verification/implementation: receipt-not-promise, mutation-proof ledger, security design. No 100x code, CLI, DSH plugin, 14 skills, judge, formal checker, model/network call, Playwright or dependency is included. MyGRACE remains local and trust-gated.

## Decisions
| ID | Decision | Why | Evidence |
|---|---|---|---|
| D1 | Add `mygrace receipt` (M-RECEIPT) as deterministic evidence from lint/status/coverage, trust-gated module checks (or explicit `--no-tests`), mutation status and `notChecked`; omit raw output/env and store SHA-256 digests. | "Receipt, not promise": claims must come from actual state, not agent memory; raw output may contain secrets. | `src/grace-receipt.ts`; `test/grace-receipt.test.ts`; `V-M-RECEIPT` |
| D2 | Add `mygrace mutation status\|run` (M-MUTATION) using tracked `docs/verification/mutation-proofs.json`; specs are data (no commands/shell), select existing trust-gated module checks, run in fresh temp copies, record red/survived/error + spec/covers hashes, stale/unproven detection. | Mutation-proof ledger adapted without importing 100x's shell ledger/judge/checker; evidence for a reader, not a signature. | `src/grace-mutation.ts`; `test/grace-mutation.test.ts`; `V-M-MUTATION` |
| D3 | Keep CLI-only `--allow-commands`/`--allow-unsafe-commands` semantics; receipt/mutation refuse untrusted tests/checks and do not add MCP tools or auto-run. | Preserve human trust checkpoint and existing MCP hardening. | M-CLI/M-RECEIPT/M-MUTATION notes; tests |
| D4 | Receipts exclude raw output, env and secrets; `--out` is confined inside the project; default receipt lives in `.mygrace/receipts/`; mutation original tree untouched/temp cleaned. | Limit data exposure and accidental damage; no sandbox claim. | SECURITY "Security design"; threat model S7; tests |
| D5 | Add `docs/harness/100x-ideas.md`, MIT attribution, SECURITY security-design and threat-model invariants; do not adopt 100x plugin/skills/judges/model/network. | Take concepts, not a heavyweight beta dependency; DSH 0.4 incompatibility and dual verify authority avoided. | bridge; THIRD_PARTY_NOTICES; SECURITY; threat model |
| D6 | Do not claim human pentest, dynamic independent verification, external adoption or Phase-6 closure; receipts/mutation proofs are evidence, not signatures or independent review. | Honest limits; Qwen4/author-run evidence remains AI/static; Phase-6 external-only. | reviews; receipt `notChecked`; scorecard/adoption |
| D7 | Maintain 23 top-level CLI commands, 23 MCP tools, 44 modules, 13 phases (12 done, 1 pending Phase-6), 44 verifications; no new runtime dependency. | Document actual surface; keep MCP scope controlled. | README/AGENTS/architecture/function-matrix; validators |

## What was checked
- Full tests 1235 / 55 files, 10397 expects; coverage 91.79% functions / 86.88% lines; typecheck; lint 0/0; validators.
- New tests: 20 mutation-proof tests / 256 expects; 21 receipt tests / 363 expects (temp fixtures, real bun checks; no network).
- Mutation red proof `paths-nul-guard` (M-PATHS) recorded red in `docs/verification/mutation-proofs.json` (temp copy; original untouched; spec/covers hashes); `mygrace mutation status` shows 1 hold. `mygrace receipt` ran 44/44 module checks (44 checks passed), exit 0; mutation ledger 1 hold; `notChecked` only `HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED`; receipt saved under `.mygrace/receipts/`.
- Security-design review: source review of new modules; no independent human/dynamic verification. Human trust was recorded by the operator after reviewing the new module/V-M files; commands of existing checks did not change.

## Accepted risks
- Mutation proof is one single-edit sample; a red proof does not prove all defects or code correctness. Tests may write inside temp copy; node_modules is symlinked; don't mutate untrusted projects.
- Receipt hashes make tampering visible to a reader, not authenticate the author; no raw output means a human must rerun for details.
- No 100x DSH plugin/model judge/formal checker/Playwright; no AI/human independence claim.
- Phase-6 external adoption/human pentest/dynamic independent verification remain NOT PERFORMED.
