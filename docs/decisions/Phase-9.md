# Decisions — Phase-9

- **Date:** 2026-12-21 · **Author/implementer family:** deepseek
- **Scope:** Phase-9 (UC-020) external skill packs (dev-skills + DevOps-Security), cross-family review guidance, reviewer criteria and security self-audit.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | Take **full upstream content** of both MIT repositories as optional offline packs, but expose only **one router skill each** (`dev-skills`, `devops-security`), not 173 catalog entries. | User wanted everything preserved; registering 173 skills would consume the DSH description budget and add matching noise. Full content remains on disk and is read on demand. | `src/grace-skill-pack.ts`; router skills; `docs/harness/external-skill-packs.md`; V-M-SKILL-PACK |
| D2 | Pin dev-skills 0.25.0 (commit `aaa962ce…`, archive SHA `403a51e5…`) and DevOps-Security 2.0.0 (commit `0365f57a…`, archive SHA `514f0c27…`), bundle archives + licenses/notices, install only by explicit `--dev-skills`/`--devops-security`. | Reproducible provenance, no network/auto-install, MIT attribution preserved. | `packages/skill-packs`; 25 supply-chain tests; `pack-smoke` |
| D3 | Do not adopt dev-skills `core-grill`/`core-spec`/`deliver` as MyGRACE core workflow or add a new core skill; keep MyGRACE plan/verification/execute/trust authoritative. `tech-diagram` is an optional alternative to Archify, not a replacement. | Avoid two competing governance workflows and duplicate diagram systems; dev-skills workflow needs two model families, Node 24, `gh`/`glab`, and upstream only tested Claude/Codex. | Bridge precedence rules; router skill; decisions |
| D4 | Add `docs/harness/cross-family-review.md` adapted from dev-skills `cross-review`/cross-model, plus five review criteria in `grace-reviewer`. No new CLI/skill; review is human-initiated and optional. | Closes a real quality gap without faking independence: a second family CLI is operator-supplied; if absent, record `Independent cross-review: NOT PERFORMED`. | `docs/harness/cross-family-review.md`; reviewer skill; THIRD_PARTY_NOTICES |
| D5 | Add `docs/security-self-audit.md` applying nine top DevOps-Security skills to MyGRACE as an **author self-audit**, not a certification; fix only the discovered `SECURITY.md` MCP count (21→23) and link the new docs. | The pack is untrusted/unaudited and upstream has no CI/tests; the audit must not overclaim fixes or independent assurance. | `docs/security-self-audit.md`; `SECURITY.md`; V-M evidence |
| D6 | Keep upstream scripts untrusted and never auto-run; no auto-install/update, no network in installer/tests, no change to core 17 skills, CLI 20, MCP 23 or trust semantics. | Preserves MyGRACE's security posture and catalog budget; upstream DevOps scripts include hardening/firewall/evidence commands. | Router skills; bridge; M-SKILL-PACK; M-INSTALL |
| D7 | Close Phase-9 and refreeze with `phase freeze Phase-9 --force`, replacing the Phase-8 record; Phase-6 external validation remains pending. | UC-020/V-M/module docs changed, invalidating prior freeze; separate reviewed freeze is the clean acceptance record. | `docs/freeze.json`; this ledger + `docs/reviews/Phase-9.md` |

## Accepted risks / debt

- Release tarball grows by ~3.2 MB of optional pack assets; full upstream content remains untrusted reference. No auto-update.
- dev-skills upstream requires Node 24+, two model families and `gh`/`glab`; its full workflow is not integrated or exercised by MyGRACE tests. Its `tech-diagram` overlaps Archify.
- DevOps-Security has 163 skills, only 29 with scripts/references/assets, no upstream CI/tests, last push 2026-05-22; "production-ready" is an author claim. Its scripts are not audited or executed.
- Independent cross-family review and the security self-audit are **NOT PERFORMED** independently; same-family self-review only. External adoption remains Phase-6 (0 external users).
- Coverage lines 87.2% (was 87.36%) and functions 91.6% (was 91.51%) after the 819-line pack module; still above 90/85 gates.
- 173 upstream skills remain outside the DSH catalog; users/agents must consult the router and read on demand, which adds one lookup step.

## Independent verification

- **Status:** not performed
- **Verifier:** none
- **What was checked:** internal self-review of Phase-9 diff, direct tests, docs validators, security self-audit, and upstream repository inspection (see `docs/reviews/Phase-9.md`).
- **Known gaps:** independent security/privacy review, real cross-family review run, upstream pack audit, and external adoption remain open.
