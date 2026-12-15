# Cross-review ledger

One file per phase: `docs/reviews/<Phase-N>.md`. It records an independent or
cross-model review of a phase's acceptance evidence — or honestly records that
no independent reviewer was available. `mygrace phase freeze <Phase-N>` hashes
this file (when present) into `docs/freeze.json`, and `lint/ci --frozen` flags
later edits as `FREEZE_REVIEWS_DRIFT`.

## Template

```markdown
# Cross-review — Phase-N

- **Date:** 2026-12-15
- **Implementer family:** deepseek
- **Reviewer:** model/family, human name, or `none`
- **Independent:** yes / no — why
- **Scope:** files / modules / evidence reviewed
- **Verdict:** pass / fail / partial

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | ... | ... | ... |

## Second-family availability

- **Available:** yes / no — what was tried
- **If no:** review performed by same family / not performed; residual risk recorded in `docs/decisions/<Phase-N>.md`

## Limitations

- ...
```

## Honesty rules

1. If no second model family or human reviewer is available, write
   `Independent cross-review: NOT PERFORMED — <reason>` and set `Independent: no`.
   Never invent a reviewer or a verdict you did not obtain.
2. A same-family review can be recorded as a **self-review**, never as
   independent verification; `lint/ci --require-independent` still treats
   same-family evidence differently.
3. Findings stay in the ledger even when fixed; link the evidence that resolved
   them.
4. Cross-review is a human/process record. `--frozen` detects accidental edits;
   it cannot prove who performed the review.
