# MyGRACE — index-first engineering harness for AI coding agents

**MyGRACE gives a coding agent a small, enforced map of a repository**: three
line-capped XML indexes, one contract file per module, and verification files
that connect intent → modules → tests. Agents read the index first and only the
entity they need, instead of re-reading the tree.

**Start here:** [`docs/quickstart.md`](docs/quickstart.md) — the two commands you need
and a five-minute path. Upgrading from v1.x? See
[`docs/migrations/v2.0.md`](docs/migrations/v2.0.md). Full reference is below.

It is a CLI (`mygrace`, 23 commands) plus an agent methodology (17 skills) and
an MCP server (23 tools). It does not generate code, call a model, or send telemetry —
and external tools it launches receive telemetry-off env defaults (`DISABLE_TELEMETRY=1`,
`DO_NOT_TRACK=1`) — it enforces traceability and context discipline for the agent you already use.

Current version: `4.34.0` (Phase-13: evidence receipts (`mygrace receipt`), mutation-proof ledger (`mygrace mutation status|run`) and security-design ideas adapted from 100x (concepts only, no plugin/dependency); Phase-12: threat model + scoped Qwen4 security audit; audit high/medium path/trust/CI findings fixed; v4.32.1 Windows CI fix; v4.32.0 Phase-11: Qwen4 static cross-family reviews rounds 1–9 recorded (current verdict **pass** at round 9; no code/security blockers; static-only, not --require-independent); Octocode 0.29.2 vs CBM comparison; upstream CBM v0.13.0 cosign/gh attestation verification; validator negative fixtures and killReason precedence tests; accepted/deferred limits: Linux-only for now, human/dynamic pentest and external adoption deferred, CBM residual risks accepted with container/least-privilege guidance; prior v4.31.0 Qwen4 review/truth-gate reconciliation, v4.30.x CBM adapter; links: [Qwen review](docs/reviews/Phase-10-qwen4-independent-review.md), [Octocode comparison](docs/codebase-memory-octocode-comparison.md), [upstream verification](docs/cbm-upstream-verification.md), [codebase-memory bridge](docs/harness/codebase-memory-bridge.md), [scorecard](docs/scorecard.md))

> Distribution is **GitHub Releases + source**: there is no npm publication
> (decision 2026-11-25). `@osovv` is a third-party scope (the project's starting
> point); this repository is not affiliated with it and never publishes there. The v2 hardening waves are tracked
> in [`ROADMAP.md`](ROADMAP.md).

## The model: indexes + per-entity files

| Classic GRACE artifact | MyGRACE replacement | Size budget (configurable) |
|---|---|---|
| monolithic `knowledge-graph.xml` | `docs/graph-index.xml` + one `docs/modules/M-XXX.xml` per module | index 100 lines; module 30–80 |
| monolithic `development-plan.xml` | `docs/plan-index.xml` + one `docs/plans/Phase-N.xml` per phase | index 50; phase 50–200 |
| monolithic `verification-plan.xml` | `docs/verification-index.xml` + one `docs/verification/V-M-XXX.xml` per module | index 80; verification 20–60 |

Navigation rule #1: **always read the index first, never scan all entity files.**
The caps and budgets live in `mygrace.config.json` (`indexCaps`, `sizeBudgets`)
and are enforced by lint, so they cannot silently rot.

## What the tool enforces

`mygrace lint` is the gate, not documentation about a gate. It reports stable,
machine-readable finding codes for:

- malformed project XML (line/column, never a silent empty index);
- index ↔ entity drift for every documented field (`NAME`, `TYPE`, `STATUS`,
  `PATH`, `DEPENDS`, `VERIFICATION_REF`, phase name/status/steps, verification
  module/priority/status), plus duplicates and orphaned/missing files;
- missing module `PATH`, unknown `DEPENDS`, dangling `VERIFICATION_REF`;
- index line caps and entity size budgets from config;
- incremental scope for `lint --changed`: changed files are classified (index →
  full index checks, entity → that entity, source → markup only) and the run
  prints `Scope: N changed file(s) (scanned: X, skipped: Y)`;
- sharded-index integrity: shard references must resolve under `docs/`, the
  declared counts must match the actual entries (both the root reference and the
  shard root), ids must not be duplicated across shards, and every shard must
  stay under the index cap (`SHARD_FILE_MISSING`, `SHARD_ROOT_INVALID`,
  `SHARD_COUNT_MISMATCH`, `PATH_UNSAFE`, `DUPLICATE_INDEX_ENTRY`, `INDEX_TOO_LARGE`,
  `XML_INVALID`);
- markup problems in any configured language: unpaired or mismatched semantic
  blocks, missing `MODULE_CONTRACT` fields, generic XML tags.

`--strict` converts warnings into a failing exit code (the CI gate), and
`--format json` returns the same exit code as text mode. Exit-code contract:
`0` ok · `1` findings · `2` usage/config/trust refusal · `3` internal error.

## Complete tool and feature catalog

