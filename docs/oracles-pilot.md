# TanStack Oracles Phase B pilot — pinned `@tanstack/oracles@0.0.7`

**Status:** Phase B pilot completed 2026-12-20 in the opt-in scratch project
`/tmp/oracles-pilot` (not in this repository). The pinned package, the MyGRACE
wrapper/config templates and a real M-MONEY oracle were run together. No core
dependency, command, MCP tool, skill or CI check was added. Playwright/browser
execution was **not** exercised.

The bridge is [oracles-verification-bridge.md](harness/oracles-verification-bridge.md),
the module contract is [M-ORACLES.xml](modules/M-ORACLES.xml) and the canonical
verification is [V-M-ORACLES.xml](verification/V-M-ORACLES.xml). The only file
written in this repository for the pilot is this report; all pilot code,
`node_modules`, evidence and temporary outputs live under `/tmp/oracles-pilot`.

## Opt-in boundary

- **Exercised:** a copy of `examples/demo-store` at `/tmp/oracles-pilot`; the
  project-local pinned dependencies; the copied
  `scripts/mygrace-verify/run-oracles.mjs`; the copied
  `vitest.oracle.config.ts`; a real oracle at
  `docs/verification/oracles/money.oracle.ts`; wrapper default, `--strict`,
  `--no-mutants`, refusal, missing-tool and baseline-failure paths.
- **Not exercised:** Playwright or any browser scenario; Bun runtime; `mygrace
  trust`, `mygrace verify` or `mygrace ci` in this repository; any
  `@tanstack/oracles` dependency installation in the main repository.
- Raw reports are local under `/tmp/oracles-pilot/.mygrace/evidence/` and are
  not committed. Scratch evidence paths below are relative to
  `/tmp/oracles-pilot/` unless stated otherwise.
- No `package.json`, `bun.lock`, template, README, index, V-M file or demo
  example in the main repository was changed.

## Environment and pinned facts

| Fact | Measured / declared |
|---|---|
| Host | Linux x86_64, 20 logical CPUs (`nproc` 20) |
| Node | `v26.15.0` |
| npm | `12.2.3` |
| `@tanstack/oracles` | `0.0.7` (MIT; installed on disk `14M`) |
| Vitest | `4.1.12` |
| fast-check | `4.11.1` |
| Vite (transitive) | `8.4.4` |
| Package manifest | `engines.node >=20`; peers `vitest ^4.1.0 || ^5.0.0`, `fast-check ^4.0.0`; bins `oracle-gaps`, `oracle-replay` |
| Scratch project | `cp -a examples/demo-store/. /tmp/oracles-pilot/` (demo-store `bun test` files untouched) |

Install (only inside `/tmp/oracles-pilot`):

```sh
cd /tmp/oracles-pilot
npm install --save-dev --save-exact @tanstack/oracles@0.0.7 vitest@^4.1 fast-check@^4
```

Exit `0`, wall `1.55s` (`/tmp/oracles-pilot-install.log`): `added 47 packages,
and audited 48 packages in 2s`, `found 0 vulnerabilities`. Resulting scratch
`devDependencies`: `@tanstack/oracles: "0.0.7"`, `fast-check: "4.11.1"`,
`vitest: "4.1.12"`; `package-lock.json` was generated in the scratch project.

## Templates copied and oracle written

Copied from [templates/verify-kit/oracles/](../templates/verify-kit/oracles/README.md):

| Template | Scratch destination | Check |
|---|---|---|
| `run-oracles.mjs.template` | `scripts/mygrace-verify/run-oracles.mjs` | byte-identical copy (`diff -q` clean) |
| `vitest.oracle.config.ts.template` | `vitest.oracle.config.ts` | byte-identical copy (`diff -q` clean) |
| `README.md` | `docs/verification/oracles/TEMPLATE-README.md` | reference copy only |
| `example.oracle.ts.template` | temporary `docs/verification/oracles/zz-example-check.oracle.ts` | ran under Vitest against 0.0.7: exit `0`, 9 tests passed in 9ms, wall 0.31s; removed after the check |

The example template's API calls, law/model/history/driver/check/calibration
fields and placeholder package import compile and run against 0.0.7. Its
placeholder `owns: ["src/example.ts#double"]` and local stand-in are expected to
be replaced before a gap check, as the template says.

`docs/verification/oracles/money.oracle.ts` contains two real
`oracleProperty` laws for the demo-store M-MONEY module:

