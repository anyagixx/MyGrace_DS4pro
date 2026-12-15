# MyGRACE guard (Phase 0 spike)

A DeepSeek Harness Host plugin that turns MyGRACE from advice into a guardrail:

- **advisory** — injects a compact MyGRACE prompt section; warns (never blocks) on edits to unmapped source files and on `git commit`/`git push` while the project gate is stale.
- **strict** — denies `edit`/`write` for files under `sourceDirs` that no module `PATH` in `docs/graph-index.xml` covers; denies `git commit` while dirty until `mygrace ci`/`lint --strict` succeeds; denies `git push` while dirty until `mygrace verify` succeeds. Bypass with `MYGRACE_GUARD_BYPASS=1` (logged to `.mygrace/audit.log`).
- **off** — no prompt, no guard.

Limits of this spike: flat `graph-index.xml` only (shards are Wave 18), no live-install hook test yet, and it is workflow enforcement — **not a sandbox or security boundary**. Trust remains a human CLI checkpoint; the guard never writes `.mygrace/trust.json` and never auto-trusts commands.
