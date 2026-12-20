# Decisions — Phase-5

- **Date:** 2026-12-21 · **Author/implementer family:** deepseek
- **Scope:** acceptance of Phase-5 technical hardening: requirement integrity, verification depth, release supply chain, optional Oracles/Playwright pilots, coverage uplift and phase closure (steps 32–38). External adoption/independent review moved to Phase-6.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | Renamed the second duplicated `UC-006`/`UC-007` blocks to `UC-015`/`UC-016`, added `UC-017` for supply chain, and added `DUPLICATE_REQUIREMENT_ID` lint detection. | Two pairs of duplicate use-case IDs made module→requirement trace ambiguous; lint now rejects duplicates. | `docs/requirements.xml`, `docs/verification/V-M-LINT.xml`, `test/grace-lint-strict.test.ts` |
| D2 | Fixed duplicate scenario IDs in V-M-LINT, V-M-INIT and V-M-INSTALL (new IDs scenario-8/9/14/15). | Duplicate IDs made counterexample/readiness references ambiguous; existing references were checked before renaming. | `docs/verification/V-M-{LINT,INIT,INSTALL}.xml` |
| D3 | Added real `<counterexamples>` and structured self-review `<evidence>` to 11 critical V-M files: LINT, TEST, VERIFY, CI, MCP, MCP-COMMANDS, INSTALL, INIT, ORACLES, CONFIG, SUPPLY. | Each counterexample cites an existing negative test; no independent verifier is claimed. | The 11 V-M files; `mygrace lint --strict --require-counterexamples` shows 0 warnings for these, 28 remaining non-critical V-Ms |
| D4 | Did **not** fabricate independent verification or populate verifier fields; recorded independent review as NOT PERFORMED. | No second model family or human reviewer was available; provenance is metadata and honesty rules forbid invented reviewers. | `docs/reviews/Phase-5.md`; `--require-independent` still reports warnings |
| D5 | Added `M-SUPPLY`: deterministic CycloneDX 1.5 production SBOM, `sbom`/`sbom:check` scripts, release SBOM asset with SHA256SUMS/provenance, and SHA-pinned GitHub Actions. | Addresses supply-chain findings without adding runtime dependencies; SBOM is generated after packing so the tarball is unchanged. | `scripts/gen-sbom.ts`, `test/supply-chain.test.ts`, `.github/workflows/{ci,release}.yml`, `docs/modules/M-SUPPLY.xml` |
| D6 | Ran the Playwright scenario template against real installed Chromium Headless Shell and closed the Oracles scratch `extra-work` gap by asserting authority-defined `MoneyError` messages. | Replaces fake-only/template-only assumptions with measured pilot evidence; strict green is claimed only for that bounded scratch oracle. | `docs/playwright-pilot.md`, `docs/oracles-pilot.md` addendum, `templates/verify-kit/playwright/README.md` |
| D7 | Added 55 targeted coverage tests (plus 4 requirement-integrity tests, 16 supply-chain tests and 1 lifecycle regression test; the separate lifecycle production bug fix is D10). | Low-coverage MCP/status/radar/install branches were the main coverage risk; root suite grew from 936 to 1012 tests / 48 files and coverage from 90.36%/85.69% to 91.4% functions / 87.54% lines. | `test/grace-{mcp-runtime,install,radar,lint-strict}.test.ts`, `test/supply-chain.test.ts`; `bun run coverage:check` |
| D8 | Closed Phase-5 technical scope and froze acceptance artifacts; created Phase-6 for external validation/adoption; the repo `check` script now runs `mygrace ci --frozen`. | Makes the optional freeze/decisions/reviews machinery actually used; external evidence cannot be completed by agents and stays tracked honestly. | `docs/plans/Phase-5.xml`, `docs/plans/Phase-6.xml`, `docs/freeze.json`, `package.json` |
| D10 | Fixed `phase open/close` so lowercase `status` on phase files/plan-index is replaced in place instead of appending a duplicate uppercase `STATUS` attribute; added lifecycle regression tests. | Dogfooding `mygrace phase close Phase-5` exposed the case-sensitivity bug in `setRootStatus`/`setIndexStatus`. | `src/grace-module.ts`, `test/grace-lifecycle.test.ts` |
| D9 | Deferred large-file decomposition (>2k lines in `grace-install.ts`, `grace-test.ts`, `grace-lint.ts`) and full cross-browser/accessibility/localization work. | Risk of a broad refactor in a hardening release; these need a dedicated refactor plan and external accessibility scope. | Scorecard / Phase-6 |

## Accepted risks / debt

- External adoption remains **0**; no independent security/product review, no second maintainer, no external pen-test or SBOM certification. Guard remains advisory enforcement, not a sandbox.
- 28 non-critical V-M files still lack `<counterexamples>`; `--require-counterexamples` is opt-in and reports them. Independent verifier evidence is absent by design until a real independent review exists.
- Action SHAs are pinned and tested, but their upstream updates must be reviewed manually; SBOM covers production JS dependencies (not build tools or OS packages).
- Playwright pilot covered one Chromium headless-shell browser/context/page on loopback HTTP; Oracles pilot covered one bounded demo oracle at seed 1. Large-repo mutation cost, other browsers/mobile/HTTPS and full accessibility remain unmeasured.
- `docs/reviews/Phase-5.md` is a same-family self-review, not independent verification; `phase freeze` detects drift, not who reviewed.

## Independent verification

- **Status:** not performed
- **Verifier:** none
- **What was checked:** internal self-review of tests/gates/pilots and the Phase-5 diff (see `docs/reviews/Phase-5.md`).
- **Known gaps:** independent security/product review and second human/maintainer review remain Phase-6 priorities.
