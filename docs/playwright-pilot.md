# Playwright browser pilot — optional E2E scenario template

**Status:** Real-browser pilot completed 2026-12-20 UTC (2026-12-21 local) in the
opt-in scratch project `/tmp/playwright-pilot` (not in this repository). The
optional scenario template from `templates/verify-kit/playwright/` was copied
and run with the already-installed project-local Playwright and Chromium
Headless Shell against a tiny local HTTP page. No package, dependency or
browser was installed or downloaded, no internet was used, and no MyGRACE
`trust`/`verify`/`ci` command was run. The Playwright template code was not
changed; one README example was corrected after a real runner run exposed a
mismatch (below).

The bridge is [oracles-verification-bridge.md](harness/oracles-verification-bridge.md),
the module contract is [M-ORACLES.xml](modules/M-ORACLES.xml), the canonical
verification is [V-M-ORACLES.xml](verification/V-M-ORACLES.xml) and the
operator instructions are
[templates/verify-kit/playwright/README.md](../templates/verify-kit/playwright/README.md).
The separate Oracles pilot is [oracles-pilot.md](oracles-pilot.md).

## Opt-in boundary

- **Exercised:** an unmodified copy of
  `playwright-scenario.mjs.template` at
  `docs/verification/scenarios/e2e/smoke.mjs`; one adapted copy
  (`e2e/interactive.mjs`) that replaces the placeholder with a click and a
  visible-state assertion; real Chromium launch, navigation, DOM evaluation,
  screenshot, trace, `result.json`, pass and assertion-failure paths, browser
  close, and the copied `verify.mjs` runner.
- **Not exercised:** Playwright package/browser installation, `PLAYWRIGHT_UNAVAILABLE`
  with the real package (covered by Phase A fake-module tests), headed Chromium,
  Firefox/WebKit, mobile emulation, HTTPS, external apps, `mygrace trust`,
  `mygrace verify`, or `mygrace ci` in this repository.
- Scratch paths below are relative to `/tmp/playwright-pilot/`; all evidence is
  local and ephemeral, never committed.

## Environment and setup

| Fact | Measured / declared |
|---|---|
| Host | `Linux 7.3.9-1-cachyos` x86_64, 20 logical CPUs (`nproc` 20) |
| Node / npm | `v26.15.0` / `12.2.3` |
| Playwright | `1.65.1` (devDependency already present in this repository; not installed by the pilot), `playwright-core` `1.65.1` |
| Browser launched | Chromium Headless Shell revision `1255` at `~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`, version `Google Chrome for Testing 159.0.8154.6` |
| Full Chromium path | `chromium.executablePath()` reports `/home/truffle/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`, which is not installed; `chromium.launch({ headless: true })` used the installed headless shell above (confirmed with `DEBUG=pw:browser`) |
| Scratch Playwright exposure | `/tmp/playwright-pilot/node_modules/playwright` is a symlink to `/home/truffle/Downloads/MyGrace_DS4pro-main/node_modules/playwright`; nothing was installed in the main repository or the scratch project |
| Local app | `/tmp/playwright-pilot/server.mjs` (`node:http`, no dependencies) bound to `127.0.0.1` on an ephemeral port (`44567` in this run); HTML title `MyGRACE Playwright Pilot`, text `Pilot page ready`, a `Save` button that changes `#status` from `idle` to `Saved` |
| Scenario copies | `docs/verification/scenarios/e2e/smoke.mjs` (byte-identical template) and `docs/verification/scenarios/e2e/interactive.mjs` (placeholder replaced by click/assert) |
| Runner copy | `scripts/mygrace-verify/verify.mjs` copied from `templates/verify-kit/verify.mjs.template` |

## Measured commands and results

Wall times are `/usr/bin/time -f 'WALL=%es'` measurements on the same machine.
The server was started once with `cd /tmp/playwright-pilot && node server.mjs`
(background), which wrote the chosen port to `server.port`.

