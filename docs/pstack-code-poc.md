# pstack code-writing pilot (Phase 2 start)

**Date:** 2026-12-17  
**Preceded by:** [PoC report](pstack-poc.md), [ADR-20](adr/ADR-20-pstack-optional-companion-pack.md)  
**Status:** completed in a disposable scratch copy; no MyGRACE core files changed

## Objective

Exercise one **code-writing** pstack workflow (`poteto-mode` + `feature`
playbook, plus `architect` and relevant principles) through the DSH adapter on a
small MyGRACE-governed project. This checks whether pstack's code path works
inside DSH without violating MyGRACE contracts/indexes/trust, before
productizing the optional provider/installer.

## Setup

- Scratch project: `/tmp/pstack-code-poc`, a copy of `examples/demo-store`
  (MyGRACE demo with M-MONEY, M-CATALOG, M-CART), git baseline commit
  `093c688`. Ceiling: no commits, no PR, no core repo edits.
- Baseline: 16 tests passing.
- pstack pack: 0.15.51 at `~/.dsh/pstack-pack`; loader skill `pstack` in DSH;
  adapter `DSH_ADAPTER.md` (repo: `docs/harness/pstack-dsh.md`).
- Task: add `removeItem(cart, productId, quantity?)` to `M-CART` with contract,
  tests and verification scenarios. Specification:
  - absent product → `CartError` containing `productId`;
  - omitted quantity → remove the whole entry, return same cart;
  - provided quantity → positive integer only; greater than stored → `CartError`;
    equal → remove entry; smaller → decrement; preserve prices/order; return
    same cart;
  - don't alter catalog/money behavior.

## Result

Changed four scratch files (96 insertions, 2 deletions):

- `src/cart/index.ts` — new `removeItem` with `START_CONTRACT` and
  `START_BLOCK_FIND_ITEM` / `BLOCK_VALIDATE_QUANTITY` / `BLOCK_REMOVE_ITEM`;
  updated scope/MODULE_MAP/CHANGE_SUMMARY (`v1.1.0`).
- `src/cart/index.test.ts` — six focused tests for whole removal, decrement,
  exact removal, invalid quantity, over-removal and missing product (including
  no mutation on errors and preserving order).
- `docs/modules/M-CART.xml` — `fn-removeItem` annotation and notes.
- `docs/verification/V-M-CART.xml` — scenarios 6–11; canonical
  `<module-checks>` unchanged.

Verification (re-run independently by the controller):

- `cd /tmp/pstack-code-poc && bun test` → **exit 0, 22 pass / 0 fail,
  48 expect() calls**.
- `mygrace lint --strict --path /tmp/pstack-code-poc` → **0 errors / 0 warnings**.
- `mygrace ci --path /tmp/pstack-code-poc` → **CI PASS** (trust-free mode; tests
  were run directly with `bun test`, not via trust-gated verify).

## pstack run report

**Actually loaded/used:** DSH bridge `pstack`, DSH adapter,
`poteto-mode/SKILL.md`, `playbooks/feature.md`, `architect/SKILL.md`,
`principle-laziness-protocol/SKILL.md`,
`principle-test-behavior-not-implementation/SKILL.md`. `tdd` was read but its
failing-first loop was not applied (feature task; tests written with the
implementation). No `principle-*` outside this list was cited.

**Adapted decisions:**

- Feature playbook asks for delegation with a configured feature model. The
  worker was at delegation depth 0 and followed the adapter's single-owner rule:
  it owned the diff directly, re-read the final diff against the contract for
  review separation, and did not spawn nested agents. No Cursor model slug was
  used; session settings were inherited.
- The four-item throughput checkpoint was recorded with `todo_write`: blocking
  first steps checked; independent workstreams n/a (one module, one writer);
  shared mutable state n/a (single owner, in-place mutation per contract);
  smallest safe decomposition — one owner for M-CART.
- `architect` compared a single `removeItem` with optional quantity vs separate
  helpers; a single public method with optional quantity won (smaller API,
  no duplicated validation). `principle-laziness-protocol` kept the diff small;
  `principle-test-behavior-not-implementation` drove public-API behavior tests.
- `arena`/`interrogate` were not run: the design was not contested enough and
  pstack is non-model-specific here.
- Cursor-only steps skipped: `.cursor` paths, Cursor Automations/Bugbot/cloud/
  PR automation, Cursor model rules, `cursor-team-kit` `/deslop`.
- pstack `commit liberally` / rebase / PR steps were skipped because this was a
  no-commit, no-PR scratch pilot. No commit was created in the scratch repo and
  no PR was opened.

**DSH tools used:** `skill`, `read`, `bash`, `apply_patch`, `todo_write`.

## What worked

- pstack feature playbook + architect + principles produced a clean, small,
  contract-aware implementation without Cursor-only functionality.
- MyGRACE semantic markup, contract and verification file updates were
  preserved; `mygrace lint --strict` confirmed index/contract consistency.
- pstack deferred appropriately to MyGRACE's source-of-truth and testing
  discipline. No conflicts with the contract or indexes surfaced.

## Gaps and follow-ups for productization

1. **Delegation path not exercised.** `Task`/`poteto-agent` and multi-model
   review were unavailable at depth 0. The single-owner adaptation works, but
   Phase 2 should separately test pstack delegation with DSH Agent Teams and
   explicit model choices (only actually available models; otherwise
   `inherit-parent`).
2. **Trust-gated verification not exercised.** The scratch demo has no trust
   record; tests ran directly. A productization scenario should exercise
   `mygrace trust` (human) + `mygrace verify` with pstack-generated changes.
3. **No-commit/no-PR mode needs to be a first-class adapter option.** The
   feature playbook's commit/PR/rebase/ship steps assume a normal repo. The
   adapter should expose a clear "pilot/no-PR" mode (skip commit/PR with one
   line), and a normal mode for real tasks with explicit user request.
4. **TDD is not forced by the feature playbook.** `tdd` was loaded but not
   applied; a future verification-bridge pilot can decide whether to require a
   failing-first step for bug-fix/feature work.
5. **Observability gap (pre-existing demo style).** `V-M-CART` lists required
   log markers for `addItem` blocks; the demo code has no log calls, and the new
   `removeItem` blocks also have none. Not a pstack regression, but it shows
   `mygrace verify`/demo lint does not currently enforce markers in this demo;
   productization should decide whether to add markers/tests.
6. **Packaging remains external.** The bridge is now in repo and pushed, but
   the 60-skill pack is still an external `~/.dsh/pstack-pack` install with no
   `setup install --pstack`, provider package, or license distribution step.

## Verdict

**Code-writing playbook works in single-agent DSH mode.** The integration is
viable, and the adapter's MyGRACE rules held. The remaining Phase 2 work is
productization and a delegation/trust-gated scenario, not rescue of the
approach. Next step: optional provider/installer with pinned pack, then one
Agent Teams-based code scenario.
