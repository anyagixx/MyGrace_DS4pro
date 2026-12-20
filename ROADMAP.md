# MyGRACE Roadmap — from audit findings to a professional agent engineering harness

> Status: **v4.21.0 shipped 2026-12-16** — global `/mygrace-radar` skill (MCP-first, CLI fallback) added; managed external TrendRadar lifecycle added (plus Windows test-path fixes in 4.20.1/4.20.2) (explicit install/update/uninstall, tested-tag selection, config/output preservation, backup, update checks; read-only queries/MCP never auto-download). CLI 19 commands / 22 MCP tools / 16 skills. Phase-5 stays wip for external adoption; remaining gaps are external evaluators/users, a second security reviewer and a second maintainer. Baseline: v1.0.1 as audited on 2026-11-22
> (see `analysis/00-EXECUTIVE-ASSESSMENT.md` and appendices 01–04).
> Target: a tool that AI coding agents can use with confidence on software of **any complexity** —
> from a 3-module script to a 500-module monorepo, on repos you do not fully trust.
> **v4.21.0 shipped evidence:** `bun run release:check` green (typecheck 0,
> **856 tests / 45 files**, coverage 90.31% functions / 85.64% lines (gate thresholds 90/85), demo lint,
> doc-truth gates, pack-smoke, diagram IR freshness, capsule validation),
> `mygrace ci --path .` PASS on this repository (**35 modules / 5 phases /
> 35 verifications / 47 declared test files**), and `bun run publish:dry` proves
> the publish artifact. TrendRadar external integration and managed installer are covered
> by security regression tests; `validate:docs --all` passes across README,
> AGENTS, SECURITY, architecture, skills, templates, rules and extensions.
> Surface: **19 CLI commands · 22 MCP tools · 16 skills** (v2.0 breaking consolidation; migration guides in `docs/migrations/v2.0.md` and `docs/migrations/v4.0.md`; quickstart keeps the daily path to `next` + `ci`). Committed deterministic diagram IRs for
> three kinds; experimental capsules with allowlisted read-only programs, replay qualification,
> judgment hand-back and deopt-to-skill (no token-savings claims; a 12-session
> pre-registered pilot was inconclusive, see analysis/capsule-eval/report.md).
> Distribution is GitHub Releases + source; npm publication is intentionally not
> used (owner decision 2026-11-25). v1.8.0 adds a deny-listed dangerous-command
> policy, `.mygrace/audit.log`, `trust --check/--revoke`, a benchmark harness
> (`analysis/benchmark.md`) and `docs/quickstart.md`.

## 1. Vision

MyGRACE is the **contract layer between human intent and AI-executed work**:

1. **Intent** (requirements) → **architecture** (modules/phases) → **verification** (scenarios,
   evidence) → **execution** (one module at a time) stays traceable at every step.
2. Agents navigate the repo through **small, stable, machine-readable indexes** instead of
   re-reading the codebase (the original — and correct — core idea).
3. Every invariant the tool sells is **enforced by `mygrace ci`**, not by discipline and not by
   prompt wording. If a rule is not enforced, it is not a rule — it is documentation.
4. Anything the tool executes is either **declared by the project owner** (trusted) or **requires
   explicit opt-in**. Repo data is never executable by default.
5. The tool works **without the author present**: idempotent install, verifiable exit codes,
   documented security model, honest metrics.

## 2. Definition of Done — "professional v2.0"

A release is professional when **all** of the following hold, verified by CI, not by claims:

| # | Gate | Verification |
|---|---|---|
| G1 | Packaged CLI works from a clean machine | `bun pm pack` → install tarball in temp dir → `mygrace --version`, `mygrace init-dsh`, `mygrace ci` all exit 0 |
| G2 | Type-safe codebase | `tsc --noEmit` (strict) green, `tsconfig.json` committed |
| G3 | Enforced invariants | `mygrace lint --strict` detects all drift classes listed in §4.2; every class has a negative test |
| G4 | Enforced security model | arbitrary command execution impossible without trust file; path traversal impossible; negative tests exist |
| G5 | Test suite proves behaviour | unit + integration (MCP stdio, install e2e, init e2e, CLI exit codes); mutation score ≥ 85% |
| G6 | Agent integration works end-to-end | MCP server: 15+ tools, every tool call succeeds from a checkout and from a tarball install; DSH bundle path works or is removed from docs |
| G7 | Dogfooding | this repo has `docs/` and passes `mygrace ci --strict` on itself |
| G8 | Docs are true | every documented command/flag/MCP tool/count auto-verified by `scripts/validate-docs.ts` in CI |
| G9 | Honest metrics | savings measured in tokens with a tokenizer + size sweep (12/50/200 modules), reproducible by script |
| G10 | Release engineering | CHANGELOG + semver policy, tag-driven gates and GitHub Release artifact; npm publication intentionally not used |
| G11 | Scale proven | ✅ synthetic 150-module / 3-shard project: `lint` 44 ms, indexes under caps via sharding, `ci` green (200+ supported by design) |
| G12 | Any-language support | ✅ Python/Go fixtures prove configurable `sourceDirs`, markup dialect per language, and per-project test runner (`test/grace-language.test.ts`, `language-matrix` CI job) |

## 3. Non-goals (explicitly out of scope)

- Not an IDE/editor; not a code generator; not a model provider.
- Not a replacement for existing test frameworks — it **orchestrates** them and enforces traceability.
- No telemetry, no network calls at runtime (except the explicitly invoked install/doctor probes).
- Not multi-tenant: one repo = one MyGRACE project (monorepo = several sub-projects discovered by config).

