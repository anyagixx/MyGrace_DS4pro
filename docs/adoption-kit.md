# External adoption kit

Purpose: make it easy for someone outside this repository to evaluate MyGRACE
honestly and report evidence in a comparable form. This file defines the
protocol, the current status, and the submission format.

## Current status (v4.7.0)

- **External users: none known.** No public case study, no independent tokenizer
  measurement, no second security reviewer yet. There is an author-run internal
  evaluation on `pallets/click` (see `docs/case-studies/pallets-click.md`) and a
  third-party-library tokenizer measurement (`gpt-tokenizer` o200k_base); neither
  replaces an external evaluator.
- What exists: internal benchmarks in `analysis/`, a reproducible release pipeline
  (tag → `release:check` → tarball + checksums + provenance attestation), and
  reproducible gates on the demo project.
- We do **not** present internal metrics as external validation. A case study is
  only listed in `docs/adoption.md` after an external evaluator consents to be
  named or after an anonymised report is reviewed.

## What we are asking external evaluators to do

1. Pick a real repository (public or anonymised) you know, ideally 20–200 source
   files with at least some existing tests.
2. Install from the release tarball (`vX.Y.Z`), not from this checkout:
   ```bash
   tar xzf mygrace-cli-<version>.tgz
   cd package && bun install --frozen-lockfile
   # or, on Node 22.6+: node dist/grace.mjs --version
   ```
3. Draft the map:
   ```bash
   mygrace setup init --from-code --path <repo> --name <Name>
   ```
   Record the printed `Detected:` line, module count, matched test count, and
   modules needing tests from `docs/adoption-report.md`.
4. Review the draft like a maintainer: module boundaries, the `depends` links,
   the draft `purpose` strings, and every `<module-checks>` command. **Do not
   trust commands you have not read.**
5. Run `mygrace trust`, then `mygrace verify --all` and `mygrace ci`. Record
   pass/fail and every warning, including coverage gaps.
6. Baseline comparison: run the same checks with the tooling you normally use
   (or record that you could not). Note missing tests, lint false positives, and
   any place the map misled you.

## Measurements to record

- Setup time: install → first `lint --strict` → first `ci` result.
- Draft quality: modules, matched tests, modules without tests, files merged
  into buckets, skipped source files (must be 0).
- Correctness: false positives/negatives in lint/trace/impact; trust refusals;
  commands that failed for environmental reasons.
- Token/cost (optional but valuable): tokens reported by your host for a fixed
  task with and without MyGRACE, and the tokenizer/version used. If you cannot
  measure tokens, say so; do not estimate.
- Security review: whether every executed command was reviewed; any unexpected
  file read/write; whether `.mygrace/` stayed untracked; audit-log spot checks.
- Maintenance cost: how long review and re-trust took on the second change.

## Report template

Open a GitHub issue using the **External case study** template. The minimum
fields are:

- MyGRACE version, runtime (Bun/Node), OS, repository size/language.
- Time to first lint-clean draft and first green `ci` (or why it did not pass).
- Draft report summary (modules/tests/missing) and how many drafts you edited.
- What worked, what was confusing, what was wrong.
- Two fixes you would prioritise.
- Permission: name + link, anonymised, or private (not published).

## Independent security review

Use the **External security review** template for a focused review of the trust
model (command-level hashes, CLI-only unsafe override, read-only MCP trust, audit
log, or the Node/MCP bundles). Scope it to a release tag and cite file/line
evidence.

## What counts as evidence

- A named/anonymised report with the version, commands and raw outputs.
- A reproducible benchmark protocol or script that a third party ran.
- A security review with findings (even if the finding is "no issue in scope").
- Issue reports with exact reproduction commands and exit codes.

Not evidence: stars, the maintainer's own benchmarks presented alone, or
"looks good" without a run.

## Limitations we already know

- Very young project (first release 2026-11; dozens of commits, one maintainer).
- No external production users, no independent tokenizer measurement, no second
  security reviewer.
- Bun is the primary runtime; Node bundles are optional and were tested on Node
  26 (not every older 22.6+ patch).
- `--from-code` groups directories heuristically; it cannot infer true domain
  boundaries or semantic test coverage.
- MCP tools are read-only for trust but can run verification commands once a
  human records trust — trust is a checkpoint, not a sandbox. See `SECURITY.md`.