| # | Command (from `/tmp/playwright-pilot`) | Exit | Wall | Result / evidence |
|---|---|---:|---:|---|
| 1 | `MYGRACE_EVIDENCE_DIR=/tmp/playwright-pilot/.mygrace/evidence/pass-run/e2e/smoke MYGRACE_PROJECT_ROOT=/tmp/playwright-pilot MYGRACE_RUN_ID=pilot-pass-1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:44567/ PLAYWRIGHT_EXPECT_TEXT="Pilot page ready" node docs/verification/scenarios/e2e/smoke.mjs` | 0 | 0.59s | `PASS playwright: http://127.0.0.1:44567/; evidence: /tmp/playwright-pilot/.mygrace/evidence/pass-run/e2e/smoke; result: .../result.json`; `result.json`: `status:"pass"`, `httpStatus:200`, `title:"MyGRACE Playwright Pilot"`, `bodyLength:46`, `screenshot:"screenshot.png"`, `trace:"trace.zip"` |
| 2 | Same as #1 with `MYGRACE_EVIDENCE_DIR=.../fail-run/e2e/smoke`, `MYGRACE_RUN_ID=pilot-fail-1`, `PLAYWRIGHT_EXPECT_TEXT="Never appears on page"` | 1 | 0.33s | `FAIL playwright: observable state assertion failed: page body does not include PLAYWRIGHT_EXPECT_TEXT "Never appears on page"; ...`; `result.json`: `status:"fail"` with the error and `httpStatus:200`; `screenshot.png` and `trace.zip` still written and browser closed |
| 3 | `MYGRACE_EVIDENCE_DIR=.../interactive-run/e2e/interactive MYGRACE_PROJECT_ROOT=/tmp/playwright-pilot MYGRACE_RUN_ID=pilot-interactive-1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:44567/ node docs/verification/scenarios/e2e/interactive.mjs` | 0 | 0.38s | Adapted scenario clicked `Save` and asserted `#status` is `Saved`; `PASS playwright: ...`; screenshot visibly shows `Saved`; `result.json`: `status:"pass"` |
| 4 | `PLAYWRIGHT_BASE_URL=http://127.0.0.1:44567/ node scripts/mygrace-verify/verify.mjs run --map e2e --evidence-dir .mygrace/evidence/runner` | 0 | 0.76s | `PASS e2e/interactive.mjs (386 ms)`, `PASS e2e/smoke.mjs (343 ms)`, `2 passed, 0 failed`; `summary.json` records `passed:2`, `failed:0`; per-scenario `result.json`, `screenshot.png`, `trace.zip`, `stdout.log`, `stderr.log` |
| 5 | `PLAYWRIGHT_BASE_URL=http://127.0.0.1:44567/ node scripts/mygrace-verify/verify.mjs run --map interactive.mjs --evidence-dir .mygrace/evidence/runner-file-map` | 0 | — | `PASS e2e/interactive.mjs (362 ms)`, `1 passed, 0 failed` (file-name segment matches) |
| 6 | `PLAYWRIGHT_BASE_URL=http://127.0.0.1:44567/ node scripts/mygrace-verify/verify.mjs run --map e2e/interactive --evidence-dir .mygrace/evidence/runner-bad-map` | 0 | — | `verify: no scenario scripts for map "e2e/interactive"`; `summary.json` has `scenarios: []`, `passed:0`, `failed:0` — this exposed the README `--map` mismatch |
| 7 | `DEBUG=pw:browser node -e "import('playwright').then(async ({chromium})=>{ const b=await chromium.launch({headless:true}); console.log('BROWSER_VERSION='+await b.version()); await b.close(); console.log('CLOSED'); })"` | 0 | — | Launch log shows `chrome-headless-shell` from `chromium_headless_shell-1255`; prints `BROWSER_VERSION=159.0.8154.6` and `CLOSED` |

### Artifacts (all under `/tmp/playwright-pilot/.mygrace/evidence/`)

- `pass-run/e2e/smoke/`: `result.json` (315 B), `screenshot.png` (12,200 B;
  PNG 1280×720 RGB; sha256 `852178312bf86c64e44723632605be7c8e5e80a52f1914cc32e17124e1546cc2`),
  `trace.zip` (12,288 B; a real Playwright trace zip whose `trace.trace` header
  is `version:10` with `browserName:"chromium"` and
  `playwrightVersion:"1.65.1"`, plus `trace.network`, two screencast JPEGs, the
  HTML resource and `trace.stacks`).
