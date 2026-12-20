# Optional TanStack Oracles templates (MyGRACE verify-kit)

These templates are **opt-in**. `mygrace setup init --from-code --verify-kit`
does not copy them, and MyGRACE adds no dependency, CLI command, MCP tool or
core skill for them. They layer on top of an existing verification kit
(`scripts/mygrace-verify/verify.mjs`, `docs/verification/scenarios/_kit.mjs`).

The mapping from Oracles laws, authority, limits, `owns`, calibrations and
evidence to MyGRACE requirements, contracts, V-M checks and trust is in
[`docs/harness/oracles-verification-bridge.md`](../../../docs/harness/oracles-verification-bridge.md).
Read that bridge before authoring an oracle or wiring one into a V-M.

## Pinned compatibility (`@tanstack/oracles@0.0.7`)

The templates target the exactly pinned package `@tanstack/oracles@0.0.7`
(MIT), whose manifest requires:

- **Node.js >= 20** (`engines.node`)
- **Vitest >= 4.1** (peer `^4.1.0 || ^5.0.0`)
- **fast-check ^4** (peer `^4.0.0`)
- TypeScript oracle files (Vitest strips types; typecheck them in the project)

Do **not** add these dependencies to the MyGRACE repository itself. Install
them project-locally in the project that opts in, for example (use your
package manager's equivalent):

```sh
npm install --save-dev --save-exact @tanstack/oracles@0.0.7 vitest@^4.1 fast-check@^4
```

The wrapper never installs packages, downloads anything or uses `npx`.

## Copy the templates

| Template | Copy to | Purpose |
|---|---|---|
| `run-oracles.mjs.template` | `scripts/mygrace-verify/run-oracles.mjs` | Fail-closed wrapper around project-local `oracle-gaps` |
| `vitest.oracle.config.ts.template` | `vitest.oracle.config.ts` | Dedicated Vitest config selecting only `docs/verification/oracles/**/*.oracle.ts` |
| `example.oracle.ts.template` | `docs/verification/oracles/<feature>.oracle.ts` | Minimal oracle skeleton with law, model, driver, check and calibration |
| `../playwright/playwright-scenario.mjs.template` | `docs/verification/scenarios/<feature>/<scenario>.mjs` | Optional Playwright browser scenario for `verify.mjs` |

The separate Vitest config keeps the project's Bun/Jest/existing Vitest tests
untouched: the config includes only `docs/verification/oracles/**/*.oracle.ts`,
and Bun/Jest defaults do not match `.oracle.ts`. Run the files directly with
the project-local binary only:

```sh
node_modules/.bin/vitest run --config vitest.oracle.config.ts
```

## Author one oracle

Copy `example.oracle.ts.template` to `docs/verification/oracles/`, replace the
placeholders, and keep these rules from the bridge:

- State the promise, its **authority** (contract section or maintainer
  decision; never production output) and its **limits** in `law`.
- List the production source/functions this oracle owns as a non-empty literal
  `owns` array so the gap check and V-M traceability know what it judges.
- Write the **model** independently of production, drive the real production
  entry point in **driver** and record observable facts with `observe`.
- Make **check** compare observations with the model and return `pass` or a
  `violation`; use `differs` for exact comparisons.
- Give the law a **calibration**: a deliberately corrupted trace or driver that
  the check must reject under that law. Add generated histories and a
  constructed boundary history where the contract needs them.

## Run the wrapper and read its result

```sh
node scripts/mygrace-verify/run-oracles.mjs \
  --source src/feature.ts \
  --seed 1 \
  --package . \
  --config vitest.oracle.config.ts \
  --strict
```

Options:

- `--source <project-relative.ts>` (required): source file inside `--package`.
- `--seed <integer>` (default `1`): deterministic seed passed to `oracle-gaps`.
- `--package <dir>` (default `.`), relative to the project root.
- `--config <file>` (default `vitest.oracle.config.ts`), relative to `--package`.
- `--strict`: fail if the report contains any open gap. Without it, open gaps
  are reported and the run still fails on baseline/CLI/report problems.
- `--no-mutants`: baseline-only convenience mode. Pinned `oracle-gaps` 0.0.7
  has **no** `--no-mutants` option, so the wrapper runs the project-local
  Vitest binary (`vitest run --config <config>`) instead of the gap check. It
  verifies baseline laws only, performs no mutation/gap analysis, and
  runs **all** oracle files selected by the config; `--source` is validated and
  recorded only, `--seed` is not applied (campaign seeds are random), and
  `--strict` does not apply. `invocation.json` marks these as not applied
  (`sourceApplied`, `seedApplied`, `strictApplied` all `false`).
- `--evidence-dir <dir>` (default `.mygrace/evidence/<run-id>/oracles`).
- `--out <dir>` (default: `--evidence-dir`): where `oracle-gaps` writes its raw
  `results.json`/`summary.md`. Both paths must stay under
  `.mygrace/evidence/` (gitignored).
- `--help`.

The wrapper resolves **only** the project-local `node_modules/.bin/oracle-gaps`
(or the installed `@tanstack/oracles` package bin) and spawns it argv-only
without a shell. It never uses `npx`, PATH fallback, the network or
auto-install. Missing tools fail with setup instructions.

### Fail-closed report parsing

`oracle-gaps` exit 0 means only that the check **completed**; gaps may remain.
The wrapper therefore parses `<out>/results.json` itself and fails nonzero on:

- a missing or malformed report;
- any baseline law failure (`baseline[].failure`, `baseline[].failed > 0`,
  `baseline[].laws`, `provisional: true`, or failing `excluded` ordinary files);
- a CLI refusal/internal error (nonzero `oracle-gaps` exit is propagated);
- any open gap when `--strict` is set.

Schema assumptions for `@tanstack/oracles@0.0.7` (`results.json`):

- top-level `baseline[]` entries have `file`, optional `failure`, `failed`,
  `laws`, and `provisional` is optional boolean;
- top-level `results[]` entries are skipped when `probeGuard` is `true`;
  otherwise `outcome` must be one of the known outcomes: `killed` (pass),
  `unowned` (warning), or a gap outcome (`survived`, `crashed`, `unreached`,
  `random-only-kill`, `agreement-only-kill`, `unregistered-kill`,
  `framework-error`, `timeout`, `setup-error`, `does-not-apply`, `blocked`);
- any unknown/missing outcome or missing `baseline`/`results` array fails
  closed as a malformed report.

The Phase B pilot records the real pinned-package run in
`docs/oracles-pilot.md`; if the real report schema changes, update the wrapper,
this README and the tests together.

Evidence (`oracle-gaps.stdout.log`, `oracle-gaps.stderr.log`,
`invocation.json` and the raw `results.json`/`results.jsonl`/`summary.md`,
plus package files such as `state.json`, `stream.log` and `test-output.log`
when written) stays under `.mygrace/evidence/` and is never committed. Output
is a concise PASS/FAIL line with the evidence path; open gaps are listed
(limited) with their outcome and key. A refused run returns exit 2 before
report parsing; its `results.json` has the shape
`{"status":"refused","cause":...,"directive":...}` rather than the normal
baseline/results report, so it is never parsed as a completed report.

## Wire into MyGRACE and trust

Add the reviewed wrapper command to the owning module's canonical
`docs/verification/V-M-XXX.xml` `<module-checks>` and reference the oracle file
as test evidence, for example:

```xml
<check-N>node scripts/mygrace-verify/run-oracles.mjs --source src/feature.ts --seed 1 --strict</check-N>
```

Oracle files, the wrapper and scenarios are **project code**: review them,
then run `mygrace trust` (a human checkpoint) after wiring or changing a
declared check. Never bypass a trust refusal. Use `--no-mutants` only as a
fast baseline check, never as a substitute for the gap check.

## Optional browser E2E

See [`../playwright/README.md`](../playwright/README.md). Playwright and its
browser stay outside Oracles replay and outside `_kit.mjs`; the operator
installs them explicitly and the template never downloads or installs anything.