| Id | Owns | Law (short) | Histories / states | Model, driver, check, calibration |
|---|---|---|---|---|
| `money-parse-law` | `src/money/index.ts#parseAmount` | Legal non-negative amounts (optional surrounding whitespace, `.` or `,` separator, 0–2 fraction digits) parse to `whole*100 + fraction` cents; the declared rejection categories throw `MoneyError`. | Generated valid whole/tenths/hundredths branches plus empty, negative, over-precise (3 digits), internal-space and fixed non-numeric rejection branches; `runs: 50`, `fixedSeeds: [1]`; states `zero-whole`, `comma-separator`, `empty-input`, `negative-input`, `over-precise-input`, `non-numeric-input`, each with a constructed history. | Model computes cents by integer arithmetic from structured history fields; driver builds the input text, calls `parseAmount`, observes `{ok:true,cents}` or `{ok:false,errorName}`; check compares with `differs("parse", law, observed, expected)`; calibrations corrupt a valid cents observation and turn a rejected negative into an accepted result, both requiring rejection under this law. |
| `money-format-law` | `src/money/index.ts#formatAmount` | Integer cents in `0..100,000,099` format as canonical `whole.ff` with exactly two fraction digits; negative integers and positive half-cent fractions throw `MoneyError`. | Valid `whole 0..1,000,000` × `fraction 0..99`, negative integer cents `-100,000,099..-1`, fractional `baseCents + 0.5`; `runs: 50`, `fixedSeeds: [1]`; states `zero-cents`, `fraction-padded`, `negative-cents`, `non-integer-cents`, each with a constructed history. | Model builds `whole.ff` from the history fields; driver calls `formatAmount` and observes `{ok:true,text}` or `{ok:false,errorName}`; check compares with `differs("format", law, observed, expected)`; calibration corrupts `"5.07"` to `"5.0"` and requires rejection under this law. |

Authority for both laws: `docs/modules/M-MONEY.xml` contract/notes and
`docs/verification/V-M-MONEY.xml` scenarios 1–6 (scratch copy). Limits are
declared in each law; notably, error **messages** are not observed, only the
public error name `MoneyError`. Models never call production or read production
output; the driver alone calls the production exports. Expected rejections are
derived from the history kind, not caught production errors. `-0` is excluded
from the negative format category because the contract's `cents < 0` check keeps
`-0` legal.

## Measured commands and results

All wrapper commands were run from `/tmp/oracles-pilot` with
`node scripts/mygrace-verify/run-oracles.mjs` and used the unmodified copied
template. Wall times are `/usr/bin/time -f 'WALL=%es'` measurements.

