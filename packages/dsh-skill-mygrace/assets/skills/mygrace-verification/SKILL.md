---
name: mygrace-verification
description: "Design verification for MyGRACE modules: scenarios, log markers, canonical <module-checks> and evidence in per-module verification files. Use before executing a module or when tests are weak, brittle or unactionable."
whenToUse: "Before first execution, when tests are too shallow, or when a bug needs reproducible evidence and actionable logs."
---

# Design verification

## Where things live

- One file per module: `docs/verification/V-M-XXX.xml` (20–60 lines; budget
  configurable in `mygrace.config.json`).
- One index line per entry: `docs/verification-index.xml`.
- **`<module-checks>` belongs in the verification file** — it is the canonical
  command source for `mygrace verify` / `mygrace verify` (a module-file
  `<module-checks>` is a deprecated fallback). Do not duplicate it.
- Commands are trust-gated: after creating/editing verification files, the trust
  record is stale. Review the commands, then run `mygrace trust --path <root>`
  before running tests.

## Playbook, maps and evidence (v4.9.0)

If `docs/verification/PLAYBOOK.md` exists, follow it: feature maps live under
`docs/verification/features/`, scenario scripts under `docs/verification/scenarios/`,
and `scripts/mygrace-verify/verify.mjs run` records evidence under
`.mygrace/evidence/` (this runner is a project command — review and trust it).
Scenarios may import `../_kit.mjs` for CLI/HTTP isolation (`runCommand`, `freePort`, `startService`, `requestJson`, `tmpDir`, `writeEvidence`); it stops only the process group it started. Keep gaps explicit with `## Not covered` in maps and optional `<blind-spots>` /
`<counterexamples>` in V-M (substitute check + scenario/baseline/evidence).

Strict mode: `mygrace lint --strict --require-counterexamples` (or `mygrace ci --require-counterexamples`) warns `COUNTEREXAMPLE_MISSING` when a V-M with scenarios has no `<counterexample>`; default behavior is unchanged. Add a counterexample or do not use the flag.

## Freeze and decision list (v4.12.0)

Before closing a phase, record acceptance decisions in `docs/decisions/<Phase-N>.md` (template: `docs/decisions/README.md`), then run `mygrace phase freeze <Phase-N> --path .`. This writes committed `docs/freeze.json` (sha256 of requirements, all V-M files, and the decisions file when present). `mygrace lint/ci --frozen` warns `FREEZE_MISSING`/`FREEZE_DRIFT`/`FREEZE_DECISIONS_DRIFT`; refreeze only after review with `--force`. The freeze is a discipline check against accidental drift, not an immutable ledger.

## Cross-review ledger (v4.13.0)

Record phase cross-review in `docs/reviews/<Phase-N>.md` (rules/template: `docs/reviews/README.md`); `phase freeze` hashes it and `--frozen` reports `FREEZE_REVIEWS_DRIFT`. If no second model family or human reviewer is available, write `Independent cross-review: NOT PERFORMED — <reason>` and `Independent: no`; never invent a reviewer or verdict. Same-family review is self-review, not independent verification.

## Independent evidence (v4.11.0)

`<evidence>` accepts optional `verifierModel`, `verifierFamily`, `verdict` (`pass|fail|partial`) and `head` (7-40 hex commit). `mygrace lint/ci --require-independent --implementer-family <family>` (or `MYGRACE_IMPLEMENTER_FAMILY`) warns on missing evidence/provenance, non-pass verdict, or a verifier from the same family. Provenance is metadata you record honestly; it is not cryptographic proof or a substitute for a real independent review.

## Lazy process

1. Read `docs/graph-index.xml` (index only) → find the module.
2. Read that `docs/modules/M-XXX.xml` (contract) and the existing
   `docs/verification/V-M-XXX.xml` if present.
3. Do not scan other modules or the whole plan.

## Design the file

For the target module derive:

- **success scenarios** — observable outcomes for the main paths;
- **failure scenarios** — invalid input, missing dependency, timeout, failed
  assertion, and the error surface (typed error/finding code);
- **side effects / invariants** — state that must hold after the call;
- **log markers** — `[ModuleName][functionName][BLOCK_NAME] message`, on
  critical branches; never log secrets or payloads;
- **checks** — deterministic first: one or more `<check-N>` commands that fail
  on regressions (fast module-local command; broader wave/phase command only when
  it adds signal).

```xml
<V-M-XXX MODULE="M-XXX" PRIORITY="high" STATUS="pending">
  <test-files><file>src/module/index.test.ts</file></test-files>
  <module-checks><check-1>bun test src/module/index.test.ts</check-1></module-checks>
  <scenarios>
    <scenario-1 kind="success">...</scenario-1>
    <scenario-2 kind="failure">...</scenario-2>
  </scenarios>
  <required-log-markers><marker-1>[Module][fn][BLOCK]</marker-1></required-log-markers>
</V-M-XXX>
```

Then add/update the one-line entry in `docs/verification-index.xml` (sorted by
priority) and run `mygrace lint --strict --path <root>`.

## Evidence quality bar

- A scenario states an input, the expected observable result and the failure
  signal — not "it works".
- Every `<check-N>` is a real command that can fail; commands with shell
  metacharacters or interpreters need `--allow-commands` (explicit opt-in).
- Log markers must be actionable for an agent: enough to locate module/function/
  block, not a dump of all data.
- Keep the file contract-sized; if it grows past the budget, split scenarios into
  clearer checks instead of prose.

## Deliverables

Updated `docs/verification/V-M-XXX.xml` + index entry, a short verification
matrix (module | file | checks | markers), and the explicit next command
(`mygrace trust` then `mygrace verify --module M-XXX`).

## Structured evidence (v3.11.0)

Optional, lint-validated block in a verification file:

```xml
<evidence source="mygrace status --format json" generatedAt="2026-11-29" commit="abc1234">
  <item>What was observed and where.</item>
</evidence>
```

Rules: one block, `source` and ISO-8601 `generatedAt` required, at least one
line; empty is a warning and >90 days is `EVIDENCE_STALE` (warning). Prose
`<notes>` remain valid. Regenerate evidence after material changes.
