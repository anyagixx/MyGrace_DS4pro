# ADR-15 — Token-aware policy, all checks, command-level trust

**Status:** accepted (v3.9.0)

## Context

A real 57-module project exposed three P0 defects: the deny policy matched
substrings across the whole command (so `features/service-desk/` looked like
service control), `verify` silently ran only `<check-1>`, and a policy refusal
was reported as a test failure (exit 1, `FAILED`, `last-failures.md`).
Lint also missed done/wip modules without PATH and nonexistent test/check paths,
and trust re-hashed whole verification files (any note edit required a re-trust).

## Decision

1. `inspectUnsafeCommand` tokenizes the command and inspects executable/flags,
   never path substrings; the refusal names the matched token and argv index.
2. `planModuleTest` plans every `<check-N>`; the first still gets `<test-files>`
   appended, later checks run exactly as declared. `verify` runs all sequential
   checks and reports per-check results. Policy/shell refusals are preflighted
   for the whole module, are marked REFUSED, exit 2 and never write
   `last-failures.md`.
3. Lint adds `MODULE_PATH_MISSING`, `TEST_FILE_NOT_FOUND` (for `<file>` and
   path-like `<check-N>` tokens) and `CHECK_COMMAND_INVALID`; `impact` falls back
   to verification `<file>` entries when a module PATH is absent.
4. Trust hashes normalized `<module-checks>` (config testRunner remains byte
   hashed); `trust --diff` prints command-level was/now. Editing scenarios,
   notes or purposes no longer invalidates trust.
5. `verify --changed [--base/--files]` scopes checks through `impact`;
   `--require-markers` promotes missing `<required-log-markers>` to errors.

## Consequences

- Existing trust records are stale once (their hashes covered whole files);
  re-run `mygrace trust` after upgrading.
- Verification can run multiple commands per module; check-2+ is not polluted
  with test-file arguments.
- Lint is stricter: fixtures/projects with done/wip modules and no PATH now fail
  until a path is added.