Everything MyGRACE ships, grouped by job. Every command accepts `--help`; MCP
tool names are listed in full in [MCP tools (23)](#mcp-tools-23); the 17 bundled
agent skills are in [Skills](#skills-17-shared-from-skillsmygrace).

| Area | Functions and tools | Where to read / run |
|---|---|---|
| **Index-first navigation** | `status`, `next`, `inspect` (module/phase/verification/file), `trace`, `impact`, `projects`, `context packet\|focus\|cost`, MCP read tools | [CLI](#cli-commands-21), [Traceability](#traceability-impact-and-next-step-advice) |
| **Authoring and lifecycle** | `setup init` (scaffold, `--from-code` with Python/JS runner detection + simple dependency inference, `--verify-kit`), `module new\|open\|close` (`--test` optional → planned placeholder), `verification scaffold` (`--test` optional), `phase new\|open\|close\|freeze`, AGENTS/config/templates | [Setup](#setup-guardrails-and-adoption-tooling), [Traceability](#traceability-impact-and-next-step-advice) |
| **Quality gates and trust** | `lint` (strict, changed scope, providers, counterexamples, independent, frozen), `ci`, `verify`, `trust` (`--check`, `--diff`, `--revoke`), dangerous-command policy, local audit log, trust-gated tests | [What the tool enforces](#what-the-tool-enforces), [Trust model](#trust-model-security) |
| **Verification readiness** | `setup init --from-code --verify-kit`, PLAYBOOK, feature maps, scenario scripts, zero-dependency `_kit.mjs` + runner + evidence, blind spots, counterexamples, trace readiness | [Verification readiness](#verification-readiness-provenance-and-freeze) |
| **Independent evidence and acceptance freeze** | evidence provenance attrs, `--require-independent`, `phase freeze`/`--frozen`, `docs/freeze.json`, decision and cross-review ledgers, review rules | [Verification readiness](#verification-readiness-provenance-and-freeze), [`docs/review-rules.md`](docs/review-rules.md) |
| **Guardrails and adoption** | `setup hooks` (pre-commit/pre-push), `setup guard` (DSH guard, advisory/strict, audit events, `stats`), `setup ci` (GitHub Actions gate), `docs/guard-pilot.md` | [Setup](#setup-guardrails-and-adoption-tooling), [`docs/guard-pilot.md`](docs/guard-pilot.md) |
| **Context and token control** | `context packet/focus/cost`, measured context model, 17 skills, 23 MCP tools, evidence/report digests | [Skills](#skills-17-shared-from-skillsmygrace), [Measured context](#measured-context-tokenizer--linebyte-model) |
| **Optional external extensions** | Octocode code graph, **Archify 3.4.0 skill pack + diagrams** (`setup install --archify`), **optional dev-skills and DevOps-Security knowledge packs** (`setup install --dev-skills` / `--devops-security`; one router each), **optional read-only codebase-memory-mcp adapter** (`code-memory`; manual pinned install), Modern Web Guidance, **TrendRadar local trend intel + explicit CLI-only live/crawl** (external GPL-3.0 MCP, managed installer/update), **Agent-Reach live search/read** (external MIT CLI, read-only allowlist), **optional Oracles/Playwright verification templates**, trust-gated lint providers, guidance packs (lock/sign/registry), capsules, sharded indexes, monorepo projects, Node bundles, workspace-aware status panel, DSH skill bundle | [Optional integrations](#optional-integrations-adr-9), [Archify bridge](docs/harness/archify-bridge.md), [TrendRadar](#optional-trendradar-integration-external-gpl-30), [Agent-Reach](#optional-agent-reach-integration-external-mit-live-reads), [Oracles/Playwright](#optional-oracles-and-browser-e2e-templates) |
| **Distribution and release** | Bun/Node runtime, packed tarball, SHA-256 + build-provenance attestation, deterministic production SBOM, SHA-pinned GitHub Actions, GitHub Releases, MCP stdio server, DSH skills, plugin manifests, README/docs/scorecard/visuals/case studies | [Install](#install), [Release engineering](#release-engineering-and-distribution), [`docs/scorecard.md`](docs/scorecard.md) |
| **Project truth and release gates** | 1235-test suite + demo tests + OS matrix CI, requirement/scenario integrity, SBOM + SHA-pinned workflows, `validate:docs`, `validate:skills`, `check:generated`, `diagram:check`, `capsule:validate`, `pack:smoke`, `node:check`, `audit:prod`, `release:check`, `publish:dry`, frozen self-check | [Development](#development), [Release engineering](#release-engineering-and-distribution) |

**At a glance:** 23 CLI commands, 23 MCP tools, 17 core skills (optional packs add external routers), 44 modules / 13 phases / 44 verifications in this repository, 1235 tests / 55 files (plus 18 demo tests / 3 files); the release tarball and
packed CLI are checked by `pack:smoke`. Limits and honest evidence status are in
[`docs/MATURITY.md`](docs/MATURITY.md) and [`docs/scorecard.md`](docs/scorecard.md).

## Trust model (security)

Commands declared by a project (`<module-checks>` in the canonical
`docs/verification/V-M-XXX.xml`) are **repository data**, and a cloned repo can
be hostile. `mygrace verify` therefore prints the command and
refuse to execute it unless one of these holds:

- you created `.mygrace/trust.json` with `mygrace trust` after reviewing the
  printed commands (sha256 of canonical executable declarations — normalized
  `<module-checks>` plus verification `<test-files>`/planned status — is recorded;
  editing notes/scenarios does not invalidate it, changing a command or test-file entry does; appended test-file argv is deduplicated against the declared command);
- the project config sets `"allowCommands": true`;
- the invocation passes `--allow-commands`.

Commands run argv-only (never through a shell), shell-style commands need an
extra explicit opt-in, and `.mygrace/` is local state: add it to your project's
`.gitignore` (a fresh `setup init` project has none; `mygrace trust` warns when the
record is not ignored).

**MCP is read-only for trust.** `mygrace_trust` maps to `mygrace trust --check`
and never writes, refreshes or revokes the record; neither `mygrace_verify` nor
`mygrace_ci` exposes the `--allow-unsafe-commands` override over MCP (it stays
CLI-only and requires explicit human review). Recording trust is a human CLI step:
review the commands **and the scripts/tests they invoke**, then run
`mygrace trust` in a terminal. Trust is command-level approval, not a sandbox:
approved commands inherit your environment and privileges, `allowCommands: true`
in a cloned repo bypasses the trust record, and `.mygrace/last-failures.md` /
test output can contain secrets. See [`SECURITY.md`](SECURITY.md).

Defense in depth beyond trust:

- **dangerous-command deny list** — token-aware: privilege escalation,
  destructive removal, network/download tools, `eval`/`exec`, encoded payloads,
  permission changes, device writes, publishing or out-of-tree redirects are
  refused even in a trusted project; path components such as
  `features/service-desk/` are **not** commands; `--allow-unsafe-commands` is a one-off,
  explicit override (also available on `verify`, `ci` and MCP tools);
- **audit log** — every executed command (and every policy/shell refusal) appends
  a JSONL record to `.mygrace/audit.log` (timestamp, module, command, exit,
  authorization source, duration); the log is local and gitignored;
- **inspection commands** — `mygrace trust --check` verifies the record without
  writing (exit 1 when missing/stale), `mygrace trust --diff` shows command-level
  was/now changes, and `--revoke` deletes the record.

The owner-reviewable threat model is [`docs/security/threat-model.md`](docs/security/threat-model.md); the security policy and agent guidance are in [`SECURITY.md`](SECURITY.md). Optional security-audit methodology/bridge: [`docs/harness/security-audit-skill.md`](docs/harness/security-audit-skill.md). Evidence ideas (receipt/mutation/security design, concepts only): [`docs/harness/100x-ideas.md`](docs/harness/100x-ideas.md).

## Maturity and support

| Tier | Surfaces |
|---|---|
| **Core** | `lint`, `ci`, `next`, `status`, `trust`, `verify`, `trace`, `impact`, module/phase/verification scaffolding, onboarding (`setup init`), `setup install` (Bun default), `doctor`, MCP read/verify tools |
| **Optional** | Node 22.6+ bundles + `setup install --node`, pinned pstack companion pack + bridge (`setup install --pstack`), `setup init --from-code` + `--verify-kit`, verification evidence/provenance/freeze (`phase freeze`, `--frozen`), git hooks (`setup hooks`), DSH guard (`setup guard`), GitHub Actions gate (`setup ci`), LIVE status panel, external integrations (Octocode/Archify/MWG), lint providers, guidance packs, monorepo shards, decision/cross-review ledgers |
| **Experimental** | Capsules (disabled by default), compiled standalone binaries (deferred) |

`mygrace setup doctor` prints the active optional/experimental surface. Change policy
and limits: [`docs/MATURITY.md`](docs/MATURITY.md). Support is best-effort with
no SLA: [`SUPPORT.md`](SUPPORT.md), [`MAINTAINERS.md`](MAINTAINERS.md); external
validation protocol: [`docs/adoption-kit.md`](docs/adoption-kit.md); internal evaluation: [`docs/case-studies/pallets-click.md`](docs/case-studies/pallets-click.md); product scorecard: [`docs/scorecard.md`](docs/scorecard.md).

## Install

Requirements: **Bun ≥ 1.3.8** is the primary runtime (`engines.bun`). Node.js
**22.6+** is supported through the optional single-file bundles generated in
`dist/` (`grace.mjs`, `grace-mcp.mjs`); the package `bin` entry still runs the
TypeScript source with Bun. Build/smoke them with `bun run node:check`; run
`node dist/grace.mjs --version` or `node dist/grace-mcp.mjs` for MCP. The
release tarball includes the Node bundles.

From a source checkout:

```bash
git clone https://github.com/anyagixx/MyGrace_DS4pro.git
cd MyGrace
bun install
bun run src/grace.ts --version
```

From a packed tarball (what `bun pm pack` ships):

```bash
bun pm pack                       # creates mygrace-cli-<version>.tgz
mkdir mygrace-cli && tar -xzf mygrace-cli-*.tgz -C mygrace-cli
cd mygrace-cli/package
bun install --production
bun run src/grace.ts --version
```

### DeepSeek Harness integration

```bash
# installs the 17 skills into $DSH_HOME/skills and a PATH-free MCP row
# into the profile's cordis.patch.yml (YAML-validated, atomic, backed up)
bun run src/grace.ts setup install --dry-run      # inspect planned actions
bun run src/grace.ts setup install                # apply (idempotent)

# optional, opt-in: the LIVE status card in the DSH web sidebar (private package)
bun run src/grace.ts setup install --panel

# optional, opt-in: pinned pstack companion pack + one bridge skill (third-party MIT; no core skill change)
bun run src/grace.ts setup install --pstack

# optional, opt-in: pinned Archify 3.4.0 skill pack (third-party Apache-2.0; offline; no core skill change)
bun run src/grace.ts setup install --archify

# Node 22.6+ MCP row: command node + dist/grace-mcp.mjs (requires build:node or release tarball)
bun run src/grace.ts setup install --node

# remove everything setup install added (byte-identical config restore)
bun run src/grace.ts setup install --uninstall

# also remove the optional pstack pack/bridge when you installed them with --pstack
bun run src/grace.ts setup install --uninstall --pstack

# also remove the optional Archify pack/bridge when you installed it with --archify
bun run src/grace.ts setup install --uninstall --archify

# optional git guardrails (any agent/editor): pre-commit ci, pre-push ci + trust-gated verify
bun run src/grace.ts setup hooks install --path .
bun run src/grace.ts setup hooks status --path .
bun run src/grace.ts setup hooks remove --path .

# optional DSH guard bundle: edit guard + commit/push gate (advisory by default)
bun run src/grace.ts setup guard install --profile web
bun run src/grace.ts setup guard status --profile web
bun run src/grace.ts setup guard remove --profile web

# optional GitHub Actions gate: trust-free `mygrace ci` from the release Node bundle
bun run src/grace.ts setup ci install --path .
bun run src/grace.ts setup ci status --path .
bun run src/grace.ts setup ci remove --path .
```

The installer writes a launcher at `$DSH_HOME/mygrace/bin/mygrace`, records
state in `$DSH_HOME/mygrace/state.json`, and generates an MCP row with absolute
command/args plus `env.MYGRACE_BIN`, so MCP calls work even with `PATH=""`. A
failed step exits non-zero — no silent success. Restart the harness (or open a
new session) so the MCP row loads; skills are picked up from the skills root.

For a Node-only deployment, `setup install --node` writes the MCP row with
`command: node` and `args: [dist/grace-mcp.mjs]`; or configure it manually:

```yaml
command: node
args: ["/path/to/package/dist/grace-mcp.mjs"]
```

The bundled server launches `dist/grace.mjs` through `process.execPath`; no Bun
or PATH entry is required.

The `--panel` component is a **LIVE status card**, not a placeholder. The host
plugin registers `GET /api/mygrace.status` (disposed with the plugin, `cache-control:
no-store`, 5 s CLI timeout, never throws — failures become `{ok:false,error}`),
builds its payload from `mygrace status --format json` through the generated
`$DSH_HOME/mygrace/bin/mygrace` launcher (`MYGRACE_BIN` first), and resolves the
project from a validated `?path=` → `MYGRACE_PROJECT_ROOT` → cwd walk-up. The
browser card fetches on mount, every 30 s and on `visibilitychange`, renders
counts/badges/freshness and degrades to "MyGRACE: not connected — <reason>".
Payloads: `{ ok, project, modules, phases, verifications, lint, trust:
{authorized, via}, generatedAt, durationMs, error? }`. It is opt-in, private and
never writes to the project.

**Limits, stated honestly:** route registration/disposal, the payload builder and
the install/profile composition are covered by `test/grace-panel.test.ts` against
the real DSH 0.2.1-rc.2 loader, but a live `dsh web` browser session is **not**
exercised in CI; the card is a convenience, and the CLI remains the source of
truth.

`setup install --bundle` was **removed in v1.1** and exits `2`: `packages/mygrace-dsh`
is an unpublished optional preview (it needs unpublished preview packages and
a private panel package), not a supported install path.

## Quick start

These are the exact commands tested from a source checkout. **`mygrace ci` is the
honest one-command gate** (strict lint + project status + verification coverage;
`--tests` adds trust-gated scoped test runs), and **`mygrace trust` is the
security checkpoint** that must be passed before any project-supplied command may
execute.

```bash
# 1. create a project (docs/ indexes + AGENTS.md + mygrace.config.json)
bun run src/grace.ts setup init --path /tmp/my-project --name MyProject
# or, for an existing repository: draft modules + matching tests + Phase-1
bun run src/grace.ts setup init --from-code --path /tmp/my-project --name MyProject

# 2. fill docs/requirements.xml + docs/technology.xml, then use the
#    mygrace-plan / mygrace-verification skills to build the module graph

# 3. one-command gate (safe before trust — it executes no project commands)
bun run src/grace.ts ci --path /tmp/my-project

# 4. review the declared <module-checks>, then record trust
#    (use `trust --check` to inspect, `trust --revoke` to remove)
bun run src/grace.ts trust --path /tmp/my-project

# 5. scoped verification, then the full gate including trust-gated tests
#    (requires at least one planned module)
bun run src/grace.ts verify --module M-AUTH --path /tmp/my-project
bun run src/grace.ts verify --path /tmp/my-project
bun run src/grace.ts ci --path /tmp/my-project --tests

# optional read-only checks
bun run src/grace.ts lint --path /tmp/my-project --strict
bun run src/grace.ts status --path /tmp/my-project --format json
bun run src/grace.ts setup doctor --path /tmp/my-project
```

With the CLI installed the same commands are `mygrace <command> ...`. In the
DeepSeek Harness the agent loads `AGENTS.md` automatically and invokes the
matching skill; see [`AGENTS.md`](AGENTS.md). Step 5 assumes the project has at
least one planned module: before that `verify` reports `0 ok` and `ci` reports
`0/0 modules covered` with `no modules or verification checks yet` (both exit
0), while `step-5`'s `test --module <id>` on an unplanned module reports a
finding and exits 1. `next` now returns `PLAN_PROJECT` for an empty plan.

The commands that do not require a planned module were executed in a scratch copy
of this repository (Bun 1.4.5): `setup init`, `ci`, `trust`, `verify`,
`ci --tests`, `lint --strict` and `status --format json` all exited 0. `setup doctor`
is environment-dependent: in a bare checkout without a DeepSeek Harness
integration it reports the missing DSH pieces and exits 1, with hints for each.

## CLI commands (23)

Every command supports `--help`; JSON commands return the envelope
`{ ok, exitCode, data, findings[], meta }`. Common flags (`--path`,
`--format`) are listed per command; subcommand flags are shown after `→`.

| Command | What it does, subcommands and key flags |
|---|---|
| `mygrace ci` | One-command quality gate: strict lint + status + verification coverage. Flags: `--tests`, `--module`, `--allow-commands`, `--allow-unsafe-commands`, `--require-counterexamples`, `--require-independent`, `--implementer-family`, `--frozen`, `--format`, `--path`. |
| `mygrace lint` | Validate XML, index↔entity drift, caps/budgets, markup, verification refs. Flags: `--strict`, `--changed`, `--base`, `--files`, `--allow-missing-docs`, `--allow-commands`, `--allow-unsafe-commands`, `--without-providers`, `--require-counterexamples`, `--require-independent`, `--implementer-family`, `--frozen`, `--format`, `--path`. |
| `mygrace status` | Health snapshot from the three indexes + lint summary. Flags: `--format`, `--path`. |
| `mygrace verify` | Run declared `<check-N>` commands with a compact digest; writes `.mygrace/last-failures.md` on failure. Flags: `--module`, `--all`, `--changed`, `--base`, `--files`, `--require-markers`, `--concurrency 1-8`, `--allow-commands`, `--allow-unsafe-commands`, `--format`, `--path`; policy refusals exit 2. |
| `mygrace trust` | Review declared commands and write `.mygrace/trust.json`. Flags: `--check` (read-only), `--diff`, `--revoke`, `--allow-commands`, `--format`, `--path`. Human CLI checkpoint only; MCP `mygrace_trust` is read-only. |
| `mygrace module` | `new M-X --name ... --path ... --test ... [--type --depends --phase --priority --command --root --format]` · `open`/`close` (`--path`, `--format`) — atomic STATUS across module, verification and both indexes. |
| `mygrace verification` | `scaffold M-X [--test <test>] [--command --priority --root --format]` (omit `--test` → planned placeholder) — create `V-M-XXX.xml` + index row. |
| `mygrace phase` | `new Phase-N --name ... [--description --root --format]` · `open`/`close` (`--path`, `--format`) · `freeze Phase-N [--force]` (writes `docs/freeze.json`). |
| `mygrace inspect` | Readers: `module index\|find\|show\|list\|shard` (find/list: `--status`, `--type`; show: `--with-verification`; shard: `--group-by`, `--apply`, `--dry-run`), `phase index\|show`, `verification index [--priority]`, `file show <path> [--root --contracts --blocks]`. |
| `mygrace context` | Worker context: `packet M-X`, `focus M-X`, `cost` (budget), `guidance <query>` (`--id`, `--pack`, `--lock`, `--check-lock`, `--sign`, `--keygen`, `--registry`, `--check-registry`, `--allow-commands`, `--allow-unsafe-commands`). |
| `mygrace setup` | `init` (scaffold), `install` (DSH skills + MCP row), `hooks` (git guardrails), `guard` (DSH guard bundle), `ci` (GitHub Actions gate), `doctor` (diagnostics). See [Setup, guardrails and adoption tooling](#setup-guardrails-and-adoption-tooling). |
| `mygrace trace` | Trace one module end-to-end: requirements → module → verification → tests → command → phases → dependents. Flags: `--module`, `--code`, `--strict-contracts`, `--format`, `--path`. |
| `mygrace impact` | Map changed files (`--files`, `--staged`, `--since`) to modules, dependents, verification, phases. Flags: `--code-graph`, `--format`, `--path`. |
| `mygrace next` | Deterministic advice ladder: init → index → lint → coverage → trust → verify → warnings → **plan** → next phase. Flags: `--format`, `--path`. |
| `mygrace projects` | Monorepo discovery with per-project counts, lint and coverage. Flags: `--depth`, `--strict`, `--format`, `--path`. |
| `mygrace integrations` | Detect optional tools (Octocode, Archify, Modern Web Guidance, TrendRadar, Agent-Reach, codebase-memory), versions and ranges. Flags: `--format`, `--path`. |
| `mygrace receipt` | Evidence receipt (`Receipt, not promise`): runs trust-free gate + trust-gated scoped tests (or `--no-tests`), includes mutation-ledger status and explicit `notChecked` gaps; omits raw output/secrets, stores output SHA-256 digests; writes `.mygrace/receipts/` or confined `--out`; flags `--module`, `--no-tests`, `--out`, `--allow-commands`, `--allow-unsafe-commands`, `--format`, `--path`. |
| `mygrace mutation` | Mutation-proof ledger: `status` (read-only hold/stale/unproven/survived/error) and `run [--id]` in fresh temp copies using existing trust-gated module checks; specs in `docs/verification/mutation-proofs.json`; flags `--id`, `--allow-commands`, `--allow-unsafe-commands`, `--format`, `--path`. Evidence, not a signature or human review. |
| `mygrace code-memory` | Optional read-only CBM adapter: `status` (advisory, indexed projects) and `query <tool>` (13-tool allowlist, JSON args, read-only; write tools refused). Flags: `--project`, `--args`, `--format`, `--path`. Requires a manually installed pinned `codebase-memory-mcp` 0.13.x and operator-indexed project; see [bridge](docs/harness/codebase-memory-bridge.md). |
| `mygrace diagram` | Deterministic Archify IR: `--kind architecture\|workflow\|tree`, `--format text\|json\|html\|mermaid`, `--out`, `--quality standard\|showcase`, `--check`, `--check-artifacts`, `--path`. |
| `mygrace capsule` | Allowlisted routines: `list`, `show`, `validate`, `qualify <name> --fixture <path>`, `run <name> [--module --files --allow-unqualified]`, `continue <run-id>`; disabled unless `integrations.capsules.enabled=true`. |
| `mygrace radar` | Optional external TrendRadar MCP: 23 read-only local-data modes (`status`, `tools`, `latest`, `trending`, `search`, `news-by-date`, `rss`, `rss-search`, `rss-status`, `web-search`, `web-search-history`, `web-search-status`, `dates`, `trend`, `insights`, `sentiment`, `related`, `summary`, `aggregate`, `compare`, `format-guide`, `range`, `call`), plus **explicit CLI-only** live/crawl actions `collect`, `live-search`, `read-article` and lifecycle actions `install`, `update` (`--check`), `uninstall`, update-aware `status --check-updates`. Query flags: `--path`, `--format`, `--query`, `--topic`, `--platforms`, `--feeds`, `--topics`, `--limit`, `--top`, `--days`, `--range`, `--range1`, `--range2`, `--mode`, `--extract`, `--granularity`, `--source`, `--channel`, `--threshold`, `--include-urls`, `--include-summary`, `--tool`, `--args`, `--url`; lifecycle flags: `--version`, `--check`, `--check-updates`, `--force`. Live/crawl actions are never in MCP. See [Optional TrendRadar integration](#optional-trendradar-integration-external-gpl-30). |
| `mygrace reach` | Optional **live** Agent-Reach integration (external MIT CLI): local `status`/`tools`; allowlisted `read --url` and `call --channel ... --tool ... --args ...`; JSON envelope; management/login/install/update refused. Flags: `--path`, `--format`, `--channel`, `--tool`, `--url`, `--args`. See [Optional Agent-Reach integration](#optional-agent-reach-integration-external-mit-live-reads). |

Exit-code contract: `0` ok · `1` findings · `2` usage/config/trust refusal · `3`
internal error. `lint --changed` prints `Scope: N changed file(s)`.

## MCP tools (23)

The stdio server is a transport adapter over the CLI: every tool maps to a
command, arguments are schema-validated, and CLI failures keep their output in
the tool result. DSH exposes them as `mcp__mygrace__<tool>`. `path` must be the
absolute project root.

| Tool | Purpose |
|---|---|
| `mygrace_show_module` | Read `docs/modules/M-XXX.xml`; `withVerification` appends the V-M file. |
| `mygrace_show_phase` | Read `docs/plans/Phase-N.xml` (read the phase index first). |
| `mygrace_find_modules` | Search/filter modules by id/name/path/type/status/dependency. |
| `mygrace_phase_index` | Read the lightweight phase index. |
| `mygrace_doctor` | Environment/project health checks (MyGRACE, DSH, skills, MCP row, dev tools). |
| `mygrace_context` | One worker-context tool with `mode: packet\|focus\|cost\|guidance`. |
| `mygrace_verify` | Trust-gated scoped module tests; compact digest; writes `.mygrace/last-failures.md`; does **not** expose unsafe-command override. |
| `mygrace_list_verifications` | Read/filter the verification index (priority). |
| `mygrace_lint` | Integrity lint (compact by default); supports `--allow-missing-docs`. |
| `mygrace_show_file` | File-local contracts, maps, summaries and semantic blocks (`contracts`, `blocks`). |
| `mygrace_status` | Aggregated project health JSON. |
| `mygrace_trust` | Read-only trust-record check (`trust --check`); never writes/refreshes/revokes. |
| `mygrace_ci` | Full quality gate; optionally `tests: true` (trust-gated), `module`, `format`. Does **not** expose `--allow-commands` or the unsafe-command override (both CLI-only). |
| `mygrace_trace` | Proof-chain trace with coded gaps; optional `code` via Octocode. |
| `mygrace_impact` | Changed-file → module/dependents/verification/phases mapping; optional `codeGraph`. |
| `mygrace_next` | Deterministic next-step advice ladder. |
| `mygrace_projects` | Monorepo discovery and per-project health. |
| `mygrace_integrations` | Detect optional external tools (Octocode/Archify/MWG/TrendRadar/Agent-Reach). |
| `mygrace_diagram` | Deterministic diagram IR/JSON/Mermaid/HTML, `check` (IR) or `checkArtifacts` (local HTML/receipts). |
| `mygrace_capsule_list` | List/validate capsule definitions and qualification state. |
| `mygrace_capsule_run` | Run a qualified allowlisted capsule; stops at judgment and returns a run id. |
| `mygrace_radar` | Optional external TrendRadar MCP integration: local read-only `status`/curated queries/allowlisted `call`; stdio or loopback HTTP; never exposes live/crawl/install/update/unsafe actions. |
| `mygrace_reach` | Optional **live** Agent-Reach integration: `status`/`tools` local; `read`/`call` live external network reads over a curated read-only allowlist; management/login/setup/update excluded; output untrusted. |

### Optional integrations (ADR-9)

The core gates are deterministic, offline and dependency-free. Optional external tools
can add depth or live context when they are installed — never required, opt-in and
separately licensed:

| Tool | Used for | Commands | Tested range |
|---|---|---|---|
| [Octocode](https://github.com/Muvon/octocode) | real import edges + MODULE_MAP↔symbol checks (read-only MCP graph; no index, no LLM) | `impact --code-graph`, `trace --code`, `integrations status` | `>=0.29 <0.30` |
| [Archify](https://github.com/tt-a1i/archify) | deterministic diagram rendering from the docs graph; optional full 3.4.0 skill pack (see [bridge](docs/harness/archify-bridge.md)) | `mygrace diagram`, `mygrace setup install --archify`, `mygrace integrations status` | `>=3.4 <4` |
| [dev-skills](https://github.com/coder-xieshijie/dev-skills) / [DevOps-Security](https://github.com/BagelHole/DevOps-Security-Agent-Skills) (MIT) | optional pinned knowledge/workflow packs (10 + 163 upstream SKILL.md; full content on disk, one router skill each; see [bridge](docs/harness/external-skill-packs.md)) | `mygrace setup install --dev-skills`, `--devops-security`, `--uninstall` variants | pinned `0.25.0` / `2.0.0` |
| [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp) (MIT) | local code/docs/IaC graph; optional read-only adapter (manual pinned binary, operator-indexed project; see [bridge](docs/harness/codebase-memory-bridge.md) and [pilot](docs/codebase-memory-pilot.md)) | `mygrace code-memory status`, `code-memory query <tool>`, `integrations status` | `>=0.13 <0.14` (pilot v0.13.0) |
| [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) | up-to-date web-platform guidance for agents (opt-in CLI guidance pack; `legacy-scan` lint provider; see [bridge](docs/harness/modern-web-guidance-bridge.md)) | `integrations status`, `context guidance` (as a configured pack), `lintProviders` legacy-scan | `>=1.0 <2` (docs/examples pin `1.0.5`) |
| [TrendRadar](https://github.com/sansan0/TrendRadar) (GPL-3.0) | local hot-news/RSS/trend analytics; explicit CLI-only live/crawl actions | `radar ...`, `mygrace_radar` | app `>=6.12 <6.13`, MCP `>=4.2 <4.3` |
| [Agent-Reach](https://github.com/Panniantong/Agent-Reach) (MIT) | live platform search/read via CLI; read-only allowlist | `reach ...`, `mygrace_reach` | `>=1.6 <1.7` |

MWG detection probes a `modern-web-guidance` executable on PATH (or `MYGRACE_MODERN_WEB_GUIDANCE_BIN`); npx-only users can still configure it as a `guidancePacks` CLI entry, which needs no global install. MyGRACE never auto-installs it; child processes it launches get `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` by default. See [`docs/harness/modern-web-guidance-bridge.md`](docs/harness/modern-web-guidance-bridge.md).

Unavailable, disabled or unsupported tools produce `INTEGRATION_UNAVAILABLE` /
`INTEGRATION_UNSUPPORTED_VERSION` info/warning findings and the command keeps its
normal output and exit code. `MYGRACE_INTEGRATIONS=off` disables every adapter for
reproducible CI. Versions are pinned and checked; nothing is downloaded or sent.

### External lint providers (ADR-11)

Projects can declare trust-gated external scanners in `lintProviders` (for
example Modern Web Guidance `legacy-scan --json`). They run only with a current
trust record or `--allow-commands`, pass the same dangerous-command deny list and
are audited in `.mygrace/audit.log`; findings are ordinary MyGRACE findings with
`failOn: warning|error|none`; unpinned scanner commands get
`LINT_PROVIDER_UNPINNED`. See
[`docs/guidance-packs.md`](docs/guidance-packs.md),
[ADR-11](docs/adr/ADR-11-guidance-and-lint-providers.md) and the
[Modern Web Guidance bridge](docs/harness/modern-web-guidance-bridge.md).

### Guidance packs (ADR-12)

`guidancePacks` wires local markdown packs or a CLI pack (Modern Web Guidance
implements the protocol) into `mygrace context guidance "<query>"` and the
existing `mygrace_context` MCP mode `guidance`. Remote text is untrusted data,
never executed; pin CLI package versions (unpinned specs get a
`GUIDANCE_PACK_UNPINNED` warning) and commit the lockfile generated by
`mygrace context guidance --lock`; `--check-lock` fails on drift and `--keygen`/`--lock --sign` add Ed25519 attestation. `--lock --registry` records npm registry integrity/signature metadata (opt-in network); `--check-lock --check-registry` re-fetches and reports drift. See
[`docs/guidance-packs.md`](docs/guidance-packs.md) and the
[Modern Web Guidance bridge](docs/harness/modern-web-guidance-bridge.md).
### Octocode setup (graph mode)

Octocode starts a **local FastEmbed/ONNX embedding model before it answers MCP
`initialize`**. The default Jina code model is ~612 MB and is downloaded on first
use; on a slow link that looks like a hang. Pre-warm the cache once (or configure
smaller FastEmbed models) and subsequent sessions start in ~2 s:

```bash
# smaller, verified model pair (~215 MB total cache, no API key):
octocode config \
  --code-embedding-model fastembed:Qdrant/bge-small-en-v1.5-onnx-Q \
  --text-embedding-model fastembed:Xenova/all-MiniLM-L6-v2
# then run any graph command once with a generous timeout; it warms the cache:
mygrace trace M-CLI --code --path .
```

Config lives in `~/.local/share/octocode/config.toml`. Octocode 0.30 migrates it
to config version 4, which the pinned adapter (0.29.x) refuses — keep one version
per machine, or restore the generated `config.toml.v3.*.bak`. Real-binary evidence
(2026-11-25): with a warm cache, `trace --code` resolved 8/9 MODULE_MAP entries and
`impact --code-graph` produced real cross-module import edges. The detailed
investigation is in [`analysis/octocode-startup.md`](analysis/octocode-startup.md).

## Setup, guardrails and adoption tooling

### `mygrace setup init` — scaffold or draft from code

Non-interactive scaffolding of `docs/`, indexes, `AGENTS.md`, and
`mygrace.config.json` from templates. Flags: `--path`, `--name`, `--keywords`,
`--annotation`, `--language`, `--runtime`, `--framework`, `--test-runner`,
`--force`, `--from-code`, `--max-modules` (1–60), `--verify-kit` (with
`--from-code`).

- `--from-code` detects source/test layouts and drafts modules, verification
  entries and Phase-1, writing `docs/adoption-report.md`; docs only, never source
  or tests. Python auto-detects `pytest`/`sourceDirs`; JS/TS detects
  npm/pnpm/yarn/bun from `packageManager`/lockfiles, uses `scripts.test` or
  vitest/jest/mocha, cleans route-bracket names (`[[...slugs]]` → `slugs`), and
  infers simple relative-import dependencies. Modules without matched tests get
  explicit `planned="true"` test placeholders instead of a bare test command.
- `--verify-kit` additionally writes `docs/verification/PLAYBOOK.md`,
  `features/README.md`, `scenarios/README.md`, `scenarios/_kit.mjs` (helpers:
  `runCommand`, `freePort`, `tmpDir`, `cleanup`, `startService`,
  `waitForHttp`, `requestJson`, `writeEvidence`, `assert`) and the zero-dependency
  runner `scripts/mygrace-verify/verify.mjs` (`run [--map] [--evidence-dir]`).
- `--verify-kit` without `--from-code` exits 2; no fake maps or scenarios are
  generated. The runner is a project command — review it, wire it into
  `<module-checks>` and run `mygrace trust` as a human.

### `mygrace setup install` — DeepSeek Harness integration

Installs skills to `$DSH_HOME/skills`, a PATH-free MCP row and launcher into the
selected DSH profile, and optionally the LIVE status panel. Flags: `--profile`
(default `web`), `--dry-run`, `--uninstall`, `--panel`, `--pstack` (pinned
pstack companion pack), `--archify` (pinned Archify 3.4.0 skill pack), `--node` (Node 22.6+ bundle), `--dsh-home`. Writes are
atomic and marker-managed; uninstall restores the profile patch byte-for-byte.
`--bundle` was removed in v1.1.

`--pstack` is off by default. It extracts the pinned pstack 0.15.51 archive
(MIT, upstream commit pinned; full upstream pack + `DSH_ADAPTER.md` +
`PSTACK_VERIFICATION_BRIDGE.md` + `PSTACK_PIN.json`) to `$DSH_HOME/pstack-pack` and installs the single bridge
skill to `$DSH_HOME/skills/pstack` with the pack path rewritten for that DSH
home. It does not register the full pack's skills individually in the MyGRACE
catalog or change the core 17-skill count; an existing unmanaged or differently pinned pack is refused
untouched. Remove it with `setup install --uninstall --pstack`; no network or
auto-update is involved. See [ADR-20](docs/adr/ADR-20-pstack-optional-companion-pack.md),
the [DSH adapter](docs/harness/pstack-dsh.md), and the
[verification bridge](docs/harness/pstack-verification-bridge.md) (maps pstack
verification/formal generators into the MyGRACE kit; formal tools stay opt-in).
The pstack bridge is off by default: activate it per session with an explicit
request or a manual [startup prompt](docs/harness/pstack-startup-prompt.md), or
mark a project with `pstack: enabled` in `AGENTS.md`. There is no automatic
AGENTS/guard prompt injection.

`--archify` is off by default. It installs the bundled, pinned Archify 3.4.0
archive offline: the upstream `archify` and `archify-pr` skills into
`$DSH_HOME/skills/`, plus pin/legal metadata and an update-check-disabled
wrapper under `$DSH_HOME/archify-pack/`. Unmanaged or wrong-version targets are
refused untouched, reinstall is idempotent, and the core skill catalog, CLI/MCP
counts and trust semantics are unchanged. Remove it with
`setup install --uninstall --archify`; no network or auto-update is involved.
Direct skill runs are not covered by `mygrace trust`. See the
[Archify bridge](docs/harness/archify-bridge.md).


### `mygrace setup hooks` — managed git guardrails

`install|remove|status` (`--path`, `--force`). `install` writes marker-managed
`.git/hooks/pre-commit` (`mygrace ci`, trust-free) and `pre-push` (`mygrace ci` +
trust-gated `mygrace verify --all`); existing unmanaged hooks are refused unless
`--force` (`.mygrace-backup` kept), `remove` touches only managed hooks, and
hooks resolve through `git rev-parse --git-path hooks` (worktrees). Hooks never
record trust. See [`docs/guard-pilot.md`](docs/guard-pilot.md).

### `mygrace setup guard` — DSH guard bundle

`install|remove|status|stats` (`--profile`, `--path` for `stats`). Links the
shipped zero-dependency `packages/mygrace-guard` via `dsh plugin add` (no
hand-edited profile; `remove` removes it via `dsh plugin`). The guard reads the
project's flat `docs/graph-index.xml`:

- `advisory` (default): injects a compact MyGRACE prompt; logs `guard_warn` for
  unmapped source edits; never blocks.
- `strict`: denies `edit`/`write` for unmapped source files and denies
  `git commit`/`git push` while the gate is dirty; push trust is enforced by the
  `pre-push` hook (`verify --all`).
- `MYGRACE_GUARD_BYPASS=1` is the logged escape hatch; the guard never records
  trust and is workflow enforcement, **not a sandbox**. `stats` reads local
  `.mygrace/audit.log`: M1 edit coverage excludes commit/push denials, M3
  bypasses, gate clears. Limits: flat graph only, `edit`/`write` tools only,
  advisory feedback is logged not shown inline. Live pilot results and the
  advisory decision: [`docs/guard-pilot.md`](docs/guard-pilot.md).

### `mygrace setup ci` — GitHub Actions gate

`install|remove|status` (`--path`, `--force`). Writes marker-managed
`.github/workflows/mygrace.yml` that downloads the pinned release tarball and
runs trust-free `mygrace ci` from the Node bundle on Node 26; never enables
`ci --tests`; refuses unmanaged workflows unless `--force` (backup kept);
`remove` touches only the managed workflow.

### `mygrace setup doctor` — environment diagnostics

`--path`, `--format`. Prints active optional/experimental surfaces, DSH
integration state, skills, MCP row, dev tools; exits 1 on errors.

## Optional TrendRadar integration (external GPL-3.0)

MyGRACE can use a **separately installed** [TrendRadar](https://github.com/sansan0/TrendRadar)
MCP server as an optional "radar" for hot-list news, RSS, stored web-search
results, trend/insight/sentiment analysis and summaries. Normal queries read
the local database; explicit **CLI-only** live/crawl actions can refresh that
database or read a public article online.
TrendRadar is **GPL-3.0 and is not bundled, copied or relicensed by MyGRACE**;
MyGRACE (MIT) only manages an external install and speaks MCP to its external
process. See [ADR-18](docs/adr/ADR-18-trendradar-external-integration.md) for
the full decision, allowlist, managed-install policy, real-install smoke and
honest limits.

### Managed install and updates (explicit only)

MyGRACE can manage TrendRadar for you in a dedicated user folder
(`~/.mygrace/integrations/trendradar` by default), so it does not live in `/tmp`
or become stale silently:

```bash
mygrace radar install                       # latest tag compatible with tested ranges
mygrace radar install --version v6.12.0     # explicit tested tag (or --force to reinstall)
mygrace radar update --check                # no writes/network download; report availability
mygrace radar update                        # atomic update to newest compatible tested tag
mygrace radar status --check-updates        # status + latest compatible tag check
mygrace radar uninstall                     # remove only the managed install
```

What the managed lifecycle does:

- **Explicit actions only.** Read-only `mygrace radar …` queries and the MCP
  `mygrace_radar` tool never download, install or update anything. There is no
  automatic per-call download; run `radar update` (or `update --check` first)
  when you want a newer tested release.
- **Official source + tested ranges.** It lists tags from `sansan0/TrendRadar`
  (GitHub Releases has no binary assets), reads `version` and `version_mcp` from
  the tag, and picks the newest tag satisfying `versionRange` /
  `mcpVersionRange` (`>=6.12 <6.13` / `>=4.2 <4.3` currently). A newer
  out-of-range tag is refused with `RADAR_VERSION_UNSUPPORTED` until MyGRACE's
  tested ranges are updated deliberately.
- **Verified staging.** The official tag tarball is extracted after rejecting
  absolute/`..` entries; `version`, `version_mcp` and `mcp_server/` must exist
  and match; `uv sync` installs Python dependencies (`uv` from `PATH` or
  `MYGRACE_TRENDRADAR_UV`; missing `uv` fails with exit 2 before download).
- **User data preserved.** On install/update, existing `config/`, `output/` and
  `.env` are copied into the new staged tree before the atomic swap; the old
  install is kept as a `.trendradar-backup-*` sibling (the returned `backup`
  path). MyGRACE refuses to touch a pre-existing folder that it does not manage
  (no `state.json`), and refuses the filesystem root or project root.
- **Install state.** `<installDir>/state.json` records tag, app/MCP versions,
  commit, source, installedAt and installedBy. `integrations.trendradar.root`
  can point elsewhere; when `root` is unset, the read-only integration resolver
  auto-detects the managed folder (so `mygrace_radar` works without config
  changes after install).
- **Config/env:** build the folder under `integrations.trendradar.installDir`
  (null means the home default) or override with `MYGRACE_TRENDRADAR_INSTALL_DIR`.
  Relative paths resolve from the project root; `~/…` expands to home.
- **Data freshness:** managed updates refresh code/dependencies, not news data.
  Normal queries never crawl; run explicit CLI `mygrace radar collect` (or
  TrendRadar's own scheduler) to populate `output/` and the SQLite database.
  A live `collect` smoke on 2026-12-17 refreshed 11 platforms / 254 items into
  the managed database (fresh date `2026-12-17`) with a live-safe 180 s timeout.

```
mygrace radar status
mygrace radar latest --limit 20
mygrace radar trending --top 10 --extract auto
mygrace radar search --query "AI" --range "最近7天"
mygrace radar news-by-date --range "2025-12-27" --limit 5
mygrace radar rss --days 7 --limit 20
mygrace radar rss-search --query "python"
mygrace radar web-search --topics "AI" --days 7
mygrace radar web-search-history --query "agents"
mygrace radar trend --topic "AI" --mode trend
mygrace radar insights --mode platform_compare --topic "AI"
mygrace radar sentiment --topic "AI"
mygrace radar related --query "AI"
mygrace radar summary --mode weekly
mygrace radar aggregate --limit 20
mygrace radar compare --range1 "this week" --range2 "last week"
mygrace radar format-guide --channel telegram
mygrace radar range --query "last 7 days"
mygrace radar call --tool search_news --args '{"query":"AI","limit":5}'
```

**Modes (23):** `status`, `tools`, `latest`, `trending`, `search`,
`news-by-date`, `rss`, `rss-search`, `rss-status`, `web-search`,
`web-search-history`, `web-search-status`, `dates`, `trend`, `insights`,
`sentiment`, `related`, `summary`, `aggregate`, `compare`, `format-guide`,
`range`, `call`. All read-only; `mygrace_radar` exposes the same modes via MCP.

### Explicit CLI-only live/crawl actions (v4.22.0)

Normal `mygrace radar …` queries, the allowlisted `call` and MCP `mygrace_radar` stay **local read-only**. These three actions are available only through the CLI and are refused by MCP/`call`; use them only when the user explicitly asks for fresh online content:

```bash
mygrace radar collect --path .                          # trigger_crawl, saves locally; optional --platforms, --include-urls
mygrace radar live-search --query "DeepSeek Harness" --limit 10 --days 7 --path .
mygrace radar read-article --url "https://example.com/article" --path .
```

- `collect` calls TrendRadar `trigger_crawl` with `save_to_local: true` and returns the crawl summary/saved files; it matches the configured hot-list/RSS sources. Live actions use `max(config.integrations.trendradar.timeoutMs, 180000)` for MCP connect/call; normal queries keep the configured timeout.
- `live-search` maps `--query` → `query`, `--limit` → `count` (1–50), `--days` → `freshness_days` (0–30) in `live_web_search`; it requires TrendRadar's search provider/API key (`web_search.providers`) and surfaces provider/config errors honestly.
- `read-article` maps `--url` to `read_article`; the URL must be absolute public HTTP(S) with no credentials, localhost, private/link-local/multicast or unspecified hosts. Validation runs before any MCP session spawn (`RADAR_INVALID_URL`, exit 2).
- `--include-urls` may be used with `collect`; live/crawl actions never expose install/update, notifications, config or other secret-bearing tools.

**Configuration** (`mygrace.config.json`):

```json
"integrations": {
  "trendradar": {
    "enabled": "auto",
    "transport": "stdio",
    "root": null,
    "bin": null,
    "installDir": null,
    "url": "http://127.0.0.1:3333/mcp",
    "versionRange": ">=6.12 <6.13",
    "mcpVersionRange": ">=4.2 <4.3",
    "timeoutMs": 15000
  }
}
```

- **stdio** (default): `root` is a TrendRadar checkout; launcher order is
  config `bin` → `MYGRACE_TRENDRADAR_BIN` → `<root>/.venv/bin/python` → `uv`.
  Python/uv starts `-m mcp_server.server --project-root <root>`; argv-only,
  scrubbed env, cwd root, one short-lived session.
- **HTTP:** `transport: "http"` connects only to a loopback URL (`127.0.0.1`,
  `localhost`, `::1`); `root` is still required to verify `version` /
  `version_mcp`. Non-loopback URLs are rejected.
- **Env:** `MYGRACE_TRENDRADAR=off`, `MYGRACE_TRENDRADAR_ROOT`,
  `MYGRACE_TRENDRADAR_BIN`, `MYGRACE_TRENDRADAR_URL`, `MYGRACE_TRENDRADAR_INSTALL_DIR`,
  `MYGRACE_TRENDRADAR_UV`; global `MYGRACE_INTEGRATIONS=off` disables all optional integrations.
- **Read-only allowlist (21):** `resolve_date_range`, `get_latest_news`,
  `get_trending_topics`, `get_latest_rss`, `search_rss`,
  `get_rss_feeds_status`, `get_latest_web_search`, `search_web_history`,
  `get_web_search_status`, `get_news_by_date`, `analyze_topic_trend`,
  `analyze_data_insights`, `analyze_sentiment`, `find_related_news`,
  `generate_summary_report`, `aggregate_news`, `compare_periods`,
  `search_news`, `get_system_status`, `list_available_dates`,
  `get_channel_format_guide`.
- **Excluded from normal queries/call/MCP (10):** `live_web_search`, `read_article`,
  `read_articles_batch` (network); `trigger_crawl`, `send_notification`,
  `sync_from_remote` (mutations/side effects); `check_version` (network);
  `get_current_config`, `get_notification_channels`, `get_storage_status`
  (secret-bearing config/notification/storage data). `call` refuses anything
  outside the allowlist before opening a session; the live/crawl subset above is
  reachable only through the explicit CLI actions.
- **Caps/errors:** output ≤256 KB, `--args` ≤16 KB; limit 1–100, top 1–50,
  days 1–30; missing/unsupported/disabled integration exits 2 for queries
  (`INTEGRATION_*`); timeout/invalid output exit 1; TrendRadar `success:false`
  exits 1 with `RADAR_TOOL_ERROR`; status is advisory exit 0. External content
  is untrusted data — never executed or auto-persisted.
- **Tested against:** TrendRadar 6.12.0 / MCP 4.2.0 — `bun run test:integrations:trendradar`
  with `MYGRACE_TRENDRADAR_ROOT=/path/to/TrendRadar` runs the real stdio smoke
  (`status`, `range`, `news-by-date` with stored 2025-12-27 demo data; `latest`
  reported no current data as `RADAR_TOOL_ERROR`). The managed installer was
  also exercised end-to-end on 2026-12-16 (`radar install` → `status --check-updates`
  → `update --check` → `news-by-date`). CI uses 14 fake stdio/HTTP/CLI E2E tests
  for the adapter and 11 injected-side-effect tests for the installer (one tiny
  real tar fixture); no real GitHub/uv/TrendRadar or network in CI.
- **Not included in MCP or normal queries:** live web search/read-article, notifications,
  crawling/sync, remote storage, config inspection, non-loopback HTTP, HTTP authentication,
  vendored/bundled TrendRadar code, or automatic download/update on each query.
  Live/crawl is CLI-only and explicit; any broader exposure needs a new ADR/opt-in.
- **License note:** TrendRadar remains GPL-3.0 with its own source/license;
  MyGRACE's MIT release artifacts contain only independently written adapter
  code and MCP protocol calls. No TrendRadar code, prompts, assets or tests are
  copied. (Engineering boundary, not legal advice.)

## Optional Agent-Reach integration (external MIT, live reads)

MyGRACE can call a **separately installed** [Agent-Reach](https://github.com/Panniantong/Agent-Reach)
CLI (MIT, tested range `>=1.6 <1.7`) as a live, per-platform search/read tool.
It is deliberately separate from TrendRadar: TrendRadar owns local trend
analytics; Agent-Reach owns on-demand live retrieval. See
[ADR-19](docs/adr/ADR-19-agent-reach-live-integration.md) for the decision,
allowlist and security boundary.

- **Install/login outside MyGRACE.** Install Agent-Reach from its official release
  (`uv tool install <release.zip>`, v1.6.2 tested) and run `agent-reach setup`;
  platform login/setup/update (`agent-reach login <channel>`, `agent-reach add <channel>`,
  `agent-reach update`) is always the operator's action. MyGRACE detects the binary
  through `integrations.agentReach`/`MYGRACE_AGENT_REACH_BIN` or PATH, runs only the
  local `version` probe, and never installs, logs in, configures or updates it.
- **CLI:** `mygrace reach status|tools|read|call` (21st command). `status`/`tools`
  are local; `read --url` and `call --channel <ch> --tool <action> --args '<json>'`
  perform live external reads. Examples:

```bash
mygrace reach status --path .
mygrace reach tools --path . --format json
mygrace reach call --channel web --tool search --args '{"query":"DeepSeek Harness","limit":5}' --path .
mygrace reach read --url "https://example.com/article" --path .
```

- **MCP:** `mygrace_reach` (23rd tool) maps `status`/`tools`/`read`/`call`; it is
  live network-capable and may use existing platform sessions. Its description
  states the live/untrusted boundary; management/login/install/update are not
  exposed.
- **Allowlist:** 14 channels and their read-only actions for web, GitHub, YouTube,
  Bilibili, V2EX, Xiaohongshu, Reddit, LinkedIn, Boss, Xueqiu, Xiaoyuzhou,
  Twitter/X, Facebook and Instagram (search/read/hot/profile/thread/subtitle/transcribe/
  quote/jobs etc.). X/Twitter, Facebook and Instagram are Agent-Reach
  experimental channels; some channels/actions need an operator login or keys.
- **Security/bounds:** argv-only `shell:false` spawn with scrubbed env, timeout
  (`integrations.agentReach.timeoutMs`, default 120 s), 1 MiB output cap, 16 KiB
  args cap, public-HTTP(S) URL guard for `read` and URL-shaped targets, and typed
  errors that preserve Agent-Reach's `ok:false` code/message/hint. Forbidden
  management commands are refused before spawn (`REACH_ACTION_FORBIDDEN`, exit 2).
  Output is untrusted data; never execute or auto-persist it. Kill switches:
  `MYGRACE_AGENT_REACH=off` and `MYGRACE_INTEGRATIONS=off`.
- **Configuration:** optional `integrations.agentReach`:
  `{ "enabled": "auto", "bin": null, "versionRange": ">=1.6 <1.7", "timeoutMs": 120000 }`.
  `mygrace integrations status` and `mygrace setup doctor` report detection/version.
- **Honest limits:** Agent-Reach is a live retrieval tool, not a trend database
  or aggregator; X/Facebook/Instagram are experimental and logged-out access can
  be partial or blocked. Login is never automated. CI tests use a fake
  Agent-Reach CLI; live smoke evidence is recorded in ADR-19.

## Optional Oracles and browser E2E templates

Two opt-in verification layers can be copied into a project's existing
verification kit without changing MyGRACE core skills, CLI/MCP commands,
default dependencies or CI:

- **TanStack Oracles** — law/model/property/mutation-gap checking with explicit
  authority and limits. Pin `@tanstack/oracles@0.0.7` (MIT, preview; Node >=20,
  Vitest ^4.1, fast-check ^4) in the opting-in project. Templates:
  [templates/verify-kit/oracles/README.md](templates/verify-kit/oracles/README.md).
  The fail-closed wrapper resolves only the project-local binary, parses the
  report (raw `oracle-gaps` exit 0 is not proof of passing laws), supports
  `--strict` gaps, and keeps raw evidence under `.mygrace/evidence/`. No
  `npx`, network fallback or auto-install.
- **Playwright browser scenarios** — optional templates for the existing
  `verify.mjs` scenario runner:
  [templates/verify-kit/playwright/README.md](templates/verify-kit/playwright/README.md).
  The project installs Playwright/browsers explicitly; the template fails
  clearly when they are absent and never installs/downloads browsers.

Mapping to requirements/contracts/V-M/evidence, wrapper semantics and
limitations: [docs/harness/oracles-verification-bridge.md](docs/harness/oracles-verification-bridge.md).
Both layers remain project code: review them and rerun human `mygrace trust`
after wiring a check into `V-M-*`. Pinned Oracles pilot (strict gap closed in
the scratch oracle): [docs/oracles-pilot.md](docs/oracles-pilot.md). Real
Chromium headless-shell Playwright pilot: [docs/playwright-pilot.md](docs/playwright-pilot.md).

## Verification readiness, provenance and freeze

### Verification kit and feature maps

- **PLAYBOOK / feature maps / scenarios:** `setup init --from-code --verify-kit`
  creates the guides and runner; feature maps live at
  `docs/verification/features/<feature>/feature-map/*.md` (`# Map:`,
  `## Sub-features`, `## Not covered`, criteria `<map>.<short>#<n>` with
  `scenario: \`path\``); scripts live under
  `docs/verification/scenarios/**/*.mjs` (files starting with `_` are helpers).
- **Runner/evidence:** `node scripts/mygrace-verify/verify.mjs run
  [--map <name>] [--evidence-dir <dir>]` spawns each scenario, records
  commit/dirty/exit/duration/stdout/stderr/summary under
  `.mygrace/evidence/<run-id>/`, and exits nonzero on failure.
- **Planned test files:** `<file planned="true">` inside `<test-files>` marks a
  design-time placeholder. Lint/CI report info findings (`TEST_FILE_PLANNED`,
  `TEST_FILES_PLANNED`) instead of errors while the V-M is `STATUS="pending"`/`wip`;
  `next` keeps `ADD_VERIFICATION_COVERAGE` until they are implemented. `--test`
  is optional for `module new`/`verification scaffold`; a done V-M with no
  `<test-files>` is an error in both lint and CI.
- **Blind spots and counterexamples:** optional `<blind-spots>` (scenario +
  substitute) and `<counterexamples>` (scenario + `baseline="fail|pass|absent"` +
  `evidence`) in V-M files; blind-spot and counterexample scenario references
  must match an existing `<scenario-N>` (`*_UNKNOWN_SCENARIO`), blind-spot notes
  shorter than 10 chars warn (`BLIND_SPOT_DESCRIPTION_SHORT`);
  `lint/ci --require-counterexamples` warns
  `COUNTEREXAMPLE_MISSING` for V-M with scenarios but no counterexample. Trace
  reports readiness counts when present.
- **Honest limits:** the trust record hashes the declared command string, not
  the runner or scenario scripts; review them before `mygrace trust`.

### Independent evidence and review rules

- `<evidence>` accepts optional `verifierModel`, `verifierFamily`, `verdict`
  (`pass|fail|partial`) and `head` (7–40 hex commit); invalid values are errors.
- `lint/ci --require-independent [--implementer-family <family>]` (or
  `MYGRACE_IMPLEMENTER_FAMILY`) warns on missing evidence/provenance, non-pass
  verdicts, and same-family verification. Provenance is recorded metadata, not
  cryptographic proof; independent review must be reported honestly
  (`NOT PERFORMED` when unavailable). See
  [`docs/reviews/README.md`](docs/reviews/README.md) and
  [`docs/review-rules.md`](docs/review-rules.md).

### Acceptance freeze and decision/cross-review ledgers

- `mygrace phase freeze <Phase-N> [--force]` writes committed
  `docs/freeze.json` with SHA-256 of `docs/requirements.xml`, all
  `docs/verification/V-M-*.xml`, and optional
  `docs/decisions/<Phase-N>.md` / `docs/reviews/<Phase-N>.md`. Idempotent when
  unchanged; refuses changed artifacts without `--force`; missing phase exits 2.
- `lint/ci --frozen` checks `FREEZE_MISSING`, `FREEZE_DRIFT`,
  `FREEZE_DECISIONS_DRIFT`, `FREEZE_REVIEWS_DRIFT`, `FREEZE_INVALID`; plain
  `lint`/`ci` are unchanged. Freeze is drift discipline, not an immutable
  ledger.
- Ledgers: [`docs/decisions/README.md`](docs/decisions/README.md) and
  [`docs/reviews/README.md`](docs/reviews/README.md); independent review, gaps
  and residual risk are recorded explicitly.

## Traceability, impact and next-step advice

Four read-only commands answer the questions an agent actually has — "why does
this exist?", "what does this change affect?", "what should I do next?" and
"what lives in this monorepo?" — without reading per-entity files:

**`mygrace trace <ID>`** walks the proof chain for a module (or verification):
module contract → verification file → declared test files (with existence and
line counts) → command provenance (`verification` | `module-deprecated` |
`config` | `default`) → requirement links → phases → direct and transitive
dependents. A broken chain exits `1`; optional gaps are info findings:

```
M-CART — Cart [done] src/cart/index.ts
  → verification V-M-CART (done, high): src/cart/index.test.ts ✔ (45 lines)
  → command: bun test src/cart/index.test.ts [verification]
  → phases: Phase-2 (step-1)
  → dependents: (none; 0 transitive)
  ⓘ [NO_REQUIREMENT_LINK] no element in docs/requirements.xml mentions M-CART…
  ✓ traceable — no errors
```

Error codes: `MISSING_VERIFICATION_REF`, `VERIFICATION_FILE_MISSING`,
`TEST_FILE_MISSING`, `MODULE_PATH_MISSING` (plus `MODULE_FILE_MISSING`,
`XML_INVALID`); info codes: `NO_DECLARED_COMMAND`, `NO_REQUIREMENT_LINK`,
`NO_PHASE_LINK`.

**`mygrace impact`** maps changed files to direct modules (exact `PATH`,
module-directory prefix or docs entity edit), their transitive reverse-`DEPENDS`
closure, the verification/test blast radius, affected phases and the commands
that prove the change. Scope precedence: `--files` → `--staged` → `--since <ref>`
→ `git diff HEAD`; `--files` works without git, and no source at all is a usage
error (exit 2).

**`mygrace next`** returns exactly one recommendation from a fixed ten-code
ladder: `INIT_PROJECT`, `FIX_INDEX`, `FIX_LINT_ERRORS`,
`ADD_VERIFICATION_COVERAGE`, `TRUST_COMMANDS`, `VERIFY_MODULE`,
`REFRESH_WARNINGS`, `PLAN_PROJECT`, `NEXT_PHASE`, `NOTHING_TO_DO` — with `NEXT` /
`WHY` / `RUN` / `IDS` / `CODE` text lines or a JSON action. `PLAN_PROJECT` fires
when modules or phases are missing (requirements alone are not a plan). Advice never fails the build (exit
`0`; usage/config errors exit `2`), and the same tree always yields the same
advice.

**`mygrace projects`** discovers projects by their `docs/graph-index.xml` marker
with a bounded BFS (default depth 4, hard cap 2000 directories, `truncated`
reported), then reports per-project counts, lint findings and verification
coverage with totals. Exit `0` clean, `1` any findings, `--strict` also fails on
warnings. On this repository: MyGRACE clean, DemoStore clean, TestProject clean.

**Incremental lint:** `mygrace lint --changed [--base <ref>] [--files a,b,c]`
scopes a run to git changes (or explicit files without git): index changes run
the full index checks, entity changes check that entity, source changes check
markup only. It prints the scope line and adds `data.scope` to the JSON envelope.

## Measured performance

Core command benchmarks (median wall time / peak RSS, 7 runs after a warm-up) on
this repository, `examples/demo-store` and a generated lint-clean 70-module
project: `mygrace ci` ≈ 380 ms / 109 MB on the 29-module repo at benchmark time (33 now) and ≈ 419 ms / 94 MB on 70
modules; `status` and `lint --strict` ≈ 155–260 ms. On two real external repos (expressjs/express, psf/requests) the same
commands are 105–237 ms / 65–83 MB; curated agent sessions still show no
consistent token benefit, and the MyGRACE+MWG arm was more expensive
(negative results documented in the report). A separate
artifact-quality benchmark (dialog task, N=10/arm, blind automated rubric +
headless-Chromium runtime a11y) gave 96% (plain), 94% (MyGRACE) and 79%
(MyGRACE+MWG) mean static quality; all arms passed the 3/3 runtime checks.
MyGRACE used fewer median tokens/tool calls than plain (44 641/14 vs 45 555/22)
and MWG was much more expensive (81 182/45). This is a signal, not a quality
claim — one task, no human/assistive-technology grading — see
[`analysis/web-quality-benchmark.md`](analysis/web-quality-benchmark.md). Full table, method and
limitations: [`analysis/benchmark.md`](analysis/benchmark.md). This is CLI/index
performance only — agent-task success and token usage are measured separately
(capsule pilot: [`analysis/capsule-eval/report.md`](analysis/capsule-eval/report.md);
external express benchmark: [`analysis/external-benchmark.md`](analysis/external-benchmark.md)).

## Diagrams (optional)

`mygrace diagram` renders the machine graph for humans; nothing is hand-drawn.
Three deterministic kinds:

```bash
mygrace diagram                              # architecture summary
mygrace diagram --format json                # IR + full dependency list (offline)
mygrace diagram --format mermaid             # architecture flowchart (full graph)
mygrace diagram --format html                # Archify validate + deliver (needs Archify)
mygrace diagram --kind tree --format html    # capability hierarchy: project → groups → modules
mygrace diagram --kind workflow --format html # delivery plan: one lane per phase, sequential columns
mygrace diagram --check                      # fails when any committed IR is stale
mygrace diagram --check-artifacts            # local HTML/receipts match the committed IR
```

Conceptual process flows (review, guard, multi-agent ownership; Mermaid): [`docs/visuals/review-and-guard.md`](docs/visuals/review-and-guard.md).

Mapping rules: **architecture** shows modules with a legible primary-dependency
backbone (Archify clean-flow requires it; the full declared graph stays in
JSON/Mermaid and the cards); **tree** is a parent-linked hierarchy
(project → capability groups by module `TYPE` → modules); **workflow** uses plan
phases as swimlanes, one node per phase in columns 1–5 (phases beyond five are
aggregated into the last node with an explicit note), sequential edges routed
bottom→top. Every IR is committed under `docs/diagrams/<kind>.json`; HTML and
receipts are local/gitignored. `--check` (and `release:check`) verifies all three
committed IRs; `--check-artifacts` verifies local gitignored HTML/receipts
against the committed IR (passes on match, fails `DIAGRAM_STALE` when
stale/tampered or missing an expected counterpart, skips when no local
artifacts exist); `--format json --out docs/diagrams/<kind>.html` refreshes the matching `.json` IR without Archify (the out path is validated as HTML; only the IR is written).
Tested against Archify CLI 3.4.0 in the tested range `>=3.4 <4` (fake-CLI
contract in `bun test`; real-binary smoke in CI via the pinned `archify-smoke`
job against the bundled 3.4.0 archive, and locally with
`bun run test:integrations:archify`).

### Optional external skill packs (dev-skills, DevOps-Security)

Two pinned MIT repositories are available as **offline optional packs** without
loading 173 upstream SKILL.md entries into the DSH catalog. Each pack is installed as a full
directory under `$DSH_HOME` plus **one router skill**:

```bash
mygrace setup install --dev-skills          # dev-skills 0.25.0: nine upstream skills + verify template
mygrace setup install --devops-security     # DevOps-Security 2.0.0: 163 upstream SKILL.md files
mygrace setup install --uninstall --dev-skills --devops-security
```

The router skills are `dev-skills` and `devops-security`; they read the
upstream `SKILL.md` files on demand, never auto-run upstream scripts and keep
MyGRACE plan/verification/execute/trust authoritative. Cross-family review
guidance is in [`docs/harness/cross-family-review.md`](docs/harness/cross-family-review.md);
the author security self-audit is in [`docs/security-self-audit.md`](docs/security-self-audit.md).
See [`docs/harness/external-skill-packs.md`](docs/harness/external-skill-packs.md)
for licenses, limits, precedence rules and why only routers are registered.

### Optional codebase-memory-mcp (read-only adapter)

[`codebase-memory-mcp`](https://github.com/DeusData/codebase-memory-mcp) (MIT) is
a larger third-party native tool for local code/docs/IaC graphs. It is **not
bundled** and never installed automatically. For a manually installed pinned
`v0.13.x` binary with an operator-indexed project, MyGRACE exposes a read-only
CLI adapter:

```bash
mygrace integrations status                 # detects codebaseMemory (config/env/PATH)
mygrace code-memory status                  # advisory: version + indexed projects
mygrace code-memory query search_graph --project mygrace --args '{"name_pattern":"^resolveIntegration$","format":"json"}'
```

Only 13 read-only CBM tools are allowed; `index_repository`, `delete_project`,
`manage_adr` and `ingest_traces` are refused before spawn. No auto-index,
hooks, daemon, persistence, network or write tools. CBM output is untrusted
reference evidence, not a replacement for MyGRACE docs/V-M/trust or Archify.
See [bridge](docs/harness/codebase-memory-bridge.md), the real v0.13.0 [pilot](docs/codebase-memory-pilot.md), the [Octocode comparison](docs/codebase-memory-octocode-comparison.md) and [upstream attestation verification](docs/cbm-upstream-verification.md); `impact`/`trace` remain Octocode-based.

### Optional Archify skill pack (v3.4.0)

Beyond the three docs-graph kinds, the full Archify experience comes from the
optional pinned skill pack: 10 diagram types (`architecture`, `workflow`,
`sequence`, `dataflow`, `lifecycle`, `erd`, `class`, `tree`, `timeline`,
`waterfall`), 8 presets (4 hand-drawn), explainers/one-page answers, Code
Analysis / Architecture Diagnosis (including Kotlin), Story decks + video, PR/MR
walkthroughs via `archify-pr`, offline direct edit, `.excalidraw`/`.pptx`
exports, 10 viewer locales and the optional `archify-action` CI drift guard.
The pack is off by default and installed only by an explicit operator command:

```bash
mygrace setup install --archify            # offline, pinned 3.4.0; add --dry-run to inspect
mygrace setup install --uninstall --archify
mygrace integrations status                # detects the pack; tested >=3.4 <4
```

Installing it copies the upstream `archify` and `archify-pr` skills into
`$DSH_HOME/skills/` and puts pin/legal metadata plus a `mygrace-archify`
update-check-disabled wrapper under `$DSH_HOME/archify-pack/`. Archify may GET
its update manifest on `finalize`/`deliver` unless
`ARCHIFY_UPDATE_CHECK_DISABLED=1` and may show a notice unless
`ARCHIFY_UPDATE_NOTICE_DISABLED=1`; the installed wrapper sets both. The core
skill catalog, CLI and MCP counts and trust semantics are unchanged; installing
the pack adds two external DSH skill directories (17 core + 2 Archify = 19 directories while installed). No network,
auto-install or auto-update is involved. Direct skill runs go through DSH shell
permissions and are **not** covered by `mygrace trust`; generated artifacts are
untrusted reference output, not verification evidence. Ask the DSH agent, for
example: "Use the archify skill to draw a sequence diagram of checkout
retries", "Use the archify skill to analyze this repository's architecture", or
"Use the archify skill to explain the changes in this PR" (`archify-pr`). See
the [Archify bridge](docs/harness/archify-bridge.md) for capabilities, license
preservation (Apache-2.0 + historical MIT), update-check opt-outs, Chrome limits
and non-goals.

## Skills (17, shared from `skills/mygrace/`)

| Skill | Purpose |
|---|---|
| `mygrace-init` | Bootstrap docs/ + AGENTS.md + config |
| `mygrace-plan` | Design modules/phases/verification; write entities + indexes |
| `mygrace-verification` | Design scenarios, log markers and evidence per module |
| `mygrace-execute` | Implement a phase step by step (current phase + module only) |
| `mygrace-multiagent-execute` | Parallel waves via DSH subagents (includes role prompts, merged from setup-subagents) |
| `mygrace-refactor` | Safe restructuring with atomic index updates |
| `mygrace-reviewer` | Integrity audit (scoped / wave / full) + index-refresh recovery (merged from refresh) |
| `mygrace-fix` | Debug: index → module → block |
| `mygrace-status` | Health report from indexes + lint summary |
| `mygrace-ask` | Q&A via lazy navigation |
| `mygrace-cli` | CLI/MCP reference + output budget (merged from token-budget) |
| `mygrace-explainer` | Methodology reference and honest metrics |
| `mygrace-grilling` | Relentless frontier-based interview before planning (also `grill-me` / `grill-with-docs`) |
| `mygrace-domain-modeling` | Glossary + sparse ADRs; terminology and boundaries |
| `mygrace-show-me` | Visual explanations: call/component/file trees, Mermaid, focused diffs, bounded HTML (user-invoked) |
| `mygrace-radar` | TrendRadar local intel: MCP-first with CLI fallback; dates/trends/RSS/stored web-search; explicit CLI-only live/crawl and install/update only on request |
| `mygrace-reach` | Agent-Reach live read-only search/read on social/video/community platforms; MCP-first with CLI fallback; login/setup/update stay outside MyGRACE |

`mygrace-grilling`, `mygrace-domain-modeling` and `mygrace-show-me` are adapted from MIT-licensed third-party skills; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Project configuration

`mygrace.config.json` is optional; `mygrace setup init` writes it so the layout is
visible and editable. Unknown keys are rejected with every problem listed at
once; defaults reproduce the classic layout.

| Key | Default | Used by |
|---|---|---|
| `sourceDirs` | `["src", "lib", "apps", "packages"]` | lint markup scan, doctor |
| `markupExts` | `.ts .js .mjs .cjs .tsx .jsx .py .go .java .rs .rb` | lint markup scan |
| `ignoreDirs` | `node_modules .git dist build out target vendor …` | every file walk |
| `indexCaps` | graph `100`, plan `50`, verification `80` | lint (errors above cap) |
| `sizeBudgets` | module `[30,80]`, phase `[50,200]`, verification `[20,60]` | lint (warnings outside) |
| `testRunner` | `"bun test"` | fallback when no `<module-checks>` is declared |
| `allowCommands` | `false` | trust model: project-wide command opt-in |
| `language` | `"typescript"` | generated docs and diagnostics |
| `lintProviders` | `[]` | optional trust-gated external scanners (ADR-11) |
| `guidancePacks` | `[]` | optional local/CLI guidance packs (ADR-12) |
| `integrations` | octocode/archify/MWG `auto`; capsules `enabled: false`; trendradar `enabled: auto`, `transport: stdio`, `installDir: null` (managed home folder auto-detected), ranges 6.12.x/4.2.x | optional external adapters, allowlisted routines, managed TrendRadar install and external TrendRadar MCP (ADR-9/10/18) |
| `trace` | requirement/phase gaps `info` | traceability-gap severity |

Semantics that matter when adapting MyGRACE to another layout:

- a list you set **replaces** the default entirely — `sourceDirs`,
  `markupExts` and `ignoreDirs` are not additive. A polyglot repository must
  enumerate every extension it uses (for example `[".ts", ".py", ".go"]`);
- `markupExts` also selects the comment dialect understood in markup checks
  (`//`, `#`, `--`, `/*`, `<!--`), so Python and Go sources are linted natively;
- `testRunner` is only the **fallback** used when a module has no canonical
  `<module-checks>` in its verification file;
- `language` is a label for generated docs and diagnostics, not a parser switch.

## Scaling past the index cap (sharded indexes)

`docs/graph-index.xml` is capped (`indexCaps.graph`, default 100 lines), which
makes a flat one-line-per-module index impractical beyond ~90 modules. Sharding
keeps the root small by replacing flat entries with references:

```xml
<!-- docs/graph-index.xml: 6 lines, any number of modules -->
<Shard href="modules/shard-core_logic.xml" count="7" />
<Shard href="modules/shard-entry_point.xml" count="1" />
```

```xml
<!-- docs/modules/shard-core_logic.xml -->
<ModuleShard project="MyProject" group="CORE_LOGIC" count="7">
  <M-COMMON NAME="Filesystem helpers" TYPE="CORE_LOGIC" STATUS="done" PATH="src/common.ts" DEPENDS="M-ERRORS" VERIFICATION_REF="V-M-COMMON" />
</ModuleShard>
```

The `href` is resolved relative to `docs/`, must stay inside `docs/` and end in
`.xml`. Shard files are **index shards**, not per-entity files: `module show`
still reads `docs/modules/M-XXX.xml` directly.

Generate shards deterministically:

```
mygrace inspect module shard [--group-by type|status|prefix] [--apply] [--path <root>] [--format text|json]
```

- **dry run is the default** — it prints the plan and writes nothing;
  combining `--apply` with `--dry-run` is a usage error (exit 2);
- `--apply` groups deterministically, writes `docs/modules/shard-<slug>.xml`,
  rewrites the root index atomically, keeps a timestamped backup under
  `.mygrace/backups/shard-<ISO>/`, removes stale generated shards (backed up
  first), and is idempotent — an unchanged plan prints "No changes";
- `module list`, `find`, `status`, `ci`, `test` and `verify` read the **union**
  of root + shard entries transparently; `module index` prints a shard summary.

Measured on the synthetic large-project fixture (150 modules in 3 shards):
`lint` ≈44 ms in-process, CLI `status` ≈137 ms, `module list` 150/150,
`runCiGate` 0 findings. This repository stays flat (44 modules) and keeps its
`0 errors / 0 warnings` result, so sharding is opt-in, not required.

## Multi-language projects

The markup/config layer is language-agnostic; a project opts in through
`mygrace.config.json` (see the replacement semantics above):

```json
{
  "sourceDirs": ["app", "lib"],
  "markupExts": [".py"],
  "ignoreDirs": ["node_modules", ".venv", "__pycache__"],
  "testRunner": "python3 -m pytest",
  "language": "python"
}
```

- `sourceDirs` overrides the default directory list **entirely** — an `app/`
  layout is scanned when configured, and nothing outside it is;
- `markupExts` replaces the default extension list; the configured comment
  dialect (`#` for Python, `//` for Go, `--` for SQL/Lua, `/*` and `<!--` for C
  and XML) is understood in `MODULE_CONTRACT` / block checks;
- `ignoreDirs` keeps virtualenvs/vendor trees out of walks;
- module `PATH` values may be non-TypeScript (for example `app/store.py`) and are
  resolved and reported like any other;
- `testRunner` is the fallback only when the canonical `<module-checks>` is
  absent; once commands are declared in verification files, those win (and stay
  trust-gated).

Python and Go fixtures live in `test/grace-language.test.ts`, and the CI
`language-matrix` job runs them against two Python versions.

## Measured context (tokenizer + line/byte model)

`scripts/measure-context.ts` now reports **real tokenizer counts** using the
third-party `gpt-tokenizer` 4.1.2 (`o200k_base`, GPT-4o/4.1/5 family) over the
exact read-set, alongside lines, bytes and the legacy `ceil(bytes/4)` estimate.
This is an **independent tokenizer library, run by the author** — not an
independent external evaluator and not host-reported agent usage. The
classic-GRACE baseline is still **synthesized** from the same index + entity
files; it is a model, not a real classic repository. Reproduce with
`bun run scripts/measure-context.ts --json`.

Checked-in demo project (3 modules, 2 phases):

| Operation | Classic lines | MyGRACE lines | Line reduction | Classic tokens | MyGRACE tokens | Token reduction |
|---|---|---|---|---|---|---|
| Status check (3 indexes) | 316 | 19 | 94% | 3,846 | 335 | 91% |
| Single module work | 110 | 43 | 61% | 1,188 | 543 | 54% |
| Phase execution | 116 | 64 | 45% | 1,691 | 943 | 44% |
| Full verification audit | 90 | 90 | 0% | 967 | 967 | 0% |

The same script runs a deterministic 12/50/200-module sweep: the index-first win
**grows with project size but saturates** (single-module token reduction 87% → 93%
→ 95%; phase execution 66% → 89% → 96%; status check 96% → 96% → 97%; full
verification audit stays 0% because reading everything is reading everything).
Measured token slope: +4.3 percentage points per 100 modules for single-module
work, +16.0 for phase execution. The 200-module point is a synthetic model, not a
benchmark of a real repository. The legacy bytes/4 estimate is still emitted for
continuity; on the 3-module demo it was optimistic by 2–3 points on the
single-module row (57% vs 54% real tokens), so the tokenizer figures are the
defensible ones.

Runtime view for agents: `mygrace context cost --path <project>` (byte/4 model,
no tokenizer dependency; labelled as an estimate).

## Project structure

```
docs/
  graph-index.xml          # module index (cap 100 lines) — read first
  plan-index.xml           # phase index (cap 50)
  verification-index.xml   # verification index (cap 80)
  modules/                 # one M-XXX.xml per module
  plans/                   # one Phase-N.xml per phase
  verification/            # one V-M-XXX.xml per module (<module-checks> canonical)
    PLAYBOOK.md, features/, scenarios/  # verify-kit (opt-in, setup init --verify-kit)
  freeze.json              # acceptance hashes (opt-in, phase freeze)
  decisions/, reviews/     # decision + cross-review ledgers (templates in README)
  operational-packets.xml  # execution-packet template (written by setup init)
  archive/                 # completed phases (remove their plan-index entry)
  requirements.xml, technology.xml
  diagrams/                # committed deterministic IRs (architecture/workflow/tree)
  scorecard.md, review-rules.md, guard-pilot.md, visuals/, adr/ADR-18-trendradar-external-integration.md  # evidence & process docs
mygrace.config.json        # layout/budgets/runner/allowCommands/integrations
AGENTS.md                  # agent instructions (auto-loaded by DSH)
src/                       # source with MODULE_CONTRACT + semantic blocks (grace-radar.ts = TrendRadar adapter)
```

Archiving a phase means moving `docs/plans/Phase-N.xml` to `docs/archive/`
**and removing its `plan-index.xml` entry** — otherwise lint reports an orphaned
index entry.

## Development

```bash
bun run typecheck               # tsc --noEmit (strict)
bun test                        # unit/integration tests (1235 tests / 55 files); use test:scoped for test/ only
bun run test:demo               # demo-store integration tests (18 tests / 3 files)
bun run test:integrations:trendradar  # optional real TrendRadar smoke (needs MYGRACE_TRENDRADAR_ROOT)
bun run lint:demo               # lint the checked-in demo (must be 0/0)
bun run validate:marketplace    # packaging/skills/version truth gate
bun run validate:skills         # skill frontmatter/catalog/CLI refs/generated DSH bundle
bun run validate:docs           # documented commands/flags/MCP names/counts vs code
bun run check:generated         # examples + DSH skills are in sync with sources
bun run diagram:check           # committed deterministic diagram IRs are current
bun run capsule:validate        # capsule definitions/schema/allowlist
bun run node:check              # build Node bundles, smoke-test CLI + MCP
bun run audit:prod              # production dependency audit (high+)
bun run sbom                    # deterministic CycloneDX production SBOM (dist/mygrace-sbom.cdx.json)
bun run sbom:check              # fail on SBOM drift (SBOM_DRIFT)
bun run pack:smoke              # pack + install the tarball in a temp dir, run the packaged CLI
bun run publish:dry             # release-artifact gate: pack, import completeness, offline install, CLI smoke
bun run release:check           # release:check == ci (what a tag must pass before publish)
bun run ci                      # all of the above (release gate)

# repo self-check (dogfooding): the project's own docs/ graph
# (44 modules, 13 phases, 44 verifications, 1235 tests / 55 files + 18 demo; PASS)
bun run src/grace.ts ci --path . --frozen
```

Contributor workflow, code conventions and release gates:
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## Release engineering and distribution

Distribution decision (2026-11-25): MyGRACE **is not published to npm**. It ships
as GitHub Releases with a packed tarball plus the source checkout. `@osovv` is a
third-party scope (the codebase this project started from) and is not used.

Tag-driven and CI-only: `.github/workflows/release.yml` runs on a `v*` tag (or
manually via workflow_dispatch for a gates-only run), executes
`bun run release:check` and `bun run publish:dry` (artifact packing, static
import completeness, offline install, packaged CLI smoke), refuses a tag that
does not match `package.json`, packs `mygrace-cli-<version>.tgz`, writes `SHA256SUMS`, attaches a GitHub
build-provenance attestation, uploads both as workflow artifacts and creates a
GitHub Release with generated notes. CI runs the same gates plus an OS matrix
(Ubuntu, Windows, macOS) and a production dependency audit.

- `bun run release:check` — the full gate: typecheck, production dependency
  audit, tests, demo lint, `mygrace ci` self-check, truth validators,
  diagram/capsule gates, pack-smoke.
- `bun run publish:dry` — packs the tarball, checks static import completeness,
  installs it offline and runs the packaged CLI. It is an artifact gate; it does
  not contact any registry.
- Local install stays from source or a packed tarball (see [Install](#install)).
  There is no npm publication step, no `NPM_TOKEN`, and no trusted-publisher
  configuration.

## Platform support

| Platform | Packaging | Status |
|---|---|---|
| **DeepSeek Harness** | `mygrace setup install` (skills + MCP row; optional LIVE status panel); `setup guard` (advisory/strict plugin); `setup hooks`; `setup ci` | ✅ primary, verified end-to-end; guard live pilot advisory decision in [`docs/guard-pilot.md`](docs/guard-pilot.md) |
| Claude Code / Gemini CLI / OpenCode | `plugins/*` | ⚠️ metadata stubs only — no context files shipped yet |
| Codex / Cursor / Windsurf / KiloCode / Copilot / Aider | `rules/*` instruction files | ⚠️ instruction files only (wire them into the tool yourself) |
| Qwen Code | `extensions/mygrace/` | ⚠️ legacy extension, not maintained; kept for reference |
| DSH bundle / LIVE sidebar card | `packages/mygrace-dsh`, `packages/mygrace-status-panel` | ⚠️ bundle is an unpublished preview; the status card is LIVE but opt-in/private and not exercised in a live GUI session |

## Documentation

- [`SECURITY.md`](SECURITY.md) — threat model, trust record, reporting a vulnerability
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — dev setup, conventions, release gates
- [`docs/function-matrix.md`](docs/function-matrix.md) — practical matrix: every CLI/MCP/skill/guardrail function, how to call it, how to work with it, human vs AI agent
- [`docs/architecture.md`](docs/architecture.md) — module graph, ADRs, enforcement table
- [`ROADMAP.md`](ROADMAP.md) — vision, ADRs, waves and release gates
- [`CHANGELOG.md`](CHANGELOG.md) — released and unreleased changes
- [`docs/guidance-packs.md`](docs/guidance-packs.md) — guidance-pack SPI, lockfile, signatures and registry provenance
- [`docs/adoption.md`](docs/adoption.md) — external validation/adoption kit and honest evidence policy
- [`AGENTS.md`](AGENTS.md) — the agent-facing instruction file (`setup init` writes it)

## License

MIT. Forked from [GRACE marketplace](https://github.com/osovv/grace-marketplace)
by osovv; the MyGRACE methodology was designed by Vladimir Ivanov. This repository
(`anyagixx/MyGrace_DS4pro`) is an independent derivative and is **not affiliated**
with the `@osovv` npm scope — the npm package is `mygrace-cli`.
([@turboplanner](https://t.me/turboplanner)).
