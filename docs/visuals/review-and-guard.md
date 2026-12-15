# Review, guard and multi-agent flows (conceptual visuals)

These are **conceptual process diagrams** (Mermaid, rendered by your Markdown
viewer). They explain the human/agent workflow; the machine-generated graph of
MyGRACE's own modules remains `mygrace diagram` (`docs/diagrams/*.json`, checked
by `diagram --check`). Nothing here claims live guard verification or
independent review that has not happened — see `docs/guard-pilot.md` and
`docs/reviews/README.md`.

## 1. Guard + gates lifecycle

```mermaid
flowchart TD
  E["Edit / write a file"] --> G{"MyGRACE guard<br/>(DSH plugin, advisory or strict)"}
  G -->|"mapped module"| A1["allow · audit guard_edit"]
  G -->|"unmapped · strict"| D1["deny with module hint · audit guard_deny"]
  G -->|"unmapped · advisory"| W1["warn · audit guard_warn"]
  G -->|"MYGRACE_GUARD_BYPASS=1"| B1["allow · audit guard_bypass"]
  A1 --> CI["mygrace ci<br/>strict lint + status + coverage"]
  W1 --> CI
  B1 --> CI
  CI -->|"pass"| C1["dirty cleared · audit guard_gate_cleared"]
  CI -->|"fail"| FIX["fix before commit / push"]
  C1 --> J{"git commit / push"}
  J -->|"pre-commit hook"| CI
  J -->|"pre-push hook: ci + verify --all"| V["mygrace verify<br/>project commands, trust-gated"]
  V -->|"trust current + tests pass"| PUSH["push"]
  V -->|"no trust / failure"| STOP["stop; human reviews + mygrace trust"]
```

Limits: the guard and hooks are workflow enforcement, **not a sandbox**, and
never record trust. `setup guard stats` reads local `.mygrace/audit.log` for
guard-side M1/M3 signals; it cannot prove every commit ran a gate.

## 2. Review flow (Wave 19–20)

```mermaid
flowchart LR
  S["Scope: mygrace impact + diff"] --> AG["Automated gate:<br/>mygrace ci + lint --strict"]
  AG --> CC["Contracts ↔ code ↔ indexes ↔ verification"]
  CC --> VQ["Verification quality:<br/>real tests, trust-gated commands"]
  VQ --> EH["Evidence honesty:<br/>provenance, --require-independent"]
  EH --> FR["Freeze / decisions / cross-review:<br/>lint --frozen, ledgers"]
  FR --> R{"Verdict"}
  R -->|"pass"| M["merge / close phase"]
  R -->|"partial"| D["document gaps + owner"]
  R -->|"fail"| X["fix and re-review"]
```

Checklist and verdict definitions: `docs/review-rules.md`. A same-family review
is recorded as self-review; if no second family/human is available, the review
ledger must say `Independent cross-review: NOT PERFORMED — <reason>`.

## 3. Multi-agent write ownership

```mermaid
flowchart TB
  L["Lead / controller"] -->|"owns"| IDX["indexes · contracts · freeze · trust<br/>setup/hooks/guard/ci"]
  L --> T1["Shared task: M-A<br/>write scope src/a, test/a"]
  L --> T2["Shared task: M-B<br/>write scope src/b, test/b"]
  T1 --> W1["Worker A"]
  T2 --> W2["Worker B"]
  W1 -->|"disjoint files"| M["Merge sequentially"]
  W2 -->|"disjoint files"| M
  M --> R["Lead: re-read diff, lint/ci, tests, review"]
  R -->|"pass"| DONE["announce result"]
  R -->|"fail"| FIX["steer / stop worker, re-partition"]
```

Rules: one writer per file/module; disjoint write scopes recorded before work;
no concurrent global writes; workers never commit `.mygrace/`, `dist/` or
scratch files; claims are verified on the merged tree. See
`skills/mygrace/grace-multiagent-execute/SKILL.md`.
