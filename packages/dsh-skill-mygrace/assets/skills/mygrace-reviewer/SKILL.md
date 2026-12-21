---
name: mygrace-reviewer
description: "Review MyGRACE integrity: run the codified lint gate, then check what tooling cannot (contract↔code match, verification quality, trust hygiene). Use before merging waves, after refactors, or at phase boundaries."
whenToUse: "Before merging a wave, after a refactor, at a phase boundary, or when drift or a stale trust record is suspected."
---

# Integrity review

## Review rules (Wave 20)

Follow [`docs/review-rules.md`](../../../docs/review-rules.md) for the full checklist: scope/diff, contract↔code, verification quality, evidence/freeze/decisions/reviews honesty, trust/guard/CI, multi-agent safety, and pass/fail/partial verdicts. Never convert an unverified claim or missing second model family into a pass.

## Review criteria (adapted from dev-skills review-rules)

Apply these five criteria alongside `docs/review-rules.md`. For each issue state
the location, triggering scenario or maintenance consequence, basis, and the
smallest fix; separate real defects from suggestions and trade-offs for the
user, and do not invent issues to fill a count.

1. **Correct and complete** — meets the requirement; no triggerable bug or
   missing behavior.
2. **Minimum necessary change** — reuses existing code; a smaller-area approach
   with fewer concepts; weigh maintenance cost, not just diff size.
3. **Complexity proportionate to benefit** — state trigger likelihood,
   consequences and cost; list unlikely-case safeguards as trade-offs; do not
   reject a necessary safeguard just because it handles a race.
4. **Enough extensibility** — will the next similar change be easier? Test
   against concrete changes, not hypothetical frameworks.
5. **Less to understand, clear ownership** — less context needed; state,
   decisions and resources have an owner; failures trace to the responsible
   layer and the change can be rolled back; avoid duplicated rules.

## Cross-family review (optional, human-initiated)

A same-family review is self-review, never independent verification. Cross-family
review needs a model from another family via an operator-provided CLI; follow
[`docs/harness/cross-family-review.md`](../../../docs/harness/cross-family-review.md)
and record the actual reviewers. If no second family or human reviewer is
available, write `Independent cross-review: NOT PERFORMED — <reason>` and
`Independent: no` in `docs/reviews/<Phase>.md` per
[`docs/reviews/README.md`](../../../docs/reviews/README.md); never substitute the
same family and call it independent, and never invent a reviewer or verdict.

## First pass — automated (do this first)

Run `mygrace ci --format json --path <root>` first — the umbrella gate that runs
strict lint, checks index readability and verification coverage, and (with
`--tests`, trust required) the scoped test suite. Then, when you need the raw
findings, `mygrace lint --strict --format json --path <root>`. Lint enforces:
XML validity, all field drift, duplicates, missing PATH/DEPENDS/VERIFICATION_REF,
phase status/steps drift, index caps, entity size budgets, name-aware block
pairing and contract fields. Report its finding codes; do not re-check by hand
what it already covers.

Then run the read-only query trio — `mygrace trace <M-XXX> --format json`
(chain gaps: MISSING_VERIFICATION_REF, VERIFICATION_FILE_MISSING,
TEST_FILE_MISSING, MODULE_PATH_MISSING), `mygrace impact --files <changed>`
(blast radius/dependents) and `mygrace next --path <root>` (does the tooling
agree with the review?).

Also check:

- `mygrace status --format json --path <root>` — counts and lint summary;
- `.mygrace/trust.json` — present, current (no stale/missing entries), and
  `.mygrace/` gitignored; otherwise `mygrace trust` is needed after review;
- `docs/verification/V-M-XXX.xml` — `<module-checks>` present in the canonical
  location (module-file fallback is deprecated and should be flagged to the owner).

## Modes

- **scoped-gate** (default): the changed module's index entry, its
  `docs/modules/M-XXX.xml`, changed source files, and its verification file.
- **wave-audit**: after a wave — all modified statuses, phase step counts,
  new verification entries, spot-check 2–3 entity files.
- **full-integrity**: at phase boundaries — every index entry ↔ file, no orphans,
  STATUS consistency, CrossLink bidirectionality, caps/budgets.

## What only a human/agent can check

- Contract ↔ code: does the implementation match PURPOSE/SCOPE/interfaces?
- Verification quality: do scenarios assert observable behaviour (not "returns
  true"), do failure paths have checks, are log markers actionable?
- Trust hygiene: were the executed commands reviewed before `mygrace trust`?
- Change discipline: indexes updated in the same change as the code.

## Output

```
MyGRACE Review Report
=====================
Mode: scoped-gate / wave-audit / full-integrity
Lint: N errors, M warnings (codes: ...)
Trust: current / stale / missing / not gitignored
Contract↔code: PASS / issues
Verification quality: PASS / issues
Summary: PASS / FAIL
```

Rules: smallest useful scope; index consistency is critical; never auto-fix
contracts or architecture — propose the change; escalate when a scoped check
reveals wider drift.

## Capsule fast path (experimental, v1.6)

If this project ships qualified capsules (`mygrace capsule list --format json` shows
`qualified: true`), prefer the `after-change` (lint --changed → ci → impact, then a judgment to `mygrace-fix`) capsule over re-deriving the sequence:

```bash
mygrace capsule run <name> [--module M-XXX]
mygrace capsule continue <run-id>   # after a judgment step
```

If the run reports `CAPSULE_DEOPT`, stop and follow the source skill procedure
above; capsules never replace this skill and never execute anything beyond the
read-only MyGRACE CLI allowlist. Qualify first if the capsule is not qualified:
`mygrace capsule qualify <name> --fixture examples/demo-store`.

## Recovery: refresh indexes after drift (merged from mygrace-refresh in v2.0)

When lint reports drift, fix by class instead of hand-editing XML blindly:
`ORPHANED_INDEX_ENTRY` (delete the entry or restore the file), `MISSING_INDEX_ENTRY`
(add it), `*_DRIFT` (decide the truth, then update the index; change the contract
only with approval), `PATH_MISSING`/`DEPENDS_UNKNOWN`/`VERIFICATION_REF_MISSING`
(fix the reference), `ENTITY_TOO_SMALL|LARGE`/index caps (split/enrich or change
budgets deliberately). Re-run `mygrace trust` after any docs/config edit, then
`mygrace lint --strict` and `mygrace ci`.

