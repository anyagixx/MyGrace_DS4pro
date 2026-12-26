# Feature maturity and support tiers

MyGRACE is a young project. This page states plainly which surfaces are core,
which are optional, and which are experimental, so users can decide what to
depend on. It is the canonical tier list; `mygrace doctor` prints a summary row.

Last reviewed: **v4.32.1** (2026-12-27).

## Tiers

| Tier | Meaning | Change policy |
|---|---|---|
| **Core** | The enforced methodology: project map, lint/CI gate, trust-gated verification, traceability and onboarding. Covered by the self-governed test suite and release gates. | SemVer: breaking changes require a major release and a migration note (see `docs/migrations/`). |
| **Optional** | Supported features that are off by default or opt-in per project (for example TrendRadar, Oracles/Playwright verification templates, the status panel). They follow the same quality gates but may be limited by the environment (e.g. Node instead of Bun, a private panel package, external tools). | Additive/minor changes; documented limits are part of the contract. |
| **Experimental** | Available for evaluation, disabled by default where possible, and may change or be removed without a major release. Do not build critical workflows on them without pinning a version and reviewing updates. | No compatibility promise; changes are listed in `CHANGELOG.md`. |

## Core

- `mygrace lint`, `mygrace ci`, `mygrace next`, `mygrace status`
- `mygrace trust`, `mygrace verify`, `mygrace trace`, `mygrace impact`
- `mygrace module|phase|verification` scaffolding and status transitions
- `mygrace setup init` (including `--from-code` draft onboarding)
- `mygrace setup install` (Bun/TS default) and `mygrace setup doctor`
- `mygrace context packet|focus|cost`, `mygrace inspect ...`, `mygrace projects`
- `mygrace diagram` JSON/Mermaid IR and `--check`
- The MCP server's 23 tools, including the read-only trust check and
  the CLI-only unsafe-command override (see `SECURITY.md`)

## Optional (opt-in, supported)

