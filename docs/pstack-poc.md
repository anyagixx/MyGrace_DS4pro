# pstack PoC in DeepSeek Harness / MyGRACE

**Date:** 2026-12-17 (after v4.22.0)  
**Decision record:** [ADR-20](adr/ADR-20-pstack-optional-companion-pack.md)  
**Adapter:** [docs/harness/pstack-dsh.md](harness/pstack-dsh.md)  
**Bridge skill:** [skills/pstack/SKILL.md](../skills/pstack/SKILL.md)

## Verdict

**PoC succeeded for the read-only investigation use case.** pstack can be loaded
from DSH through one optional bridge skill while MyGRACE remains the system of
record. The full upstream pack is installed outside the repo; only the bridge is
registered in DSH. No MyGRACE core skill, CLI, MCP tool, module or verification
entry was changed.

**Conditional go for Phase 2** (optional productization): package the pack as a
separate opt-in provider/installer and add the verification bridge. Do not
integrate pstack into core `skills/mygrace/grace-*`.

## Installed artifacts

| Artifact | Location |
|---|---|
| pstack pack | `/home/truffle/.dsh/pstack-pack/` (full snapshot, 60 skills) |
| Pack pin | `/home/truffle/.dsh/pstack-pack/PSTACK_PIN.json` |
| Upstream license | `/home/truffle/.dsh/pstack-pack/LICENSE` (MIT, Copyright 2026 Lauren Tan) |
| MyGRACE adapter copy | `/home/truffle/.dsh/pstack-pack/DSH_ADAPTER.md` |
| Bridge skill | `/home/truffle/.dsh/skills/pstack/SKILL.md` (`name: pstack`) |
| Repo bridge source | `skills/pstack/SKILL.md` |
| Repo adapter | `docs/harness/pstack-dsh.md` |
| Repo ADR | `docs/adr/ADR-20-pstack-optional-companion-pack.md` |

Pin: pstack **0.15.51**, upstream `cursor/plugins` commit
`52d0bb07a1618e8b5e097efa206f5f5352ae5898` (2026-12-16). No auto-update; no
vendoring into the MyGRACE package.

Install performed for the PoC (from a local clone of `cursor/plugins`):

```bash
cp -a /tmp/cursor-plugins/pstack ~/.dsh/pstack-pack
cp docs/harness/pstack-dsh.md ~/.dsh/pstack-pack/DSH_ADAPTER.md
# PSTACK_PIN.json records version/commit/license/install metadata
mkdir -p ~/.dsh/skills/pstack
cp skills/pstack/SKILL.md ~/.dsh/skills/pstack/SKILL.md
```

Rollback: remove `~/.dsh/skills/pstack` and `~/.dsh/pstack-pack`; remove the
repo bridge/ADR/adapter if desired. No core file or trust record is involved.

## PoC task (one read-only run)

The bridge was loaded via the DSH `skill` tool and a subagent ran the pstack
`poteto-mode` workflow with its `investigation` playbook:

> How does `mygrace-status-panel` choose the active workspace/worktree project
> in v4.22.0, and which remaining cases can still show a stale or wrong project?
> Include the client selection, host `?path=` resolution, fallback path, and
> residual stale/error edge cases; distinguish code/test-proven behavior from
> inference.

Method notes from the run:

- **pstack read/used:** `poteto-mode/SKILL.md`, `playbooks/investigation.md`,
  `unslop/SKILL.md`; bridge skill and DSH adapter. No `principle-*` leaf was
  loaded or cited as applied.
- **MyGRACE navigation:** `mygrace-ask` lazy path (`graph-index.xml` → UC-012 →
  `M-INSTALL`/`V-M-INSTALL` → panel sources/tests).
- **DSH tools:** `skill`, `read`, `grep`, `glob`, read-only `bash`, `todo_write`.
  No file modifications, commits, project tests/gates or model panels.
- **Skipped Cursor-only steps:** Cursor Automations, Bugbot, cloud agents,
  `/loop`, `cursor-team-kit` (`/deslop`, `control-ui`, `control-cli`); Cursor
  model slugs and `~/.cursor/rules/pstack-models.mdc`; `Task`/`poteto-agent`
  delegation, `worker.md` kickoff, `why` (mechanism question, not motivation),
  `architect`/`arena`/`interrogate`/`swarm`, `show-me-your-work`. The main
  investigation was a single agent; multi-model panels and reasoning budgets
  were not exercised.

## Investigation result (summary)

The full report is preserved by the run; key findings:

- **Client selection:** the LIVE card reads the DSH root standard prop
  `useSessions`, selects the `byId` row with `retainedBy.mainView > 0`, and
  resolves its directory with DSH's `selectSessionDirectory` priority:
  `projectionsBySession[id].values.workingDirectory` → summary
  `projectionValues.workingDirectory` → `Summary.cwd`. It encodes that cwd as
  `api/mygrace.status?path=<cwd>`; if unavailable, it uses the plain route.