## 4. Architecture decisions (ADR summary)

### ADR-1 — Trust model for executed commands (security)
`mygrace test`/`verify` may execute the project's configured command. Commands come from repo files
(`docs/`), which are attacker-controlled in a cloned repo. Therefore:
- commands live in **one place**: `docs/verification/V-M-XXX.xml` `<module-checks>` (canonical — this is
  where templates, skills and the demo already put them), read from there everywhere
  (test/verify/packet/mcp); reading `<module-checks>` from the module file stays supported as a
  deprecated fallback but is never propagated to new projects;
- execution requires a **trust record**: `.mygrace/trust.json` (gitignored) containing project root `sha256`
  of the command-source files. Commands are printed and **not executed** when trust is absent/stale
  (`--allow-commands` overrides for CI, `mygrace trust` writes the record);
- default in agent context: never silently execute; the error text tells the agent exactly what to run.

### ADR-2 — XML is a serialization, not a language
Docs XML is parsed with a real parser (`fast-xml-parser`) behind `src/grace-xml.ts`; malformed XML is
a **lint error** (P0), attributes are read structurally, and no new behaviour may depend on regex
scraping. Unknown tags produce warnings, not silent passes. Size/shape budgets are enforced.

### ADR-3 — Exit-code contract (single source of truth)
`src/grace-errors.ts`: `0` ok, `1` findings/negative result, `2` usage/config error, `3` internal error.
All commands (text and JSON, all formats) honour it. `--strict` promotes warnings to exit 1.

