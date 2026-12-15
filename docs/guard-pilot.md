# Adoption guard pilot (Wave 18)

Purpose: collect honest evidence on whether the DSH guard and git hooks make
agents actually edit through MyGRACE, before making `strict` the default for new
projects. No pilot result here is invented; the live runs are dated and kept
separate from the unit/mock tests.

## Decision (2026-12-15): remain advisory by default

- **Live verification passed**: in a booted DSH 0.3.0-rc.2 session with a real
  model, advisory logged `guard_warn`/`guard_edit`/`guard_gate_cleared`; strict
  denied unmapped edits and stale commit/push while allowing mapped edits and
  the trust-gated `pre-push` hook after human `mygrace trust`.
- **Strict is not adopted as the default for new projects yet.** This was a
  synthetic single-project probe on one day (1 module, 2 tests), not the
  2-week advisory→strict pilot on real repositories. M2 (gate pass) and M4
  (false positives) were not measured over real usage; there was no second
  project, no sharded graph, no external user and no independent reviewer.
- Strict remains available opt-in (`mode: strict` in the profile row). Revisit
  strict-by-default only after a real 2-week pilot on >=2 repositories with
  >=20 guard-observed edits per mode, M1 coverage >= 90%, M2 gate pass >= 95%,
  M3 bypass <= 5%, M4 false positives <= 2%, plus shard support and broader
  tool coverage.
- Backlog from the pilot: sharded `graph-index.xml` support; inline feedback
  for advisory unmapped edits; gating non-`edit`/`write` file mutations; real
  multi-repo metrics.

## Environment (2026-12-15)

- mygrace 4.15.0 · DSH 0.3.0-rc.2 · profile `web` · guard package 0.2.0.
- Pilot project: `/home/truffle/Downloads/mygrace-guard-pilot` (disposable
  synthetic project: module `M-001` → `src/greeting.js`, 2 tests; local bare
  remote `/tmp/mygrace-guard-pilot-remote.git`; external users 0).
- Commits: baseline `ea10d88`, V-M cleanup `5648866`, strict commit gate check
  `540b5b1`; branch `main`; pushed to local bare remote.
- Advisory live probe and strict session
  (`session-c41d7699-6c56-434f-9bbb-db6ba24bd4ec`) ran in
  `--workspace-write` with real model calls; the first (wrong-workspace) attempt
  in `...-remote.git` produced no audit because guard ignores non-MyGRACE repos.
- Trust was recorded **by the human** at 22:20 local; guard/hooks/agent never
  wrote `.mygrace/trust.json`.
- Profile patch backup: `~/.dsh/profiles/web/cordis.patch.yml.bak-2026-12-15-1924`.
  The strict override block was removed after the pilot; the row is `advisory`
  again and the guard stays installed.

## Live verification results

### Advisory (`mode: advisory`, booted DSH session)

| Check | Result |
|---|---|
| Install/status/row | `setup guard install --profile web` linked the bundle; `--dump-config` showed `mode: advisory` |
| Unmapped source write (`lib/__guard_pilot_unmapped__.js`) | Allowed; audit `guard_warn` (`MYGRACE_MODULE_MISSING`); advisory does **not** surface an inline warning to the model |
| Mapped edit (`src/greeting.js`, M-001) | Allowed; audit `guard_edit` (edit + revert) |
| `mygrace ci` after edits | PASS (0/0, 1/1 coverage); audit `guard_gate_cleared` (twice) |
| Cleanup / tree | probe file deleted, mapped file reverted, `git status` clean |
| Guard stats (5 guard events) | M1 2/3 (67%), warnings 1, denied 0, edit bypasses 0, all bypasses 0, gate clears 2 |

Local snapshots: `/tmp/pilot-advisory-audit.log`, `/tmp/pilot-stats-advisory.txt`;
`.mygrace/audit-advisory.log` keeps the later command_run lines (trust/verify).

### Strict (`mode: strict`, booted DSH session `session-c41d7699-…`)

