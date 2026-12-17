# pstack companion pack (pinned archive)

This directory carries the pinned third-party **pstack** pack distributed
optionally by MyGRACE. It is not enabled by default and does not change the
MyGRACE core skill set (17 `mygrace-*` skills).

| Field | Value |
|---|---|
| Upstream | [cursor/plugins/pstack](https://github.com/cursor/plugins/tree/main/pstack) |
| Version | `0.15.51` |
| Upstream commit | `52d0bb07a1618e8b5e097efa206f5f5352ae5898` (2026-12-16) |
| License | MIT, Copyright (c) 2026 Lauren Tan |
| Archive | `assets/pstack-0.15.51.tgz` |
| Archive SHA-256 | `9d7c0005b9fc01a2934e2ad7e75a1436c8d044ace542b325a62c35ac83d14023` |
| Archive size | 3,290,104 bytes (approx. 3.2 MB) |
| Payload | full pinned `pstack/` tree (60 skills, playbooks, references, scripts, agents, automations, docs), plus `DSH_ADAPTER.md`, `PSTACK_VERIFICATION_BRIDGE.md` and `PSTACK_PIN.json` at its root |

The archive is extracted by `mygrace setup install --pstack` into
`$DSH_HOME/pstack-pack/`; the bridge skill from `skills/pstack/SKILL.md` is
installed to `$DSH_HOME/skills/pstack/`. Upstream license/attribution are kept
in the archive and in `THIRD_PARTY_NOTICES.md`. MyGRACE does not auto-install,
auto-update or auto-enable pstack; the pack is opt-in and pinned.

The MyGRACE-written adapter and bridge are separate from upstream pstack and
map its Cursor-first workflow onto DSH/MyGRACE indexes, contracts, trust,
verification and Agent Teams.

See [ADR-20](../../docs/adr/ADR-20-pstack-optional-companion-pack.md) and the
[DSH adapter](../../docs/harness/pstack-dsh.md). Remove with
`mygrace setup install --uninstall --pstack` (or delete
`$DSH_HOME/pstack-pack` and `$DSH_HOME/skills/pstack`).
