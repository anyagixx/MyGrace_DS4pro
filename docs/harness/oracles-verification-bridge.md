# Oracles and browser E2E verification bridge — optional layers on the MyGRACE verify kit

This bridge explains how a project operator can opt into two extra verification
layers without changing MyGRACE's core:

- **TanStack Oracles** — systematic law, model, property and gap checking of
  project code, with explicit authority and limits.
- **Playwright browser E2E** — optional browser-layer journeys driven by the
  existing scenario runner.

Neither layer replaces `docs/verification/features/` feature maps,
`docs/verification/scenarios/` and `scripts/mygrace-verify/verify.mjs`, nor the
canonical `V-M-*` checks. Neither is a default dependency, default command or
default CI gate. Oracle files, wrapper code and browser scenarios remain project
code — not new MyGRACE core modules, CLI commands, MCP tools or skills.

**Status:** Phase A templates and this bridge guide are opt-in; Phase B pinned
Oracle pilot results and limits are in [docs/oracles-pilot.md](../oracles-pilot.md)
(the scratch strict gap was closed by asserting authority-defined error
messages; strict green is claimed only for that bounded scratch oracle). A real
Chromium headless-shell Playwright pilot is in
[docs/playwright-pilot.md](../playwright-pilot.md) (single browser/context/page;
no other browsers or mobile).

## Pinned facts (verified 2026-12-20)

**`@tanstack/oracles@0.0.7`** — MIT; preview/alpha with API churn (pin the exact
version; expect breaking changes). Requires Node >=20; peer dependencies are
Vitest ^4.1 and fast-check ^4. It runs through a dedicated Vitest config, ships
local `oracle-gaps` and `oracle-replay` bins, and is ~13.7MB installed. No Bun
runtime support and no Playwright/browser support are documented. Official
sources:

