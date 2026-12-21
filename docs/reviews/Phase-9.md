# Cross-review — Phase-9

- **Date:** 2026-12-21
- **Implementer family:** deepseek
- **Reviewer:** deepseek self-review (same family; assistant lead), **not independent**
- **Independent:** no — no second model family or human reviewer was available in this session
- **Scope:** Phase-9 steps 1–4 (UC-020): pinned dev-skills/DevOps-Security packs + routers, `setup install` flags, cross-family review guide, reviewer criteria, security self-audit, supply checks, freeze/release.
- **Verdict:** pass for technical acceptance gates (internal self-review); independent/external evidence remains in Phase-6.

## Independent cross-review status

**Independent cross-review: NOT PERFORMED — no second model family or human reviewer was available.** Same-family self-review only; `--require-independent` still warns; no verifier identity/family/verdict was invented. The new cross-family review guide is a process document, not evidence that a cross-family review occurred.

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | high | "Take everything" into the core would add 173 skills to the DSH catalog, duplicate MyGRACE workflows/Archify and include untrusted scripts. | Addressed: full content as two optional packs with one router each; MyGRACE precedence rules; scripts never auto-run; `tech-diagram`/workflow overlap documented. |
| R2 | medium | dev-skills workflow requires two model families/Node 24/PR CLI; DevOps-Security is stale, has no CI/tests, only 29/163 skills with assets. | Documented honestly in bridge/audit/decisions; not claimed as verified; pinned commits/archives and MIT notices preserved. |
| R3 | medium | Packs could overwrite user skills or partially install; 173 skills would bloat catalog. | Fixed: archive SHA-256/safe tar/required content, pin markers, unmanaged/wrong-version refusal, dry-run/idempotent/managed-only uninstall, router-only catalog; 15 pack tests + 94 installer tests. |
| R4 | medium | Reviewer skill had a broken relative link to review-rules; SECURITY.md claimed 21 MCP tools while code has 23. | Fixed: link corrected; SECURITY count corrected to 23; new docs linked; validators/link check pass. |
| R5 | high | Independent cross-family review and security audit were not actually performed; claiming otherwise would be false. | Honest: review guide requires operator-supplied second family and literal NOT PERFORMED; security doc is author-only, no certification; decisions/reviews/scorecard keep the gap open. |
| R6 | medium | Coverage lines dipped to 87.2% after the new 819-line pack module; release tarball grows ~3.2 MB. | Recorded; still above 90/85 gates; pack-smoke/supply tests verify shipped assets; no runtime dependency. |

## Second-family availability

- **Available:** no
- **If no:** same-family self-review only; residual risk recorded in `docs/decisions/Phase-9.md` and scorecard. Phase-6 step-2 requires a real independent reviewer before claiming independent evidence.

## Limitations

- Upstream repositories were inspected as reference; MyGRACE did not run their full workflows, scripts, browser tests or external CLIs. dev-skills `repo-readiness`/`deliver`/`tech-diagram` were not executed end-to-end.
- Packs are reference knowledge; upstream scripts remain untrusted. Router skills add two descriptions only when installed.
- Security audit is author-only and document/code-path based; no dynamic attack, pen-test, SOC2/ISO audit, remote-MCP test or independent review.
- Counterexamples/evidence added for touched V-Ms; other non-critical V-Ms remain without counterexamples.
- `phase freeze` detects drift, not who reviewed; Phase-9 freeze replaces the Phase-8 record after explicit review.
