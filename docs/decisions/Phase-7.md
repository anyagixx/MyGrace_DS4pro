# Decisions — Phase-7

- **Date:** 2026-12-21 · **Author/implementer family:** deepseek
- **Scope:** Phase-7 (UC-018) Modern Web Guidance integration hardening: child telemetry opt-out, pinned 1.0.5 docs/examples/hint/benchmark prompts, opt-in bridge, verification and freeze.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | Force `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` in `integrationChildEnv` after caller extras; callers cannot override or clear them. | Upstream MWG defaults to anonymous usage telemetry; MyGRACE's guidance-pack/legacy-scan children must not leak it; local 1.0.2 source honours `DISABLE_TELEMETRY`. | `src/grace-integrations.ts`; `test/grace-integrations.test.ts`; `V-M-INTEGRATIONS` scenario-6 |
| D2 | Pin docs/examples/hint/benchmark prompts to `modern-web-guidance@1.0.5`; keep tested range `>=1.0 <2` and accept `1.0.2`; never auto-install. | 1.0.5 is current upstream; operator installs it outside MyGRACE; docs must be current and pin-checked. | `docs/guidance-packs.md`; `examples/guidance-packs/README.md`; `src/grace-integrations.ts` hint; benchmark prompt scripts; pin tests |
| D3 | Add `docs/harness/modern-web-guidance-bridge.md` and link it from README/AGENTS/MATURITY/guidance docs; document opt-in CLI pack + `legacy-scan` lint provider, lock/sign/audit, telemetry, licenses and limits. | Integration was real but fragmented; users need a single honest bridge, like Oracles/Playwright/pstack. | Bridge (157 lines); local links 0 broken; `docs/guidance-packs.md` |
| D4 | Add verification scenarios 6/4/4 in `V-M-INTEGRATIONS`/`V-M-GUIDANCE`/`V-M-LINT-PROVIDERS`, truthful counterexamples and self-review evidence; commands unchanged. | Evidence must match the new child-env and pin behaviour; no new test command means trust command set unchanged. | Three V-M files; tests `grace-integrations`/`grace-guidance`/`grace-lint-providers` |
| D5 | No new dependency, module, CLI/MCP tool, skill, vendoring, auto-install or trust change; upstream guide content (CC-BY-4.0) and code (Apache-2.0) are not copied. | Keeps MyGRACE offline/dependency-light and preserves human trust; upstream is guidance input only. | `package.json`/`bun.lock` unchanged; bridge limits |
| D6 | Close Phase-7 and refreeze via `phase freeze Phase-7 --force`, replacing the Phase-5 freeze record after review; Phase-6 external validation remains pending. | Phase-7 changed `requirements.xml` and V-M files, which are frozen by Phase-5; a new phase's freeze is the clean acceptance record. | `docs/freeze.json`; this ledger + `docs/reviews/Phase-7.md` |

## Accepted risks / debt

- Telemetry opt-out relies on upstream env semantics (confirmed in local 1.0.2 source and upstream docs); MyGRACE does not audit upstream network behaviour and did not run live network telemetry tests.
- `DO_NOT_TRACK=1` is a widely recognised signal but upstream explicitly documents `DISABLE_TELEMETRY=1`; both are forced, tests are fake-only.
- Only operator-installed CLI 1.0.x is supported broadly; docs/examples pin 1.0.5, local cache had 1.0.2, no upgrade is auto-applied. No DSH plugin target; use guidance pack/lint provider.
- External adoption, independent review, second maintainer and real multi-repo benchmarks remain Phase-6 (0 external users; independent review NOT PERFORMED).
- 28 non-critical V-M files still lack counterexamples; large-file refactor/accessibility/i18n remain follow-ups.

## Independent verification

- **Status:** not performed
- **Verifier:** none
- **What was checked:** internal self-review of the Phase-7 diff and test results (see `docs/reviews/Phase-7.md`).
- **Known gaps:** independent security/privacy audit of upstream MWG and external product review remain open.
