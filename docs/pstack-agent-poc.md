# pstack Phase 2 productization + Agent Teams pilot

**Date:** 2026-12-17 (after v4.22.0)  
**ADR:** [ADR-20](adr/ADR-20-pstack-optional-companion-pack.md)  
**Related:** [pstack PoC](pstack-poc.md), [code-writing pilot](pstack-code-poc.md), [DSH adapter](harness/pstack-dsh.md)

## Outcome

Phase 2 is implemented and verified:

- **Productized opt-in installer:** `mygrace setup install --pstack` extracts the
  pinned pstack 0.15.51 pack archive to `$DSH_HOME/pstack-pack` and installs the
  single bridge skill to `$DSH_HOME/skills/pstack` with the pack path rewritten
  for the selected DSH home. It is off by default; core 17 skills, MCP tools and
  trust semantics are unchanged.
- **Agent Teams code pilot:** two parallel DSH workers (source and tests, disjoint
  files) fixed a real residual status-panel issue found by the earlier pstack
  investigation: `selectActiveSessionCwd` gave up when the first retained
  main-view row had no directory instead of checking other retained rows. DSH
  0.3.0 can briefly retain two `mainView` rows during `replaceMain`.
- **Human trust-gated verification:** after the human ran `mygrace trust`,
  `mygrace verify --module M-INSTALL --path .` passed with authorization
  `{via: "trust", trusted: true}` and summary `{total: 1, ok: 1, failed: 0}`.
  No trust was recorded by the agent.

## 1. Productized installer

### What changed

- `src/grace-install.ts`: `--pstack` option; `installPstack`/`uninstallPstack`;
  pack archive staging/extraction, path-rewritten bridge, idempotent reinstall,
  dry-run, unmanaged/different-pin refusal, managed uninstall.
- `packages/pstack-pack/`: pinned `assets/pstack-0.15.51.tgz` (3,287,261 bytes),
  `PACK_MANIFEST.json`, `README.md`, `LICENSE` (MIT, Copyright 2026 Lauren Tan).
  Archive SHA-256: phase 2 snapshot `37e57264…a9fde`; the current archive in `packages/pstack-pack/README.md` includes the verification bridge and supersedes that snapshot.
  The archive contains the full upstream pack, `DSH_ADAPTER.md` and
  `PSTACK_PIN.json`.
- `skills/pstack/SKILL.md`: bridge now documents `setup install --pstack` and
  path rewriting; the repo bridge remains the single installed launcher.
- `package.json`: `files` includes `skills/pstack` and `packages/pstack-pack`.
- `M-INSTALL` + `V-M-INSTALL` docs/scenarios, UC-013, Phase-5 `step-28`;
  `README.md`, `AGENTS.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, ADR-20,
  DSH adapter and pack README/manifest updated.
- `test/grace-install.test.ts`: four installer tests (pinned extraction/pin/
  adapter/license, bridge rewrite, core-skill coexistence, idempotency,
  uninstall, dry-run, unmanaged refusal). Installer/panel suites: **138 pass**
  before the Agent Teams test additions; typecheck and `pack:smoke` passed.
- Real DSH profile was migrated with `mygrace setup install --pstack --profile web`:
  existing pinned pack accepted, bridge rewritten to
  `/home/truffle/.dsh/pstack-pack`; MCP row already present.

### Deliberate boundaries

- No core skill changes or counts; no new CLI command or MCP tool; no new
  `M-PSTACK` module — the installer extends `M-INSTALL`.
- No network, no auto-update, no auto-install beyond the explicit flag.
- Existing unmanaged/differently pinned pack directories are not overwritten.
- `--uninstall` alone leaves the optional pstack pack alone; use
  `--uninstall --pstack` to remove both managed paths.
- Extraction uses system `tar`; installer tests are POSIX-only (skipped on
  win32), consistent with the managed TrendRadar installer. Windows manual
  verification remains open if that platform becomes a target.
- The release tarball grows by the compressed archive (~3.2 MB); the full pack is
  outside the default DSH skill catalog.

## 2. Agent Teams code pilot

**Scratch workspace:** `/tmp/pstack-agent-poc` (copy of the current MyGRACE repo;
no commits or edits to the main repo during the pilot).  
**Shared tasks:** `task-28` (source, owner `pstack-agent-source`) and `task-29`
(tests, owner `pstack-agent-tests`), both claimed and completed via the shared
task board.

### Task

Fix `selectActiveSessionCwd` in
`packages/mygrace-status-panel/lib/client.js`: scan every retained main-view row
(`retainedBy.mainView > 0`) in `Object.keys(byId)` order, skip rows without a
directory, return the first defined `sessionDirectoryOf(state, id)`; return
`undefined` only if no retained row has a directory. Another worker added four
tests in `test/grace-panel.test.ts` for the scan-past case, `Object.keys` order,
`mainView: 0` exclusion and all-directory-less rows. Neither worker edited the
other's file, docs or trust.

### pstack guidance actually read

- Source worker: bridge `pstack` via DSH skill, DSH adapter, `poteto-mode/SKILL.md`,
  `playbooks/bug-fix.md`, `principle-laziness-protocol`,
  `principle-fix-root-causes`, `principle-prove-it-works`.
- Test worker: bridge `pstack`, DSH adapter,
  `principle-test-behavior-not-implementation`.
- No Cursor `.cursor` writes, model slugs, Automations/Bugbot/cloud/PR tooling
  or `cursor-team-kit` steps were used. Feature/bug-fix commit/PR/staging steps
  were skipped because the pilot was no-commit and not a git repo.

### Evidence

- Failing-first behavior (tests landed while source still had the old early
  return): `bun test test/grace-panel.test.ts` → **81 pass / 1 fail**, with
  `Expected: "/work/beta"` / `Received: undefined` at
  `test/grace-panel.test.ts:1285`.
- Post-fix (workers): **82 pass / 0 fail, 337 expect() calls**; `node --check`
  passed; `mygrace lint --strict` → 0 errors/0 warnings; `mygrace ci` trust-free
  PASS.
- Source change is minimal: only the main-view branch computes the directory and
  continues the loop when it is undefined; existing precedence is unchanged.
- After integration into the main repo, the controller re-ran
  `bun test test/grace-panel.test.ts` (82 pass), lint (0/0), and trust-gated
  `mygrace verify --module M-INSTALL` (1/1 ok, authorization `trust`).

## 3. Findings and follow-ups

- **Panel module (resolved in Phase 3):** `packages/mygrace-status-panel` was
  covered only indirectly via `M-INSTALL`/`V-M-INSTALL`/UC-012 during this pilot.
  Phase 3 adds first-class `M-PANEL` + `V-M-PANEL`; see `docs/pstack-phase3.md`.
- **Verification scenario specificity:** the multi-main-view fix is covered by
  tests and passes `V-M-INSTALL`, but no new V-M scenario was added after the
  trust checkpoint (adding one would require another human trust cycle). The
  V-M notes/scenarios could be extended with the next verified change.
- **Verification bridge still future:** mapping pstack verification generators
  directly into MyGRACE PLAYBOOK/feature maps/`V-M-*` and formal/statechart
  opt-in remain Phase 3. This phase exercised only the launcher/installer and a
  delegated bug-fix scenario.
- **Provider option deferred:** the installed bridge + pinned archive works and
  keeps the core package self-contained; a separate DSH provider package remains
  a possible later replacement.
- **Trust:** human `mygrace trust` is required after productization docs changed
  trust-covered files; the agent never recorded trust. The trust-gated verify
  above was run after the human checkpoint.
