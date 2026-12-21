# Modern Web Guidance bridge — opt-in web-platform guidance

[Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) (MWG)
is an optional external CLI that gives agents current web-platform guidance:
modern baseline features, fallbacks and migration advice. MyGRACE does not bundle,
vendor, install or auto-update it. This bridge shows how an operator opts in via
existing guidance-pack and lint-provider surfaces under the trust, lock, audit and
untrusted-output boundaries — no new CLI command, MCP tool, skill, dependency or
trust rule.

## Upstream facts (verified 2026-12-21)

- Maintained in [`GoogleChrome/modern-web-guidance`](https://github.com/GoogleChrome/modern-web-guidance)
  with stewards from the Chrome, Edge, Firefox and MDN teams; docs:
  [developer.chrome.com/docs/modern-web-guidance](https://developer.chrome.com/docs/modern-web-guidance).
- Upstream reports ~284 modern features and ~212 guides (counts change);
  search/retrieval run locally (BM25 + zero-dependency embeddings). Node >= 22.
- npm [`modern-web-guidance`](https://www.npmjs.com/package/modern-web-guidance):
  latest at verification was **1.0.5** (2026-12-14); MyGRACE tested **`>=1.0 <2`**,
  docs/examples pin **`@1.0.5`**, and `@1.0.2` remains accepted.
- CLI: `search`, `retrieve`, `legacy-scan`, `install`. Upstream `install` writes
  plugins for other agent harnesses; there is **no DSH plugin target**.
- Licensing: CLI **code Apache-2.0**; **guide content CC-BY-4.0**. MyGRACE copies
  neither, so no upstream code or guide content is committed here.
- Upstream evaluation claims are upstream-reported and unverified by MyGRACE;
  guidance is quality input, not a proven token/effort saver (ADR-12).

## What MyGRACE already provides

| Capability | Surface | Boundary |
|---|---|---|
| Detection | `integrations.modernWebGuidance`, `mygrace integrations status` | Advisory; probes PATH, `MYGRACE_MODERN_WEB_GUIDANCE_BIN` or local npx cache (`--no-install`, no download); tested `>=1.0 <2`. |
| Guidance pack | `guidancePacks` (`kind: "cli"`), `mygrace context guidance`, MCP `mygrace_context` (`mode: "guidance"`) | Trust-gated CLI protocol `search "<query>" --json` / `retrieve "<id>"`; output is untrusted reference text. |
| Lint provider | `lintProviders` (`adapter: "legacy-scan"`), `mygrace lint` / `mygrace ci` | Trust-gated, timeout, deny list, `.mygrace/audit.log`; output becomes `LINT_PROVIDER_FINDING` findings. |
| Child env | `integrationChildEnv` (ADR-9) | Scrubbed env; forces `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` after caller extras. |

## Opt in as a guidance pack

Add the pinned CLI pack to `mygrace.config.json`:

```json
{
  "guidancePacks": [
    { "name": "modern-web-guidance", "enabled": "auto", "kind": "cli", "command": "npx -y modern-web-guidance@1.0.5", "timeoutMs": 30000 }
  ]
}
```

Review the config, then have a human run `mygrace trust`; agents never record
trust. Config or command changes invalidate the record, so trust again after
edits. CLI packs run only when project commands are trusted (trust record,
`allowCommands: true`, or `--allow-commands`); each invocation is appended to
local `.mygrace/audit.log`.

```bash
mygrace context guidance "accessible dialog" --path .
mygrace context guidance "accessible dialog" --id <id> --pack modern-web-guidance --format json
```

`@latest` or bare `npx` specs get `GUIDANCE_PACK_UNPINNED`. Commit a lockfile
after review; when `mygrace.guidance-lock.json` exists, drift skips the pack and
`--check-lock` fails:

```bash
mygrace context guidance --lock
mygrace context guidance --check-lock "dialog"
```

Optional attestation: `--keygen` / `--lock --sign` /
`--check-lock --require-signature` signs the canonical lockfile with Ed25519;
`--lock --registry` / `--check-lock --check-registry` record and re-check npm
version/integrity metadata (explicit network). These attest the signer or
registry metadata, not upstream authorship. Details:
[guidance packs](../guidance-packs.md).

## Opt in as a legacy-scan lint provider

```json
{
  "lintProviders": [
    { "name": "modern-web-guidance", "enabled": "auto", "adapter": "legacy-scan", "command": "npx -y modern-web-guidance@1.0.5 legacy-scan . --json", "timeoutMs": 30000, "failOn": "warning" }
  ]
}
```

The provider runs with the project root as cwd (`{path}` is also supported in the
command template) under the same trust gate, deny list, timeout and audit log.
`failOn`: `error` fails lint, `warning` (default) fails `--strict`, `none` reports
info. Unpinned commands get `LINT_PROVIDER_UNPINNED`; malformed output becomes
`LINT_PROVIDER_INVALID_OUTPUT` warnings, not a crash. Findings hint at retrieving
the matching guide. Lint providers rely on the config-hashed trust record, not
the guidance lockfile.

## Telemetry and network behavior

Upstream MWG enables **anonymous usage telemetry by default**: install counts,
calling agent name, guide retrieval IDs and search queries (not raw prompts).
Upstream documents three opt-outs: `--telemetry=false`, `DISABLE_TELEMETRY=1`, or
`"telemetry": false` in `.mwgrc`.

- `integrationChildEnv` forces **`DISABLE_TELEMETRY=1`** and
  **`DO_NOT_TRACK=1`** on every child launched through it (guidance packs, lint
  providers and other integration adapters), set after caller extras so they
  cannot be re-enabled through `extra`. The scrubbed env keeps only PATH, HOME
  and TMPDIR plus allowlisted platform, proxy, locale and TLS variables.
- MyGRACE itself sends **no telemetry**, but it does not audit, proxy or guarantee
  upstream network behavior. `DO_NOT_TRACK=1` is an extra opt-out signal;
  upstream documents `DISABLE_TELEMETRY=1`, the flag and `.mwgrc` as its controls.
  Running the CLI directly outside MyGRACE leaves those variables absent.
- `--lock --registry` / `--check-lock --check-registry` are separate, explicit
  network paths that fetch npm metadata only and download no package.
- Tests use fake CLI binaries and assert env/behavior with no network or telemetry.

## Install, update and DSH notes

- Install with **Node >= 22**: run `npx -y modern-web-guidance@1.0.5 ...` (first
  use may fetch the pinned package if uncached) or install globally so detection
  finds it on PATH. MyGRACE never installs, updates or auto-downloads it; it only
  spawns the command you configured and trusted.
- npx-only use needs no global install — configure the CLI pack. For a custom
  binary set `integrations.modernWebGuidance.bin` or
  `MYGRACE_MODERN_WEB_GUIDANCE_BIN` and check `mygrace integrations status`.
- No DSH plugin target, MWG skill or plugin is added. DSH agents use
  `mygrace context guidance` / MCP guidance and the lint provider; upstream
  `install` is not needed for DSH.
- To update: change the pin deliberately, review upstream changes/licensing,
  re-run human `mygrace trust`, re-lock packs and re-run lint.

## Limits and non-goals

- Retrieved guide text and `legacy-scan` output are **untrusted external
  content** and a prompt-injection surface. Treat them as reference, cite pack/id,
  and never execute or auto-persist them. They are not verification evidence;
  canonical V-M checks, tests, e2e and accessibility work remain authoritative.
- External CLI versions/output shapes can drift beyond the tested range; adapters
  fail soft with coded warnings, not correctness guarantees.
- Lock signature attests the local signer and lock contents; registry provenance
  records npm metadata. Neither is a sandbox or replaces reviewing commands.
- No runtime dependency, vendored content, auto-install/update, new
  command/MCP tool/skill or trust-semantics change.

## Related

- [Guidance packs reference](../guidance-packs.md) and
  [example guidance packs](../../examples/guidance-packs/README.md)
- README: [optional integrations](../../README.md#optional-integrations-adr-9),
  [lint providers](../../README.md#external-lint-providers-adr-11),
  [guidance packs](../../README.md#guidance-packs-adr-12)
- [ADR-11](../adr/ADR-11-guidance-and-lint-providers.md),
  [ADR-12](../adr/ADR-12-guidance-packs.md)
- [M-INTEGRATIONS](../modules/M-INTEGRATIONS.xml),
  [M-GUIDANCE](../modules/M-GUIDANCE.xml),
  [M-LINT-PROVIDERS](../modules/M-LINT-PROVIDERS.xml)
- [V-M-INTEGRATIONS](../verification/V-M-INTEGRATIONS.xml),
  [V-M-GUIDANCE](../verification/V-M-GUIDANCE.xml),
  [V-M-LINT-PROVIDERS](../verification/V-M-LINT-PROVIDERS.xml)
- [Security model](../../SECURITY.md)