| # | Command (scratch root) | Exit | Wall | Result / evidence |
|---|---|---|---:|---|
| 1 | `node_modules/.bin/vitest run --config vitest.oracle.config.ts` | 0 | 0.34s | 43 tests passed (19ms test time, 143ms reported duration); log `/tmp/oracles-pilot-vitest-direct.log` |
| 2 | `node scripts/mygrace-verify/run-oracles.mjs --source src/money/index.ts --seed 1` (first) | 0 | 1.73s | `PASS oracles: baseline 1 test file passed; 25 results, 24 killed, 1 gap (extra-work=1), 0 unowned`; evidence `.mygrace/evidence/2026-12-20T20-36-41-852Z-54904/oracles` |
| 3 | `node scripts/mygrace-verify/run-oracles.mjs --source src/money/index.ts --seed 1 --strict` (first) | 1 | 0.85s | `FAIL oracles: ORACLES_GAPS_STRICT 1 open gap in --strict mode; ...`; evidence `.../2026-12-20T20-36-55-749Z-55269/oracles` |
| 4 | `node scripts/mygrace-verify/run-oracles.mjs --source src/money/index.ts --seed 1 --no-mutants` (first) | 0 | 0.32s | `PASS oracles: --no-mutants baseline passed with local vitest (vitest.oracle.config.ts); no gap analysis was run`; evidence `.../2026-12-20T20-37-00-506Z-55437/oracles` (only `invocation.json`, `vitest.stdout.log`, `vitest.stderr.log`) |
| 5 | `... --no-mutants --strict` | 0 | 0.33s | Same PASS plus `note: --strict does not apply to --no-mutants baseline-only mode (no gap analysis was run)`; evidence `.../2026-12-20T20-37-07-597Z-55626/oracles` |
| 6 | Failing-baseline fixture: `... --source src/money/index.ts --seed 1` | 1 | 1.57s | `oracle-gaps` itself exited 0 with `provisional: true`; wrapper reported `FAIL oracles: ORACLES_BASELINE_FAILED baseline law failure in docs/verification/oracles/deliberate-failure.oracle.ts (failure reported, 2 failed test(s), 2 failing law(s))`; evidence `.../2026-12-20T20-37-20-715Z-55824/oracles` (baseline had 2 files: the fixture `passed: 3, failed: 2` with 2 failing laws and `money.oracle.ts` `passed: 43, failed: 0`) |
| 7 | Failing-baseline fixture: `... --source src/money/index.ts --no-mutants` | 1 | 0.34s | `FAIL oracles: vitest baseline exited with code 1; detail: ... Failed Tests 2 ...`; evidence `.../2026-12-20T20-37-26-275Z-56023/oracles` (only Vitest logs + invocation) |
| 8 | Clean final: `... --source src/money/index.ts --seed 1` | 0 | 0.87s | Same counts as #2: 25 results, 24 killed, 1 gap, 0 unowned; evidence `.mygrace/evidence/2026-12-20T20-37-33-640Z-56168/oracles` |
| 9 | Clean final: `... --source src/money/index.ts --seed 1 --no-mutants` | 0 | 0.33s | 43 tests passed; evidence `.mygrace/evidence/2026-12-20T20-37-34-522Z-56277/oracles` |
| 10 | Clean final: `... --source src/money/index.ts --seed 1 --strict` | 1 | 0.89s | Same `ORACLES_GAPS_STRICT` failure; evidence `.mygrace/evidence/2026-12-20T20-37-34-861Z-56351/oracles` |
| 11 | `... --source src/money/index.ts --seed 1 --config missing.config.ts` | 2 | 0.06s | `FAIL oracles: oracle-gaps exited with code 2 (oracle-gaps: done refused, ...); detail: refused: --config missing.config.ts is not a file of the package`; evidence `.../2026-12-20T20-38-01-464Z-56737/oracles` |
| 12 | Missing local tool: wrapper in `/tmp/oracles-pilot/missing-tool-check` (no `node_modules`) with `--source src/value.ts --seed 1` | 2 | 0.02s | `FAIL oracles: ORACLES_MISSING no project-local oracle-gaps binary found ... nothing was run and no evidence was written`; no `.mygrace` created |
| 13 | `... --help` | 0 | — | Printed usage; no side effects |

Note for row 6: the failing fixture added one failing oracle property; `results.json`
reported `provisional: true`, baseline entries for the failing fixture (`failed:
2`, `laws` with 2 names, `failure` string) and for `money.oracle.ts` (`passed:
43`, `failed: 0`). The fixture was then moved to
`/tmp/oracles-pilot/fixtures/deliberate-failure.oracle.ts.fixture` so rows 8–10
were clean runs. Rows 2 and 8 produced identical counts at seed 1.

The final clean run's `results.json` (run `2026-12-20T20-37-33-640Z-56168`)
reported 25 mutants: 16 in `parseAmount`, 9 in `formatAmount`; 24 `killed`, 1
`survived` with `class: "extra-work"`; 0 `unowned`. Operators: `value-undefined`
10, `if-true` 4, `if-false` 4, `binary-swap` 3, `drop-not` 2, `return-undefined`
2. Its `mutantSeconds` was `0.014`; the full wrapper wall time was 0.87s (cold
first run 1.73s). Baseline entry:
`{file:"docs/verification/oracles/money.oracle.ts", ordinary:false, replays:true,
passed:43, failed:0, skipped:0}`.

The one open gap (present in every seed-1 run, default and strict):

- Key: `src/money/index.ts#parseAmount:if-false:if ( text === "" ) throw new MoneyError ( "amount must not be empty" ) ;`
  (mutant id `money/index.ts:M3`, line 34).
- `outcome: "survived"`, `class: "extra-work"`, `changedTests: []`; the report
  recorded work rising from 20 to 40 site evaluations (2.000×) on
  `money-parse-law > fixed seed 1: empty-amount`, with suggested work bound
  `1.99`.
- Reason: forcing the empty-input guard false falls through to the regex
  rejection, which still throws `MoneyError`; the oracle observes only the
  error name, so the changed message/work is not distinguished. This is an
  oracle-law gap, not a wrapper or package failure. Resolving it needs a
  decision (for example, authority to assert exact messages, or a `work` bound
  if the shortcut is intentional); it remains open in this pilot.

## Report schema and wrapper behavior findings