| Surface | How it is enabled | Limits |
|---|---|---|
| **Node 22.6+ runtime** (`dist/grace.mjs`, `dist/grace-mcp.mjs`) | Release tarball includes `dist/`; source checkouts run `bun run build:node`; `setup install --node` writes the Node MCP row | Tested in CI on Node 26; package `bin` still runs the TS source under Bun. MCP over `dist/grace-mcp.mjs` launches `dist/grace.mjs` through `process.execPath`. |
| **Conceptual visuals** | `docs/visuals/review-and-guard.md` (Mermaid) | Explains guard/review/multi-agent flows; machine graph remains `mygrace diagram`. conceptual, not live evidence. |
| **`validate:skills`** | Repo script (CI + release gate) | Validates skill frontmatter/catalog counts/CLI references and generated DSH bundle sync; `docs/review-rules.md` and `grace-multiagent-execute` safety rules are process guidance, not runtime enforcement. |
| **Cross-review ledger** | `docs/reviews/README.md` + local `docs/reviews/<Phase>.md` | Records independent/cross-model review or honestly records `NOT PERFORMED` when no second family/human is available; hashed by `phase freeze`; `--frozen` flags `FREEZE_REVIEWS_DRIFT`. Not proof of who reviewed. |
| **`phase freeze` / `--frozen`** | Explicit command / opt-in flag; repo `check` now runs `--frozen` | Writes committed `docs/freeze.json` hashing requirements, all V-M files and `docs/decisions/<Phase>.md` + `docs/reviews/<Phase>.md`; `lint/ci --frozen` warns on missing freeze or drift. Phase-11 is frozen (2026-12-27 Europe/Moscow; UTC frozenAt in docs/freeze.json; Qwen4 static review, Octocode comparison, upstream CBM verification and test hardening; Phase-10 remains frozen); `--force` refreezes after review; drift is a discipline check, not an immutable ledger. |
| **Independent evidence flags** | `lint/ci --require-independent [--implementer-family <f>]` | Opt-in warnings for missing verifier provenance (`verifierModel`/`verifierFamily`/`verdict=pass`) and same-family verification; provenance is recorded metadata, not cryptographic proof. |
| **`setup guard stats`** | Local read of `.mygrace/audit.log` | Guard-side edit coverage/bypass/gate-clear counts (commit/push denials excluded from M1); no telemetry, cannot prove every commit ran a gate. Live pilot results in `docs/guard-pilot.md`. |
| **`setup ci install`** | Explicit command | Writes a marker-managed `.github/workflows/mygrace.yml` that downloads the pinned release tarball and runs trust-free `mygrace ci` from the Node bundle. Tests stay in your CI; `ci --tests` is never auto-enabled. Refuses unmanaged workflow unless `--force` (backup kept). |
| **`setup guard install`** | Explicit command (link into a DSH profile via `dsh plugin add`) | Advisory by default; strict opt-in. Live pilot (2026-12-15) verified advisory+strict in booted DSH sessions and trust-gated hooks; decision remains advisory (see `docs/guard-pilot.md`). Flat graph-index only; guards `edit`/`write` tools only. Workflow enforcement, **not a sandbox**; never records trust. Uses `dsh plugin`, no hand-edited profile. |
| **`setup hooks install`** | Explicit command | Managed `pre-commit` (`mygrace ci`) and `pre-push` (`ci` + trust-gated `verify --all`) hooks; review the generated commands, refuses unmanaged hooks unless `--force` (backup kept); hooks never record trust. |
| **`setup init --from-code --verify-kit`** | Explicit flag | Draft playbook + scenario runner; no fake maps/scenarios; review and trust the runner before MyGRACE executes it. |
| **`setup init --from-code`** | Explicit flag | Draft only; docs-only; never edits source/tests; requires review and `trust` before checks run. Python and JS/TS detection are conservative (npm/pnpm/yarn/bun, scripts.test or vitest/jest/mocha); modules without matched tests get planned placeholders. Go/Rust runners take packages, not files, so review commands manually. |
| **LIVE status panel** | `setup install --panel` (+ private `mygrace-status-panel` package) | Requires a package manager; browser card is opt-in; failures render a "not connected" line rather than breaking the GUI. |
| **pstack companion pack** | `setup install --pstack` (pinned MIT archive + single DSH bridge skill; ADR-20) | Opt-in, offline, no auto-update; 60 upstream skills stay out of the default DSH catalog; verification/formal generators follow `docs/harness/pstack-verification-bridge.md`; formal toolchains stay opt-in and are never auto-installed. |
| **Optional verification templates** (`M-ORACLES`) | Copy templates under `templates/verify-kit/oracles` (pinned `@tanstack/oracles@0.0.7` + Vitest/fast-check) and `templates/verify-kit/playwright` (project-local Playwright) into a project; bridge in `docs/harness/oracles-verification-bridge.md` | Opt-in only; never emitted by default; no core dependency/command/skill change; no auto-install or network fallback; review/trust checks; pilot evidence and limits in `docs/oracles-pilot.md` and `docs/playwright-pilot.md`. |
| **Release supply-chain assets** (`M-SUPPLY`) | `bun run sbom` / `bun run sbom:check`; release workflow generates and attaches `mygrace-sbom.cdx.json` with `SHA256SUMS` and GitHub provenance; all workflow Actions are pinned to 40-hex commit SHAs | Deterministic CycloneDX 1.5 production SBOM; no external signing/SBOM certification or third-party audit; GitHub attestation covers release assets only; action SHAs need review on updates. |
| **External integrations** (Octocode, Archify, Modern Web Guidance, optional dev-skills/DevOps-Security packs, optional codebase-memory-mcp read-only adapter) | `integrations` in `mygrace.config.json`; advisory detection; MWG opt-in as guidance pack/lint provider per [bridge](harness/modern-web-guidance-bridge.md); dev-skills/DevOps-Security full content via one router skill each per [packs bridge](harness/external-skill-packs.md), no auto-run; codebase-memory-mcp manual pinned binary only via [bridge](harness/codebase-memory-bridge.md), read-only CLI allowlist, no auto-install/index/hooks/daemon; full Archify 3.4.0 pack via explicit `mygrace setup install --archify` from the bundled pinned offline archive (see [bridge](harness/archify-bridge.md)) | Missing tools are non-fatal unless marked required; tested version ranges reported honestly; MyGRACE never auto-installs, and child env forces `DISABLE_TELEMETRY=1`/`DO_NOT_TRACK=1`; Archify direct skill runs use DSH shell permissions, are **not** covered by `mygrace trust`, may GET its update manifest on `finalize`/`deliver` unless `ARCHIFY_UPDATE_CHECK_DISABLED=1` (the installed wrapper sets it plus `ARCHIFY_UPDATE_NOTICE_DISABLED=1`), and need Chrome for finalize/visual review/Story video (CI smoke covers validate/deliver only); upstream network behavior is not audited. |
| **Lint providers** | `lintProviders` in config + trusted commands | Runs only when project commands are trusted; audited; warnings by default. |
| **Guidance packs** | `guidancePacks` in config | Retrieved text is untrusted reference; never executed or persisted automatically. |
| **Monorepo helpers** | `mygrace projects`, `inspect module shard` | Shards are dry-run first; `--apply` writes shard files + backup. |

## Experimental

| Surface | Default | Notes |
|---|---|---|
| **Capsules** (`mygrace capsule list/validate/qualify/run/continue`) | Disabled unless `integrations.capsules.enabled: true` | Allowlisted read-only routines; qualification is hash-pinned; no external capsule registry. |
| **Compiled standalone binaries** | Not shipped | Evaluated (`bun build --compile`): ~50 MB gzip for the CLI alone and ~100 MB paired with MCP per platform. Deferred as release bloat; use the Node bundles for a no-Bun runtime. |

## What "experimental" does not mean

Experimental code is not untested: it passes the same lint, CI and release gates
when enabled. It means the **contract may change** and it is not recommended as
the only path for a production workflow.

## Support

See `SUPPORT.md`. In short: best-effort community support through GitHub
issues, no SLA, 4.x receives fixes; security reports follow `SECURITY.md`. The
project currently has a single maintainer; see `MAINTAINERS.md` for the bus
factor policy and how to become a reviewer.

## External validation status

As of v4.32.0 there is **no external production user and no independent dynamic audit/pen-test**; a static cross-family review is recorded (see docs/reviews/Phase-10-qwen4-independent-review.md).
Internal measurements, the `pallets/click` author-run evaluation and the
tokenizer-library measurement are not market validation; see
`docs/adoption-kit.md` for the protocol and what would count as external
evidence.