- **Host resolution:** an explicit `?path=` must be an absolute existing
  directory; the host walks up to the nearest `docs/graph-index.xml` and reports
  errors without falling back. Without `?path=`, the fallback order is
  `MYGRACE_PROJECT_ROOT` → remembered MCP project (`~/.mygrace/active-project`) →
  newest DSH session projection cache → cwd walk-up. Only `?path=` and cwd
  walk-up accept a subdirectory.
- **Stale-response protection:** on URL/workspace change the client clears prior
  payload, aborts the old request and ignores late responses by generation.
  Switching workspace/worktree is covered by tests.

### Residual cases found

| Case | Effect | Evidence |
|---|---|---|
| No active cwd / no `useSessions` / missing projection | Plain route; host may show remembered MCP project or an unrelated newest session. Main stale-project path. | Code + tests for fallback route; host fallback behavior is code-only. |
| Session fallback ignores active session | Chooses newest cache by mtime; `identity.cwd` is the immutable initial cwd, so it does not follow `workspace-root/change`/worktree moves. | DSH source + panel code; no dedicated panel test for worktree move. |
| Workspace/worktree without its own marker | Walk-up resolves to the nearest enclosing MyGRACE project (may be the parent project) instead of erroring. | Code/test for subdirectory; worktree case inferred and documented. |
| Empty/whitespace `?path=` | Treated as absent and silently falls back; invalid non-empty paths error without fallback. | Code; empty-param case not tested. |
| Snapshot/startup lag | Before session projection hydrates, first fetch can use plain route and briefly show fallback project; later URL change refetches. | Inferred from React/host lifecycle; no live test. |
| Multiple `mainView` rows | First `Object.keys(byId)` row wins; if it has no directory, other rows are not tried. DSH 0.3.0 may briefly retain two rows during `replaceMain`. | Code + DSH source; no test. |

**Phase 2 update:** the Agent Teams pilot fixed the multiple-main-view case
(`selectActiveSessionCwd` now scans retained rows and skips directory-less
ones); see [docs/pstack-agent-poc.md](pstack-agent-poc.md). The table above
records the pre-fix PoC finding.
| Symlinks / non-local execution | `findRootAtOrAbove` uses lexical `resolve`, not `realpath`; non-local execution hosts are not followed (local projection shown). | Code/inference; documented limit. |
| Error label | On `{ok:false}` payload is cleared; label/title use active cwd, so a workspace name may appear beside "not connected" even though no project exists there. | Code; not data spoofing, but potentially confusing. |

## Findings about MyGRACE/DSH

- `docs/architecture.md` §3.6 still described the pre-v4.22.0 panel resolution;
  fixed during the PoC. The panel README now states the fallback/worktree limits
  more precisely and notes DSH 0.2.x/0.3.0-rc.2 source verification.
- `packages/mygrace-status-panel` has no dedicated module in
  `docs/graph-index.xml`; it is covered indirectly by `M-INSTALL` /
  `V-M-INSTALL` / UC-012 (a future refactor could add a dedicated status-panel
  module, but that is outside this PoC).
- README/CHANGELOG wording "no longer follows a globally remembered project"
  is conditional: the fix holds while the client passes `?path=`; without an
  active cwd the old fallback remains. The panel README documents this limit.
- Live GUI was not exercised in CI; the user confirmed the panel works after a
  DSH session restart on 2026-12-17. The PoC's evidence is source/tests plus
  that confirmation, not a browser automation run.

## Adapter gaps / not exercised

- DSH has no Cursor agent registry or `poteto-agent` subagent type; mapping to
  DSH subagents/Agent Teams is documented but was not exercised in this
  read-only run.
- `cursor-team-kit` is a separate plugin and is absent; `/deslop`, `control-ui`,
  `control-cli` were skipped. pstack's own `poteto-mode` references them.
- Cursor automations/Bugbot/cloud agents and Cursor model routing are skipped or
  mapped; multi-model panels, reasoning budgets, `Task` fan-out and
  `show-me-your-work` were not tested.
- pstack scripts (`watch-pr`, `statechart` TLA+/Lean toolchains) were not run.
- The bridge intentionally hides the 60 pstack skills from the DSH catalog
  during the PoC; only the `pstack` launcher is exposed. Catalog overhead is
  therefore low, but skill names/paths must be loaded explicitly.
- The pack is external under `~/.dsh`; this is not yet a portable/installable
  MyGRACE feature. Phase 2 should package it as `dsh-skill-pstack` / an explicit
  setup flag, not core skills.

## Next steps (if productized)

1. Decide full pack vs curated `pstack-core` after running one code-writing
   playbook; keep the bridge architecture if full pack stays external.
2. Productize as a separate opt-in provider/package with a pinned upstream
   snapshot, explicit install/uninstall/dry-run, license/THIRD_PARTY_NOTICES,
   and no auto-update.
3. Add verification bridge: `create-verification-skill`/
   `maintain-verification-skill` → MyGRACE PLAYBOOK/features/scenarios/V-M;
   formal verification/statechart only as an opt-in provider.
4. Optionally contribute a DSH harness adapter upstream to `cursor/plugins`
   (mirroring the Claude Code adapter), while keeping MyGRACE-specific
   verification/index rules in this repo.