Observed `results.json` for completed 0.0.7 runs has top-level keys `run`,
`options`, `provisional`, `baseline`, `excluded`, `nondeterministic`,
`mutantSeconds`, `evidence`, `results` (plus `typecheck` when present). Observed
baseline entries have `file`, `ordinary`, `replays`, `passed`, `failed`,
`skipped`, with `failure` (message string) and `laws` (array) added on failure.
Result entries have the mutant fields plus `oracleFiles`, `ordinaryFiles`,
`outcome`; killed results include `by`, `laws`, `randomAlso`, `seconds`; a
survived gap includes `class` (`extra-work` here), `work`, `changedTests`.
`report.mjs` shows the optional `probeGuard` skip and the same gap-outcome list
as the wrapper (`survived`, `crashed`, `unreached`, `random-only-kill`,
`agreement-only-kill`, `unregistered-kill`, `framework-error`, `timeout`,
`setup-error`, `does-not-apply`, `blocked`; plus `killed` and `unowned`).

The wrapper's parsing matches the actual 0.0.7 report for every field exercised:

- Baseline validation (`file`, numeric `passed`/`failed`/`skipped`, string
  `failure`, array `laws`, `provisional`, `excluded`) matched the real report
  and the real failing-baseline report; the wrapper failed closed with exit 1
  even though `oracle-gaps` exited 0.
- Gap classification matched: `outcome: "survived"` is known, and the wrapper
  used `class: "extra-work"` as the gap kind. Default mode reports the gap and
  exits 0 only after the baseline is proven clean; `--strict` exits 1 with
  `ORACLES_GAPS_STRICT`. Repeated seed-1 runs were identical.
- Refusal handling: on a refused run `oracle-gaps` exits 2 and writes a
  different `results.json` shape (`{status:"refused", cause, directive}`); the
  wrapper correctly returns 2 before attempting report parsing, and does not
  treat refusal as a schema violation.
- Missing local tool: exit 2 with `ORACLES_MISSING`, no evidence written, and no
  search of the parent `node_modules`, PATH or `npx` (the scratch
  `missing-tool-check` project found no binary even while the parent scratch
  project had one installed).
- `probeGuard` skipping is implemented in both the package report code and the
  wrapper, but was **not exercised** in this pilot because the oracle declared
  no probe-bound states.

### `--no-mutants` semantics

Pinned `@tanstack/oracles@0.0.7` has **no** `--no-mutants` option: its CLI
argument parser would refuse an unknown option (exit 2). The wrapper implements
`--no-mutants` by running the project-local `vitest run --config <config>`
instead of `oracle-gaps`, with `cwd` = package directory. This matched the
actual behavior: it passed with 43 tests in ~0.33s on the clean oracle, failed
with exit 1 on the deliberate failing fixture, wrote only `invocation.json` and
`vitest.stdout.log`/`vitest.stderr.log` (no `results.json`, `summary.md` or gap
analysis), and printed the `--strict does not apply` note when `--strict` was
combined with it. It is a baseline-only convenience mode and not a substitute
for gap analysis.

Two documentation/metadata caveats were observed:

1. `--no-mutants` does not forward `--seed` to Vitest or set `ORACLE_SEED`
   (the 0.0.7 `oracle-gaps` default run did run with seed 1 per its summary;
   the Vitest baseline run printed random `ORACLE_SEED` values such as
   `924840819` and `988795200`). Yet the wrapper's `invocation.json` records
   `"seed": 1` in this mode, and `--source` is validated/recorded but not used
   to scope the run (the dedicated config selects all
   `docs/verification/oracles/**/*.oracle.ts` files).
2. The template README lists raw evidence as stdout/stderr logs, `invocation.json`,
   `results.json` and `summary.md`; actual `oracle-gaps` runs also wrote
   `results.jsonl`, `state.json`, `stream.log` and (when non-empty)
   `test-output.log` into the evidence output directory. All remain under the
   wrapper's `.mygrace/evidence/` constraint.

## Template / documentation mismatches and needed fixes

- **No pinned-API mismatch found** in `run-oracles.mjs.template`,
  `vitest.oracle.config.ts.template` or `example.oracle.ts.template`: wrapper
  and config copies ran byte-identically, and the example ran 9 tests against
  real 0.0.7.
- **Wrapper `--no-mutants` metadata (small fix):** either pass the chosen seed
  to the Vitest run via `ORACLE_SEED`/oracle configuration and document it, or
  record in `invocation.json` that `seed`/`source` are not applied in
  `--no-mutants` mode; clarify in `--help`/README that `--no-mutants` runs every
  oracle file selected by the config, ignores `--strict` (with a note), and does
  not honor `--seed`.
