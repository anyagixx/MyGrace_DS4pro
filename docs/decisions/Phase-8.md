# Decisions — Phase-8

- **Date:** 2026-12-21 · **Author/implementer family:** deepseek
- **Scope:** Phase-8 (UC-019) Archify 3.4.0 full optional integration: offline pinned pack (`archify` + `archify-pr`), `setup install --archify`, pack detection/version, workflow schema v2 + `--check-artifacts`, real-binary CI smoke, bridge and release.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | Bundle an offline pinned Archify 3.4.0 pack (`packages/archify-pack/assets/archify-pack-3.4.0.tgz`, 5.3 MB, SHA-256 `18d05a34…`) containing upstream `archify` (release `archify.zip` SHA-256 `559015d0…`) and `archify-pr` from pinned v3.4.0 commit `50e924bc…`, plus pin and all license/notice files. | Full Archify capabilities must be installable without network, with fixed provenance and preserved Apache-2.0/historical MIT notices; pstack established the bundled-companion-pack pattern. | Archive/pin/license files; `test/grace-archify-pack.test.ts`; `test/supply-chain.test.ts` |
| D2 | Do not depend on `@tt-a1i/archify-dsh@1.2.0`; install upstream skill directories directly. | The community plugin supports only exact `@deepseek-ai/dsh@0.2.2-rc.5` and bundles Archify 3.3.0; this environment runs DSH 0.3.0-rc.4 and Archify 3.4.0. | `docs/harness/archify-bridge.md`; M-ARCHIFY-PACK notes |
| D3 | Narrow tested Archify range to `>=3.4 <4` and emit workflow `schema_version: 2` (architecture/tree stay 1). | Only 3.4.0 is verified; Archify 3.4.0's fixed-v1 workflow layout rejected 300px col-5 nodes for 6 lanes (node-phase-5/phase-6-more), while schema v2 validated/delivered. | `src/grace-config.ts`; `src/grace-diagram.ts`; real Archify 3.4.0 smoke; V-M-DIAGRAM |
| D4 | Keep `mygrace diagram` scoped to MyGRACE's three docs-graph kinds; all other Archify capabilities (10 types, explainers, Diagnosis/Code Analysis, Story, PR walkthroughs, exports, CI drift) come from the installed upstream skills. | Reimplementing Archify's renderers/agent workflows in TypeScript would duplicate upstream and drift; the pack makes the real capabilities available under explicit opt-in. | Bridge capability map; `docs/harness/archify-bridge.md` |
| D5 | Add `--check-artifacts` (local gitignored HTML/receipt freshness vs committed IR) and expose `checkArtifacts` on MCP `mygrace_diagram`; keep `--check` IR-only. | Local artifacts were stale after graph changes and invisible to `diagram:check`; CI must remain offline without requiring Archify for core gates. | `test/grace-diagram.test.ts`; `test/grace-mcp-runtime.test.ts`; V-M-DIAGRAM/MCP-COMMANDS |
| D6 | Force `ARCHIFY_UPDATE_CHECK_DISABLED=1` in MyGRACE child env and install a `mygrace-archify` wrapper setting both update opt-outs; document direct skill-invocation network behavior. | Archify may GET its update manifest on deliver/finalize; MyGRACE's own path must not network-check, while direct upstream skill runs remain the operator's/agent's shell and outside `mygrace trust`. | `src/grace-integrations.ts`; pack wrapper; bridge; V-M-INTEGRATIONS |
| D7 | Add a SHA-pinned CI job `archify-smoke` (9 CI jobs total) and a release-workflow step before pack/SBOM/attest/upload; verify the bundled archive SHA-256 and run real Archify 3.4.0 validate/deliver for all three kinds. | The previous real-binary evidence was manual and unverifiable; CI now proves the pinned pack and committed IRs against real Archify, while unit tests stay offline. | `.github/workflows/{ci,release}.yml`; `test/supply-chain.test.ts`; V-M-SUPPLY |
| D8 | Close Phase-8 and refreeze with `phase freeze Phase-8 --force`, replacing the Phase-7 freeze record; Phase-6 external validation remains pending. | UC-019/requirements/V-M changed, invalidating prior freeze; a separate reviewed phase freeze is the clean acceptance record. | `docs/freeze.json`; this ledger + `docs/reviews/Phase-8.md` |

## Accepted risks / debt

- Release tarball grows to ~9.8 MB (packed ~5.3 MB archive); optional pack is not an npm dependency/SBOM component. No auto-update; updating Archify means a new MyGRACE release or manual replacement.
- Coverage lines decreased from 87.55% to 87.36% because the new pack module is 721 lines; functions rose to 91.51%; both remain above the 90/85 gates.
- Direct Archify skill runs use DSH shell permissions and are not covered by `mygrace trust`; generated artifacts are untrusted reference output. Archify update checks are disabled only when env/wrapper is used.
- CI smoke covers real Archify 3.4.0 `validate`/`deliver`; Chrome-dependent `finalize`/browser-check/visual review/Story video and DSH live chat-session skill loading were not exercised here. DSH skill loading is filesystem-layout/doctor verified only; Archify's own `doctor` passed.
- External adoption, independent review, second maintainer and real multi-repo benchmarks remain Phase-6 (0 external users; independent review NOT PERFORMED).
- 28+ non-critical V-M files still lack counterexamples; coverage and large-file refactors remain follow-ups.

## Independent verification

- **Status:** not performed
- **Verifier:** none
- **What was checked:** internal self-review of Phase-8 diff, direct tests, real Archify 3.4.0 smoke, and CI workflow wiring (see `docs/reviews/Phase-8.md`).
- **Known gaps:** independent security/privacy review of Archify's large upstream skill code, live DSH chat-session pilot, and browser/Chrome validation remain open.
