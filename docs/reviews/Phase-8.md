# Cross-review — Phase-8

- **Date:** 2026-12-21
- **Implementer family:** deepseek
- **Reviewer:** deepseek self-review (same family; assistant lead), **not independent**
- **Independent:** no — no second model family or human reviewer was available in this session
- **Scope:** Phase-8 steps 1–6 (UC-019): Archify 3.4.0 pinned pack, `setup install --archify`, detection/range, workflow schema v2 + `--check-artifacts`, real-binary CI smoke, bridge, freeze/release/install.
- **Verdict:** pass for technical acceptance gates (internal self-review); external and independent evidence remains in Phase-6.

## Independent cross-review status

**Independent cross-review: NOT PERFORMED — no second model family or human reviewer was available.** Same-family self-review only; `--require-independent` still warns; no verifier identity/family/verdict was invented.

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | high | Real Archify 3.4.0 rejected the existing workflow IR (schema_version 1 fixed-v1 lane bounds) for 6 lanes: node-phase-5 and node-phase-6-more exceeded lane bounds. | Fixed: workflow now emits schema_version 2; real 3.4.0 validate/deliver passes all three kinds; `test:integrations:archify` passed; V-M-DIAGRAM updated. |
| R2 | high | The existing Archify integration was only a narrow renderer and had no way to access Archify's full skill capabilities; real-binary verification was manual and stale. | Fixed: pinned offline pack with archify + archify-pr, opt-in installer/detection, CI `archify-smoke` + release smoke, bridge; no runtime dependency/auto-install. |
| R3 | medium | Pack extraction could overwrite user-managed skills, mix versions, or accept tampered/unsafe archives. | Fixed: SHA-256 check, safe tar listing, pin/package version checks, unmanaged/wrong-version refusal, dry-run/idempotent/managed-only uninstall; 13 pack tests + 86 installer tests. |
| R4 | medium | Local HTML/receipts could be stale while committed IRs are current; `--check` did not detect it. | Fixed: `--check-artifacts` checks graph sha, validation=passed, delivery artifact sha and HTML presence; fresh/stale/tampered/skip tests; MCP `checkArtifacts`; local artifacts regenerated with real 3.4.0 and verified 3 fresh. |
| R5 | medium | Archify's direct skill invocation bypasses `mygrace trust`, may perform update-check GETs, and requires Chrome for some features; documenting it as fully trusted/sandboxed would be dishonest. | Documented boundaries in bridge/README/AGENTS/MATURITY; MyGRACE child env forces ARCHIFY_UPDATE_CHECK_DISABLED=1; wrapper sets update opt-outs; Chrome/live DSH pilot limits explicitly stated. |
| R6 | medium | Coverage lines dropped (87.55→87.36) due to the 721-line pack module; archive adds ~5.3 MB to release. | Recorded in decisions; coverage still above 90/85 thresholds; archive/license tests and pack-smoke verify shipped asset; no runtime dependency. |
| R7 | high | No independent review, external adoption 0, second maintainer, real multi-repo benchmarks; no live DSH 0.3.0-rc.4 chat-session skill pilot and no Chrome/browser smoke. | Open/honestly recorded; Phase-6 remains for external validation; bridge states filesystem-layout/doctor verification only. |

## Second-family availability

- **Available:** no
- **If no:** same-family self-review only; residual risk recorded in `docs/decisions/Phase-8.md` and scorecard. Phase-6 step-2 requires a real independent reviewer before claiming independent evidence.

## Limitations

- Tests use temp dirs/fakes and the bundled archive; no network. Real Archify 3.4.0 smoke ran validate/deliver for architecture/tree/workflow and passed; no Chrome `finalize`/browser-check, visual review or Story video test.
- DSH skill loading was not exercised in a live DSH 0.3.0-rc.4 chat session; files follow DSH's `skills/<name>/SKILL.md` layout and Archify's `doctor` passed. Archify's community DSH plugin was intentionally not used (old DSH/3.3.0).
- The optional pack is third-party code (Apache-2.0 + historical MIT); licenses/notices are shipped, but MyGRACE does not audit Archify's full upstream code or network behavior.
- Counterexamples/evidence added for touched V-Ms; other non-critical V-Ms remain without counterexamples.
- `phase freeze` detects drift, not who reviewed; Phase-8 freeze replaces the Phase-7 freeze record after explicit review.
