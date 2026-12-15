# Adoption guard pilot (Wave 18)

Purpose: collect honest evidence on whether the DSH guard and git hooks make
agents actually edit through MyGRACE, before making `strict` the default for new
projects. **No pilot results are fabricated here**; this file defines the
protocol and the current status.

## Current status (v4.10.3)

- Guard bundle shipped: `packages/mygrace-guard` (`0.2.0`), installed with
  `mygrace setup guard install --profile web` (uses `dsh plugin add`).
- Verified: bundle install/status/remove in a temp DSH profile; `--dump-config`
  composes the row (`mode: advisory`); plugin logic unit-tested with a mock DSH
  context (`node --test packages/mygrace-guard/test/policy.test.mjs`).
- **Not yet verified:** edit/commit/push gating inside a **booted** DSH session
  driven by a real model. This is the first manual step of the pilot.
- Git hooks (`setup hooks`) and CI workflow (`setup ci`) are shipped and tested.
- External users: 0; this is internal pilot preparation.

## Rollout

1. **Advisory (default, 1 week):** install the guard + hooks on the internal
   MyGRACE repo and 1–2 volunteer repos; collect `setup guard stats` and hook
   outcomes; log false positives and bypasses. Do not block anyone.
2. **Strict (opt-in, 1 week):** edit the profile's `mygrace-guard` row config to
   `mode: strict`; run the same repositories. Keep `MYGRACE_GUARD_BYPASS=1` as a
   logged user escape hatch; do not remove it.
3. **Decision:** if thresholds pass, `setup init` writes strict-by-default for
   **new** projects and existing projects stay advisory until `setup guard
   upgrade`; otherwise stay advisory and fix the UX.

## Manual verification checklist (booted DSH session)

- [ ] `mygrace setup guard install --profile web`; restart harness; confirm
      `mygrace-guard` in `dsh --profile web --dump-config`.
- [ ] In an advisory session on a MyGRACE project: edit an unmapped source file
      (expect warning, no denial; `.mygrace/audit.log` gets `guard_warn`); edit a
      mapped file (`guard_edit`); run `mygrace ci` (`guard_gate_cleared`).
- [ ] Switch row to `mode: strict`, start a **new** session: unmapped source
      edit is denied with the module hint; mapped edit passes; `git commit`
      without a successful gate is denied; after `mygrace ci` it passes;
      `git push` without trust is denied, and after human `mygrace trust` +
      `verify` it is not.
- [ ] `MYGRACE_GUARD_BYPASS=1` allows + logs `guard_bypass`; remove it afterwards.
- [ ] `mygrace setup guard remove --profile web` restores the profile; no
      hand-edited profile files were used.

## Metrics

`mygrace setup guard stats --path <repo>` reads `.mygrace/audit.log` locally:

- **M1 edit coverage:** mapped edits / (mapped + warned + denied + edit bypasses);
  only captured for guard-observed edits (advisory unmapped edits that were
  allowed are counted as warnings).
- **M3 bypass rate:** bypass events / guarded attempts (from the same log).
- **Gate clears:** successful `mygrace ci`/`lint --strict`/`verify` after dirty
  edits (a guard-side signal, not proof of every commit).
- **M2 gate pass / M4 false positives:** measured from hook/CI/commit records and
  pilot notes manually; the guard log alone cannot prove every commit ran a gate.

Thresholds to make strict the default for new projects: edit coverage >= 90%,
gate pass >= 95%, bypass <= 5%, false positives <= 2% (see ROADMAP/ADR-17).
Small samples are reported with raw counts, not extrapolated percentages.

## Rollback

- `mygrace setup guard remove --profile web` (or set `mode: advisory` in the row).
- `mygrace setup hooks remove --path .` (only managed hooks are removed).
- `mygrace setup ci remove --path .` (only the managed workflow is removed).
- The guard never records trust and never edits source/tests; removing it leaves
  MyGRACE indexes and evidence untouched.
