# Decisions ledger

One file per phase: `docs/decisions/<Phase-N>.md`. It records acceptance-relevant
decisions that are not obvious from code or test output. `mygrace phase freeze
<Phase-N>` hashes this file (when present) into `docs/freeze.json`, and
`lint/ci --frozen` flags later edits as `FREEZE_DECISIONS_DRIFT`.

Keep it short and evidence-linked. Do not write fake results or fake independent
verification.

## Template

```markdown
# Decisions — Phase-N

- **Date:** 2026-12-15 · **Author/implementer family:** deepseek
- **Scope:** what was accepted.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | ... | ... | `docs/verification/V-M-XXX.xml`, test name |

## Accepted risks / debt

- ...

## Independent verification

- **Status:** performed / not performed (be explicit)
- **Verifier:** model/family or human, or `none`
- **What was checked:** ...
- **Known gaps:** ...
```

## Rules

1. Record decisions when they change acceptance scope, verification method,
   compatibility or risk — not every implementation detail.
2. Reference evidence that exists in the repo; never invent a verifier or a run.
3. Independent/cross-model review is recorded separately in `docs/reviews/<Phase-N>.md` (see `docs/reviews/README.md`); if no second family/human is available, record `NOT PERFORMED` honestly.
4. Changing a frozen decision list requires a deliberate `--force` refreeze and a
   note explaining why.
