# Cross-review — Phase-7

- **Date:** 2026-12-21
- **Implementer family:** deepseek
- **Reviewer:** deepseek self-review (same family; assistant lead), **not independent**
- **Independent:** no — no second model family or human reviewer was available in this session
- **Scope:** Phase-7 steps 1–4 (UC-018): telemetry-off child env, pinned 1.0.5 docs, MWG bridge, verification evidence, freeze/release/install.
- **Verdict:** pass for technical acceptance gates (internal self-review); external and independent evidence remains in Phase-6.

## Independent cross-review status

**Independent cross-review: NOT PERFORMED — no second model family or human reviewer was available.** Same-family self-review only; `--require-independent` still warns; no verifier identity/family/verdict was invented.

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | high | Guidance-pack and lint-provider child processes lacked forced telemetry opt-out; MyGRACE's "no telemetry" top-line claim could be misread for external CLIs. | Fixed: `integrationChildEnv` forces `DISABLE_TELEMETRY=1`/`DO_NOT_TRACK=1` after extras; direct/consumer tests; README/AGENTS/MATURITY/bridge distinguish MyGRACE from upstream. |
| R2 | medium | Docs/examples/hint/benchmark prompts used `@1.0.2` or `@latest`, out of date vs upstream 1.0.5 and inconsistent with pin discipline. | Fixed: examples/docs/hint/benchmark prompts pin 1.0.5; tests accept 1.0.5 and 1.0.2, reject @latest/bare npx; tested range unchanged. |
| R3 | medium | MWG integration knowledge was scattered across integrations/guidance-lint docs/ADR/README. | Fixed: 157-line `docs/harness/modern-web-guidance-bridge.md` with opt-in config snippets, telemetry/lock/trust, licensing and limits; links validated (0 broken). |
| R4 | medium | Editing requirements/V-M invalidated the Phase-5 freeze; phase close/lowercase status bug was fixed earlier and re-exercised. | Fixed: Phase-7 closed with lowercase status and refrozen (`phase freeze Phase-7 --force`); decisions/reviews recorded; `lint --strict --frozen` clean. |
| R5 | medium | Upstream telemetry and network behavior cannot be proven by MyGRACE tests; no live network. | Accepted/narrowed: env opt-out confirmed in local 1.0.2 source (`process.env.DISABLE_TELEMETRY`) and upstream docs; fake-only tests; bridge documents not-audit and no overclaim. |
| R6 | high | No independent review, external adoption 0, second maintainer, real multi-repo benchmarks. | Open in Phase-6; no fake closure. |

## Second-family availability

- **Available:** no
- **If no:** same-family self-review only; residual risk recorded in `docs/decisions/Phase-7.md` and scorecard. Phase-6 step-2 requires a real independent reviewer before claiming independent evidence.

## Limitations

- Tests use fake scripts/temp dirs; no live `modern-web-guidance@1.0.5` execution/network telemetry test; local cache 1.0.2 source inspected only.
- Counterexamples/evidence added only for the three touched V-Ms; 28 non-critical V-Ms remain.
- `phase freeze` detects drift, not who reviewed; Phase-7 freeze replaces the Phase-5 freeze record after explicit review.
- `DO_NOT_TRACK` is defensive; upstream documented opt-out is `DISABLE_TELEMETRY=1` (and CLI flag/`.mwgrc`); env forced for all integration children.
- Upstream eval uplift claims are unverified by MyGRACE; guidance remains untrusted text, not verification evidence.
