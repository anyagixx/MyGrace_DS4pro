# pstack verification-generator and formal opt-in pilots

**Date:** 2026-12-17 (pre-v4.23.0)  
**Bridge:** [pstack-verification-bridge.md](harness/pstack-verification-bridge.md)  
**Related:** [Phase 3 report](pstack-phase3.md), [ADR-20](adr/ADR-20-pstack-optional-companion-pack.md)

## Outcome

Both opt-in pilots ran end to end in scratch copies; no production source in the
main repo was changed by the pilots, no `.cursor` files were created, no trust
was recorded, and no persistent toolchains were installed.

- **Verification generator (`create-verification-skill` → MyGRACE kit):** PASS
  with a faithful library-API adaptation; 3 feature maps, 12 scenario scripts,
  a generated runner and evidence all worked. It exposed one real MyGRACE lint
  bug (fixed in v4.23.0) and three demo-store gaps (fixed in v4.23.1).
- **Formal opt-in (`create-formal-verification-skill` / TLA+ + `statechart`):**
  executed with an explicitly opted-in scratch-only pinned `tla2tools.jar`
  (checksum verified, not installed system-wide/committed). TLC found a real
  counterexample: two valid `addItem` calls could exceed stock. The demo-store
  code was fixed in v4.23.1; the scratch model and its historical counterexample
  output remain unchanged as pilot evidence.

## 1. Verification-generator pilot

**Scratch project:** `/tmp/pstack-verify-pilot` (copy of `examples/demo-store`,
a MyGRACE library project M-MONEY/M-CATALOG/M-CART). No main-repo edits.

**Guide used:** bridge `pstack`, DSH adapter, `PSTACK_VERIFICATION_BRIDGE.md`,
pstack `create-verification-skill/SKILL.md` + its `references/feature-map-example/`,
MyGRACE `templates/verify-kit/*`, and `mygrace lint` map validation rules.

**Generated/adapted kit:**

- `docs/verification/PLAYBOOK.md` — Launch (Bun runtime + public module import
  readiness), Doctor (one read-only command importing all 12 public exports),
  Drive (`bun --eval` against public `src/*/index.ts`), Evidence, Cleanup,
  Helpers and trust/blind-spot guidance; marked as a pilot draft.
- `docs/verification/features/README.md` +
  `features/{money,catalog,cart}/feature-map/<map>.md` — 12 criteria with
  scenario links, pstack's user-POV/gotchas as extra H2 sections, explicit
  `## Not covered` and valid `Module: M-*` lines.
- `docs/verification/scenarios/{money,catalog,cart}/*.mjs` (12 scripts) +
  `_kit.mjs`; `scripts/mygrace-verify/verify.mjs` from the MyGRACE template.
  Scripts drive real public library exports; no test/internal imports, no
  mocks, no server/UI/CLI was invented.
- No `.cursor` / project-local skill, no trust record, no V-M `<check-2>` wired
  (runner was executed directly as the bridge requires for an untrusted
  project).

**Observed commands/results:**

- `node scripts/mygrace-verify/verify.mjs run --map cart` → **4 passed, 0 failed**;
  evidence under `.mygrace/evidence/<run-id>/`.
- `node scripts/mygrace-verify/verify.mjs run` → **12 passed, 0 failed**;
  clean re-run → **12 passed, 0 failed**; first evidence survived cleanup.
- `mygrace lint --strict --path /tmp/pstack-verify-pilot` → **0 errors / 0
  warnings**; `mygrace ci --path /tmp/pstack-verify-pilot` → **CI PASS** (3/3
  modules covered; tests not executed because the scratch project has no trust).
- No `.cursor` path exists in the scratch project.

### What pstack got right / what was adapted

- Right: interview-from-repo, user-entry-point proof, action + resulting-state
  evidence, exact error assertions, cleanup preserving evidence, user-POV
  gotchas, and explicit gaps.
- Adapted: the project-local `.cursor/skills/verify-<app>/` skill became the
  PLAYBOOK + maps + scripts; launch/doctor/drive were ground truth for a
  library (no HTTP/UI harness); multi-feature scope produced three maps.
- Not applicable: maintenance loop, commit/PR/shipping, formal/statechart,
  trust recording, `.cursor` outputs.

