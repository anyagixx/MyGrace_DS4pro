# MyGRACE guard (Phase 0 spike)

A DeepSeek Harness Host plugin that turns MyGRACE from advice into a guardrail. Install with `mygrace setup guard install --profile web` (uses `dsh plugin add`, no hand-edited profile); status/remove are supported. Mode is profile-level (`advisory` by default; strict opt-in after pilot).

- **advisory** — injects a compact MyGRACE prompt section; allows and logs (`guard_warn`) edits to unmapped source files and never blocks `git commit`/`git push` (the model may not see an inline warning).
- **strict** — denies `edit`/`write` for files under `sourceDirs` that no module `PATH` in `docs/graph-index.xml` covers; denies `git commit` while dirty until `mygrace ci`/`lint --strict` succeeds; denies `git push` while dirty (trust on push is enforced by the `pre-push` hook's `verify --all`). Bypass with `MYGRACE_GUARD_BYPASS=1` (logged to `.mygrace/audit.log`).
- **off** — no prompt, no guard.

Live pilot (2026-12-15, DSH 0.3.0-rc.2): advisory and strict were verified in booted sessions; decision is **advisory by default** (see `docs/guard-pilot.md`). Limits: flat `graph-index.xml` only (no shards yet); guards DSH `edit`/`write` tools only (`apply_patch`/bash file writes are not gated); it is workflow enforcement — **not a sandbox or security boundary**. Trust remains a human CLI checkpoint; the guard never writes `.mygrace/trust.json` and never auto-trusts commands.
