# Optional Playwright scenario template (MyGRACE verify-kit)

This template is **opt-in**. `mygrace setup init --from-code --verify-kit` does
not emit it, and it is deliberately **not** part of `_kit.mjs` or Oracles
replay. It is a scenario for the existing `scripts/mygrace-verify/verify.mjs`
runner, which executes every `docs/verification/scenarios/**/*.mjs` file (not
starting with `_`) with Node.

## Operator prerequisites (explicit, never automated)

- A project-local `playwright` package installed explicitly by the operator.
- The matching Chromium browser installed explicitly by the operator with
  Playwright's own tooling. The scenario **never** installs packages, downloads
  browsers or spawns installers; if either is missing it fails clearly with
  `PLAYWRIGHT_UNAVAILABLE` and writes a failure `result.json`.
- Node 18+ for the `verify.mjs` runner (the scenario uses ESM dynamic import).

## Copy and wire

1. Copy `playwright-scenario.mjs.template` to
   `docs/verification/scenarios/<feature>/<scenario>.mjs` (do not prefix the
   file name with `_`).
2. Provide `PLAYWRIGHT_BASE_URL` pointing at the running app. Either start the
   app from a setup step/scenario (for example with `_kit.mjs` `startService`
   and `freePort`) or point at an already running URL in CI. If the variable is
   missing the scenario fails with a clear usage message.
3. Replace/extend the marked `PLACEHOLDER` assertion with the feature's real
   user-visible assertion. The default checks that navigation succeeded
   (`< 400`), the page body is visible and non-empty, and optionally that it
   contains `PLAYWRIGHT_EXPECT_TEXT` when that variable is set.
4. Run it through the runner, for example:

   ```sh
   node scripts/mygrace-verify/verify.mjs run --map <feature>
   ```

   `--map` matches one path segment under `docs/verification/scenarios/`: a
   feature directory name (such as `checkout`) or a scenario file name (such as
   `checkout.smoke.mjs`). A slash-separated value such as
   `<feature>/<scenario>` matches nothing and the runner exits 0 with
   `no scenario scripts for map ...`; omit `--map` to run every scenario. Wire
   only the reviewed runner command into the owning V-M `<module-checks>`.

## Evidence

The runner injects `MYGRACE_EVIDENCE_DIR`, `MYGRACE_PROJECT_ROOT` and
`MYGRACE_RUN_ID`. The scenario writes, under the scenario evidence directory:

- `screenshot.png` — full-page screenshot (best effort on failure);
- `trace.zip` — Playwright trace with screenshots and snapshots;
- `result.json` — pass/fail status, base URL, run id, HTTP status, title, body
  length, error text and evidence file names.

The browser is always closed in `finally`. Evidence stays under
`.mygrace/evidence/` (gitignored) and is never committed.

## Trust

Scenarios are project code. Review the scenario and runner, then run
`mygrace trust` (human checkpoint) after wiring or changing a declared check;
never bypass a trust refusal. Playwright is optional and external to MyGRACE's
core dependencies, commands and Oracles templates.
