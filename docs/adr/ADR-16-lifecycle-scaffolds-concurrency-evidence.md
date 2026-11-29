# ADR-16 — Lifecycle, scaffolds, parallel verification and structured evidence

**Status:** accepted (v3.11.0)
**Date:** 2026-11-29

## Context

Real 57-module projects reported:
1. close/open of a module or phase required editing six files by hand;
2. creating a module/phase/verification meant copying templates and index rows;
3. `verify` was sequential even for independent modules;
4. verification notes could not carry provenance in a machine-readable form;
5. optional trace links (requirements/phases) were always info-level noise.

## Decision

1. **Lifecycle commands** — `mygrace module open|close`, `mygrace phase open|close`
   update only `STATUS`, validate XML, and rewrite entity + both indexes atomically.
   No contract/scenario/command/step content is changed.
2. **Scaffolds (variant A)** — `module new`, `phase new`, `verification scaffold`
   generate docs entities and index rows only. `--path`/`--test` must point to
   existing files; MyGRACE never generates source code or tests. All XML is
   validated before an atomic write.
3. **Parallel verification** — `verify --concurrency 1-8` runs independent
   modules in a bounded async pool. Checks inside a module remain sequential;
   results are stored by plan index so output order is deterministic. Trust,
   policy, audit and marker semantics match the sequential path.
4. **Structured evidence** — optional `<evidence source=… generatedAt=…>` blocks
   in verification files. Lint validates source/date, duplicates, emptiness and
   stale evidence (>90 days); notes remain valid and no migration is required.
5. **Trace severity** — `trace.requirementGapSeverity` and
   `trace.phaseGapSeverity` accept `info|warning|error`; default `info` preserves
   behaviour. Required module→verification→test gaps stay errors.

## Consequences

- Existing projects need no migration. New commands are additive; CLI is 18
  top-level commands.
- `verify --concurrency` is opt-in; default 1 keeps exact sequential behaviour.
- Scaffolds require pre-existing source/test files by design (variant A); a
  future generator may add code scaffolds behind a separate opt-in.
- Evidence is optional; projects that keep prose notes keep working.
