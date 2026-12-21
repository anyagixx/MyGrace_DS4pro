# External skill packs — optional dev-skills and DevOps-Security knowledge packs

MyGRACE bundles the **full upstream content** of two optional MIT-licensed skill
collections as offline archives under `packages/skill-packs/assets/`. They are
off by default, installed only by an explicit operator command, and exposed to
DSH through **one router skill each** instead of registering every upstream
skill in the catalog. MyGRACE never auto-installs, auto-updates or auto-runs
them, and its own indexes, verification, CLI, MCP surface and trust model are
unchanged.

See also [cross-family review](cross-family-review.md), the
[security self-audit](../security-self-audit.md),
[`SECURITY.md`](../../SECURITY.md) and the pinned manifest
[`PACKS_PIN.json`](../../packages/skill-packs/PACKS_PIN.json).

## What is bundled (verified 2026-12-21)

| Pack | Upstream pin | License | Bundled content | Upstream checks | Stated requirements |
|---|---|---|---|---|---|
| **dev-skills** | [coder-xieshijie/dev-skills](https://github.com/coder-xieshijie/dev-skills) v0.25.0, commit `aaa962ce1f4c89859f6970b23edf5bbf9c57a015` (2026-12-09) | MIT, Copyright (c) 2026 Xie Shijie | 10 `SKILL.md` files plus `docs/`, `scripts/`, `diagrams/`, `LICENSE` and `THIRD_PARTY_NOTICES.md`; archive `dev-skills-pack-0.25.0.tgz`, SHA-256 `403a51e5cc5556ae2a5cf3a0beec4813ce383bc0091c1acb5fbeb30b769208ab` | Yes: `.github/workflows/check.yml`, link/anchor checks and Node script tests | Two model families, Node 24, git, `gh` or `glab` for the full workflow; upstream tested end-to-end only in Claude Code and Codex |
| **DevOps-Security** | [BagelHole/DevOps-Security-Agent-Skills](https://github.com/BagelHole/DevOps-Security-Agent-Skills) v2.0.0, commit `0365f57a079b1332f95cf26e31dd2d5332a8399f` (last upstream push 2026-05-22) | MIT, Copyright (c) 2026 Toby Miller | 163 `SKILL.md` files plus `LICENSE`; archive `devops-security-pack-2.0.0.tgz`, SHA-256 `514f0c274eb10b89fbc1ac058f804d8a441b655617085af4c9bced331dec8031` | None at the pinned commit: no upstream CI or test suite | Agent Skills format; README advertises "160+ production-ready skills" (actual count: 163) |

- **dev-skills** ships nine skill directories plus its `verify-skill` template:
  `repo-readiness` (including `assets/verify-skill/SKILL.md`), `core-grill`,
  `core-spec`, `deliver`, `cross-review`, `review-rules`, `agent-prompt-rules`,
  `explain-as-fool` and `tech-diagram`. Its own
  `THIRD_PARTY_NOTICES.md` credits `mattpocock/skills` and
  `cathrynlavery/diagram-design`; those notices are preserved in the pack.
- **DevOps-Security** contains 163 skill directories across `devops/`,
  `security/`, `infrastructure/` and `compliance/`; **29** of them include
  `scripts/`, `references/` or `assets/`, while the rest are single reference
  documents. "Production-ready" is an upstream author claim, not a MyGRACE
  verification result.

## Why full content but only two router skills

Registering all 173 upstream `SKILL.md` files as DSH skills would inject 173
descriptions into the skill catalog every session, consume the description
budget and add matching noise. MyGRACE therefore keeps the full upstream trees
on disk and ships only:

- [`skills/dev-skills/SKILL.md`](../../skills/dev-skills/SKILL.md) — router for
  the dev-skills workflow pack;
- [`skills/devops-security/SKILL.md`](../../skills/devops-security/SKILL.md) —
  router for the DevOps-Security knowledge pack.

The routers tell the agent to read the pack README/catalog, pick the relevant
`SKILL.md` on demand and read only that skill's references/assets. Core MyGRACE
skills stay at 17; installing both optional packs adds two external DSH skills
(19 directories while installed), with no CLI command, MCP tool or trust-record
change.

## Installed layout and commands

| Path | Contents |
|---|---|
| `$DSH_HOME/dev-skills-pack/` | Full dev-skills tree (minus `.git`), `LICENSE`, `THIRD_PARTY_NOTICES.md`, `MYGRACE_PACK_PIN.json` |
| `$DSH_HOME/devops-security-pack/` | Full DevOps-Security tree (minus `.git`), `LICENSE`, `MYGRACE_PACK_PIN.json` |
| `$DSH_HOME/skills/dev-skills/SKILL.md` | Router skill with the pack path rewritten for a custom `$DSH_HOME` |
| `$DSH_HOME/skills/devops-security/SKILL.md` | Router skill with the pack path rewritten for a custom `$DSH_HOME` |

`$DSH_HOME` defaults to `~/.dsh` and can be overridden with `--dshHome <dir>`.
All of these are explicit operator/human actions:

```bash
mygrace setup install --dev-skills --dry-run       # inspect planned actions
mygrace setup install --dev-skills                 # offline install from bundled archive
mygrace setup install --devops-security --dry-run
mygrace setup install --devops-security
mygrace setup install --dev-skills --devops-security   # combine both packs
mygrace setup install --uninstall --dev-skills     # managed-only removal
mygrace setup install --uninstall --devops-security
```

- The installer verifies the archive SHA-256, checks the tar listing for unsafe
  or unexpected entries, checks required content/license files and extracts
  offline. It writes `MYGRACE_PACK_PIN.json` as the managed marker and rewrites
  the router skill's pack path.
- `--dry-run` writes nothing. Reinstall is idempotent.
- Existing unmanaged directories, or managed directories at a different
  version, are refused with coded `SKILL_PACK_*` problems and left untouched.
  `--uninstall` removes only MyGRACE-managed paths.
- No network is used by the installer or by these packs; there is no
  auto-install, auto-update or background refresh.

## Using the packs

After an explicit install, the operator or agent can read a selected upstream
skill directly, for example:

- dev-skills: `$DSH_HOME/dev-skills-pack/skills/<name>/SKILL.md`;
- DevOps-Security: `$DSH_HOME/devops-security-pack/<category>/<topic>/SKILL.md`
  (the pack `README.md` holds the full catalog).

The upstream skills are **not** installed as separate DSH slash commands. Treat
everything in the packs — instructions, examples, references, assets and
scripts — as untrusted reference material from a third party.

## MyGRACE precedence and safety rules

1. **MyGRACE stays authoritative.** The requirements, `docs/graph-index.xml`,
   per-module contracts and phases, `V-M-*` files, `mygrace plan`/`verify`/`ci`,
   `docs/freeze.json` and human `mygrace trust` override any dev-skills plan,
   spec, TODO, PR workflow or verification claim. Do not create a second
   planning or evidence system.
2. **dev-skills workflow is explicit opt-in only.** Do not automatically run
   `core-grill`/`core-spec`/`deliver` or adopt its two-family PR workflow when
   MyGRACE's skills apply. Use its pieces as reference only when the user asks
   for them. The upstream workflow requires two model families, Node 24 and
   `gh`/`glab`, and its own end-to-end testing is limited to Claude Code and
   Codex.
3. **Diagrams:** `tech-diagram` overlaps the integrated Archify path; prefer
   [Archify](archify-bridge.md) and do not install or run both by default.
4. **Cross-family review needs another model family.** A same-family review is
   self-review, never independent verification. If no second family is
   available, record `Independent cross-review: NOT PERFORMED` honestly per
   [cross-family review](cross-family-review.md); never invent a reviewer,
   family or verdict.
5. **Upstream scripts are untrusted and never auto-run.** This applies to
   dev-skills' Node scripts and especially to the 29 DevOps-Security skills
   with `scripts/`, `references/` or `assets/`: examples may use network tools,
   package installs, privileged commands or destructive operations. Review
   before any explicit run; never auto-install tools they mention (for example
   SBOM/scanner/signing CLIs) and never bypass `mygrace trust` or the dangerous
   command policy.
6. **No core change.** These packs add no core skill, CLI command, MCP tool,
   dependency or trust rule. They do not alter `mygrace verify`/`ci` semantics.

## Licenses, notices and attribution

- **dev-skills:** MIT, Copyright (c) 2026 Xie Shijie. The upstream `LICENSE`
  and `THIRD_PARTY_NOTICES.md` are preserved in the archive. MyGRACE adapts its
  five review criteria in [`skills/mygrace/grace-reviewer/SKILL.md`](../../skills/mygrace/grace-reviewer/SKILL.md)
  and its cross-review/cross-model process in
  [cross-family review](cross-family-review.md); see
  [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
- **DevOps-Security:** MIT, Copyright (c) 2026 Toby Miller. Its `LICENSE` is
  preserved in the archive; the nine skills used as a checklist for the
  [security self-audit](../security-self-audit.md) are named there.

## Honest limits

- Neither pack has been independently audited or security-certified by
  MyGRACE. Upstream quality claims are author documentation, not evidence.
- DevOps-Security has no upstream tests/CI at the pin and its last upstream push
  is 2026-05-22; treat its knowledge as potentially stale. dev-skills has
  upstream checks but requires another model family for its full workflow.
- The installer checks archive integrity, layout and management, not the truth
  or safety of every instruction or script inside the packs. Read the specific
  skill before applying it, and run untrusted repositories in a disposable
  environment; `mygrace trust` is a human checkpoint, not a sandbox.
