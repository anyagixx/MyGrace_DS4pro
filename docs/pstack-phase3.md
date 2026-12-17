# pstack Phase 3 — verification bridge, panel module and DSH profile MCP row

**Date:** 2026-12-17 (after v4.22.0/Phase 2)  
**ADR:** [ADR-20](adr/ADR-20-pstack-optional-companion-pack.md)  
**Related:** [Phase 2 report](pstack-agent-poc.md), [verification bridge](harness/pstack-verification-bridge.md), [DSH adapter](harness/pstack-dsh.md)

## Scope completed

This follow-up implements the approved Phase 3 items:

1. **pstack verification bridge** and formal/`statechart` opt-in mapping.
2. **First-class `M-PANEL` module + `V-M-PANEL` verification entry** for the LIVE
   status panel, including the multi-main-view fix/tests from the Agent Teams
   pilot.
3. **DSH profile MCP row** pointed at the current repository copy, with backup
   and a restart reminder.

No core CLI command, MCP tool, core skill count or installer behavior was
changed in this follow-up. The pinned pstack archive was refreshed to carry the
verification bridge document.

## 1. Verification bridge and formal opt-in

- `docs/harness/pstack-verification-bridge.md` maps pstack's
  `create-verification-skill` / `maintain-verification-skill` outputs into the
  existing MyGRACE verification kit:
  - project-local `.cursor/skills/verify-<app>/` → `docs/verification/PLAYBOOK.md`;
  - feature files → `docs/verification/features/README.md` +
    `docs/verification/features/<feature>/feature-map/<map>.md` in the required
    MyGRACE map format (criteria, scenario links, `## Not covered`);
  - harness/helper scripts → `docs/verification/scenarios/<map>/` using
    `_kit.mjs`;
  - evidence → `.mygrace/evidence/<run-id>/` (gitignored);
  - runner → `scripts/mygrace-verify/verify.mjs`, wired through reviewed
    `<module-checks>` and the human trust cycle;
  - pstack maintenance outcomes clean/changed/blocked, with read-only source
    readers, live-pass invariants and no product-code edits during maintenance.
- Formal verification and `statechart` remain **opt-in only**:
  - no `.cursor` skill/rules; record target/property/bounds/tool/version/command/
    coverage/sync commit in `docs/verification/formal/<area>/README.md` if the
    user opts in;
  - never install Java/TLC/Lean/mise or trigger network/formal runs
    automatically; formal checks are evidence, not a default gate; charts go to
    scratch, not the repo.
- The guide is shipped in the pinned pack as `PSTACK_VERIFICATION_BRIDGE.md` and
  referenced from `skills/pstack/SKILL.md`, the DSH adapter and the pack bridge
  documentation. The pack archive was rebuilt and installed; current SHA-256:
  `43ec7802b44975693aeeb77b3a7174b2712b88448d0ec35b33bfc99f0c9d657f`
  (3,290,104 bytes; hash refreshed in v4.23.0 with the executed-status bridge document). A repository-wide `*.tgz` ignore accidentally excluded the
  Phase 2 archive from git; Phase 3 adds
  `!packages/pstack-pack/assets/*.tgz` and tracks the current archive so fresh
  checkouts/CI releases contain it.
- **Status honesty:** the bridge is delivered as an adapter/bridge guide; an
  end-to-end pstack verification-generator pilot and an actual formal/statechart
  run have not yet been executed. Default formal toolchains remain uninstalled.

## 2. First-class status panel module

- Added `M-PANEL` to `docs/graph-index.xml` with PATH
  `packages/mygrace-status-panel/lib/client.js` (impact's directory-prefix rule
  maps sibling `lib/index.js` and `lib/status-payload.js` to the module).
- Added `docs/modules/M-PANEL.xml` and `docs/verification/V-M-PANEL.xml`;
  `V-M-PANEL` declares `bun test test/grace-panel.test.ts` as its canonical
  check and scenarios for active-session selection, stale/error handling,
  multi-main-view scanning, `mainView: 0` exclusion/all-directory-less behavior
  and host/payload safety.
- Linked UC-012 to `M-PANEL`; added Phase-5 `step-29`; updated
  `docs/plan-index.xml`; verification index now includes `V-M-PANEL`.
- Updated repository counts in README/architecture/scorecard:
  **37 modules, 37 verifications, 913 tests / 46 files**;
  full suite independently run: **913 pass / 0 fail, 5597 expect() calls**.
- The previous Agent Teams pilot's finding (panel covered only indirectly) is
  resolved; `M-INSTALL` remains the installer/route-wiring owner.

## 3. DSH profile MCP row

- Updated `/home/truffle/.dsh/profiles/web/cordis.patch.yml` managed MCP row
  `mcp-mygrace` from `/home/truffle/mygrace/src/grace-mcp.ts` (old v4.21 clone)
  to `/home/truffle/Downloads/MyGrace_DS4pro-main/src/grace-mcp.ts`.
- Wrote timestamped backup:
  `/home/truffle/.dsh/profiles/web/cordis.patch.yml.bak-mcp-path-20261217`.
- No repo file changed for this step. A DSH session/process restart is required
  to load the new MCP row; this session was not restarted by the agent.
- Note: the profile manifest still has a separate `mygrace-guard` dependency
  linked to the old `/home/truffle/mygrace` clone; that was not part of the
  approved MCP-row change.

## 4. Verification and trust

- Human trust checkpoint: `mygrace trust` run by the user after reviewing the
  new M-PANEL command; agent never recorded trust.
- `mygrace trust --check` → current.
- Trust-gated verify:
  - `mygrace verify --module M-PANEL --path .` → **1/1 ok, 0 failed**,
    authorization `{via: "trust", trusted: true}`, command
    `bun test test/grace-panel.test.ts`.
  - `mygrace verify --module M-INSTALL --path .` → **1/1 ok, 0 failed**,
    authorization `{via: "trust", trusted: true}`, command
    `bun test test/grace-install.test.ts test/grace-install-e2e.test.ts test/grace-panel.test.ts`.
- `mygrace lint --strict`, `bun run validate:docs`, `bun run validate:skills`,
  `bun run typecheck`, `bun run pack:smoke` → PASS.
- Installer/pack test confirms the archive contains `DSH_ADAPTER.md`,
  `PSTACK_VERIFICATION_BRIDGE.md`, `PSTACK_PIN.json` and upstream LICENSE.

## 5. Remaining

- End-to-end pstack verification-generator pilot and formal/statechart opt-in
  exercise (requires user opt-in and tool availability/network).
- DSH session restart to activate the corrected MCP row; current session may
  still show tools from the previous MCP process.
- Windows `tar` extraction remains unverified (installer tests are POSIX-only).
- No release/tag was cut for Phases 2–3; changes are committed on `main` with
  version 4.22.0 and `[Unreleased]` CHANGELOG entries.