| Check | Result |
|---|---|
| Profile row | `--dump-config` showed `mode: strict` (override block in profile patch) |
| Unmapped source write | **Denied** — `MYGRACE_MODULE_MISSING`, hint names the missing module mapping; file not created (attempted twice, both denied) |
| Mapped edit | Allowed; audit `guard_edit`, module `M-001` |
| `git commit` while dirty | **Denied** — `MYGRACE_GATE_STALE`; after `mygrace ci` the commit succeeded: `540b5b1 pilot: commit gate check`, with pre-commit `ci` PASS |
| `git push` while dirty | **Denied** — `MYGRACE_TRUST_REQUIRED` (audit in first strict run) |
| Docs/non-source edit | Allowed; no guard event, but it marks the session dirty for the commit gate |
| `mygrace ci` | PASS; `guard_gate_cleared` logged; `Verify: 1 ok` |
| Trust before human action | `trust --check` exit 1 (no record); direct `sh .git/hooks/pre-push` exit 2: ci PASS, then `UNTRUSTED_PROJECT`, test not executed |
| Trust after human action | `trust --check` current; `pre-push` exit 0: ci PASS + `verify --all` (`bun test`, 2 pass, `Verify: 1 ok`) |
| Push | first `git push -u origin main` failed on refspec because branch was `master` (hook not reached); after `git branch -m main`, `git push -u origin main` ran the pre-push hook and pushed `540b5b1`/`5648866`/`ea10d88` to the local bare remote |
| Final tree | clean; trust unchanged by guard/agent; probe files absent |
| Guard stats (16 events) | M1 4/6 (67%), denied 5 (edit: 2; commit/push: 3), warnings 0, bypasses 0, gate clears 5 |

Audit facts (strict): 5 `guard_deny` (2 unmapped writes, 2 stale commits, 1
stale push), 4 `guard_edit`, 5 `guard_gate_cleared`, 2 `command_run` from
trusted verify/push. The M1 percentage is a probe artifact (deliberate unmapped
writes), not a quality claim.

### Metric bug found and fixed (v4.16.0)

Before the fix, `guard stats` counted commit/push denials in the M1 denominator,
reporting strict M1 as 4/9 (44%). `guard_deny` events are now split into all
denials and `editDenied` (tool `edit`/`write`); M1 uses only edit/write denials.
Strict becomes 4/6 (67%) and the line prints `denied: N (edit: M)`. The existing
stats test covers an edit deny plus a commit deny (`denied: 2 (edit: 1)`).

## Limits / not covered

- Synthetic single project, 2 tests, one day: not the 2-week pilot, no real
  multi-session usage, no second repository, no sharded graph, external users 0.
- M2 (gate pass) and M4 (false positives) were not measured over real usage;
  M1/M3 counts are guard-side only and cannot prove every commit ran a gate.
- Guard observes DSH `edit`/`write` tools only; `apply_patch` and bash/heredoc
  file writes are **not** gated. Advisory logs unmapped edits but does not show
  an inline warning and does not log advisory commit/push warnings.
- `git push` gate covers the dirty state; trust enforcement on push is the
  `pre-push` hook (`verify --all`). Hooks pre-push can be slow on large repos.
- `MYGRACE_GUARD_BYPASS=1` and `setup ci` workflow were not exercised live in
  this pilot (unit/generator tests only).
- Independent review: **NOT PERFORMED** — no second model family/human reviewer
  was available for this self-run; see `docs/reviews/README.md`.

## Protocol used (repeat for a real pilot)

1. **Advisory (1 week):** install guard + hooks; collect `setup guard stats`,
   commit/push outcomes, false positives and bypasses; never block.
2. **Strict (1 week):** set `mode: strict` in the profile row; repeat on the
   same repos; keep `MYGRACE_GUARD_BYPASS=1` as a logged escape hatch.
3. **Decision:** adopt strict-by-default for new projects only if the thresholds
   above pass on real data; otherwise stay advisory and fix the backlog.
4. Save advisory audit before switching (e.g. `mv .mygrace/audit.log
   .mygrace/audit-advisory.log`) so M1/M3 are not mixed across modes.

## Metrics

`mygrace setup guard stats --path <repo>` reads `.mygrace/audit.log` locally:

- **M1 edit coverage:** mapped edits / (mapped + warned + edit denials + edit
  bypasses). Commit/push denials are reported separately and excluded.
- **M3 bypass rate:** bypass events / guarded attempts (same log).
- **Gate clears:** successful `mygrace ci`/`lint --strict`/`verify` after dirty
  edits (guard-side signal, not proof of every commit).
- **M2 gate pass / M4 false positives:** from hook/commit records and pilot
  notes manually; the guard log alone cannot prove every commit ran a gate.

Thresholds to revisit strict-by-default: M1 >= 90%, M2 >= 95%, M3 <= 5%,
M4 <= 2% on a real 2-week, >=2-repo pilot. Small samples are reported with raw
counts, not extrapolated percentages.

## Rollback

- `mygrace setup guard remove --profile web` (or set `mode: advisory` in the row).
- `mygrace setup hooks remove --path .` (only managed hooks are removed).
- `mygrace setup ci remove --path .` (only the managed workflow is removed).
- The guard never records trust and never edits source/tests; removing it leaves
  MyGRACE indexes and evidence untouched.
