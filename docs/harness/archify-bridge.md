# Archify bridge — optional Archify 3.4.0 skill pack and diagram exports

[Archify](https://github.com/tt-a1i/archify) is an optional external
diagramming skill set. MyGRACE already renders its docs graph deterministically
(`mygrace diagram` JSON/Mermaid/IR). v4.28.0 adds an **offline, pinned Archify
3.4.0 skill pack** that an operator can install explicitly, plus local artifact
checks and real-binary CI smoke. Nothing here is required by the core gates;
MyGRACE never auto-installs, auto-updates or auto-invokes Archify, and adds no
runtime dependency, CLI command, MCP tool or trust rule.

## Upstream facts (verified 2026-12-21)

- Upstream: [tt-a1i/archify](https://github.com/tt-a1i/archify); current stable
  **v3.4.0** (2026-12-19),
  [release v3.4.0](https://github.com/tt-a1i/archify/releases/tag/v3.4.0).
- Capabilities: 10 diagram types (`architecture`, `workflow`, `sequence`,
  `dataflow`, `lifecycle`, `erd`, `class`, `tree`, `timeline`, `waterfall`),
  8 presets (4 hand-drawn), explainers/one-page answers, Code Analysis /
  Architecture Diagnosis (including Kotlin), Story decks + video, PR/MR
  walkthroughs (`archify-pr`), offline direct edit, `.excalidraw`/`.pptx`
  export, 10 viewer locales, and an `archify-action` CI drift guard.
- Licensing: code **Apache-2.0**; historical MIT grants remain available under
  `LICENSE-MIT`; `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md` are preserved
  in the pack. MyGRACE removes no Archify code or license text.
- Upstream evaluation claims are upstream-reported and **unverified by
  MyGRACE**; treat capability and quality claims as upstream documentation, not
  MyGRACE evidence.
- Runtime: Node >= 18 (DSH ships 22.19+/24+). A browser/Chrome is required for
  `finalize`/browser-check, visual review and Story video; CI smoke covers
  `validate`/`deliver` only.

## What MyGRACE adds (v4.28.0)

The release tarball includes
[archify-pack-3.4.0.tgz](../../packages/archify-pack/assets/archify-pack-3.4.0.tgz)
pinned by [ARCHIFY_PIN.json](../../packages/archify-pack/ARCHIFY_PIN.json).
`mygrace setup install --archify` is the only install path:

| Installed path | Contents |
|---|---|
| `$DSH_HOME/skills/archify/` | Upstream `archify` skill (unmodified) |
| `$DSH_HOME/skills/archify-pr/` | Upstream `archify-pr` PR/MR companion skill (unmodified) |
| `$DSH_HOME/archify-pack/ARCHIFY_PIN.json`, `LICENSE`, `LICENSE-MIT`, `NOTICE`, `THIRD_PARTY_NOTICES.md` | Pin and legal metadata |
| `$DSH_HOME/archify-pack/bin/mygrace-archify.mjs` | Wrapper that sets both update opt-outs and runs the installed Archify CLI |

Managed copies carry a `.mygrace-archify-pack.json` marker; unmanaged
directories are never overwritten or deleted.

- Pin: pack `3.4.0` = upstream tag `v3.4.0`, commit
  `50e924bcff4a9c89feb831b3ba94539e9cd84f72`; upstream source zip SHA-256
  `559015d0ad1e863ad381d6fe42c0b7362a966a5d3ac41b161681603213dfa799` in
  `ARCHIFY_PIN.json`; bundled `archify-pack-3.4.0.tgz` SHA-256
  `18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002`,
  verified before extraction.
- `mygrace setup install --archify --dry-run` plans without writing; reinstall
  is idempotent; existing unmanaged or differently versioned targets are
  refused and left untouched with coded `ARCHIFY_PACK_*` problems.
- `mygrace setup install --uninstall --archify` removes only MyGRACE-managed
  paths; unmanaged directories remain in place.
- The core 17 MyGRACE skills are unchanged. The installed external pack adds 2
  skills (`archify`, `archify-pr`; 19 total in DSH) with no CLI command or MCP
  tool count change and no trust-semantics change.
- `mygrace integrations status` detects the pack's `bin/archify.mjs` and
  enforces the tested range **`>=3.4 <4`**; absent Archify remains a non-fatal
  advisory finding.
- `mygrace diagram` keeps its deterministic `architecture`/`workflow`/`tree`
  IR and optional Archify `validate`/`deliver`. `--check-artifacts` verifies
  local (gitignored) HTML/receipts against the committed IR.
- CI has a pinned `archify-smoke` job that runs the real bundled Archify 3.4.0
  `validate`/`deliver` path; the release workflow runs the same smoke.

## Why there is no DSH plugin dependency

The upstream community plugin `@tt-a1i/archify-dsh@1.2.0` supports only exact
`@deepseek-ai/dsh@0.2.2-rc.5` and bundles Archify 3.3.0; current DSH is
`0.3.0-rc.4`. MyGRACE installs the upstream skill directories directly instead
of depending on that plugin; this is **not** official Archify DSH support. No
Archify DSH plugin is installed or required. The installer places standard
`SKILL.md` directories where DSH's filesystem skill provider looks, and the
bundled Archify CLI passes its own `doctor`; a live DSH 0.3.0-rc.4 chat-session
pilot was not performed in this environment, so treat DSH skill loading as
best-effort and report any loader issue.

## How to use

Installing or removing the pack is a human/operator action; agents never run
installs without an explicit request.

```bash
mygrace setup install --archify --dry-run    # inspect planned actions
mygrace setup install --archify              # offline install from the bundled archive
mygrace integrations status                  # detect the pack and its version
mygrace setup install --uninstall --archify  # managed-only removal
```

Then ask the DSH agent in natural language, for example:

- "Use the archify skill to draw an architecture diagram of the billing service."
- "Use the archify skill to analyze this repository's architecture" (Code
  Analysis / Architecture Diagnosis, including Kotlin).
- "Use the archify skill to make a Story walkthrough video of this flow" or a
  one-page explainer of the incident timeline.
- "Use the archify skill to explain the changes in this PR" (`archify-pr`
  PR/MR walkthroughs).

The full 10 diagram types, 8 presets and other features above come from the
upstream skills, not from `mygrace diagram`. Exports include `.excalidraw`,
`.pptx`, SVG and standalone HTML; the viewer supports offline direct edit.
The optional `archify-action` CI drift guard is user-managed — MyGRACE never
adds workflows to your repository.

## `mygrace diagram` and local artifact checks

`mygrace diagram` remains deterministic and useful without the skill pack:

```bash
mygrace diagram --format json               # IR + full dependency list (offline)
mygrace diagram --format mermaid            # full declared graph (offline)
mygrace diagram --format html               # Archify validate + deliver (needs Archify in range)
mygrace diagram --check                     # committed IRs match the current graph
mygrace diagram --check-artifacts           # local HTML/receipts match the committed IR
```

Committed IRs live in `docs/diagrams/<kind>.json`; rendered HTML and receipts
are local and gitignored. `--check` (and `release:check`) verifies all three
committed IRs; `--format json --out <path>` refreshes an IR without Archify.
`--check-artifacts` checks local HTML/receipts against the committed IR: it
passes when they match, fails with `DIAGRAM_STALE` when they are stale/tampered
(or a receipt's expected counterpart is missing), and skips kinds with no
local artifacts. Archify `validate`/`deliver` runs argv-only with a scrubbed
environment and only the allowlisted commands; its JSON is parsed as untrusted
output. The diagram command never runs during `lint`/`ci`.

## Trust, security and network boundaries

- **Not covered by `mygrace trust`.** Trust covers project-declared
  `<module-checks>` commands only. Running an installed skill invokes
  `archify`/`archify-pr` under DSH's ordinary shell/permissions model; review
  what you ask it to run. MyGRACE does not auto-invoke Archify, does not
  persist its outputs, and never auto-commits or auto-pushes.
- **Outputs are untrusted reference artifacts.** Generated JSON, HTML, SVG,
  receipts and media are not verification evidence and never override MyGRACE docs.
- **Installer/tests are offline.** The archive is bundled; installation,
  detection and unit tests perform no network requests.
- **Updates and notices.** Archify may `GET` its update manifest on `finalize`
  / `deliver` unless `ARCHIFY_UPDATE_CHECK_DISABLED=1` is set, and can show an
  update notice unless `ARCHIFY_UPDATE_NOTICE_DISABLED=1` is set. MyGRACE's own
  `mygrace diagram` child environment sets `ARCHIFY_UPDATE_CHECK_DISABLED=1`
  plus the telemetry opt-outs `DISABLE_TELEMETRY=1`/`DO_NOT_TRACK=1`. The
  installed wrapper `$DSH_HOME/archify-pack/bin/mygrace-archify.mjs` sets both
  Archify variables; for direct invocations either use the wrapper or export
  both variables yourself. Archify itself reports no telemetry; MyGRACE sends
  none. There are no auto-updates or auto-installs.
- **Chrome limits.** `finalize`/browser-check, visual review and Story video
  need a browser/Chrome. CI smoke covers `validate`/`deliver` only — not
  Chrome, accessibility, visual quality or independent review. Do not infer
  those from a green smoke run.

## Licenses and distribution

- Upstream code is Apache-2.0; historical MIT grants are preserved in
  [LICENSE-MIT](../../packages/archify-pack/LICENSE-MIT). The pack keeps
  [LICENSE](../../packages/archify-pack/LICENSE),
  [NOTICE](../../packages/archify-pack/NOTICE) and
  [THIRD_PARTY_NOTICES.md](../../packages/archify-pack/THIRD_PARTY_NOTICES.md)
  (embedded brand-mark terms apply to authored diagrams; the software license
  grants no general trademark permission).
- MyGRACE does not vendor Archify into the core repository outside the optional
  pinned pack asset. The pack is a bundled release asset, not an npm
  dependency: no new runtime dependency and no SBOM change.
- Upstream skills are copied unmodified; MyGRACE adds only its pin/legal metadata
  and wrapper. Updating Archify means updating the MyGRACE release pin — there
  is no in-place auto-update.

## Limits and non-goals

- DSH 0.3.0-rc.4 skill loading is filesystem-layout/doctor verified, not a live
  chat-session pilot and not official Archify DSH plugin support; DSH
  skill-loader changes may require re-testing.
- Pre-existing unmanaged `archify`/`archify-pr` installs cause an
  `ARCHIFY_PACK_UNMANAGED` refusal; remove or adopt them deliberately.
- No automatic skill updates: install a newer MyGRACE release with a new pin,
  or remove and reinstall. No network fallback exists in the installer.
- No DSH skill-count promise beyond the installed pack and no independent
  verification of Archify capabilities or upstream eval claims; the bundled
  17-skill catalog is unchanged, and tests cover MyGRACE's own installer,
  detection, diagram contract and the pinned real-binary `validate`/`deliver`
  smoke.
- `mygrace diagram` emits only the three docs-graph kinds (`architecture`,
  `tree`, `workflow`); the other seven diagram types and features come from
  the upstream skills.

## Related

- [README install and setup](../../README.md#install),
  [README diagrams](../../README.md#diagrams-optional),
  [README optional integrations](../../README.md#optional-integrations-adr-9)
- [M-ARCHIFY-PACK](../modules/M-ARCHIFY-PACK.xml),
  [V-M-ARCHIFY-PACK](../verification/V-M-ARCHIFY-PACK.xml)
- [M-DIAGRAM](../modules/M-DIAGRAM.xml),
  [V-M-DIAGRAM](../verification/V-M-DIAGRAM.xml),
  [M-INSTALL](../modules/M-INSTALL.xml),
  [V-M-INSTALL](../verification/V-M-INSTALL.xml)
- [Pack pin](../../packages/archify-pack/ARCHIFY_PIN.json),
  [pinned archive](../../packages/archify-pack/assets/archify-pack-3.4.0.tgz),
  [licenses](../../packages/archify-pack/LICENSE)
- [Security model](../../SECURITY.md),
  [feature maturity](../MATURITY.md)
