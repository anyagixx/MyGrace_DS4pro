# Cross-review — Phase-5

- **Date:** 2026-12-21
- **Implementer family:** deepseek
- **Reviewer:** deepseek self-review (same family; assistant lead), **not independent**
- **Independent:** no — no second model family or human reviewer was available in this session
- **Scope:** Phase-5 steps 32–38: requirement/scenario integrity, critical V-M counterexamples/evidence, `M-SUPPLY` SBOM and pinned Actions, Oracles/Playwright pilot follow-through, coverage tests, Phase-5 closure/freeze, docs truth.
- **Verdict:** pass for technical acceptance gates (internal self-review); external validation and independent security/product review remain open in Phase-6.

## Independent cross-review status

**Independent cross-review: NOT PERFORMED — no second model family or human reviewer was available.** This document is a self-review by the same model family as the implementer and must not be cited as independent verification. `mygrace lint --require-independent` continues to warn; no verifier identity/family/verdict was invented.

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | high | Duplicate `UC-006`/`UC-007` IDs in requirements made trace links ambiguous; `lint --strict` did not detect duplicates. | Fixed: renamed second pairs to `UC-015`/`UC-016`, added `UC-017`, added `DUPLICATE_REQUIREMENT_ID` + tests (`test/grace-lint-strict.test.ts`). |
| R2 | medium | 38/38 V-M lacked counterexamples and structured evidence; verification quality was below the project's own stronger bar. | Partially fixed: 11 critical V-Ms now have real negative-test counterexamples and self-review evidence; 28 non-critical remain reported by `--require-counterexamples` (accepted debt, not claimed green). |
| R3 | high | Workflow Actions used floating major tags; release had no SBOM. | Fixed: `M-SUPPLY` generates deterministic CycloneDX 1.5 SBOM (102 production components), release attaches SBOM + SHA256SUMS + provenance; all Actions pinned to 40-hex SHAs and tested. |
| R4 | high | Oracle strict mode had one open extra-work gap; Playwright had no real-browser evidence. | Fixed and bounded: scratch oracle asserts authority-defined MoneyError messages (25 results/25 killed/0 gaps, default and strict exit 0); real Chromium headless-shell pilot recorded (single browser/context/page). Limits remain documented. |
| R5 | high | Coverage was only +0.69 pp above line threshold and lowest modules were thinly covered. | Fixed: 55 targeted tests + 21 integrity/supply/lifecycle tests; coverage 87.54% lines / 91.4% functions, 1012 tests / 48 files; the coverage tests made no production behavior change (lifecycle fix in R9 is separate). |
| R6 | medium | Freeze/decisions/reviews were unused; Phase-5 wip was mixed with external-only adoption work. | Fixed: external adoption moved to Phase-6; Phase-5 decisions/reviews written; Phase-5 closed/frozen; `check` runs `--frozen`. Retroactive freeze is a current snapshot, not proof of historical review. |
| R7 | low | Duplicate scenario IDs existed in V-M-LINT/INIT/INSTALL; Playwright README `--map` example used two path segments; MATURITY/AGENTS/adoption lagged new optional layers. | Fixed docs/scenario IDs; lint detection for duplicate scenario IDs was not added (accepted follow-up). |
| R9 | medium | Dogfooding `mygrace phase close Phase-5` appended uppercase `STATUS="done"` next to lowercase `status="wip"` because phase files/plan-index use lowercase status; close reported `(none)`. | Fixed `replaceStatusAttribute` in `src/grace-module.ts` to update either case in place; regression tests cover phase close/open; Phase-5/plan-index cleaned to a single lowercase status. |
| R8 | medium | No independent/security review, external adoption 0, bus factor 1; several source files >2k lines. | Open by design: tracked in Phase-6 and scorecard; no fake closure; refactor deferred to a dedicated plan. |

## Second-family availability

- **Available:** no
- **If no:** same-family self-review only; residual risk recorded in `docs/decisions/Phase-5.md` and `docs/scorecard.md`. Phase-6 step-2 requires a real independent reviewer before claiming independent evidence.

## Limitations

- Self-review cannot substitute for independent security/product audit; provenance fields were deliberately left absent.
- Pilot evidence is small/scratch and cannot be generalized to all repositories/browsers.
- `phase freeze` is a drift discipline (hash of requirements, V-M files, decisions/reviews), not an immutable ledger or proof of reviewer identity.
- 28 non-critical V-M counterexamples, duplicate-scenario lint, large-file refactoring, accessibility/i18n and second-harness verification remain follow-up work.