### Findings from the pilot

1. **MyGRACE lint bug (fixed for v4.23.0):** `lintFeatureMaps` matched criteria
   with `FEATURE_CRITERION_RE` but dropped the `#n` suffix from the duplicate
   key, so the documented template pattern (`checkout.submit#1` and
   `checkout.submit#2`) was falsely rejected as `FEATURE_MAP_CRITERION_DUPLICATE`.
   Fix: keep the full `map.sub#n` as the criterion id in `src/grace-lint.ts`;
   regression updated in `test/grace-init.test.ts` (the verify-kit test now uses
   two `#n` criteria on the same sub-feature). `bun test test/grace-init.test.ts`
   → 22 pass, lint 0/0.
2. **Demo-store product gaps (all fixed in v4.23.1, generator + tests + docs):**
   - cumulative stock: `sku-1` stock 3 could reach quantity 4 through two
     `addItem(cart, catalog, "sku-1", 2)` calls (validation checked the requested
     quantity, not accumulated + requested); confirmed both by TLC below and
     directly with `bun --eval`; `addItem` now checks existing + requested stock;
   - catalog was documented as immutable/frozen but `createCatalog` returned a
     mutable array/object; it now returns frozen product copies in a frozen
     catalog, isolated from caller input;
   - `parseAmount("1 2")` returned `1200` because internal whitespace was
     stripped; it now trims only leading/trailing whitespace and rejects
     internal whitespace (`parseAmount("1 2")` throws `MoneyError`).
3. **Workaround before the fix:** the pilot named criteria uniquely per
   sub-feature (`money.parse-valid#1`, etc.). With the lint fix, both naming
   styles are valid as long as full `sub#n` ids are unique.

## 2. Formal opt-in pilot

**Toolchain probe:** Java 27 present; no Lean, Lake, mise or TLC installed.

**Opt-in execution:** because the user explicitly asked to proceed with the
formal opt-in pilot, a pinned `tla2tools.jar` **v1.7.4** was downloaded into the
scratch folder `/tmp/pstack-formal-pilot/` only
(SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`,
matching the URL/checksum in pstack `statechart/scripts/run.ts`), and pstack
`statechart.ts` was run with `TLA2TOOLS=/tmp/pstack-formal-pilot/tla2tools.jar`
and `JAVA=/usr/bin/java`. Nothing was installed system-wide, committed, or
added to project commands; no `.cursor` artifacts.

**Model:** `/tmp/pstack-formal-pilot/cart-stock/CartStock.tla` models the actual
cart behavior: `Add(n)` accepts any `n in 1..Stock` and, when an item is
already present, adds it to the existing quantity; `Remove`/`Clear`; invariant
`qty <= Stock`. `Stock = 3`.

**Result:** `statechart` ran TLC and produced
`out-buggy/{report.md,chart.mmd,tlc.out}` with exit 1 (invariant broken).
Shortest path (2 steps):

```
qty=0 inCart=FALSE
Add: qty=1 inCart=TRUE
Add: qty=4 inCart=TRUE
```

This is the same cumulative-stock gap found by the verification pilot; actual
code confirmed with `addItem(..., 2); addItem(..., 2)` → quantity 4 for stock 3.
The finding was reported first and fixed in v4.23.1; the scratch model is kept
as historical formal evidence. No other formal toolchain is installed; default
MyGRACE gates do not run formal checks.

## Limits and follow-ups

- Verification map/runner work was not wired into the scratch `V-M-*` and no
  `mygrace trust`/`mygrace verify` was run there (the bridge requires a human
  trust cycle for project commands); the pilot ran the runner directly.
- Formal pilot is a hand-written bounded model of one library property, not a
  generated project-local formal skill kept in sync; no Lean/TLC toolchain was
  installed persistently. A future opt-in formal record belongs under
  `docs/verification/formal/<area>/README.md` per the bridge.
- The demo-store gaps were fixed in v4.23.1 by updating the generator
  (`scripts/gen-example.ts`), generated tests/docs and module notes; the demo
  suite now has 18 tests (was 16).
- The lint fix is included in v4.23.0 and the three demo-store fixes in
  v4.23.1; pilot scratch artifacts live only under `/tmp/` and are not release
  artifacts.
