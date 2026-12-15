# ADR-17 — Verification readiness and adoption guard (Wave 17–20)

**Status:** accepted (Phase 0, 2026-12-15; planned v4.9.0–v4.12.0)

## Context

An evaluation of [`coder-xieshijie/dev-skills`](https://github.com/coder-xieshijie/dev-skills)
(commit `aaa962c`, MIT) identified three gaps in MyGRACE:

1. **Verification readiness:** `mygrace verify` executes declared commands and
   tracks test/coverage integrity, but gives an agent no project-local way to
   start the product in isolation, drive a user entry point, and preserve
   evidence. `setup init --from-code` maps source modules, not capabilities.
2. **Independent verification:** trust proves a human approved *commands*; it
   does not record who independently confirmed *results*. MyGRACE has no
   provenance for a verifier model/family and no frozen acceptance snapshot.
3. **Adoption:** prompts and skills are advisory. An agent can edit source files
   outside the module map and commit without running `mygrace ci`.

Two constraints shape the response:

- **Trust is unchanged.** `.mygrace/trust.json` is a human CLI checkpoint;
  MCP trust is read-only; `--allow-unsafe-commands` is CLI-only. Guardrails must
  never auto-trust, bypass policy, or claim to be a security sandbox.
- **MyGRACE stays host-agnostic.** The dev-skills workflow hard-requires two
  model families and a GitHub/GitLab PR bot; MyGRACE must work with one family
  and on any repository. We borrow artifact-level concepts, not the workflow
  shell.

## Decisions

### 1. Verification readiness layer (Wave 17, v4.9.0)

- Feature maps live under `docs/verification/features/<feature>/feature-map/`:
  entry points, numbered criteria (`<map>.<short>#<n>`), `Not covered`, links
  to `UC-XXX`, `M-XXX` and scenario scripts. A playbook lives at
  `docs/verification/PLAYBOOK.md`.
- Scenario scripts live under `docs/verification/scenarios/<map>/`; a
  project-local runner and adapters live in `scripts/mygrace-verify/` (CLI and
  HTTP first; optional Playwright page adapter). `setup init --from-code
  --verify-kit` generates the playbook, runner and skeletons; source/tests are
  never modified and existing files are not overwritten without `--force`.
- **One execution path:** the scenario runner is invoked as a trust-gated check
  inside `<module-checks>`; `mygrace verify`/`trust` remain the executors. No
  second verification engine, no parallel trust policy. `mygrace lint` validates
  map/criteria/scenario references; `mygrace trace` renders
  `UC → criterion → scenario → V-M → module`.
- Optional, backward-compatible V-M fields: `<blind-spots>` (each with a
  substitute check) and `<counterexamples>` (scenario, baseline expectation,
  evidence). They are warnings by default; `--require-counterexamples` may make
  them strict. Existing V-M files are unaffected.
- Evidence stays local (`.mygrace/evidence/<run-id>/`, gitignored); committed
  docs carry only conclusions and stable IDs. Runner records run id, commit,
  dirty-tree state, commands and results; `down` stops only processes it started.

### 2. Adoption guard (Wave 18, v4.10.0)

- A DSH Host plugin `mygrace-guard` (optional, profile-level) implements
  `off | advisory | strict`:
  - **strict** denies `edit`/`write` for files under `sourceDirs` that no module
    `PATH` covers; denies `git commit` while dirty until `mygrace ci`/`lint
    --strict` succeeds; denies `git push` while dirty until `mygrace verify`
    succeeds and trust exists. Advisory warns instead.
  - The prompt section (`ctx.systemPrompt.section`) gives a compact MyGRACE
    route. Guard state is derived from tool events, not custom session events.
  - Policy/config is user/profile-level; `mygrace.config.json` may declare
    `sourceDirs` but cannot disable a user's strict mode. `MYGRACE_GUARD_BYPASS=1`
    is a user escape hatch, logged to `.mygrace/audit.log`.
  - Guard never writes trust, never bypasses `--allow-unsafe-commands`, and is
    **workflow enforcement, not a sandbox**.
- Repository-level enforcement works for agents outside DSH:
  `mygrace setup hooks install` writes marked `pre-commit` (lint + `ci
  --changed`) and `pre-push` (trust-gated `verify --changed`) blocks; hooks use
  `git rev-parse --git-path hooks` and preserve existing hooks. Optional
  `mygrace setup ci install` writes a workflow running `mygrace ci` (no
  auto-trust; tests in CI require an explicit project decision).
- **No silent default change:** `advisory` first; strict for new projects only
  after a 2-week pilot meets: edit coverage ≥90%, gate pass ≥95%, bypass ≤5%,
  false positives ≤2%. Existing projects stay advisory unless opted in.

### 3. Independent evidence and freeze (Wave 19, v4.11.0)

- Extend `<evidence>` compatibly with optional `verifierModel`,
  `verifierFamily`, `verdict`, `head`; `--require-independent` is opt-in
  (default off) and reports honestly when no independent verifier exists.
- `mygrace freeze` records hashes of accepted `requirements`/verification/phase
  in a committed record (local `.mygrace` cache is not authoritative); `verify`
  warns on drift, `--refreeze` requires a written reason. Decision lists live in
  `docs/decisions/Phase-N.md` (or the PR) rather than inflating phase budgets.
- Cross-review uses two reviewers when a second family/CLI is available; a
  missing second family is reported, not faked. `mygrace-reviewer` adopts the
  five dev-skills review criteria and a findings ledger.

### 4. Agent quality gates (Wave 20, v4.12.0)

- `validate:skills` checks links/anchors/frontmatter/description/manual-call
  policy for `skills/`, `AGENTS.md` and generated DSH packages (adapted from
  dev-skills `agent-prompt-rules`/`check-links.mjs`).
- Multi-agent skills adopt stall-guard/round-limit/CI-watch ideas; no fake PASS.
- `show-me`/`diagram` borrow figure planning, source binding and layout
  pre-check; the full 53-file tech-diagram engine and Chrome requirement are not
  imported.

### 5. Compatibility and licensing

- All new XML fields, flags and artifacts are optional/additive; existing
  projects and CLI/MCP behavior remain valid. Breaking changes require a major
  release and `docs/migrations/`.
- `dev-skills` is MIT (Copyright © 2026 Xie Shijie) with its own
  `THIRD_PARTY_NOTICES.md` (mattpocock/skills, cathrynlavery/diagram-design).
  We adapt with attribution in `THIRD_PARTY_NOTICES.md`; no code is copied
  without the notice. Pin `aaa962c` in the notice.
- Rollout is incremental: Phase 0 → Wave 17 → 18 → 19 → 20; each release keeps
  `release:check`, `publish:dry`, `node:check`, docs validators and pack-smoke
  green.

## Phase 0 spike findings (DSH 0.3.0-rc.2)

- Verified in the installed DSH docs/source (`dsh-doc` references and packages):
  `ctx.systemPrompt.section({name, order, text, retirement})`;
  `ctx.tools.guard(exec => string | {reason, info} | undefined)` (synchronous,
  after pre-execute policy); `tools/pre-execute` waterfall returning
  `PreToolDecision` (`allow | deny | cancel | ask`); `tools/result` emit;
  `agent/inject` for next-step context; `agent/pre-step`; `ctx.workingDirectory.get(session)`.
- `packages/mygrace-guard/` contains a zero-dependency spike plugin with pure
  policy (`lib/policy.js`), Host wiring (`lib/index.js`) and 8 `node --test`
  cases (mapped/unmapped edits, docs/outside/non-project allow, bypass, git
  commit/push gating, gate-success reset, mock-ctx wiring).
- Installation spike: `DSH_HOME=<temp> dsh plugin --profile web add
  "$PWD/packages/mygrace-guard"` linked the package and
  `dsh --profile web --dump-config` composed the `mygrace-guard` row with
  `config.mode: advisory`. **Live tool-call gating under a booted DSH profile
  was not exercised**; that is a Wave 18 acceptance item (not assumed here).
- Limits of the spike: flat `graph-index.xml` only (no shards); dirty state is
  per session; no `agent/created` injection yet; no guard UI/status card.

## Open questions / risks

- Exact feature-map placement and size budget: `docs/verification/features/`
  vs a separate `docs/feature-maps/` index; decide in Wave 17 after a fixture.
- Freeze record format: committed phase attributes vs a small `docs/freeze.xml`;
  decide in Wave 19 with CI drift semantics.
- Independent verification depends on available model families/CLIs; must
  degrade to explicit "not independently verified", never fake PASS.
- External adoption remains 0 until real evaluators submit case studies; the
  guard/verification layers are not a substitute for external evidence.