- [TanStack/oracles on GitHub](https://github.com/TanStack/oracles)
- [Introducing TanStack Oracles](https://tanstack.com/blog/introducing-tanstack-oracles)
- [Oracles docs — overview](https://tanstack.com/oracles/latest/docs/overview)
- [Reference — gap check and replay](https://tanstack.com/oracles/latest/docs/reference/gap-check-and-replay)
- [Oracle checklist](https://tanstack.com/oracles/latest/docs/oracle-checklist)

## Mapping onto MyGRACE

| Oracle / artifact | MyGRACE home |
|---|---|
| `law.statement` / authority | Requirement, module contract or ADR — cite real authority, never invent one |
| `law.limits` | V-M `<blind-spots>` (with substitute check) and/or feature-map `## Not covered` |
| `owns` | Module `<path>` / `MODULE_MAP` coverage of the real source |
| Oracle test and result | V-M evidence / concise oracle review record referenced from the V-M file |
| Wrapper and project checks | Reviewed `<module-checks>` entry + human `mygrace trust` |
| Raw oracle report | `.mygrace/evidence/<run-id>/oracles` (local, gitignored) |

ORC criteria are quality criteria for writing and reviewing oracles — they are
**not** new MyGRACE lint requirements or schema fields.

## Fail-closed wrapper contract

Copy `templates/verify-kit/oracles/run-oracles.mjs.template` to
`scripts/mygrace-verify/run-oracles.mjs` (review it as project code first).

- Resolves only the project-local `node_modules/.bin/oracle-gaps`; never `npx`,
  global binaries, downloads or network access. Missing tool = fail with setup
  instructions.
- Invokes argv-only (no shell), passing the source file, seed, package/config
  paths and evidence output. Optional `--strict` fails on open gaps.
  `--no-mutants` is a wrapper convenience mode: pinned `oracle-gaps` 0.0.7 has
  no such flag, so the wrapper instead runs a baseline-only local Vitest check
  with the same dedicated config: it runs all oracle files selected by the
  config, `--source` is validated/metadata-only, `--seed` is not applied and
  `--strict` does not apply (no mutation/gap analysis).
- Fails closed (non-zero) on: missing local tool, missing or malformed report,
  CLI refusal/internal error (exit 2 or 3), baseline law failure, and open gaps
  under `--strict`.
- Raw `oracle-gaps` exit 0 does **not** mean all laws passed. The wrapper parses
  the report and, in default mode, allows open gaps only when report parsing
  proves the baseline is clean.
- Raw reports go under `.mygrace/evidence/<run-id>/oracles` and are never
  committed. Full mutation gaps can be slow: keep them out of the default
  `mygrace ci` path and use `--no-mutants` for routine checks.

## Browser E2E and Playwright

`scripts/mygrace-verify/verify.mjs` and `docs/verification/scenarios/_kit.mjs`
already cover CLI, HTTP and service journeys. Browser coverage is an optional
extension, not a replacement:

- Copy `templates/verify-kit/playwright/playwright-scenario.mjs.template` into
  a scenario map, e.g. `docs/verification/scenarios/<map>/<id>.<slug>.mjs`.
  Run one map segment at a time: `verify.mjs run --map <feature>` selects only
  that feature directory (`--map e2e/interactive` selects nothing); the real
  pilot report is [docs/playwright-pilot.md](../playwright-pilot.md).
- The scenario dynamically imports the project-installed Playwright, drives a
  real browser, records screenshots/traces under the scenario evidence
  directory, closes the browser in `finally`, and fails clearly when Playwright
  or its browser is missing. It never installs Playwright or downloads browsers.
- Playwright is **not** wired into `_kit.mjs`; no browser helper is added to the
  default kit. Browser flows stay project-local and opt-in, pointed at the app
  through `PLAYWRIGHT_BASE_URL` and the runner environment.

## Setup and use

1. **Copy templates.** From `templates/verify-kit/oracles/`: copy
   `run-oracles.mjs.template` to `scripts/mygrace-verify/run-oracles.mjs`; copy
   `vitest.oracle.config.ts.template` to a dedicated project Vitest config
   selecting only `docs/verification/oracles/**/*.oracle.ts`; copy
   `example.oracle.ts.template` under `docs/verification/oracles/`. For a
   browser flow, copy `playwright-scenario.mjs.template` under a scenario map.
   Read `templates/verify-kit/oracles/README.md` before adapting anything.
2. **Install pinned dependencies in the project only** (never in MyGRACE):
   `@tanstack/oracles@0.0.7` with Node >=20, Vitest ^4.1 and fast-check ^4. For
   Playwright, install `playwright` and the needed browser in the project
   yourself. Review dependencies before installing; Bun is not documented for
   Oracles.
3. **Write and review oracles.** Every law states its statement, real authority
   (requirement/contract/ADR) and limits; `owns` matches real module paths. Review
   the wrapper, config, oracle and scenario code as untrusted project code.
4. **Run directly first.** Exercise the wrapper with the source/seed arguments
   documented in the templates README (or the local `node_modules/.bin/oracle-gaps`
   / `oracle-replay` for a raw report), and run any Playwright scenario through
   `verify.mjs`. Inspect evidence under `.mygrace/evidence/<run-id>/`. Treat the
   templates as drafts until this succeeds in the project.
5. **Wire and trust.** Add only reviewed commands to the relevant
   `V-M-XXX.xml` `<module-checks>` (routine checks should stay scoped/fast), then
   have a human run `mygrace trust`; agents never record trust. Re-run trust
   whenever a declared command or config changes.
6. **Record conclusions.** Keep a concise oracle review record/ORC result and
   evidence run ID in the V-M notes or a linked review doc; never commit raw
   reports, screenshots, traces or secrets.

## What not to do

- Do not add `@tanstack/oracles`, Vitest, fast-check or Playwright to MyGRACE's
  core `package.json`/`bun.lock` or make them a default CI requirement.
- Do not use `npx`, `latest`, global installs, network fallbacks or any
  auto-install from a wrapper/scenario; never auto-download Playwright browsers.
- Do not turn ORC criteria into MyGRACE lint rules/schema fields, or add new
  core commands, MCP tools or skills.
- Do not commit raw oracle/Playwright evidence; commit only conclusions and IDs.
- Do not replace feature-map scenarios/`verify.mjs` with Oracles or Playwright;
  layer them and keep `## Not covered` / `<blind-spots>` honest via `law.limits`.
- Do not expect Oracles to drive Playwright, and do not assume documented Bun
  support.
- Do not create `.cursor/` outputs or project-local skill copies; MyGRACE
  artifacts belong in `docs/verification/` and `scripts/mygrace-verify/`.

## Related

- [M-ORACLES module contract](../modules/M-ORACLES.xml)
- [V-M-ORACLES verification entry](../verification/V-M-ORACLES.xml)
- [Oracle templates README](../../templates/verify-kit/oracles/README.md)
- [Verification playbook template](../../templates/verify-kit/playbook.md.template)
- [pstack verification bridge](pstack-verification-bridge.md)
- [ADR-17 — verification readiness and adoption guard](../adr/ADR-17-verification-readiness-and-adoption-guard.md)
