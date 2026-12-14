# MyGRACE instructions for Codex

This project uses **MyGRACE**, an index-first engineering harness. Codex reads
`AGENTS.md` from the repository root; keep it authoritative and use this file as
the same reference for Codex sessions that do not load `AGENTS.md`.

## Navigation rule #1 (critical)

Always start with the indexes, never scan all entity files:

- `docs/graph-index.xml` — module index (default cap 100 lines) → then the one `docs/modules/M-XXX.xml` (30-80 lines)
- `docs/plan-index.xml` — phase index (cap 50) → then the current `docs/plans/Phase-N.xml` (50-200 lines)
- `docs/verification-index.xml` — verification index (cap 80) → then `docs/verification/V-M-XXX.xml` (20-60 lines)

Caps and budgets come from `mygrace.config.json` (`indexCaps`, `sizeBudgets`) and are enforced by lint. Legacy monolithic `knowledge-graph.xml`, `development-plan.xml` and `verification-plan.xml` are not used.

## Project commands are trust-gated

`<module-checks>` in `docs/verification/V-M-XXX.xml` is the canonical command source (module files are a deprecated fallback; `testRunner` from config is the last fallback). MyGRACE refuses to execute those project-declared commands unless one of these holds:

- `.mygrace/trust.json` is current (created by `mygrace trust` after reviewing the commands);
- `mygrace.config.json` sets `"allowCommands": true`;
- the run passes `--allow-commands`.

`.mygrace/` is local state and must stay gitignored. Editing `docs/modules/`, `docs/verification/` or the config invalidates the record — re-run `mygrace trust`. Commands run argv-only, never through a shell.

## Enforcement and final gate

- `mygrace lint --strict` — structural XML validity, index/entity field drift, duplicates, missing PATH/DEPENDS/VERIFICATION_REF, phase status/steps drift, index caps, entity size budgets, markup/contract fields.
- `mygrace ci` — the one-command quality gate (strict lint + status + verification coverage); `mygrace ci --tests` adds trust-gated scoped tests. Run it before asking a human to review, as the agent's final self-check.
- Exit codes: 0 ok, 1 findings/test failures, 2 usage/config/trust refusal.

## Configuration

`mygrace.config.json` (written by `mygrace setup init`): `sourceDirs`, `markupExts`, `ignoreDirs`, `indexCaps`, `sizeBudgets`, `testRunner`, `allowCommands`, `language`.

## Archiving

Archiving a completed phase means moving `docs/plans/Phase-N.xml` to `docs/archive/` **and removing its `plan-index.xml` entry**; otherwise lint reports an orphaned index entry.

## Honest metrics

The project publishes a line/byte measurement with a documented `ceil(bytes/4)` token **estimate** (`scripts/measure-context.ts`) — never claim measured "token savings". The classic baseline is synthesized; results depend on project size.