- `fail-run/e2e/smoke/`: `result.json` (440 B), `screenshot.png` (12,200 B),
  `trace.zip` (12,285 B).
- `interactive-run/e2e/interactive/`: `result.json` (322 B), `screenshot.png`
  (12,911 B, showing `Saved`; sha256 `2c96106cd86a867f03059dccfd9fa45ddbc9fdae801139fd74a826cb535839a2`),
  `trace.zip` (13,591 B).
- Runner runs add `summary.json` and per-scenario `stdout.log`/`stderr.log`;
  scenario artifacts are placed under the runner's nested evidence path.

Clean close was checked after every direct and runner run: `ps -ef | grep -E
'chrome-headless|headless_shell|playwright' | grep -v grep` showed no browser
processes, and the runner reported `exitCode: 0` with no timeout. The local
server was stopped afterwards and removed its `server.port` file.

## Template / documentation mismatches and fixes

- **No template-code mismatch.** The unmodified
  `playwright-scenario.mjs.template` ran on Node 26 / Playwright 1.65.1:
  dynamic import, Chromium launch, `newContext`, tracing, `newPage`, `goto`,
  body wait, DOM evaluation, `PLAYWRIGHT_EXPECT_TEXT` assertion, screenshot,
  trace stop and browser close in `finally` all behaved as documented. The
  assertion-failure run still captured screenshot/trace/result and closed the
  browser.
- **README `--map` example fixed.** The old README example
  `verify.mjs run --map <feature>/<scenario>` does not match the runner: the
  copied `verify.mjs.template` selects scenarios where a single path segment
  equals `--map` (`relative(SCENARIOS, file).split(/[\\/]/).includes(map)`).
  The pilot confirmed `--map e2e/interactive` matched nothing and exited 0
  with `no scenario scripts for map ...`, while `--map e2e` (feature
  directory) and `--map interactive.mjs` (file name) worked. The Playwright
  README now uses `--map <feature>` and documents the one-segment rule and
  the empty-selection exit 0 behavior. This is a README-only fix; the JS
  template did not change and the existing template tests did not pin that
  README string. After the edit, `bun test test/oracles-templates.test.ts`
  exited `0` (23 pass, 0 fail) and `node --check` on both copied JS templates
  exited `0`; no test file change was needed.
- **Browser selection observation.** `chromium.executablePath()` points at the
  full Chromium directory, which is not present in this environment, but the
  headless launch used the installed Chromium Headless Shell successfully.
  This is normal Playwright headless selection, not a template defect; the
  README already tells operators to install the matching browser explicitly.

## Limits and uncertainty

- **Single browser/page:** one Chromium-headless-shell browser, one context and
  one page; no headed Chromium, Firefox, WebKit, mobile emulation, multiple
  tabs/popups, downloads/uploads, authentication, network interception, HTTPS
  or external/internet app. Cross-browser and mobile coverage are not claimed.
- **App lifecycle is operator-owned:** the template does not start or stop the
  app; it needs `PLAYWRIGHT_BASE_URL` pointing at a running app. The pilot used
  a manual local server (`server.mjs`), not a `_kit.mjs` `startService` step.
- **Trace viewer not opened:** `trace.zip` was validated by zip structure and
  trace events, not by opening it in Playwright's trace viewer.
- **Not exercised with the real package:** missing `playwright` package and
  missing browser (`PLAYWRIGHT_UNAVAILABLE`) paths remain covered only by the
  Phase A fake-module tests; the runner timeout path and CI wiring were not
  exercised. No `mygrace trust`, `mygrace verify` or `mygrace ci` was run.
- Timing is from single local runs, not a benchmark.
- Scratch evidence is ephemeral under `/tmp/playwright-pilot`; this report is
  the committed record. No index, V-M, module, plan, README (root),
  `package.json` or lockfile was changed by this pilot.

## Repository changes for this pilot

- `docs/playwright-pilot.md` — this report (new).
- `templates/verify-kit/playwright/README.md` — corrected `--map` example and
  documented the runner's one-segment filter, including the empty-selection
  exit 0 behavior.

The Oracles follow-through is recorded as an addendum in
[oracles-pilot.md](oracles-pilot.md).