### ADR-4 — Ids and paths are untrusted input
All module/phase/verification ids validated against `^(M|V-M)-[A-Za-z0-9_-]+$` / `^Phase-[0-9]+[a-z]?$`
and resolved strictly inside `docs/{modules,plans,verification}`; `..`, `/`, `\`, absolute, empty and
leading-dash ids are rejected with a readable error (CLI + MCP).

### ADR-5 — Project configuration, not hardcoded layout
`mygrace.config.json` (optional; `mygrace init-dsh` writes it): `sourceDirs`, `markupExts`,
`ignoreGlobs` (default: node_modules, dist, build, vendor, .git, target), `indexCaps`, `sizeBudgets`,
`testRunner`, `commands.trusted`. Defaults reproduce current behaviour; nothing hardcodes `src/`.

### ADR-6 — Scale via sharded indexes
`graph-index.xml` keeps a flat fast path ≤ cap; when exceeded, modules are grouped into
`docs/modules/<group>/index.xml` shards, referenced from the root index (`<Shard href=... count=.../>`).
`lint`/`module list --all` follow shards transparently; `module find` stays O(index). Caps are enforced
and sharding is generated by `mygrace module shard` (wave 3). Verification index gets the same treatment.

### ADR-7 — Distribution: one package, optional plugins
The CLI ships as a **single npm package** containing all runtime sources; DSH bundle/panel/skill packages
are optional and published separately, never required by the CLI. `prepack` + `pack-smoke` gate the
release. Bun-first, Node ≥ 22.6 supported (native type stripping) — no Bun-only APIs.

### ADR-8 — Agent-first output
Every command supports `--format json` with a stable envelope `{ ok, exitCode, data, findings[], meta }`;
text mode stays human-oriented. MCP tools return compact text/JSON and never a raw stack trace.
Documented MCP names include the DSH prefix (`mcp__mygrace__<tool>`).

### ADR-9 — External tools are optional, read-only and pinned
Optional capabilities (Octocode code graph in v1.4, Archify diagrams in v1.5) run as **external
processes behind an explicit flag**, never as a required dependency of the core gates:

- **allowlist only** — `octocode` (read-only MCP tools: `graphrag`, `view_signatures`,
  `structural_search`) and `node <archify>/bin/archify.mjs` (`validate`/`deliver`); no shell, argv-only,
  scrubbed env (`PATH`/`HOME`/`TMPDIR` + explicit vars), timeouts and output caps;
- **read-only** — Octocode is never indexed or run in embedding/LLM modes; Archify only renders from
  a MyGRACE-generated IR and only from `mygrace diagram` with an explicit output path;
- **untrusted output** — external stdout/stderr is parsed as data; shape/version mismatches become
  `INTEGRATION_INVALID_OUTPUT` notes, never crashes;
- **pinned tested ranges** (`octocode >=0.29 <0.30`, `archify >=3.3 <4`) with `mygrace integrations
  status` / `doctor` showing detected vs expected versions; unsupported versions degrade with a hint;
- **degradation** — missing/broken/disabled tools produce info findings (`INTEGRATION_UNAVAILABLE`)
  and the core command keeps its deterministic output and exit code; `MYGRACE_INTEGRATIONS=off` is the
  reproducible-CI kill switch;
- **no LLM, no embeddings, no network** inside adapters (release gate G13: core gates green with
  integrations off; G14: adapter contract tests against the pinned versions).

## 5. Waves

### ADR-17 — Verification readiness and adoption guard (Wave 17–20)

Borrow dev-skills concepts (feature maps, scenario runner, blind spots, counterexamples, independent evidence, guardrails) without importing its PR-centric workflow or hard two-family requirement. See `docs/adr/ADR-17-verification-readiness-and-adoption-guard.md`. Phase 0 (spike + schemas + license) is in; Waves 17–20 deliver v4.9.0–v4.12.0 with advisory-first guard and pilot thresholds.

### Wave 0 — Foundation (Lead) — ✅ **done (2026-11-22)**
`tsconfig.json` (strict); deps (`fast-xml-parser`, `yaml`, `@types/node`); `src/grace-errors.ts`
(exit codes / typed errors / envelopes), `src/grace-xml.ts` (structural parser + validation),
`src/grace-paths.ts` (safe ids), `src/grace-config.ts` (project config); `grace-common.ts` rewired
(API-compatible, still 107/107 tests); `package.json` `files` fixed (tarball now starts);
dual-runtime cleanups (`import.meta.dirname`, JSON import attributes); `scripts/pack-smoke.ts` release gate.
**Verified:** 107/107 tests, demo lint 0/0, `pack:smoke` passes (packed CLI runs, `init-dsh` from the
tarball lints clean, `install-dsh --dry-run` plans actions). Remaining typecheck errors (31) are
explicitly assigned as acceptance criteria to Wave 1 owners.

### Wave 1 — Core correctness & safety (parallel owners) — ✅ **done (v1.1.0)**
| Task | Scope | Owner |
|---|---|---|
| W1.1 Lint with teeth | `src/grace-lint.ts`, `src/grace-file.ts` — structural XML validation, field drift, path existence, DEPENDS cross-check, phase-status drift, duplicates, index/entity size budgets, generic-tag rules, `--strict`, JSON exit codes, shard awareness | core-impl |
| W1.2 Verification contract & security | `src/grace-test.ts`, `grace-verify.ts`, `grace-packet.ts`, `grace-context.ts`, `grace-status.ts`, `grace-doctor.ts` — canonical `<module-checks>`, trust record, no shell interpolation, path safety, graceful errors, JSON contract | security-impl |
| W1.3 MCP parity & runtime | `src/grace-mcp.ts`, `grace-mcp-commands.ts` — `process.execPath` launcher (no PATH dependency), schema validation of args, `path` default from cwd/workspace, stdout on failures, compact digests, 15+ tools | mcp-impl |
| W1.4 Installer hardening | `src/grace-install.ts`, `packages/**` — atomic writes, YAML validate before/after, correct backups, full uninstall, non-zero on failed step, `MYGRACE_BIN`/absolute launcher in generated row, bundle path either fixed or removed | install-impl |
| W1.5 Tests, CI, scripts | `test/**` (new integration tests), `.github/workflows/ci.yml`, `bunfig.toml`, `lefthook.yml`, `scripts/validate-marketplace.ts` → `scripts/validate-docs.ts`, `scripts/measure-context.ts` (tokenizer + sweep), `scripts/gen-example.ts` (realistic) | quality-impl |

**Gate W1 — met:** typecheck 0 errors (from 202 at audit), 461 tests / 20 files, MCP tools work with `PATH=""`,
`mygrace verify` refuses untrusted commands (exit 2), lint has 38 coded drift classes with negative tests, pack-smoke green.

### Wave 2 — Truth pass & dogfooding — ✅ **done (v1.1.0)**
- W2.1 Docs/skills/templates truth pass — ✅ validators derive counts from code and pass (at that time 16 commands / 17 MCP tools; final v1.3.0 surface is 20 / 21).
- W2.2 Dogfood — ✅ this repo has `docs/` (20 modules, 3 phases, 20 verifications), contracts in all
  `src/` files, `lint --strict` 0/0, `mygrace ci --path .` PASS, trust+verify proven.
- W2.3 Realistic demo — ✅ 3 real-logic modules with failure tests, generated deterministically
  (`gen-example --check` in CI); honest metric: lines + `ceil(bytes/4)` estimate + 12/50/200 sweep.
- W2.4 Agent-first commands — `mygrace ci` shipped early (Wave 3); `trace`/`impact`/`next` remain.

### Wave 3 — Scale & agent workflows — ✅ **done (v1.3.0)**
✅ `mygrace ci` (single gate: strict lint + status + verification coverage + trust-gated tests;
MCP `mygrace_ci`). ✅ **Index sharding** (ADR-6): `<Shard>` format, shard-transparent reads,
`mygrace module shard` generator, shard-aware lint; proven at 150 modules / 3 shards (lint 44 ms).
✅ **Multi-language proof** (G12): Python/Go fixtures for `sourceDirs`/`markupExts`/`ignoreDirs`/`testRunner`
plus a `language-matrix` CI job.
✅ **Agent-advisory commands** (v1.3.0): `mygrace trace` (requirement → module → verification → test),
`mygrace impact` (git diff / explicit files → affected modules, dependents, tests, phases),
`mygrace next` (deterministic next action), `mygrace projects` (monorepo), `lint --changed` (incremental),
plus MCP tools `mygrace_trace/impact/next/projects` (21 tools total).
✅ **Live DSH status panel**: host `GET /api/mygrace.status` + live sidebar card (opt-in `--panel`).
✅ **Release engineering**: `publish:dry` artifact gate, tag-driven `release.yml` with SHA-256 checksums and GitHub build-provenance attestation,
OS matrix (ubuntu/windows/macos). Distribution is GitHub Releases (npm publication cancelled).

### Wave 4 — Release engineering — ✅ done (GitHub Releases; npm publication cancelled 2026-11-25)
Version reset to a truthful `1.1.0` → `2.0.0` line; CHANGELOG automation; tag-driven gates and GitHub Release artifacts (npm publication intentionally not used);
publish order (single package); DSH bundle release or removal; status panel real or removed;
Windows CI matrix; docs site optional.

### Wave 5 — Optional integrations (post-1.3) — *v1.4.0 ✅ shipped (2026-11-24); v1.5.0/v1.6.0 planned*

Three companion integrations, each **optional, opt-in, read-only and degradable**; the core gates
stay deterministic, offline and dependency-free (ADR-9). Full plan: `INTEGRATION-PLAN.md`.

- **v1.4.0 — Octocode code-truth adapter** ✅ *(shipped 2026-11-24)*: `mygrace integrations`,
  `impact --code-graph`, `trace --code`. Graph-only MCP session (no embeddings/index, no network);
  new findings `CODE_EDGE_UNDECLARED` / `DECLARED_EDGE_UNUSED` / `CONTRACT_SYMBOL_MISSING`;
  core output contracts unchanged when the tool is absent (info `INTEGRATION_UNAVAILABLE`).
- **v1.5.0 — Archify diagram exporter** ✅ *(shipped 2026-11-24; architecture kind)*: deterministic typed IR from
  `docs/graph-index.xml` → validated standalone HTML + sibling IR + machine receipt
  (`mygrace diagram`, `--check`); Mermaid fallback when Archify is not installed; HTML shows a
  primary-dependency backbone (Archify clean-flow), full graph in JSON/Mermaid; workflow/tree kinds
  remain v1.5.x follow-ups.
- **v1.6.0 — SkillCache-style capsules** ✅ *(shipped 2026-11-24, experimental; read-only v1)*: allowlisted
  `mygrace` command programs with bindings, executor + state + deopt-to-skill, replay qualification,
  trust-gated hashes, 3 starter capsules, skills fast path; honest A/B metrics with a kill criterion
  (< 15 % tool-call/turn reduction → keep experimental, no claims). Shipped: capsule format +
  allowlisted program registry, replay qualification with hashes, stateful run/continue with
  judgment hand-back, deopt to the source skill, 3 capsules (`daily-check`, `after-change`,
  `module-onboarding`), MCP tools, skills fast path. Honest limitation: no token/call measurements
  are claimed yet; production gating stays `mygrace ci`.

Release gates added: **G13** core gates pass with `MYGRACE_INTEGRATIONS=off` (no tool installed);
**G14** adapter contract tests against pinned versions (Octocode 0.29.2, Archify 3.3.0).

### Wave 6 — Post-v1.6 follow-ups — *planned (full plan: `FOLLOWUP-PLAN.md`)*

- **A. npm publication** *(ops, owner-gated)*: `mygrace-cli` is still unpublished (registry 404).
  Bootstrap the first version with a one-time granular token, then switch `release.yml` to GitHub OIDC
  tag-driven gates, packed GitHub Release artifacts and registry checks were prepared, then npm publication was
  cancelled by the owner (2026-11-25): distribution stays GitHub Releases + source. Original plan note:
- **B. Octocode MCP startup** *(v1.7.1 ✅ root cause + real-binary graph verified)*: the pinned 0.29.2 and the new
  0.30.0 both hang before answering MCP `initialize` on this host; reproduce across versions/models/
  env/flags, diagnose (ONNX/models vs startup I/O), open an upstream issue with the repro, harden the
  adapter’s startup-timeout hint/docs; claim “graph verified” only after a real smoke passes.
- **C. `--kind workflow|tree` diagrams** *(v1.7.0 ✅ shipped 2026-11-24)*: validated the mapping against real Archify 3.2.0/3.3.x first (tree: parent-linked hierarchy; workflow: plan-phase lanes, columns 1–5, bottom→top edges, >5 aggregation), then shipped `--kind`, per-kind committed IRs, `--check` across all kinds and the all-kind smoke. Remaining details in the bullet below; Archify workflow (schema v1/v2: lanes,
  nodes with `col` 0–5, edges, phases) and tree (parent-linked nodes, layout) schemas; pilot real
  validation first, ship tree (low risk) and the delivery-plan workflow mapping, `--check` per kind,
  commit deterministic IRs, extend the fake/real Archify smoke and MCP `kind` enum.
- **D. Capsule measurement** *(✅ pilot executed 2026-11-25 — inconclusive; capsules stay experimental, no claims; full N=10 not justified by conflicting direction)*: harness over DSH session records
  (`tokenUsage`, `sessionStats`, `contextBreakdown`), pre-registered capsule-vs-skill A/B on 2–3 tasks,
  N=10 per arm, medians + bootstrap CI; kill criterion < 15 % tool-call/turn reduction or gate
  regression → keep capsules experimental without token/cost claims.

### Wave 7 — Guidance professionalization — *v3.2.x*

The v3.1 guidance integration is functional but not yet production-grade. Three
limitations are tracked explicitly:

| # | Limitation | Status | Acceptance |
|---|---|---|---|
| 1 | MWG was detected only as a global CLI; npx-only installs were invisible | ✅ v3.2.0 — `integrations` falls back to `npx --no-install modern-web-guidance --version` (npx cache), reports `runner: "npx"`; no network download | Detection covered by tests; no global install required |
| 2 | The external benchmark graded token usage, not artifact quality | 🟡 v3.6.0: dialog task, N=10/arm, blind static rubric + Chromium runtime a11y; plain 96%, MyGRACE 94%, MWG 79%; runtime 3/3 all arms; MyGRACE 44 641 tokens/14 tools vs plain 45 555/22; MWG 81 182/45 | One task; runtime checks are not assistive-technology testing; no human grading. External adoption remains absent |
| 3 | CLI packs/providers can use mutable `@latest`; no pin attestation | ✅ v3.3.0: `mygrace.guidance-lock.json` (local SHA-256, CLI command hash + `--version`), enforced automatically; `--lock`/`--check-lock`; plus pin warnings | Residual: server-side package mutation after lock is still trusted — attestation/signature is future work |

Wave 6→7 also adds the agent workflow: `context packet`/`focus` list configured
packs and the exact `context guidance` commands; `mygrace-execute`, `mygrace-cli`,
`AGENTS.md` and its template require agents to consult relevant packs and cite
them, without vendoring the corpus.

### Wave 8 — Audit hardening — *v3.5.0*

Closes the v3.4 audit findings:

| Finding | Resolution |
|---|---|
| 40 production advisories (1 critical, 11 high) | `bun audit fix` + zero-advisory lockfile; `audit:prod` gate in CI and release |
| Release had no checksum/provenance | `SHA256SUMS` asset + GitHub build-provenance attestation; docs match workflow |
| 20/31 module checks were bare `bun test` | all verifications scoped to declared test files; policy test rejects future bare commands |
| 13/31 modules had no requirement/phase trace | UC-016 (formerly duplicate UC-007) + Phase-5 steps; trace gaps now 0; trace-link test added |
| Phase-4 stale / `next` drift | Phase-4 closed, Phase-5 opened; `next` points at the real remaining evidence work |
| No coverage signal in CI | CI runs `bun test --coverage`; measured 87.39% lines / 92.76% functions |

Remaining (Phase-5 wip): external adoption and larger/blinded quality evidence
(N>=10, browser a11y). These require infrastructure/time outside deterministic CI,
not code changes to the core.

### Wave 9 — Product evidence and maintainability — *v3.6.0*

| Item | Resolution |
|---|---|
| Coverage was reported, not enforced | `scripts/check-coverage.ts` runs the suite with coverage and fails under 90% functions / 85% lines; CI and `release:check` use it (current: 94.08% / 88.34%). |
| CLI packs had only local Ed25519 attestation | Opt-in registry provenance: `--lock --registry` records npm version/integrity/signature metadata; `--check-registry` detects drift. Normal retrieval stays offline. |
| MCP line coverage was low because tests used a child process | In-process `InMemoryTransport` test exercises server handlers, validation and result mapping. |
| Browser a11y was asserted only by static proxies | `scripts/a11y-runtime.ts` runs Playwright Chromium checks (dialog open/focus/Escape, tabs keyboard, form validity) and feeds the quality benchmark. |
| Large modules | Extracted `grace-install-fs.ts` and `grace-lint-git.ts`; installer/lint re-export the public API, with new module/verification entities. |
| Product evidence | N=10 blinded dialog benchmark per arm with Chromium runtime grading (plain 96%, MyGRACE 94%, MWG 79%; runtime 3/3) and explicit limitations; external-adoption kit + issue template. No external production users yet. |

### Wave 10 — Domain discovery skills — *v3.7.0*

| Item | Resolution |
|---|---|
| Plans started before assumptions were exposed | `mygrace-grilling`: frontier-based interview with recommended answers; facts are agent-owned (including fresh-context subagents), decisions stay with the user; no code/plan writes before shared understanding. |
| Terms drifted between requirements, modules and code | `mygrace-domain-modeling`: lazy `GLOSSARY.md` (with `_Avoid_` synonyms), code/index cross-checks, sparse ADRs in the existing `docs/adr/ADR-N-slug.md` convention. |
| External wrappers added skill bloat | `grill-me` and `grill-with-docs` are aliases/orchestrations, not separate skills; triggers folded into `mygrace-grilling`. 12 → 14 skills. |
| Attribution/licensing | MIT notice and source links in `THIRD_PARTY_NOTICES.md`; ADR-13 records the integration decision. |

### Wave 11 — Visual explanations — *v3.8.0*

| Item | Resolution |
|---|---|
| No compact way to explain ad-hoc code/flow/UI to a human | `mygrace-show-me`: smallest useful view first (pseudocode → trees → Mermaid → diff → focused HTML), grounded in `inspect file show`/`trace`/`diagram`. |
| Upstream `Bash(open)`/unbounded HTML risk | Bounded self-contained HTML under `.mygrace/show-me/`; no external assets/network; `present`/safe argv opener; no raw shell. |
| Skill invocation should be explicit | Frontmatter `disable-model-invocation: true`; generator emits `modelInvocable: false` while keeping user invocation. ADR-14. |
| Surface/count drift | 14 → 15 skills; DSH assets, marketplace, README/AGENTS/template, tests/validators updated together; MIT attribution in `THIRD_PARTY_NOTICES.md`. |

### Wave 12 — Real-project P0 corrections — *v3.9.0*

| Report finding | Resolution |
|---|---|
| Deny policy matched paths (`features/service-desk/`) | Token-aware policy (executable/flags), matched token/index in refusal; path components ignored. |
| `verify` silently ran only `<check-1>` | All `<check-N>` planned/executed; per-check output/counts; first check keeps `<test-files>`, later checks run verbatim. |
| Policy refusal looked like test failure (exit 1, FAILED, last-failures) | Preflight per module, `REFUSED (policy)`, exit 2, no failure artifact. |
| Lint missed missing PATH and nonexistent test/check files | `MODULE_PATH_MISSING`, `TEST_FILE_NOT_FOUND`, `CHECK_COMMAND_INVALID`; impact test-file fallback. |
| Any verification-file note edit forced re-trust | Command-level hashes + `trust --diff`; scenario/note edits keep trust. |
| Expensive full verify in waves | `verify --changed [--base/--files]`; markers validation through `--require-markers`. |

### Wave 13 — Lifecycle and final hardening — *v3.10.0*

| Item | Resolution |
|---|---|
| Six-file manual close/open | `mygrace module open|close` and `mygrace phase open|close` update entity + indexes atomically, validate XML, and never partially write on a missing target. |
| CLI surface/docs drift | 15 → 18 commands across README/AGENTS/templates/architecture/skills; DSH assets regenerated. |
| MCP `show_file` ergonomics | `file` canonical, `path` deprecated alias; root remains `projectRoot`. |
| Failure digest provenance | timestamp + git commit SHA at the top of `.mygrace/last-failures.md`. |
| Template duplicate MCP list | deduplicated to the 21 unique tools. |
| Parallel verification | Deferred (`verify --concurrency`); documented. |

### Wave 14 — Backlog closure — *v3.11.0*

| Item | Resolution |
|---|---|
| Manual six-file status edits | `module open|close`, `phase open|close` (v3.10), now joined by `module new`, `phase new`, `verification scaffold`. |
| Parallel waves waited on full verify | `verify --concurrency 1-8` bounded async pool; sequential checks inside a module; deterministic order. |
| Free-form evidence | Optional structured `<evidence>` with lint validation + 90-day staleness warning. |
| UC-level requirement noise | `trace.requirementGapSeverity` / `phaseGapSeverity` config, default info. |
| CLI/docs drift after scaffolds | 18 commands; validators, templates, skills and DSH assets regenerated. |

### Wave 15 — Trust hardening and docs truth — *v4.0.0*

| Audit finding | Resolution |
|---|---|
| MCP `mygrace_trust` could write trust from a model call | Read-only mapping to `trust --check`; check/revoke args removed; regression tests assert no record is created. |
| MCP `mygrace_verify` exposed `allowUnsafeCommands` | Removed from MCP schema/mapping; CLI-only override after human review. |
| `SECURITY.md` described v1 whole-file trust and 17 tools | Rewritten: command-level hashes, 21 tools, 4.x support, GitHub Releases, explicit trust limits. |
| `docs/architecture.md`, README, skills drifted | Snapshot/counts and retired command/tool lists corrected; `mygrace-cli` 25-tool duplicate list replaced. |
| `validate-docs` missed SECURITY/architecture/count variants | Validator scans both, catches `MCP tools (N)`, duplicate tools in MCP sections, stale commands/counts; `--all` green. |
| Historical v1 audit could be mistaken for current | Labelled historical with pointer to current state; v4 migration guide added. |

### Wave 16 — Adoption and product follow-ups (closed except external validation)

- ✅ v4.1.0–v4.6.0: `setup init --from-code` — draft modules/tests/Phase-1 plus `docs/adoption-report.md`; adjacent directories are merged when `--max-modules` is reached (no source dropped); Python auto-detects pytest + package sourceDirs; lint-clean, refuses overwrite without `--force`.
- ✅ v4.4.0/v4.5.0: Node 22.6+ single-file bundles (`dist/grace.mjs`, `dist/grace-mcp.mjs`) built in CI/release and smoked under Node 26; release tarball includes them; `setup install --node` writes a Node MCP row. Bun remains the primary runtime.
- ✅ v4.7.0: `docs/MATURITY.md` tiers + `setup doctor` runtime/experimental rows; `docs/adoption-kit.md` + case-study/security-review issue templates; `MAINTAINERS.md`/`SUPPORT.md` bus-factor and support policy.
- ✅ v4.8.0: author-run evaluation on `pallets/click` (real OSS repo) found and fixed test-mapping + verification-budget bugs (`docs/case-studies/pallets-click.md`); real third-party tokenizer measurement (`gpt-tokenizer` o200k_base) replaces the bytes/4 headline (91/54/44/0% on the 3-module demo).
- **Still open (cannot be closed by code alone):** external users/case studies (0), independent external tokenizer/human assessment, second security reviewer, second maintainer/reviewer. Protocol and templates are ready in `docs/adoption-kit.md`; contributions are welcome.
- **Deferred by decision:** compiled standalone binaries (Bun `--compile`) — ~50 MB gzip CLI-only / ~100 MB with MCP per platform; Node bundles cover the no-Bun path. Revisit on demand (tracked in `docs/MATURITY.md`).

### Wave 17 — Verification readiness (in progress; v4.9.0 foundation)

- ✅ Phase 0 (ADR-17): dev-skills concepts, DSH 0.3.0-rc.2 API spike, zero-dep `mygrace-guard` prototype (8 node:test cases), license attribution.
- ✅ v4.9.0 foundation: `setup init --from-code --verify-kit` writes `docs/verification/PLAYBOOK.md`, feature/scenario guides and a zero-dependency Node scenario runner; runner captures commit/dirty/exit/duration + stdout/stderr into `.mygrace/evidence/<run-id>/summary.json`, filters by `--map`, exits non-zero on failure.
- ✅ v4.9.0 lint: optional feature maps (`docs/verification/features/*/feature-map/*.md`) validate map id, criteria prefix/uniqueness, scenario existence, `Not covered`; optional V-M `<blind-spots>`/`<counterexamples>` validate substitute/scenario/baseline/evidence.
- ✅ v4.9.1: `_kit.mjs` CLI/HTTP isolation helpers (`runCommand`, `freePort`, `startService`, `waitForHttp`, `requestJson`, `tmpDir`, `cleanup`, `writeEvidence`), verified with a spawned localhost HTTP service, idempotent stop and evidence capture.
- ✅ v4.9.2: trust-gated `<check-2>` runner wiring proven end-to-end (verify refuses without trust, runs after `writeTrustRecord`, evidence written); `trace` reports readiness counts (blind spots/substitutes/counterexamples); PLAYBOOK documents the review/trust cycle and the command-vs-script hash limit.
- ✅ v4.9.3: `--require-counterexamples` (opt-in lint/ci); V-M packing ≤20 test-file lines fixes 55-test click draft (56 lines); external verify-kit + CLI scenario evaluated on `pallets/click` (runner PASS, evidence summary, lint 0/0, ci PASS); case study updated.
- **Wave 17 closed.** Next: Wave 18 — live DSH guard pilot, hooks/CI, M1–M4 metrics, strict-default decision.

### Wave 18 — Adoption guard (closed 2026-12-15; advisory decision)

- ✅ v4.10.0: `mygrace setup hooks install|remove|status` — managed git hooks: pre-commit runs `mygrace ci` (trust-free lint+coverage); pre-push runs `mygrace ci` + trust-gated `mygrace verify --all`; refuses unmanaged hooks unless `--force` (backup kept); unmanaged hooks are left untouched by remove; works in git worktrees; hooks never record trust. Covered by 2 tests in `test/grace-install.test.ts`.
- ✅ Phase 0 (ADR-17): zero-dep `packages/mygrace-guard` spike + 8 node:test cases; temp-profile install/`--dump-config` composition verified; live hook run still unproven.
- ✅ v4.10.1: `setup guard install|remove|status` links the shipped `packages/mygrace-guard` bundle via `dsh plugin add` (no hand-edited profile); guard package now in the release tarball; temp-DSH pilot installed, composed row (`mode: advisory`), reported status, removed cleanly.
- ✅ v4.10.2: `setup ci install|remove|status` generates a marker-managed `.github/workflows/mygrace.yml` running trust-free `ci` from the pinned release Node bundle; refuses unmanaged workflows unless `--force` (backup kept); remove touches only managed workflow; tests 813.
- ✅ v4.10.3: guard audit events (edit/warn/deny/bypass/gate-clear) + `setup guard stats` local M1/M3 signals; `docs/guard-pilot.md` protocol, manual booted-session checklist, thresholds and rollback; guard package 0.2.0.
- ✅ v4.16.0: guard live pilot completed in booted DSH 0.3.0-rc.2 sessions (advisory: 1 `guard_warn`, 2 `guard_edit`, 2 `guard_gate_cleared`; strict: unmapped writes denied, stale commit/push denied, mapped edits allowed, ci clears, trust-gated pre-push blocked before human `mygrace trust` and passed after; local bare-remote push passed with hook). Found/fixed M1 accounting bug (commit/push denials excluded from M1; strict 4/6 = 67% not 4/9). Pilot evidence/limits/decision recorded in `docs/guard-pilot.md`; **decision: remain advisory by default** (synthetic single-project one-day probe, no real 2-week/multi-repo data, external users 0). Backlog: shards, advisory inline feedback, gating bash/apply_patch writes, real pilot metrics.
- ✅ v4.11.0 (Wave 19 start): optional `<evidence verifierModel verifierFamily verdict head>` validation; `lint/ci --require-independent [--implementer-family]` warns on missing provenance, non-pass verdict and same-family verification; docs/skills/tests.
- ✅ v4.12.0: `mygrace phase freeze <Phase-N>` writes committed `docs/freeze.json` (requirements + all V-M files + optional decisions hash); `lint/ci --frozen` warns FREEZE_MISSING/FREEZE_DRIFT/FREEZE_DECISIONS_DRIFT/FREEZE_INVALID; `--force` refreezes after review; decision-ledger template `docs/decisions/README.md`.
- ✅ v4.13.0: cross-review ledger template/rules (`docs/reviews/README.md`, honest `NOT PERFORMED` path when no second family/human exists); `phase freeze` hashes `docs/reviews/<Phase>.md` and `--frozen` reports `FREEZE_REVIEWS_DRIFT`; test extended. Wave 19 code scope complete.
- v4.16.1: CRLF-safe `validate:skills`/generator frontmatter parsing (Windows CI fix; fixture covers CRLF).
- v4.21.0: global `/mygrace-radar` skill (MCP-first `mygrace_radar` → `mygrace radar` CLI fallback; explicit-only install/update guidance); DSH/opencode skill copies refreshed; generated bundle and catalogs now 16 skills (856 tests / 45 files).
- v4.20.2: Windows CI test-path fix (second pass) — temp paths + resolve() in installer path expectations; no runtime change.
- v4.20.1: Windows CI fix — installer test expectations use platform-aware `node:path` join/resolve; no runtime change (v4.20.0 Windows unit job failed only this test; release artifacts were green).
- v4.20.0: managed external TrendRadar lifecycle (M-RADAR-INSTALL/V-M-RADAR-INSTALL; CLI-only install/update/uninstall + status --check-updates; tested-tag selection, verified staging, uv sync, config/output/.env preservation, atomic swap + backup; read-only queries and MCP never download/auto-update; installDir auto-detection; real install/status/query smoke).
- v4.19.0: review-feedback fixes with regression tests — `next` returns PLAN_PROJECT for empty plans; honest `ci` wording (covered/checks not executed, no 'verified' without execution, planned counts); blind-spot/counterexample scenario refs and short descriptions validated; planned test files (`planned="true"`, optional `--test` scaffolds), lint/ci alignment and dedupe; `--from-code` JS/TS runner detection, route-name cleanup, inferred deps and planned placeholders; radar CLI E2E + MCP mapping + real smoke script `test:integrations:trendradar` (845 tests / 44 files).
- v4.18.0: optional external TrendRadar MCP integration (ADR-18; 19th command `mygrace radar`, 22nd MCP tool `mygrace_radar`, 21-tool read-only allowlist, 10 excluded tools, stdio + loopback HTTP, pinned 6.12.x/4.2.x, fake MCP + real-install smoke; new M-RADAR/V-M-RADAR; 34 modules/verifications, 831 tests/44 files); README/AGENTS/skills/ADR-18 updated.
- v4.17.0: complete README tool/feature catalog (18 CLI commands with flags/subcommands, 21 MCP tools, 15 skills, setup/guardrails/verification/provenance/freeze, optional extensions, release gates); **security hardening**: removed `allowUnsafeCommands` from MCP `mygrace_ci` so unsafe overrides are CLI-only, matching SECURITY/AGENTS; config/structure tables updated. Wave 18 closed with advisory decision; external adoption/independent review remain open (Phase-5 wip).

### Wave 20 — Skills validation and review safety (v4.14.0)

- ✅ v4.14.0: `bun run validate:skills` validates 15 skill frontmatters, catalog counts/names in AGENTS/README, CLI command/flag references and generated DSH bundle; wired into `ci`/`release:check` and CI; 2 tests (818 tests / 43 files).
- ✅ `docs/review-rules.md` checklist + `grace-reviewer` link; `grace-multiagent-execute` safety rules (one writer per file/module, controller-owned indexes, serialized global writes, explicit stop/steer, post-integration review).
- ✅ v4.15.0: conceptual Mermaid flows (`docs/visuals/review-and-guard.md`) for guard/gates, review and multi-agent ownership; final Wave 19–20 integrity/truth review recorded below.
- Remaining: external adoption remains 0; independent review still not performed.

### Wave 19–20 final integrity/truth review (v4.15.0)

Performed on `da2163c` + this docs commit (self-review; independent review not available — recorded honestly, not faked):

- `bun run release:check` — PASS (typecheck, audit:prod, coverage check, 818 tests / 43 files, demo lint, self `ci`, `check:generated`, `diagram:check`, `capsule:validate`, `validate:marketplace`, `validate:docs`, `validate:skills`, `node:check`, `pack:smoke`).
- `bun run publish:dry` — PASS (88 files, release tarball; packaged CLI 18 commands).
- Manual doc truth: 15 skills, 21 MCP tools, 18 CLI commands, 33 modules, 5 phases (4 done, 1 wip), 33 verifications, 818 tests / 43 files, external users 0; guard live hook pilot marked pending/manual; independent review marked not performed.
- Known limits unchanged: provenance is metadata (not cryptographic), freeze is drift discipline (`--force` refreezes), guard/hooks are workflow enforcement (not sandbox), `ci --tests` requires explicit trust decision, `validate:skills`/review rules are process checks.

## 6. Release gates checklist (copy into every release PR)

- [ ] G1 pack-smoke on fresh temp dir
- [ ] G2 `bun run typecheck`
- [ ] G3 `mygrace ci --strict` on demo + on this repo
- [ ] G4 security negative tests (untrusted commands, traversal ids)
- [ ] G5 test suite + mutation ≥ 85%
- [ ] G6 MCP handshake + all tools succeed (checkout & packaged)
- [ ] G7 dogfooding green
- [ ] G8 docs validator green
- [ ] G9 metrics script reproduces documented numbers
- [ ] G10 CHANGELOG + version consistent across files
- [ ] G11 200-module synthetic: lint < 2 s
- [ ] G12 language matrix: TS + Python fixtures
- [ ] G13 core gates green with `MYGRACE_INTEGRATIONS=off` (no external tool installed; integration-specific tests auto-skip)
- [ ] G14 integration contract tests: recorded-payload/fake-MCP + fake-Archify suites in `bun test`; real-binary smokes (`bun run test:integrations --download`, `bun run test:integrations:archify`) stay manual (Octocode MCP startup issue; Archify needs an installation)
- [ ] G15 committed diagram IR is current (`bun run diagram:check`, part of `release:check`)
- [ ] G16 shipped capsules validate (`bun run capsule:validate`) and the capsule lifecycle (qualify → run → judgment → continue → deopt/drift) is covered by fake-CLI tests (part of `release:check`)

## 7. Risk register

| Risk | Mitigation |
|---|---|
| Rewriting the parser changes behaviour used by tests | API-compatible `grace-common` re-exports; parser has its own unit tests; golden fixtures |
| Concurrent refactors collide | disjoint file scopes per task, Lead owns `package.json`/`grace.ts`/`grace-common` |
| Trust model annoys CI users | `--allow-commands` + `mygrace trust` + clear error text; trust file gitignored, never committed |
| DSH API instability (0.2.1-rc.2) | integration isolated in `grace-install.ts` + optional packages; CLI has no hard DSH dependency |
| Sharding complexity leaks to users | transparent by default; `module shard` generates; single-index projects unaffected |
