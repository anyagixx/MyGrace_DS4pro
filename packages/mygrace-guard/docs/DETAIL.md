# MyGRACE guard (Phase 0 spike)

A DeepSeek Harness Host plugin that turns MyGRACE from advice into a guardrail. Install with `mygrace setup guard install --profile web` (uses `dsh plugin add`, no hand-edited profile); status/remove are supported. Mode is profile-level (`advisory` by default; strict opt-in after pilot).

- **advisory** — injects a compact MyGRACE prompt section; warns (never blocks) on edits to unmapped source files and on `git commit`/`git push` while the project gate is stale.
- **strict** — denies `edit`/`write` for files under `sourceDirs` that no module `PATH` in `docs/graph-index.xml` covers; denies `git commit` while dirty until `mygrace ci`/`lint --strict` succeeds; denies `git push` while dirty until `mygrace verify` succeeds. Bypass with `MYGRACE_GUARD_BYPASS=1` (logged to `.mygrace/audit.log`).
- **off** — no prompt, no guard.

Limits: flat `graph-index.xml` only (no shards yet), live hook execution in a booted DSH profile is still a Wave 18 acceptance item, and it is workflow enforcement — **not a sandbox or security boundary**. Trust remains a human CLI checkpoint; the guard never writes `.mygrace/trust.json` and never auto-trusts commands.
