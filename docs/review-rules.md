# Review rules (Wave 20)

Use with `mygrace-reviewer` and `mygrace ci`. Automated checks come first;
reviewer judgement covers what tooling cannot prove. A review is **pass**,
**fail** or **partial**; never turn an unverified claim into a pass.

## 1. Scope and diff

- State the scope: module(s), phase, wave or full repo; list changed files and
  modules from `mygrace impact`.
- Read the diff and the affected contracts; do not review only the test summary.
- Check that public interfaces, `docs/graph-index.xml`, per-module files and
  verification references agree. Run `mygrace ci` and `mygrace lint --strict`.
- Confirm no unrelated files, secrets, `.mygrace/` state, `dist/`, or generated
  artifacts were committed by hand.

## 2. Contract and code

- Every changed module preserves `MODULE_CONTRACT`, `MODULE_MAP`,
  `CHANGE_SUMMARY` and semantic block boundaries; the implementation matches the
  stated scope and depends.
- New public exports/functions appear in `MODULE_MAP`; removed ones are gone from
  contracts, docs and verification references.
- Errors follow the ADR-3 boundary (typed error / exit code); no swallowed
  failures or silent fallbacks.

## 3. Verification quality

- Every module maps to real test files and canonical `<module-checks>`; the
  command is reviewable and trust-gated (no `--allow-unsafe-commands` in CI).
- Tests assert behaviour, not just snapshots/mocks of the implementation;
  negative and edge cases match the risk.
- Manual/agent-run results are labelled as such; missing external tools or an
  absent second model family are reported honestly (`NOT PERFORMED`), never
  replaced with fabricated output.

## 4. Evidence, freeze and decisions

- `<evidence>` attributes are honest: `verifierModel`/`verifierFamily` name a
  real verifier, `verdict` matches what was observed, `head` points at the
  commit reviewed; `--require-independent` warnings are addressed or accepted
  explicitly.
- Frozen acceptance artifacts (`docs/freeze.json`) match; `lint/ci --frozen`
  has no unexplained drift. Refreeze only after review with a recorded reason.
- `docs/decisions/<Phase>.md` and `docs/reviews/<Phase>.md` exist for a closed
  phase; findings stay in the ledger with resolution evidence; independence is
  stated (self-review is not independent verification).
- Provenance is recorded metadata, not cryptographic proof; do not overclaim.

## 5. Trust, guard and CI

- `.mygrace/trust.json` is current only for reviewed commands; command changes
  require re-trust. `mygrace trust --diff` explains drift.
- Git hooks (`setup hooks`) and CI (`setup ci`) enforce only trust-free `ci` by
  default; enabling `ci --tests` in CI is an explicit security decision.
- Guardrails and the DSH guard are workflow enforcement, not a sandbox; guard
  audit logs are local guard-side evidence, not proof of every edit/commit.
- Hooks/CI/guard never record trust on the reviewer's behalf.

## 6. Multi-agent safety

- Writer ownership is disjoint per module/file; shared task write scopes were
  recorded and respected; the controller (lead) owned index files and final
  integration.
- No two agents wrote the same file concurrently; merged diffs were re-read and
  re-tested after integration; trust/gates were run by the integrator, not
  assumed from worker reports.
- Worker claims are backed by the merged diff and a reproduced command result.

## 7. Verdict

- **pass** — checks pass and no unresolved blocking finding.
- **partial** — usable with documented gaps/risks; list them and who owns them.
- **fail** — blocking correctness, integrity, security or honesty finding;
  include exact file/line evidence and a reproduction.