- **README evidence/schema note (docs fix):** mention the extra local files
  written by 0.0.7 (`results.jsonl`, `state.json`, `stream.log`,
  `test-output.log`) and the refused-run `results.json` shape
  (`{status:"refused", cause, directive}`), noting the wrapper gates on the
  nonzero CLI exit before report parsing.
- **Pilot oracle gap (project-law decision, not a template bug):** the
  `extra-work` gap on the empty-input guard should be resolved by strengthening
  the law (message authority) or declaring an intentional work bound, or be
  accepted explicitly in non-strict mode. Do not present `--strict` as green
  until then.
- **Documentation accuracy:** the bridge's pinned facts (MIT, Node >=20,
  Vitest 4.1+, fast-check 4, ~13.7MB) match the installed manifest; `du -sh`
  measured `14M`. `M-ORACLES` note-5 (no `--no-mutants` flag in 0.0.7; wrapper
  substitutes a baseline run) is consistent with what was observed.

## Limits and uncertainty

- **No Playwright/browser execution.** No Playwright package, browser download
  or scenario was run; the Playwright template remains untested in Phase B.
  Nothing in this report claims browser E2E coverage.
- **Small scope:** one tiny demo-store module (58 source lines, 25 mutants), one
  seed, one oracle file with two generated laws. Larger modules, larger mutant
  counts, authored mutants, `--daemon`, `--ordinary`, `--diff-base`, `--only`,
  `--gaps-of`, timeouts, `crashed`/`framework-error` outcomes and
  `oracle-replay` were not exercised. Full-gap mutation cost on larger code was
  not measured.
- **Not exercised live:** malformed/missing report parsing (Phase A fake-report
  tests cover fixtures), internal error exit 3, `probeGuard` results, Bun
  runtime (no Bun support is documented), and missing-tool for Vitest in the
  `--no-mutants` path. The missing-tool path for `oracle-gaps` and refusal exit
  2 were exercised.
- **Scratch evidence is ephemeral.** The evidence directories listed above live
  under `/tmp/oracles-pilot/.mygrace/evidence/` and are not committed; this
  report records the commands, exit codes, wall times, counts and report shape.
- **Randomness:** default gap runs used seed 1 consistently; `--no-mutants`
  baseline runs have random campaign seeds (see above), so its test histories
  are not seed-pinned by `--seed`.

## Recommendation

Phase B **supports keeping the Oracles templates optional**, with the pinned
package installed only in opting-in projects:

- With `@tanstack/oracles@0.0.7`, Vitest 4.1.12 and fast-check 4.11.1 installed
  project-locally, the copied wrapper, dedicated Vitest config and a real
  M-MONEY law run successfully on Node 26. The wrapper's report parsing matches
  the real `results.json`, and the fail-closed paths tested (baseline failure,
  strict open gaps, CLI refusal, missing local tool) return nonzero as
  documented. No core dependency, command or CI change is justified by this
  pilot.
- Keep the gap check opt-in and out of the default `mygrace ci` path; use the
  baseline-only `--no-mutants` mode only as a fast local convenience, knowing
  it performs no mutation analysis and is not seed-controlled as currently
  documented.
- Before wiring a strict check into any V-M and asking a human to trust it:
  fix/document the `--no-mutants` seed/source metadata caveat, add the README
  evidence/refusal-schema notes, and resolve or explicitly accept the open
  `extra-work` gap in the demo oracle. Keep `@tanstack/oracles` exactly pinned
  and project-local, and do not describe Playwright as verified until a real
  browser pilot is run separately.

## Post-pilot follow-up (Phase A fix)

The lead applied the non-oracle fixes after this pilot:

- `run-oracles.mjs.template` now records `sourceApplied: false`,
  `seedRequested` / `seed: null` / `seedApplied: false`,
  `strictRequested` / `strict: false` / `strictApplied: false` and the config
  scope in `invocation.json` for `--no-mutants`; the help text and PASS note
  state that baseline mode runs all oracle files selected by config and does
  not apply seed/source scoping or strict.
- The template README documents the additional local evidence files
  (`results.jsonl`, `state.json`, `stream.log`, `test-output.log` when
  written) and the refused-run `results.json` shape; the bridge clarifies the
  `--no-mutants` semantics.
- The open `extra-work` gap remains a property of the scratch demo oracle's
  check (it does not assert the error message or declare a work bound); it is
  left as an explicit project-law decision and the pilot still does not claim
  `--strict` green.
