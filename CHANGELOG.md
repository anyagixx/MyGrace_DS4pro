# Changelog

All notable changes to MyGRACE are recorded here. The v2 line follows
[Conventional Commits](https://www.conventionalcommits.org/): entries are
grouped by commit type and move from `[Unreleased]` into a versioned section at
release time (see `ROADMAP.md` §6, gate G10).

## [Unreleased]

Nothing yet.

## [4.34.0] — 2026-12-29

### Added

- **`mygrace receipt` (M-RECEIPT, Receipt, not promise):** deterministic
  evidence receipt from real lint/status/coverage, trust-gated module checks
  (or explicit `--no-tests`), mutation-proof status and explicit `notChecked`
  limits; raw stdout/stderr omitted, commands/exit codes/durations/check results
  and output SHA-256 stored; `.mygrace/receipts/` default or confined `--out`.
- **`mygrace mutation status|run` (M-MUTATION, mutation-proof ledger):**
  tracked `docs/verification/mutation-proofs.json` specs (single find/replace
  mutation + module selection) run existing trust-gated module checks in fresh
  temp project copies; red/survived/error + spec/covers hashes; stale/unproven
  detection; original tree untouched; no shell commands from specs; evidence is
  not a signature.
- **Security-design and 100x ideas bridge:** `docs/harness/100x-ideas.md`
  (MIT attribution; concepts only — no 100x plugin/code/skills/judges), SECURITY
  "Security design", threat-model S7 invariants; receipts/mutation proofs
  explicitly list human/dynamic verification, external adoption and other-OS
  limits as not completed.

### Changed

- CLI now has **23 top-level commands** (mutation, receipt); MCP stays 23;
  modules 44, phases 13 (12 done, 1 pending Phase-6), verifications 44; tests
  1235 / 55 files, coverage 91.79% functions / 86.88% lines; no new runtime
  dependency/network/model call; Phase-13 frozen; v4.34.0 release after human
  trust.

## [4.33.0] — 2026-12-27

### Added

- **Threat model and security-audit bridge:** `docs/security/threat-model.md`
  (draft in Cloudflare security-audit-skill format; assumed owner facts marked),
  `docs/harness/security-audit-skill.md` (pinned Cloudflare MIT skill `ff8913c`,
  read-only methodology, no core dependency/auto-install), THIRD_PARTY_NOTICES.
- **Scoped Qwen4 Max read-only security audit** of `src/` (15 units/39 files;
  second check; raw reports private under `.mygrace/security-audit/`; other
  audit passes not run; AI findings are leads, not human pentest/independent
  verification).

### Fixed

- Trust hashes and trust review now cover verification `<test-files>` entries
  and planned status; effective argv is displayed/diffed; status-panel observer
  mirrors the semantic trust format.
- MCP `mygrace_ci` no longer exposes `allowCommands` (CLI-only, like unsafe
  override); generated `setup ci` workflow pins full-SHA actions and verifies
  release SHA256SUMS before extraction; repository-relative integration config
  bins are refused as unverified.
- Path/SSRF/parser hardening: capsule runId grammar; context index tags,
  trace/impact/lint guidance/shard paths; Agent-Reach numeric IPv4 guard;
  TrendRadar/Archify archive link-type checks; XML internal-entity refusal and
  finite expansion; lint-provider untrusted hint/maxBuffer; extra tests
  (1189 tests / 53 files, coverage 91.48%/86.76%).
- Accepted residuals recorded: radar read-article DNS/redirect SSRF relies on
  upstream fetcher; `file show` arbitrary local path is operator-intended;
  scaffold XML/transactional findings not-security; audit passes not run;
  human pentest/dynamic independent verification and Phase-6 remain open.

## [4.32.1] — 2026-12-27

### Fixed

- **Windows CI path normalization:** `scripts/validate-docs.ts` now reports
  source paths with POSIX separators (`docs/architecture.md`), so the
  validate-docs fixture test and per-file error assertions pass on Windows.
  v4.32.0 CI failed only on that Windows fixture (`test/validate-docs.test.ts`);
  all other completed jobs and the release were green. No runtime/CLI behavior
  change, no test-count/coverage change (1147 tests / 52 files, coverage
  91.36%/86.63%, Linux-amd64 only). Qwen4 static pass at round 9 remains for
  code head `ebdae04`; this path-normalization fix was validated by CI on
  v4.32.1.

## [4.32.0] — 2026-12-27

### Added

- **Octocode 0.29.2 vs CBM comparison:** author-run report
  `docs/codebase-memory-octocode-comparison.md` (pinned Octocode in /tmp only;
  warm init ~1.1 s; MyGRACE impact 3.69 s vs CBM ~1 s; trace M-CODE-MEMORY 4/10
  vs CBM 10/10; IaC unsupported in Octocode vs CBM 48/51; upstream .sha256
  anomaly documented; recommendation: keep both optional, no auto-wiring).
- **Upstream CBM v0.13.0 verification:** `docs/cbm-upstream-verification.md` —
  archive SHA-256 matches release API/checksums/SLSA subject; cosign v3.1.7
  `verify-blob` archive+checksums Verified OK with explicit identity/issuer; gh
  2.108.0 offline SLSA/SPDX attestations exit 0; VirusTotal NOT PERFORMED (no
  API key; upstream-only), benchmark/Smart CI claims upstream-only.
- **Permanent truth-gate fixtures:** `test/validate-docs.test.ts` (wrapped/
  blockquote, Cyrillic/English/backticked stale and count forms; false-positive
  guards); `classifyCodeMemoryOutcome` + killReason precedence tests; full suite
  1147 tests / 52 files, coverage 91.36% functions / 86.63% lines.
- **Accepted/deferred limits:** Linux-amd64 only for now; dynamic human pentest
  and external adoption deferred (Phase-6 still pending); adapter residual risks
  accepted with container/least-privilege guidance; Qwen4 static review remains
  static only and not counted for `--require-independent`.

## [4.31.0] — 2026-12-26

### Added

- **Independent cross-family static review (Qwen4 Max):** direct Qwen4 Max access
  was verified via the installed DSH Qwen subscription plugin (`QWEN4_ACCESS_OK`);
  the reviewer (qwen family, different from implementer deepseek, no shared
  context) reviewed Phase-10 in four static rounds without executing commands.
  Recorded verdict is **partial** (round 4; remaining items were doc/validator
  truth nits and are fixed post-review; no pass is claimed). The static review is
  **not** recorded as satisfying `--require-independent` or Phase-6 dynamic
  verification; penetration test/dynamic independent verification remains NOT
  PERFORMED. Full record: `docs/reviews/Phase-10-qwen4-independent-review.md`.
- **Truth-gate hardening:** `validate-docs` now normalizes blockquote/markdown
  wrapping for stale-claim checks, scans `docs/function-matrix.md`, and checks
  normalized positive counts (skills/MCP, Cyrillic/wrapped forms); stale hints
  updated. Function-matrix stale reach/22/16 counts, duplicate `bun run check`
  row, architecture enforcement rows (ten-code ladder, malformed validator row,
  duplicate tool row), and SECURITY/bridge/pilot wording reconciled.
- **CBM adapter precedence:** `executeCodeMemory` records a first `killReason`
  (timeout vs output cap) so race outcomes are deterministic; low residual
  untested racing fake mode is disclosed.

### Changed

- Version 4.31.0; suite 1140 tests / 51 files, coverage 91.35% functions /
  87.12% lines; CLI 21, MCP 23, core skills 17; no new runtime dependency or CBM
  binary. Phase-10 refrozen; human trust required after module/V-M changes.

## [4.30.3] — 2026-12-26

### Fixed

- **Windows CI flake:** the guidance registry-provenance test now awaits
  `server.stop(true)` and retries temporary-directory removal on Windows
  (`maxRetries`/`retryDelay`), preventing the observed `EBUSY` cleanup failure
  in `test/grace-guidance.test.ts`. v4.30.2 release succeeded; its CI failed
  only on that Windows cleanup. No product behavior change; test commands and
  verification scope unchanged.

## [4.30.2] — 2026-12-26

### Fixed

- **CBM adapter hard timeout/output-cap bound:** POSIX spawns now use a detached process group killed as a group; timeout/output-cap paths destroy inherited streams and settle within a 250 ms bound even when descendants keep stdout/stderr open. New fake-binary regression test (`hang-descendant`).
- **Doctor integration text:** `setup doctor` integration detail now includes `codebaseMemory`; required-missing CBM sets the warning and is visible in text (JSON findings were already present).
- **CBM version probe env:** `resolveIntegration("codebaseMemory", …)` passes the supplied env to the version probe; fake-bin HOME test added.
- **Docs/evidence corrections from a fresh same-family review:** README CLI anchor/heading/scorecard now say 21 commands; expanded pilot re-index counts corrected (458 files / 8,315 nodes / 19,708 edges at 9f03617; DB with missed 8,334/19,726) and Lens onboarding-screenshot caveat; R5 installer dry-run qualified; security self-audit CBM addendum; SECURITY hooks/MCP wording fixed; `integrations.*.bin` documented as trusted operator configuration (pre-existing ADR-9 pattern).
- **Review artifacts:** `docs/reviews/Phase-10-fresh-self-review.md` (same family, not independent); Phase-10 review addendum; V-M evidence updated; Phase-10 refrozen. No independent review claim.

## [4.30.1] — 2026-12-26

### Fixed

- **macOS CI flake/bug:** `selectRadarRelease` now validates an explicit
  `--version`/`version` with `normalizeRadarTag` **before** fetching GitHub
  tags. Invalid versions consistently return `USAGE` even when the tags request
  fails (the macOS job returned `RADAR_INSTALL_NETWORK` before this fix).
  v4.30.0 CI failed only on macOS; release v4.30.0 succeeded and v4.30.1 is the
  cross-platform fix. No product feature change; test/verification commands
  unchanged.

## [4.30.0] — 2026-12-26

### Added

- **Optional codebase-memory-mcp integration:** `integrations.codebaseMemory`
  (enabled/bin/versionRange `>=0.13 <0.14`/timeoutMs 30000; config →
  `MYGRACE_CODEBASE_MEMORY_BIN` → PATH; manual pinned install, no auto-install,
  no bundled binary, no hooks/daemon/auto-index) and `mygrace code-memory
  status|query` read-only CLI adapter. 13 read-only CBM tools allowed;
  `index_repository`, `delete_project`, `manage_adr` and `ingest_traces` are
  refused before spawn. JSON object args ≤64 KiB via stdin, argv-only spawn,
  scrubbed env, timeout and 8 MiB output cap, typed CBM_* errors.
- **Pilot and bridge:** `docs/codebase-memory-pilot.md` (real v0.13.0 on
  MyGRACE: 2.26 s index, 449 files, 8,110 nodes, 19,111 edges, 22 MB cache, no
  repo writes; DSH not an official CBM client) and
  `docs/harness/codebase-memory-bridge.md` with manual install/verify, usage,
  read-only boundaries, security/trust and limits.
- **Tests:** 40 adapter tests with fake CBM binaries; integration/config/doctor
  coverage for codebaseMemory; full suite 1138 tests / 51 files.

### Changed

- CLI count 20 → 21 (`code-memory`); MCP remains 23 tools, core skills 17.
- Coverage 91.43% functions / 87.13% lines (above 90/85 gates); modules 42,
  phases 10 (9 done, 1 pending — Phase-6), verifications 42.
- No CBM binary/assets or runtime dependency added to MyGRACE; CBM output is
  untrusted reference, not docs/V-M/trust evidence. `impact`/`trace` remain
  Octocode-based (no automatic CBM enrichment).

## [4.29.1] — 2026-12-21

### Fixed

- **Windows CI tests:** skill-pack supply-chain tests normalize CRLF before
  comparing bundled licenses/notices and router frontmatter; v4.29.0 CI failed
  only on the Windows OS-matrix job. No product code changed; v4.29.0 remains
  the feature release and v4.29.1 is the cross-platform test fix.

## [4.29.0] — 2026-12-21

### Added

- **Optional external skill packs:** full pinned MIT repositories
  `dev-skills` 0.25.0 (10 SKILL.md incl. verify template) and
  `DevOps-Security` 2.0.0 (163 SKILL.md), installed offline by explicit
  `setup install --dev-skills` / `--devops-security`; full content on disk plus
  one router skill each (`dev-skills`, `devops-security`) so 173 skills do not
  bloat the DSH catalog. Dry-run, idempotent, unmanaged/wrong-version refusal,
  managed-only uninstall, licenses/notices and SHA-256/tar checks.
- **Cross-family review guide:** `docs/harness/cross-family-review.md` adapted
  from dev-skills (worktrees, fresh subagent + another model family, cross-exam,
  findings ledger, honest `NOT PERFORMED` when no second family exists).
- **Security self-audit:** `docs/security-self-audit.md` applying top
  DevOps-Security skills to MyGRACE's MCP/trust/guard/supply-chain controls;
  author self-audit only, not independent or certification.
- **Reviewer criteria:** `grace-reviewer` skill now includes five adapted
  review criteria and cross-family/NOT PERFORMED guidance; DSH bundle
  regenerated; THIRD_PARTY_NOTICES updated.
- **Supply chain:** 25 supply-chain tests and pack-smoke verify both pack
  archives, PINS, licenses, safe tar listings and router sources.

### Fixed

- `SECURITY.md` MCP tool count corrected from 21 to 23; links to the new
  security/review/pack docs added.

### Changed

- Root suite 1061 → 1088 tests / 50 files; coverage 91.6% functions / 87.2%
  lines; demo unchanged 18/3. Core skills remain 17, CLI 20, MCP 23; installed
  optional routers add external skills only. Release tarball includes ~3.2 MB
  of pinned pack assets. No auto-install, auto-run, workflow override or
  runtime dependency.

## [4.28.2] — 2026-12-21

### Fixed

- **Cross-platform CI tests:** the Archify pack test normalizes CRLF when
  comparing legal metadata with Windows checkouts and sets a 30 s default
  timeout for archive extraction tests; the supply-chain workflow tests
  normalize CRLF before matching the pinned CI/release YAML. No product code
  changed; v4.28.1 remains the release-packaging fix.

## [4.28.1] — 2026-12-21

### Fixed

- **Bundled Archify pack missing from git/CI:** `.gitignore`'s `*.tgz` rule
  excluded `packages/archify-pack/assets/archify-pack-3.4.0.tgz`, so the
  v4.28.0 tag's CI, pack-smoke and release workflows had no pack asset (20 unit
  tests + Archify smoke failed). Added a `.gitignore` exception and tracked the
  pinned archive. No product code changed; v4.28.0 remains the feature release
  tag and v4.28.1 is the CI/packaging fix.

## [4.28.0] — 2026-12-21

### Added

- **Archify 3.4.0 full optional integration:** offline pinned companion pack
  (`archify` + `archify-pr`, archive SHA-256 `18d05a34…`, Apache-2.0/historical
  MIT notices preserved) installed only by explicit
  `mygrace setup install --archify`; dry-run, idempotent reinstall, unmanaged/
  wrong-version refusal, managed-only `--uninstall --archify`, legal metadata
  and an update-check-disabled `mygrace-archify` wrapper.
- **Pack detection and range:** `integrations status` finds
  `$DSH_HOME/skills/archify/bin/archify.mjs`, reads package.json version and
  enforces `>=3.4 <4`.
- **Diagram artifact checks:** `mygrace diagram --check-artifacts` and MCP
  `mygrace_diagram` `checkArtifacts` verify local gitignored HTML/receipts
  against committed IR; workflow IR uses `schema_version: 2` for Archify 3.4.0
  readable layout; real-binary smoke passes all three kinds.
- **CI/release evidence:** SHA-pinned `archify-smoke` CI job (9 jobs total) and
  release step extract the bundled pack, verify its SHA-256 and run real
  Archify 3.4.0 validate/deliver; `pack-smoke` and supply-chain tests verify the
  shipped archive/pin/licenses.
- **Bridge:** `docs/harness/archify-bridge.md` documents full upstream
  capabilities (10 diagram types, explainers, Code Analysis/Architecture
  Diagnosis, Story/video, PR walkthroughs, exports, `archify-action`), trust and
  update-check boundaries, licensing and limits.
- **Verification/governance:** V-M-ARCHIFY-PACK; updated V-M-DIAGRAM/
  INTEGRATIONS/INSTALL/SUPPLY/MCP-COMMANDS scenarios, counterexamples and
  self-review evidence; Phase-8 decisions/reviews and refrozen acceptance.

### Fixed

- **Archify 3.4.0 compatibility:** workflow schema_version 2 fixes real 3.4.0
  rejection of fixed-v1 lane bounds; tested range narrowed from `>=3.2 <4` to
  the verified `>=3.4 <4`.
- **Privacy:** `integrationChildEnv` forces `ARCHIFY_UPDATE_CHECK_DISABLED=1`
  after extras; local artifact staleness is now detectable instead of silent.

### Changed

- Root suite 1017 → 1061 tests / 49 files; coverage 91.51% functions / 87.36%
  lines; demo suite unchanged 18 tests / 3 files. No new runtime dependency,
  auto-install, auto-update, CLI/MCP count or core-skill change; installed
  Archify pack adds two external DSH skills. Release tarball includes the
  ~5.3 MB optional pack asset.

## [4.27.0] — 2026-12-21

### Added

- **Modern Web Guidance bridge:** `docs/harness/modern-web-guidance-bridge.md`
  covering opt-in `guidancePacks` CLI and `lintProviders` `legacy-scan`
  integration, trust/lock/audit, upstream licenses, telemetry and limits; linked
  from README/AGENTS/MATURITY/guidance docs.
- **Verification:** new scenarios, truthful counterexamples and self-review
  evidence in `V-M-INTEGRATIONS`, `V-M-GUIDANCE`, `V-M-LINT-PROVIDERS`; tests
  assert telemetry-off env for guidance-pack and lint-provider children and
  pinned 1.0.5 acceptance while 1.0.2 remains supported.
- **Governance:** Phase-7 decisions/reviews ledger and refrozen acceptance
  (Phase-7 replaces the Phase-5 freeze record after review).

### Fixed

- **Telemetry opt-out:** `integrationChildEnv` now forces
  `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` after caller extras, so guidance
  packs and legacy-scan providers cannot leak upstream telemetry by default;
  required env and update-check disables stay intact.
- **Stale pins/examples:** docs, examples, install hint and benchmark prompts
  now pin `modern-web-guidance@1.0.5` instead of `@1.0.2`/`@latest`; tested range
  remains `>=1.0 <2`.

### Changed

- Root suite 1012 → 1017 tests / 48 files; coverage 87.55% lines / 91.4%
  functions; demo suite unchanged 18 tests / 3 files. No runtime dependency,
  auto-install, vendoring, new CLI/MCP command, skill or trust change.

## [4.26.1] — 2026-12-21

### Fixed

- **Windows CI test compatibility:** the new dry-run uninstall test in
  `test/grace-install.test.ts` now asserts the POSIX-only launcher message only
  on non-Windows platforms; Windows intentionally has no PATH-free launcher.
  This fixes the v4.26.0 Windows CI failure (product code unchanged; Linux/macOS
  release gates were green).

## [4.26.0] — 2026-12-21

Hardening release from the v4.25.0 full-project review: requirement/scenario
integrity, critical verification evidence, release supply chain, pilot
completion, coverage uplift and Phase-5 acceptance closure.

### Added

- **Requirement/scenario integrity:** `DUPLICATE_REQUIREMENT_ID` lint detection
  and tests; renamed duplicate `UC-006`/`UC-007` blocks to `UC-015`/`UC-016`,
  added `UC-017` (release supply chain), and fixed duplicate scenario IDs in
  V-M-LINT/INIT/INSTALL.
- **Verification depth:** real `<counterexamples>` and self-review `<evidence>`
  on 11 critical V-M files (LINT, TEST, VERIFY, CI, MCP, MCP-COMMANDS, INSTALL,
  INIT, ORACLES, CONFIG, SUPPLY); independent review remains honestly
  `NOT PERFORMED`.
- **Release supply chain (`M-SUPPLY`):** deterministic CycloneDX 1.5 production
  SBOM (`bun run sbom` / `sbom:check`), attached to GitHub Releases with
  `SHA256SUMS` and provenance; all GitHub Actions pinned to 40-hex commit SHAs
  and enforced by tests.
- **Pilot follow-through:** real Chromium Headless Shell Playwright pilot
  (`docs/playwright-pilot.md`); Oracles scratch strict gap closed by asserting
  authority-defined `MoneyError` messages (25 killed, 0 gaps, strict exit 0);
  Playwright README `--map` example corrected.
- **Coverage uplift:** 55 targeted tests (plus supply-chain, requirement and
  lifecycle regression tests), root suite 936 → 1012 tests / 47 → 48 files;
  coverage 90.36% → 91.4% functions and 85.69% → 87.54% lines; demo suite 18
  tests / 3 files.
- **Governance closure:** Phase-5 decisions/reviews ledger, `docs/freeze.json`
  acceptance freeze, Phase-6 for external validation/adoption, `check` now
  enforces `--frozen`.
- **Docs:** MATURITY optional tiers, AGENTS optional inputs, adoption evidence,
  architecture module table, scorecard and README counts updated.

### Fixed

- Duplicate requirement IDs and duplicate V-M scenario IDs.
- `phase open/close` now updates lowercase `status` on phase files and plan-index
  in place (idempotently) instead of appending a duplicate uppercase `STATUS`
  attribute; exposed by the Phase-5 close and covered by lifecycle tests.
- Playwright README `--map` example used two path segments while the runner
  filters one.

## [4.25.0] — 2026-12-21

### Added

- **Optional Oracles and browser E2E templates (`M-ORACLES`):** opt-in
  TanStack Oracles 0.0.7 templates (`run-oracles` fail-closed wrapper, dedicated
  Vitest config, example oracle) and an optional Playwright scenario template
  for the existing verify kit, with bridge documentation and README pointer.
  No core dependency, CLI/MCP command or skill-count change. Phase B pinned
  pilot results and limits are recorded in `docs/oracles-pilot.md`.

## [4.24.0] — 2026-12-20

Manual pstack activation contract and startup prompt (no automatic bootstrap).

### Added

- **Manual pstack activation contract:** the optional `pstack` bridge now
  activates only on an explicit user request, a user's session-start
  authorization prompt, or `pstack: enabled` in the project's `AGENTS.md`;
  installation alone does not enable it and sessions do not inherit it. Added
  `docs/harness/pstack-startup-prompt.md` with a copy-paste MyGRACE + pstack
  startup prompt for manual use (no automatic AGENTS/guard injection). The
  bridge reporting/run-scope text is productized beyond the PoC wording.

## [4.23.1] — 2026-12-17

Demo-store correctness patch from the Phase 4 verification/formal pilots: cumulative-stock,
frozen-catalog and internal-whitespace parsing fixes.

### Fixed

- **Demo-store cumulative stock:** `addItem` now validates `existing.quantity + quantity`
  against `product.stock`, so repeated adds cannot exceed stock (e.g. stock 3 can no
  longer reach quantity 4 via two adds of 2). The generated example, tests and
  `M-CART` docs are updated.
- **Demo-store catalog immutability:** `createCatalog` returns frozen isolated product
  copies inside a frozen catalog; mutating the input array/objects or the returned
  catalog cannot change validated products. `Product` fields are readonly.
- **Demo-store amount parsing:** `parseAmount` trims only leading/trailing whitespace
  and rejects internal whitespace (`parseAmount("1 2")` now throws `MoneyError`
  instead of returning 1200). Generated tests/docs and module notes updated.
- Generated example regenerated (`scripts/gen-example.ts` → 22 files, 3 modules);
  `bun run test:demo` → 18 tests, 0 failures; `lint:demo` clean;
  `check:generated` in sync. Phase 4 findings are recorded (now as fixed) in
  `docs/pstack-verification-poc.md` and ADR-20.

## [4.23.0] — 2026-12-17

Optional pstack companion pack (pinned installer, DSH bridge and verification bridge), first-class LIVE status panel module (`M-PANEL`) and multi-main-view fix.

### Added

- **Optional pstack companion pack installer (ADR-20, Phase 2):** opt-in
  `mygrace setup install --pstack` extracts the pinned pstack 0.15.51 archive
  (cursor/plugins commit `52d0bb07a1618e8b5e097efa206f5f5352ae5898`, MIT) into
  `$DSH_HOME/pstack-pack` and installs one DSH bridge skill to
  `$DSH_HOME/skills/pstack` with the pack path rewritten for the selected DSH
  home. Dry-run, idempotent reinstall, unmanaged-pack refusal and
  `--uninstall --pstack` removal are supported; core 17 skills, MCP tools and
  trust semantics are unchanged. The full upstream pack stays outside the
  default skill catalog. The archive is tracked under
  `packages/pstack-pack/assets/` (`.gitignore` exception added).
- **pstack verification bridge + formal/statechart opt-in mapping (ADR-20,
  Phase 3):** `docs/harness/pstack-verification-bridge.md` (shipped in the
  pinned pack as `PSTACK_VERIFICATION_BRIDGE.md`) maps pstack's verification
  generators into the MyGRACE PLAYBOOK/feature-map/scenario/`V-M-*` kit and
  keeps formal tools opt-in (no automatic toolchain install, no `.cursor`
  outputs). Verification-generator and opt-in TLA+/statechart pilots ran in
  scratch (`docs/pstack-verification-poc.md`).
- **`M-PANEL` / `V-M-PANEL` (Phase 3):** the LIVE status panel is now a
  first-class MyGRACE module with its own contract, verification entry and
  multi-main-view tests; UC-012 links `M-PANEL` and repository counts are now
  37 modules / 37 verifications / 913 tests. Trust-gated verify passed for
  both `M-PANEL` and `M-INSTALL` after the human trust checkpoint.

### Fixed

- **Status panel active-session selection with retained main-view rows:** the
  DSH root standard prop `useSessions` client now scans every retained
  `mainView > 0` row in `Object.keys(byId)` order and returns the first row with
  a directory, instead of giving up when the first retained row has none. This
  avoids a transient fallback project during DSH 0.3.0 `replaceMain` overlaps.
  Four focused tests added; verified through trust-gated
  `mygrace verify --module M-INSTALL` in the Phase 2 Agent Teams pilot
  (`docs/pstack-agent-poc.md`).
- **Feature-map criterion IDs with `#n`:** `lintFeatureMaps` now keeps the
  full `map.sub#n` id when checking uniqueness instead of dropping the numeric
  suffix, so the documented template pattern (`checkout.submit#1` and `#2`) is
  valid and only exact duplicate ids are rejected. Regression updated in
  `test/grace-init.test.ts`; found by the verification-generator pilot.

## [4.22.0] — 2026-12-17

Workspace/worktree-aware status panel, explicit CLI-only TrendRadar live/crawl actions and optional live Agent-Reach integration.

### Added

- **`M-AGENT-REACH`** — optional live read-only Agent-Reach adapter (ADR-19):
  `mygrace reach status|tools|read|call` (20th command), MCP `mygrace_reach`
  (23rd tool), `integrations.agentReach` config/detection, curated 14-channel ×
  read-only action allowlist, argv-only/spawn guards, public-URL validation,
  timeout/output caps, typed errors and management/login/install/update
  exclusion. `/mygrace-reach` skill added (17 skills total). Tests:
  `test/grace-reach.test.ts` (14 tests) plus config/integration/MCP coverage.
- **TrendRadar live/crawl (CLI-only, ADR-18 amendment):** `mygrace radar
  collect`, `radar live-search` and `radar read-article --url`; normal queries,
  `call` and `mygrace_radar` remain local read-only. Live actions use
  `max(timeoutMs, 180000)`; `read-article` has a public-HTTP(S) URL guard
  (`RADAR_INVALID_URL`). Live `collect` refreshed 11 platforms / 254 items
  (fresh date 2026-12-17) into the managed TrendRadar database.
- **Workspace/worktree-aware LIVE status panel (UC-012):** the browser card
  uses the root DSH `useSessions` standard prop, selects the main-view session
  directory (workingDirectory projection → summary projection → cwd), sends
  `?path=` to `/api/mygrace.status`, aborts stale requests/refetches on switch,
  and shows a project label. Host `?path=` accepts a workspace/worktree
  directory and walks up to the nearest MyGRACE project; source-verified against
  installed DSH 0.2.x source; 78 panel tests.

### Changed

- CLI 20 commands, MCP 23 tools, 17 skills, 36 modules / 36 verifications;
  docs (README, AGENTS, architecture, function matrix, scorecard), generated
  DSH skill bundle and diagram IRs refreshed; tests now 905 tests / 46 files
  and coverage gate 90.35% functions / 85.72% lines.
- README/architecture/validators enforce the new counts; ADR-19 documents the
  live-network exception and its limits.

### Fixed

- `mygrace-status-panel` no longer follows a globally remembered/last MCP
  project when the DSH workspace/worktree changes; display now identifies the
  project and surfaces non-MyGRACE paths as clear errors instead of stale data.
- Live/crawl TrendRadar calls no longer hit the 15 s normal-query timeout
  (live-safe 180 s floor); MCP `mygrace_reach` defaults to JSON output.



Global `/mygrace-radar` skill: TrendRadar from any project with MCP-first routing and CLI fallback.

### Added

- **`skills/mygrace/grace-radar/SKILL.md`** — model- and user-invocable skill
  named `mygrace-radar`. It routes TrendRadar requests to the read-only
  `mygrace_radar` MCP tool first (passing the absolute project `path`), falls
  back to `mygrace radar ... --path .` when the MCP server/tool is unavailable,
  and documents honest local-data/date handling plus explicit-only managed
  `install`/`update`/`uninstall` commands. Ordinary queries never download or
  auto-update.
- Generated DSH bundle (`packages/dsh-skill-mygrace`) now ships 16 skills and
  exposes `mygrace-radar` in DSH's watched skill catalog; DSH and opencode
  installed skill copies refreshed (including the updated `mygrace-cli`
  lifecycle reference).

### Changed

- Skill catalogs/counts (README, AGENTS, template, function matrix, validators,
  DSH provider test) updated from 15 to 16; marketplace/docs/skills truth gates
  cover the new skill. New provider assertion verifies the radar skill is
  model-invocable and documents both MCP and CLI paths.
- `/mygrace-radar` is not `disable-model-invocation`: agents can auto-select it
  for TrendRadar/trend requests, while the body keeps lifecycle actions gated
  on an explicit user request.

## [4.20.2] — 2026-12-16

Second Windows CI test-path fix for the managed installer; no runtime behavior change.

### Fixed

- The installer path test now uses platform temp paths and `resolve()` for all
  expected values, matching the resolver's Windows drive semantics (the 4.20.1
  expectations still used root-relative literals, and `resolve()` added the
  current drive on Windows). Windows CI is the verification; release artifacts
  were already green in 4.20.0/4.20.1.

## [4.20.1] — 2026-12-16

Windows CI test-path fix for the managed installer tests; no runtime behavior change.

### Fixed

- `test/grace-radar-install.test.ts` now builds expected managed paths with
  `node:path` `join()`/`resolve()` instead of POSIX string literals, so
  `resolveRadarInstallDir` checks pass on Windows. The v4.20.0 Windows CI unit
  job failed only this test; Linux, macOS, release, typecheck, docs, skill and
  artifact gates were green. Version manifests and current-version docs bumped
  to 4.20.1.

## [4.20.0] — 2026-12-16

Managed external TrendRadar lifecycle: explicit, verified install/update/uninstall with tested-tag selection and user-data preservation; read-only queries and MCP never download or auto-update.

### Added

- **`M-RADAR-INSTALL`** (`src/grace-radar-install.ts`, `V-M-RADAR-INSTALL`,
  `test/grace-radar-install.test.ts`): managed external TrendRadar lifecycle
  with injectable network/uv/tar side effects and one tiny real tar fixture.
- **CLI lifecycle actions:** `mygrace radar install [--version <tag>] [--force]`,
  `mygrace radar update [--check] [--version <tag>]`, `mygrace radar uninstall`,
  and `mygrace radar status --check-updates`. Managed actions are CLI-only;
  `mygrace_radar` remains read-only.
- **Tested-tag selection:** GitHub tags → raw `version`/`version_mcp` →
  newest tag satisfying both configured ranges; explicit out-of-range tags
  fail with `RADAR_VERSION_UNSUPPORTED`.
- **Verified staging install:** official tag tarball (128 MB cap), tar entry
  guard + `--strip-components=1`, required `version`/`version_mcp`/`mcp_server`,
  `uv sync` (configured `MYGRACE_TRENDRADAR_UV` or PATH), atomic swap and
  `.trendradar-backup-*` backup; `state.json` records source/version/commit.
- **Data preservation:** existing `config/`, `output/` and `.env` survive
  install/update; the installer refuses pre-existing unmanaged directories, the
  filesystem root and the project root.
- **Managed folder resolution:** `integrations.trendradar.installDir` (default
  `~/.mygrace/integrations/trendradar`), `MYGRACE_TRENDRADAR_INSTALL_DIR`
  override, `~/`/relative resolution; detection auto-uses the managed folder
  when `root` is unset (`installDir`/`managed` fields in status).
- **Update visibility:** `update --check` (no writes) returns installed/latest/
  updateAvailable/latest*; `status --check-updates` attaches an update check
  and reports network errors as data. Installer tests cover selection,
  install/update/uninstall, preservation/backup, unmanaged/unsafe dirs, missing
  uv, network/archive errors, auto-detection and tar extraction (11 tests).

### Changed

- **Config:** `integrations.trendradar.installDir` (null default) validated and
  serialized; `resolveRadarInstallDir()` exported from `M-CONFIG`.
- **Docs/evidence:** README managed-install/update section and config/CLI
  tables; ADR-18 amended; SECURITY network claims now distinguish explicit
  opt-in paths from read-only/no-telemetry behavior; new module/verification/
  plan step and requirement link; counts updated (35 modules/verifications,
  856 tests / 45 files, 47 declared test files).
- **Docs accuracy:** `radar status` `updates` data and CLI text mention the new
  lifecycle; read-only query behavior and allowlist are unchanged.

### Security

- Read-only `radar` queries, MCP `mygrace_radar`, integration detection and all
  core gates never download, install, update or auto-fetch external code; no
  per-call automatic update. Network occurs only in explicit CLI actions
  (GitHub API/raw/codeload + `uv sync` to PyPI), with bounded timeouts and
  archive size.
- Only official `sansan0/TrendRadar` tags inside tested ranges are installed;
  `master`/unreviewed code is never downloaded; no TrendRadar code is vendored
  (GPL-3.0 stays external).
- Real-install smoke on 2026-12-16: `radar install` installed TrendRadar
  6.12.0 / MCP 4.2.0 into `~/.mygrace/integrations/trendradar`; managed status
  connected, `update --check` up to date, `news-by-date --range 2025-12-27
  --limit 2` returned 2 stored items. Code/dependency refresh does not refresh
  news data — TrendRadar's own crawler/RSS/web-search schedule remains required.

## [4.19.0] — 2026-12-16

Review-feedback fixes with regression tests + stronger TrendRadar tests.

### Fixed (external agent review of 4.17.0)

- **`next` on an empty plan:** modules/phases at 0 now returns **`PLAN_PROJECT`**
  ("requirements are not a plan") instead of `NOTHING_TO_DO`; the misleading
  "every plan phase is done" claim is gone. Ladder is now ten codes.
- **Honest `ci` output:** text says `N/N modules covered (verification declared;
  checks not executed)`, lists planned test files, adds `Tests: not run (pass
  --tests …)`, and never claims "verified"/"consistent and verified" without
  executed checks. Empty scaffolds say `0/0 modules covered` / `no modules or
  verification checks yet`. `--tests` with trusted checks reports executed
  checks.
- **Blind spots/counterexamples:** scenario references are validated
  (`BLIND_SPOT_UNKNOWN_SCENARIO`, `COUNTEREXAMPLE_UNKNOWN_SCENARIO`); blind-spot
  notes under 10 characters warn (`BLIND_SPOT_DESCRIPTION_SHORT`); duplicate
  missing test paths are reported once.
- **Lint/CI alignment + planned tests:** `planned="true"` on `<file>` marks a
  test placeholder; a pending/wip V-M may declare planned or empty test-files
  as info (`TEST_FILE_PLANNED` / `TEST_FILES_PLANNED`), while a done V-M without
  test-files is `VERIFICATION_WITHOUT_TEST_FILES` in both lint and CI. Missing
  paths are deduped; `--test` is optional for `module new` and `verification
  scaffold` (creates a planned placeholder); `planModuleTest` refuses
  planned-only tests; `next` keeps `ADD_VERIFICATION_COVERAGE` until planned
  files are implemented.
- **`setup init --from-code`:** JS/TS package manager and test runner detection
  (`packageManager`/lockfiles → npm/pnpm/yarn/bun; `scripts.test` or
  vitest/jest/mocha), route-bracket name cleanup (`[[...slugs]]` → `slugs`),
  simple relative-import `DEPENDS` inference, and planned test placeholders for
  unmatched modules instead of a bare `bun test` command. Grouping remains
  directory-based (nested boundaries still need review).

### Added / tests

- Radar CLI E2E through the real CLI in `test/grace-radar.test.ts` (status/latest/tools/exit 2),
  `mygrace_radar` MCP schema/argv test, and re-runnable real smoke
  `bun run test:integrations:trendradar` (requires
  `MYGRACE_TRENDRADAR_ROOT`; status/range required, news/latest reported
  honestly). Test count: **845 tests / 44 files**.
- Regression tests for PLAN_PROJECT, honest CI wording/empty scaffold, planned
  test files, blind-spot/counterexample refs, dedupe, optional `--test`, and
  from-code JS/TS heuristics.
- Docs: README/AGENTS/architecture/MATURITY/ADR-18/module/verification updates;
  review notes recorded in CHANGELOG/ROADMAP/scorecard.

## [4.18.0] — 2026-12-16

Optional external TrendRadar MCP integration (ADR-18) — GPL-3.0 tool stays external.

### Added

- **`mygrace radar <mode>` (19th command)** and **`mygrace_radar` (22nd MCP tool)**:
  optional read-only access to a separately installed TrendRadar MCP server over
  stdio or loopback HTTP. 23 modes: `status`, `tools`, `latest`, `trending`,
  `search`, `news-by-date`, `rss`, `rss-search`, `rss-status`, `web-search`,
  `web-search-history`, `web-search-status`, `dates`, `trend`, `insights`,
  `sentiment`, `related`, `summary`, `aggregate`, `compare`, `format-guide`,
  `range`, `call`.
- **Read-only allowlist (21 local tools)** covering hot-list news, dates, RSS,
  stored web-search, trend/insight/sentiment/related/summary/aggregate/compare,
  date range, status and format guide; generic `call` for allowlisted tools.
  **Excluded by design (10):** crawl, notifications, sync, live web search,
  read-article, version check, config/notification/storage status.
- **External integration registry:** `mygrace integrations status` / `doctor`
  detect `trendradar` (root/bin/url, version/version_mcp, tested ranges,
  transport, actionable hints) without spawning a process.
- **Config:** `integrations.trendradar` (`enabled`, `transport` stdio/http,
  `root`, `bin`, `url` loopback-only, `versionRange >=6.12 <6.13`,
  `mcpVersionRange >=4.2 <4.3`, `timeoutMs`); env overrides
  `MYGRACE_TRENDRADAR*` and kill switches (`MYGRACE_TRENDRADAR=off`,
  `MYGRACE_INTEGRATIONS=off`).
- **Security/degradation:** output ≤256 KB, `--args` ≤16 KB, caps on
  limits/top/days, argv-only stdio with scrubbed env, loopback-only HTTP,
  one short-lived session always closed, sanitized system status, untrusted
  external data; queries exit 2 when unavailable/unsupported, timeouts/invalid
  output exit 1, TrendRadar `success:false` → `RADAR_TOOL_ERROR`; core gates
  unchanged.
- **Tests/governance:** `test/grace-radar.test.ts` (13 tests, fake stdio + HTTP
  MCP), `M-RADAR`/`V-M-RADAR`, Phase-5 step-19, ADR-18, README catalog/section,
  AGENTS, skills/DSh bundle, generated diagrams, updated counts (34 modules,
  34 verifications, 831 tests / 44 files, 19 commands, 22 MCP tools).
- **Real-install smoke (manual, `/tmp/trendradar` 6.12.0 / MCP 4.2.0):**
  `radar status` connected/supported; `radar range --query today` and
  `radar news-by-date --range 2025-12-27` returned stored data; `latest` reported
  no current data honestly as `RADAR_TOOL_ERROR`.

### License

- No TrendRadar code/assets/prompts/tests were copied; MyGRACE remains MIT.
  TrendRadar is a separately installed GPL-3.0 external process; see ADR-18.

## [4.17.0] — 2026-12-16

Complete README catalog + MCP unsafe-override hardening.

### Added

- **README: Complete tool and feature catalog** — one table covering navigation,
  authoring/lifecycle, quality gates/trust, verification readiness, independent
  evidence/freeze, guardrails/adoption, context/token control, optional
  extensions, distribution and project-truth gates; plus expanded CLI reference
  (18 commands with subcommands/flags), full MCP tool table (21 tools, purposes,
  trust notes), new **Setup, guardrails and adoption tooling** and
  **Verification readiness, provenance and freeze** sections, config keys
  (`integrations`, `trace`), updated maturity tiers, platform support, project
  structure and development/release commands.
- **Docs truth:** README claims validated by `validate:docs`; AGENTS setup
  command list and MCP module note updated.

### Fixed / security

- **MCP `mygrace_ci` no longer exposes `allowUnsafeCommands`.** The deny-list
  override is CLI-only (as SECURITY.md/AGENTS/adoption-kit state); the MCP
  schema and argv mapping now omit it, matching `mygrace_verify`. The MCP
  runtime test asserts both schemas omit it and checks `mygrace_ci` argv
  mapping. Existing CLI `--allow-unsafe-commands` behavior is unchanged.
- Corrected README claims: `mygrace_ci` unsafe override is not exposed; flat
  repository module count (33, not 29).

### Verification

- `bun test` — 818 tests / 43 files (expect assertions extended);
  `validate:docs`, `validate:skills`, `lint --strict` pass; release gates run
  before publish.

## [4.16.1] — 2026-12-15

Windows CI portability fix for the skills validator.

### Fixed

- `scripts/validate-skills.ts` normalizes CRLF before parsing skill frontmatter
  and body; `scripts/gen-dsh-skill-mygrace.ts` does the same for frontmatter.
  On Windows checkouts (`core.autocrlf`) the validator previously reported empty
  name/description/whenToUse for all 15 skills and failed the CI Windows matrix.
  The fixture now writes CRLF `SKILL.md` so the path is covered everywhere.

### Verification

- `validate:skills` passes; `gen-dsh-skill-mygrace --check` in sync; suite
  **818 tests / 43 files**; Windows CI matrix re-run after release.

## [4.16.0] — 2026-12-15

Wave 18 close-out: live guard pilot, M1 accounting fix, advisory decision.

### Verified live (booted DSH 0.3.0-rc.2 sessions)

- **Advisory** (`mode: advisory`): unmapped write allowed + `guard_warn`;
  mapped edit `guard_edit` (M-001); `mygrace ci` → `guard_gate_cleared`; clean
  tree. Stats (5 guard events): M1 2/3 (67%), warnings 1, denied 0, bypasses 0,
  gate clears 2.
- **Strict** (`mode: strict`, session `session-c41d7699-…`): unmapped writes
  denied (`MYGRACE_MODULE_MISSING`, file absent); mapped edit allowed; `git
  commit` while dirty denied (`MYGRACE_GATE_STALE`), after `ci` commit succeeded
  (`540b5b1`, pre-commit ci PASS); `git push` while dirty denied
  (`MYGRACE_TRUST_REQUIRED`); docs edit allowed; `ci` PASS (`Verify: 1 ok`).
- **Trust/hooks**: before human trust, `trust --check` exit 1 and direct
  `pre-push` exit 2 (`UNTRUSTED_PROJECT`, test not executed); after human
  `mygrace trust`, `pre-push` exit 0 (ci + `verify --all`, 2 tests pass). Guard
  never wrote trust. `git push -u origin main` initially failed on refspec
  (branch was `master`, hook not reached); after `git branch -m main`, push
  succeeded to a local bare remote with `ci` + `Verify: 1 ok`.
- **Decision: remain advisory by default.** Strict stays opt-in; the pilot was
  a synthetic single-project one-day probe (1 module, 2 tests), not a real
  2-week/multi-repo pilot; M2/M4 were not measured over real usage; external
  users 0; independent review NOT PERFORMED. Revisit criteria/backlog recorded
  in `docs/guard-pilot.md`.

### Fixed

- **M1 accounting in `setup guard stats`:** commit/push `guard_deny` events were
  counted in the edit-coverage denominator (strict reported 4/9 = 44%).
  `guard_deny` is now split into all denials and `editDenied` (tool
  `edit`/`write`); M1 = mapped / (mapped + warned + editDenied + edit bypasses);
  output prints `denied: N (edit: M)`. Strict pilot becomes 4/6 (67%); the stats
  test covers an edit deny plus a commit deny (`denied: 2 (edit: 1)`).

### Changed

- `docs/guard-pilot.md`: real results, evidence, limits and decision;
  `packages/mygrace-guard/docs/DETAIL.md` documents advisory/admit limits
  (`edit`/`write` only, flat graph, advisory logging) and the pilot decision;
  MATURITY/architecture/README/skills/ROADMAP/CHANGELOG v4.16.0.
- Suite **818 tests / 43 files** (existing stats test extended); release gates
  green (`release:check`, `publish:dry`, pack-smoke 4.16.0).

## [4.15.0] — 2026-12-15

Wave 20 close-out: conceptual visuals + final integrity/truth review.

### Added

- **`docs/visuals/review-and-guard.md`** — conceptual Mermaid flows for the
  guard/gates lifecycle, review flow and multi-agent write ownership; clearly
  labelled conceptual (machine graph remains `mygrace diagram`), with links to
  guard-pilot/review rules and explicit limits.
- README/MATURITY/architecture links; ROADMAP final Wave 19–20 integrity/truth
  review recorded with commands and honest limits (self-review; independent
  review not performed; external users 0; guard live pilot pending).

### Notes

- Docs-only visually; no runtime or test-count changes (818 tests / 43 files).
- Remaining: Wave 18 manual booted-session pilot and strict-default decision.

## [4.14.0] — 2026-12-15

Wave 20: skills truth check + review and multi-agent safety rules.

### Added

- **`bun run validate:skills`** (`scripts/validate-skills.ts`): validates every
  `skills/mygrace/*/SKILL.md` (frontmatter name/description/whenToUse, body
  heading), AGENTS.md/README.md catalog counts and names, live CLI command/flag
  references (via `scripts/lib/docs-scan.ts`), and generated DSH bundle skill
  set/files. Wired into `ci`/`release:check` and the CI truth-checks job.
- **`docs/review-rules.md`**: review checklist (scope/diff, contract↔code,
  verification quality, evidence/freeze/decisions/reviews honesty, trust/guard/CI,
  multi-agent safety, pass/fail/partial verdicts); referenced from
  `grace-reviewer`.
- **Multi-agent safety rules** in `grace-multiagent-execute`: disjoint write
  scopes, controller-owned indexes, serialized global writes, explicit
  stop/steer, hygiene, post-integration review.
- Tests: repo skills valid (15, generated bundle match) + fixture catches
  frontmatter/catalog/unknown command/unknown flag; suite **818 tests /
  43 files**.

### Notes

- `validate:skills` and review rules are process checks, not runtime enforcement.
- Optional visual work and the Wave 18 manual booted-session pilot remain.

## [4.13.0] — 2026-12-15

Wave 19: cross-review ledger and second-family honesty.

### Added

- **Cross-review ledger** `docs/reviews/<Phase-N>.md` with template/rules in
  `docs/reviews/README.md`: reviewer, implementer family, independence, scope,
  verdict, findings, second-family availability and limitations. If no second
  model family or human reviewer is available, the template requires
  `Independent cross-review: NOT PERFORMED — <reason>`; same-family review is
  recorded as self-review, never as independent verification.
- **`phase freeze`** now also hashes `docs/reviews/<Phase-N>.md` into
  `docs/freeze.json` (`reviewsSha256`); output lists reviews; existing freezes
  remain readable.
- **`lint/ci --frozen`** adds `FREEZE_REVIEWS_DRIFT` when the review ledger
  changes after freeze.
- Freeze test extended with review hash + drift/restore/refreeze; suite
  **816 tests / 42 files** (145 expects in init suite).
- README/MATURITY/architecture/skills/decisions README/M-MODULE/M-LINT/
  V-M-MODULE/V-M-LINT/ROADMAP/CHANGELOG updated.

### Notes

- Cross-review is a process record; hashing detects accidental edits, not who
  performed the review. Wave 19 code scope is complete; Wave 18 manual
  booted-session pilot and strict-default decision remain queued.

## [4.12.0] — 2026-12-15

Wave 19: acceptance freeze and decisions ledger.

### Added

- **`mygrace phase freeze <Phase-N> [--force] --path .`** writes committed
  `docs/freeze.json` with sha256 of `docs/requirements.xml`, all sorted
  `docs/verification/V-M-*.xml`, and optional `docs/decisions/<Phase-N>.md`;
  idempotent when unchanged; refuses to overwrite a different freeze without
  `--force` (review + refreeze); missing phase file exits 2.
- **`mygrace lint/ci --frozen`** (opt-in) checks the record:
  `FREEZE_MISSING`, `FREEZE_DRIFT` (requirements or verification changed),
  `FREEZE_DECISIONS_DRIFT`, `FREEZE_INVALID`; default lint/ci unchanged.
- **Decisions ledger** template and rules in `docs/decisions/README.md`.
- Test covers freeze, idempotence, drift, `--force`, missing record, and that
  plain lint stays unchanged; suite **816 tests / 42 files**.
- README/MATURITY/architecture/skills/M-MODULE/M-LINT/M-CI/V-M-MODULE/V-M-LINT/
  ROADMAP/CHANGELOG updated.

### Notes

- The freeze is a drift-discipline check, not an immutable ledger: `--force`
  deliberately refreezes after review. Cross-review ledger and second-family
  reporting remain in Wave 19; the manual booted-session guard pilot remains
  queued for Wave 18.

## [4.11.0] — 2026-12-15

Wave 19 start: independent verifier evidence.

### Added

- **Optional evidence provenance attrs** on `<evidence>`: `verifierModel`,
  `verifierFamily`, `verdict` (`pass|fail|partial`), `head` (7–40 hex commit).
  Existing evidence blocks remain valid; invalid `verdict`/`head` are errors,
  half-declared model/family warns `VERIFIER_PROVENANCE_INCOMPLETE`.
- **`mygrace lint/ci --require-independent [--implementer-family <family>]`**
  (opt-in; env `MYGRACE_IMPLEMENTER_FAMILY` fallback): warns
  `VERIFIER_EVIDENCE_MISSING`, `VERIFIER_PROVENANCE_MISSING`,
  `VERIFIER_NOT_PASS`, and `VERIFIER_NOT_INDEPENDENT` when the verifier family
  matches the implementer family. Default lint/ci are unchanged.
- Test covers opt-in missing evidence, passing other-family evidence, same-family
  flag, and invalid verdict error; suite **815 tests / 42 files**.
- README/MATURITY/architecture/skills/M-LINT/M-CI/V-M-LINT/ROADMAP/CHANGELOG
  updated; Wave 19 started (Wave 18 live pilot still pending).

### Notes

- Provenance is recorded metadata, not cryptographic proof; an agent can write a
  claim, so `--require-independent` is a discipline gate, not attestation.
- Independent verification should be performed by a different model family or a
  human when available; absence is reported honestly rather than faked.

## [4.10.3] — 2026-12-15

Wave 18: local guard metrics and the pilot protocol.

### Added

- **Guard audit events (package 0.2.0):** `guard_edit` (mapped edit),
  `guard_warn` (advisory unmapped), `guard_deny`, `guard_bypass`, and
  `guard_gate_cleared` (dirty reset by successful `ci`/`lint --strict`/`verify`).
- **`mygrace setup guard stats --path .`** aggregates local
  `.mygrace/audit.log`: M1 edit coverage, warnings, denies, edit/all bypasses,
  gate clears; tolerates foreign/non-JSON lines; clearly labelled local-only
  guard-side evidence.
- **`docs/guard-pilot.md`:** advisory→strict 2-week protocol, manual
  booted-session checklist, metrics definitions/thresholds, rollback, honest
  current status (live hook gating still unverified).
- Tests: guard mock-context asserts audit events; stats test covers counts,
  coverage math, foreign-line tolerance and empty-log message; suite
  **814 tests / 42 files**.
- README/quickstart/MATURITY/architecture/skills/M-INSTALL/V-M-INSTALL/ROADMAP/
  CHANGELOG updated; guard package version 0.2.0.

### Notes

- No pilot results are claimed; the next step is the manual booted-session
  checklist and real advisory→strict pilot, then the strict-default decision.
- Guard remains advisory by default and is workflow enforcement, not a sandbox.

## [4.10.2] — 2026-12-15

Wave 18: GitHub Actions gate generator.

### Added

- **`mygrace setup ci install|remove|status --path .`**:
  - writes a marker-managed `.github/workflows/mygrace.yml` that pins
    `MYGRACE_VERSION` to the CLI version, downloads the release tarball, and
    runs `node /tmp/mygrace/package/dist/grace.mjs ci --path "$GITHUB_WORKSPACE"`
    on Node 26 — trust-free lint/status/coverage, no `ci --tests` auto-enable;
  - refuses an existing unmanaged workflow unless `--force` (keeps a
    `.mygrace-backup` copy);
  - `remove` deletes only the managed workflow; unmanaged files are untouched;
  - `status` reports missing/installed/unmanaged.
- Test covers install/status/unmanaged refusal/forced backup/preserve on remove;
  suite **813 tests / 42 files**.
- README/quickstart/MATURITY/architecture/skills/M-INSTALL/V-M-INSTALL/ROADMAP/
  CHANGELOG updated.

### Notes

- CI runs only the trust-free gate; project tests remain in the repository's
  existing CI. Enabling `ci --tests` in CI is a deliberate security decision
  (trust/allowCommands), not automatic.
- Remaining Wave 18: live DSH hook verification, M1–M4 metrics, 2-week pilot and
  strict-default decision.

## [4.10.1] — 2026-12-15

Guard bundle delivery (Wave 18).

### Added

- **`mygrace setup guard install|remove|status --profile web`**:
  - `install` links the shipped `packages/mygrace-guard` bundle into a DSH
    profile through `dsh plugin add` (no hand-written profile edits); missing
    `dsh` fails with an actionable message;
  - `status` reads the profile's package.json dependency and prints the bundle
    path/state;
  - `remove` calls `dsh plugin remove mygrace-guard`.
- **`packages/mygrace-guard` is now included in the release tarball** (`files`),
  so Node/DSH users can install it from the release, not only the checkout.
- Temp-DSH pilot: install → `--dump-config` composes the `mygrace-guard` row with
  `config.mode: advisory` → status reports the link → remove cleans up.
- Unit test uses a fake `dsh` binary to assert argv/`DSH_HOME` and profile-dep
  status; suite **812 tests / 42 files**.
- README/quickstart/MATURITY/architecture/SECURITY/skills/M-INSTALL/V-M-INSTALL/
  ROADMAP/CHANGELOG updated; guard DETAIL clarifies install, advisory default and
  limits.

### Notes

- Guard mode stays **advisory by default**; strict is opt-in after the live
  hook pilot. Guard is workflow enforcement, not a sandbox; it never records
  trust.
- Live hook execution in a booted DSH profile, `setup ci install`, M1–M4 metrics
  and the strict-default decision remain the next Wave 18 steps.

## [4.10.0] — 2026-12-15

Wave 18 starts: managed git guardrails for any agent/editor.

### Added

- **`mygrace setup hooks install|remove|status`**:
  - `install` writes marker-managed `.git/hooks/pre-commit` and `pre-push`
    (resolved via `git rev-parse --git-path hooks`, works in worktrees):
    - `pre-commit` runs `mygrace ci` (trust-free lint + coverage);
    - `pre-push` runs `mygrace ci` then trust-gated `mygrace verify --all`;
    - refuses existing unmanaged hooks unless `--force`, keeping a
      `.mygrace-backup` copy;
    - hooks never record trust; review commands with `mygrace trust`.
  - `status` reports installed/missing/unmanaged per hook;
  - `remove` deletes only managed hooks, leaving unmanaged user hooks untouched;
  - non-git path exits 2.
- Tests cover install/status/idempotence/remove, unmanaged refusal + forced
  backup, unmanaged-hook preservation, executable bit and non-git exit 2;
  suite **811 tests / 42 files**.
- README/quickstart/MATURITY/architecture/skills/M-INSTALL/V-M-INSTALL/ROADMAP/
  CHANGELOG document the hook lifecycle and trust limits.

### Notes

- The `packages/mygrace-guard` DSH plugin remains a Phase 0 spike (not shipped
  in this release); live guard pilot, CI workflow generator and M1–M4 metrics
  are the next Wave 18 steps.

## [4.9.3] — 2026-12-15

Wave 17 close-out: strict counterexample mode, click verify-kit evaluation and a
55-test V-M budget fix.

### Added

- **`--require-counterexamples`** (opt-in) on `mygrace lint` and `mygrace ci`:
  warns `COUNTEREXAMPLE_MISSING` for every V-M file that declares `<scenario-*>`
  but no `<counterexample>`; default lint/ci are unchanged. Counterexamples must
  still name `scenario`, `baseline` (`fail|pass|absent`) and `evidence`.
- **External verify-kit evaluation** on `pallets/click@656c391` (author-run):
  `setup init --from-code --verify-kit` generated the playbook/guides/runner/kit
  without fake maps; a hand-written CLI map + scenario ran through `_kit.mjs`
  (`PASS cli/import-smoke.mjs`, 1 passed, evidence summary with commit/dirty),
  `lint --strict` 0/0 and `ci` PASS (1/1 verified, 55 tests declared).
  Case study updated with commands, results and limits (pytest absent, map/scenario
  authored by the evaluator, not external adoption).

### Fixed

- **55-test V-M budget regression:** the v4.9.0 template comments pushed a
  large draft to 65 lines in the click evaluation. Packing now uses ≤20 test-file
  lines, so the click V-M is 56 lines (inside 20–60); the large-list fixture
  was raised from 35 to 55 tests.

### Changed

- Suite: **809 tests / 42 files**; docs/M-LINT/M-CI/M-INIT/skills/ROADMAP/
  case study v4.9.3; Wave 17 marked closed; next is Wave 18 (guard pilot).

## [4.9.2] — 2026-12-15

Trust-gated runner wiring and trace readiness (Wave 17).

### Added

- **PLAYBOOK trust cycle:** exact example of wiring the scenario runner as a
  second check (`<check-2>node scripts/mygrace-verify/verify.mjs run …</check-2>`),
  reviewing, `mygrace trust`, then `mygrace verify`; explicitly states that trust
  hashes the command string, not the runner/scenario scripts.
- **`mygrace trace` readiness:** when a V-M file declares `<blind-spot>` /
  `<counterexample>` blocks, text and JSON report `readiness
  { blindSpots, blindSpotSubstitutes, counterexamples }`; existing outputs
  without those blocks are unchanged.
- New integration test proves the full trust cycle: `verify` refuses untrusted
  runner checks with exit 2, then after trust runs both checks, executes the
  scenario runner, and writes `.mygrace/evidence/.../summary.json` + stdout.
- Verify-kit test now asserts trace readiness counts on a map/block fixture.

### Changed

- Suite: **808 tests / 42 files**; docs/M-TRACE/V-M-TRACE/M-INIT/ROADMAP/
  CHANGELOG v4.9.2; no CLI flag/MCP/trust semantics change.

## [4.9.1] — 2026-12-15

Verification-kit adapters and isolation helpers (Wave 17).

### Added

- `setup init --from-code --verify-kit` now also writes
  `docs/verification/scenarios/_kit.mjs` (skipped by the runner):
  - `runCommand()` argv-only CLI capture;
  - `freePort()` + `tmpDir()`/`cleanup()` for isolated instances/data;
  - `startService()` with `readyUrl` wait, captured stdout/stderr and an
    idempotent `stop()` that kills only the process group it started (never by
    name);
  - `waitForHttp()`, `requestJson()` and `writeEvidence()`.
- Scenario guide/playbook document the adapter contract and per-scenario
  isolation rules (fresh port/data dir, cleanup in `finally`).
- New test spawns a localhost HTTP service through `_kit.mjs`, asserts a JSON
  probe, writes evidence, calls `stop()` twice and checks cleanup.

### Changed

- Suite: **807 tests / 42 files**; coverage unchanged. Docs/M-INIT/V-M-INIT/
  skills/ROADMAP updated; no CLI/MCP/trust changes.

## [4.9.0] — 2026-12-15

Verification-readiness foundation (Wave 17) + ADR-17/guard spike.

### Added

- **`setup init --from-code --verify-kit`** writes a draft verification kit:
  - `docs/verification/PLAYBOOK.md` with detected entry points (package scripts,
    binaries, Make targets, Python/Go/Rust commands), module list, evidence and
    trust rules;
  - `docs/verification/features/README.md` (map/criteria format) and
    `docs/verification/scenarios/README.md` (scenario contract);
  - `scripts/mygrace-verify/verify.mjs` — zero-dependency Node runner:
    `run [--map <name>] [--evidence-dir <dir>]`; executes
    `docs/verification/scenarios/**/*.mjs`, records commit/dirty-tree state,
    duration, exit code, stdout/stderr and `summary.json` under
    `.mygrace/evidence/<run-id>/`, exits non-zero on failure. It is a project
    command: review and trust it; `--verify-kit` without `--from-code` exits 2.
- **Feature-map lint** (optional): maps under
  `docs/verification/features/<feature>/feature-map/*.md` validate `# Map:`,
  `## Sub-features`, `## Not covered`, unique `<map>.<short>#<n>` criteria,
  scenario references (`scenario: \`path\``) and module id format;
  unscripted criteria and empty `Not covered` warn.
- **V-M readiness blocks**: optional `<blind-spots>` (scenario + substitute)
  and `<counterexamples>` (scenario + baseline `fail|pass|absent` + evidence)
  validated by lint; template comments updated.
- ADR-17, dev-skills MIT attribution (`THIRD_PARTY_NOTICES.md`), `mygrace-guard`
  Phase 0 spike (zero-dep DSH Host plugin + 8 `node:test` cases; temp-profile
  install/--dump-config composition verified; live hook run is Wave 18).
- README/quickstart/MATURITY/architecture/adoption and skills update; suite
  **806 tests / 42 files**.

### Changed

- `M-INIT`/`M-LINT` docs, V-M inputs/scenarios; no existing CLI/MCP/trust
  semantics changed; generated kit writes docs/scripts only, never source/tests.

## [4.8.1] — 2026-12-15

Documentation sync for the v4.8.0 from-code fixes.

### Changed

- `M-INIT` / `V-M-INIT` now document the v4.8.0 behavior found by the
  `pallets/click` evaluation: `__init__.py`/`conftest.py` exclusion, nested
  parent-dir and single-module test mapping, and packed `<test-files>` blocks
  that keep V files within the 20–60 line budget.
- No code, CLI, trust or MCP changes; suite remains **803 tests / 42 files**.

## [4.8.0] — 2026-12-15

Real-world onboarding evaluation + real tokenizer measurement.

### Fixed (found by evaluating `pallets/click`)

- **Test discovery** no longer treats `__init__.py` / `conftest.py` under
  `tests/` as test files; nested parent directories (`tests/test_exceptions/`)
  and single-module drafts map the actual tests (Click: 7/59 → 55/59 mapped).
- **Verification line budget:** a large `<test-files>` set is packed a few
  `<file>` entries per line (valid XML, same parsed list), so a 55-test module
  produces a 57-line V-file inside the default 20–60 budget instead of an
  84-line `ENTITY_TOO_LARGE` warning.
- Both fixes are covered by new fixtures (nested-parent mapping, 35-test module,
  conftest/`__init__` exclusion); Click now passes `lint --strict` and `ci`.

### Added

- **`scripts/measure-context.ts`** now reports real token counts from the
  third-party `gpt-tokenizer` 4.1.2 (`o200k_base`, GPT-4o/4.1/5 family),
  alongside lines, bytes and the legacy bytes/4 estimate. README table updated:
  demo token reductions are **91% / 54% / 44% / 0%** (the bytes/4 estimate was
  optimistic by 2–3 points on single-module work); size-sweep token slopes are
  +4.3 pp/100 modules (single-module) and +16.0 (phase execution).
- **`docs/case-studies/pallets-click.md`** — author-run internal evaluation on
  `pallets/click@656c391` (179 files, 91 Python, 59 tests): commands, bugs,
  final 1 module / 55 tests / 0 skipped / lint 0/0 / CI PASS, and explicit limits
  (coarse boundary, no pytest execution, not external validation).
- `docs/case-studies/README.md`; adoption/MATURITY/architecture/benchmark docs
  and ROADMAP Wave 16 updated; `gpt-tokenizer` added as a devDependency.

### Changed

- Suite: **803 tests / 42 files**; coverage unchanged (94.32% functions /
  88.75% lines). External users remain **0**; the Click study is author-run.
- No CLI/MCP/trust changes.

## [4.7.0] — 2026-12-15

Maturity, external-validation kit and bus-factor policy for Wave 16.

### Added

- **`docs/MATURITY.md`** — canonical Core / Optional / Experimental tiers with
  change policy, Node-runtime requirements and the standalone-binary decision
  (deferred: ~50 MB gzip CLI-only / ~100 MB with MCP per platform).
- **`mygrace setup doctor`** now reports:
  - **Node-bundle readiness** (`node bundles: present/absent`) and treats Node
    22.6+ with `dist/` as a valid runtime for the dev-tools row (Bun no longer
    strictly required when bundles exist);
  - an **optional / experimental surface** row: capsules state, lint-provider
    and guidance-pack counts, Modern Web Guidance setting, status-panel state.
- **`docs/adoption-kit.md`** — external evaluation protocol, measurements to
  record, report template, what counts as evidence, known limitations.
- **Issue templates** for `External case study` and `External security review`.
- **`MAINTAINERS.md`** (single-maintainer bus factor, review/merge policy,
  cadence, how to become a reviewer/co-maintainer) and **`SUPPORT.md`**
  (supported versions, best-effort support, security routing, distribution).
- README "Maturity and support" section pointing at the tiers, doctor, support
  and adoption protocol.

### Changed

- Suite: **801 tests / 42 files**; new doctor coverage asserts Node-bundle
  detail, experimental row defaults and JSON compatibility.
- `docs/adoption.md`, `M-DOCTOR`/`V-M-DOCTOR`, architecture, ROADMAP updated;
  external adoption status remains honestly **0 external users**.

### Compatibility

- Additive: no CLI flags, trust semantics, MCP tools or file formats changed;
  doctor adds one row and richer `devTools` detail.

## [4.6.0] — 2026-12-15

Python onboarding: `setup init --from-code` now understands a Python repository
without flags.

### Added

- **Conservative project detection for `--from-code`:** presence of
  `pyproject.toml`, `setup.py`, `setup.cfg`, `requirements.txt` or `Pipfile`
  selects `language=python`, `runtime=python`, `testRunner=pytest`, and derives
  `sourceDirs` from package directories (`*/__init__.py`), `src`/`lib`/`app`/
  `apps`/`packages`, or root `.py` files (`.`).
- Generated verification entries use `pytest <matched test files>`; tests under
  `tests/test_<stem>.py` map to the package module by stem.
- Explicit `--language`, `--runtime` and `--test-runner` still override
  detection; non-Python repositories keep the TypeScript/Bun defaults.
- README, quickstart, `mygrace-init` skill, M-INIT/V-M-INIT, architecture and
  adoption guide document the Python path and the Go/Rust caveat (their test
  runners take packages, not files).

### Changed

- Suite: **800 tests / 42 files**; new PyAdopt fixture asserts config
  (`python`/`pytest`/`sourceDirs=["mypkg"]`), graph path, pytest check command,
  report mapping and `lint --strict`.
- No trust/CLI/MCP changes.

### Compatibility

- Additive; `--from-code` remains docs-only and overwrite-safe. Projects that
  pass flags explicitly are unaffected.

## [4.5.0] — 2026-12-15

Node-runtime integration for DeepSeek Harness.

### Added

- **`mygrace setup install --node`** writes the MCP row with `command: node` and
  `args: [dist/grace-mcp.mjs]` (Node 22.6+), instead of Bun + `src/grace-mcp.ts`.
  It requires `dist/` (release tarball or `bun run build:node`) and fails with a
  clear `NODE_BUNDLE_MISSING` (exit 2) when the bundle is absent. Uninstall
  removes the row regardless of runtime.
- `mcpPatchRow({ node: true })` unit coverage asserts the Node row shape and
  absence of a Bun `run` wrapper / `MYGRACE_BIN` env.
- README, `mygrace-cli` skill, M-INSTALL/V-M-INSTALL and architecture document
  both Bun and Node install paths.

### Changed

- Suite: **799 tests / 42 files**; Node bundles still built/smoked by
  `node:check` and shipped in the release tarball.
- No trust/CLI/MCP tool changes.

### Compatibility

- Additive: default `setup install` remains Bun/TS. Node users opt in with
  `--node`; source checkouts must run `bun run build:node` first.

## [4.4.0] — 2026-12-15

Node.js runtime support without changing the Bun-first source install.

### Added

- **Node-compatible single-file bundles:** `bun run build:node` produces
  `dist/grace.mjs` (CLI) and `dist/grace-mcp.mjs` (MCP server) with
  `bun build --target=node --minify`; both start with a `node` shebang.
- **Node smoke gate:** `bun run node:check` builds and runs the CLI (`--version`,
  `status --format json`) and a real MCP `mygrace_status` call over stdio with
  Node 26 — no Bun at runtime. The MCP bundle auto-discovers
  `dist/grace.mjs` and launches it through `process.execPath` (no PATH,
  `MYGRACE_BIN`, or Bun needed).
- **CI job `node-bundle`** runs the Node smoke on every push/PR; the release
  workflow pins Node 26 and runs `node:check` as part of `release:check`.
- **Release tarball includes `dist/`** (`files`), so Node-only users can run
  `node dist/grace.mjs` / `node dist/grace-mcp.mjs` from the same artifact.
- README/quickstart/`mygrace-cli` skill/architecture/M-CLI/M-MCP document the
  Node path and the DSH MCP row (`command: node`, `args: [dist/grace-mcp.mjs]`).

### Changed

- `ci` runs `node:check` before `pack:smoke`; `publish:dry` builds the Node
  bundles first.
- Suite remains **798 tests / 42 files**; Node behavior is covered by the
  runtime smoke script and CI job. Bun ≥1.3.8 remains the primary runtime and
  the package `bin` entry.

### Compatibility

- Additive: existing Bun/source/Tarball installs and MCP rows are unchanged.
  Node users opt into `dist/`; no trust/CLI semantics changed.

## [4.3.0] — 2026-12-15

Large-repository onboarding hardening for `--from-code`.

### Fixed

- **No source groups are dropped when `--max-modules` is reached.** The draft
  now merges adjacent source directories into balanced module buckets (up to the
  limit) instead of slicing the group list and reporting skipped paths. All
  source files remain represented in the generated map/report.
- A regression test drafts two source groups with `--max-modules 1`, asserts one
  module and `skipped source groups: 0`, and keeps the report/lint clean.

### Changed

- Adoption report/README/quickstart/`mygrace-init` skill and M-INIT notes
  describe the merge policy; docs counts update to **798 tests / 42 files**.
- No CLI or trust changes; onboarding remains docs-only and overwrite-safe.

## [4.2.0] — 2026-12-15

Onboarding follow-up: make the `--from-code` draft reviewable and closer to
real test layouts.

### Added

- **`docs/adoption-report.md`** is generated by `setup init --from-code`:
  per-module source/test mapping, modules that still need tests, conventional
  suggested test paths (TS/JS, Python, Go, Rust/Java/Ruby), and skipped source
  groups when `--max-modules` is reached.
- **Directory-local test matching:** tests under a source directory/group are
  associated with that module even when their filename differs; stem matching
  across `test/`/`tests/` remains the fallback.

### Changed

- Tests for the draft mapping now cover three groups (one without tests) and
  assert the report's missing-test suggestion; docs, quickstart, `mygrace-init`
  skill, architecture and adoption guide mention the report.
- Suite: **797 tests / 42 files**; coverage unchanged (94.32% functions /
  88.75% lines). CLI remains 18 commands / 21 MCP tools / 15 skills.

### Compatibility

- Additive; `--from-code` still writes only documentation and never edits
  source/tests. Existing projects are unaffected.

## [4.1.1] — 2026-12-15

Fixes a single-module onboarding edge caught by the installed-CLI smoke test.

### Fixed

- `setup init --from-code` with **one** module produced a 49-line `Phase-1.xml`,
  one line below the default 50-line phase budget, so `lint --strict` warned and
  `ci` failed on a minimal repository. The generated phase now includes two more
  notes and passes strict lint for a single module; a regression test covers a
  one-module draft (sorted/padded).

### Tests

- **797 tests / 42 files**; coverage 94.32% functions / 88.75% lines.
- Draft from-code fixture (2 modules) still passes lint and CI; second run
  refuses overwrite; empty source tree exits 2.

## [4.1.0] — 2026-12-15

Onboarding release: draft a MyGRACE map from an existing repository without
editing source code.

### Added

- **`mygrace setup init --from-code`** — scans the configured `sourceDirs`,
  groups source files by directory into `M-001…` modules, matches test files by
  stem (`*.test.*`, `*.spec.*`, `*_test.*`, `test_*.py`, `tests/`), and writes
  draft module contracts, verification entries and `Phase-1` + all three
  indexes. `--max-modules 1-60` bounds the draft (default 40).
  - **Docs-only:** source/test files are never modified.
  - **Safe re-run:** a populated `docs/graph-index.xml` is never overwritten
    without `--force`; a missing source tree exits 2 with an actionable error.
  - **Lint-clean draft:** `mygrace lint --strict` and `mygrace ci` pass on the
    generated draft when matched tests exist; modules without matched tests are
    reported by `ci` as coverage gaps.
- `docs/quickstart.md`, `README.md`, `mygrace-init` skill and `docs/adoption.md`
  document the new onboarding path and review/trust checklist.

### Changed

- `M-INIT` depends on `M-COMMON`/`M-ERRORS`; V-M-INIT covers from-code success,
  overwrite refusal and empty-source failure.
- Current suite: **796 tests / 42 files**; coverage unchanged (94.32% functions /
  88.75% lines). CLI remains 18 commands / 21 MCP tools / 15 skills.

### Compatibility

- Additive: no existing command, flag, trust-record or MCP change. Projects
  already initialized are unaffected; `--from-code` is opt-in.

## [4.0.0] — 2026-12-15

Security and truth-hardening release from the v3.11 audit. CLI commands, trust
record schema and project docs layout are unchanged; MCP trust/unsafe behaviour
is intentionally tightened (see `docs/migrations/v4.0.md`).

### Security

- **`mygrace_trust` MCP tool is read-only.** It now maps to `mygrace trust --check`
  and never writes, refreshes or revokes `.mygrace/trust.json`; the `check` and
  `revoke` MCP arguments are removed. A model can no longer record trust and then
  execute repo commands, bypassing the human ADR-1 review checkpoint.
- **`allowUnsafeCommands` removed from MCP `mygrace_verify`.** The deny-list
  override is CLI-only (`mygrace verify --allow-unsafe-commands`) and requires a
  human review; a model cannot pass it through MCP.
- **Dependency audit fixed:** transitive `cross-spawn` updated 7.0.6 → 7.1.2
  (`bun update cross-spawn`), clearing the critical/high Windows command-injection
  advisories reported by `bun audit --production`; the release gate is green
  again.
- **`SECURITY.md` rewritten to match the implementation:** command-level trust
  hashes (not whole-file hashes), 21 MCP tools, 4.x support table, GitHub
  Releases distribution, and a new "What trust does NOT cover" section (no
  sandbox, scripts/tests not hashed, inherited environment, output/secrets,
  repo-controlled `allowCommands`, heuristic deny-list, read-only MCP trust).
- Security regression tests assert the read-only trust mapping, absence of
  MCP write/revoke/unsafe arguments, and that calling `mygrace_trust` does not
  create a trust record.

### Documentation truth

- `validate-docs` now also checks `SECURITY.md` and `docs/architecture.md`,
  catches `MCP tools (N)` counts, duplicate tools inside an MCP section, stale
  command names (`mygrace test`, `init-dsh`, `install-dsh`, `context-cost`,
  `packet`, `focus`), stale counts (`17/23 tools`, `20 commands`, `28 modules`,
  `639 tests`) and the old support matrix.
- The `mygrace-cli` skill's retired 25-tool list (with duplicate tools) was
  replaced with the real 21-tool catalogue; stale command names across skills,
  rules and extensions were corrected.
- `README.md`, `AGENTS.md`, the DSH template and `docs/architecture.md` now
  describe the current 18 CLI / 21 MCP / 15 skills / 33 modules / 5 phases /
  33 verifications / 45 test files / 794 tests state.
- The v1.0.1 audit in `analysis/00-EXECUTIVE-ASSESSMENT.md` is labelled historical
  and points to the current state.

### Added

- `docs/migrations/v4.0.md` — MCP breaking changes, trust compatibility,
  upgrade checklist and rollback notes.
- `scripts/validate-docs.ts --all` now passes across templates, rules,
  extensions and plugins as well as the core docs, and `bun run validate:docs`
  (and CI) now runs the full scan by default.

### Compatibility

- **CLI:** no breaking command/flag changes; `.mygrace/trust.json` remains valid.
- **MCP:** `mygrace_trust` loses write/revoke; `mygrace_verify` loses
  `allowUnsafeCommands`. Record trust and unsafe overrides from the CLI only.
- No npm publication; distribution remains GitHub Releases + source.

## [3.11.0] — 2026-11-29

Closes the remaining review backlog.

### Added

- **`mygrace module new` / `mygrace phase new` / `mygrace verification scaffold`**:
  docs-only generator (variant A). Requires existing source/test paths; creates
  the entity, both index rows and an optional phase step, validates XML, and
  leaves no partial files when validation fails.
- **`verify --concurrency 1-8`**: bounded async pool for independent modules;
  checks inside a module stay sequential; results keep plan order; trust,
  policy, audit, marker and failure-report semantics match sequential mode.
- **`config.trace.requirementGapSeverity` / `phaseGapSeverity`** (`info|warning|error`,
  default `info`): UC-level requirement gaps can be made warnings/errors without
  losing required module→verification→test errors.
- **Structured `<evidence>`**: optional verification block
  (`source`, `generatedAt`, items) validated by lint; duplicate/missing fields
  are errors, empty/stale (>90 days) are warnings. Prose `<notes>` remain valid.

### Changed

- CLI surface 17 → **18 commands** (adds `verification`); docs, skills, templates
  and generated DSH assets updated.
- `phase new` scaffold is 50 lines and passes `lint --strict` on an initialized
  project; `module new` scaffold likewise lints clean.
- ADR-16 records the lifecycle/scaffold/concurrency/evidence decisions.

### Compatibility

- Additive; defaults remain sequential and `info` severity, no docs migration.

## [3.10.0] — 2026-11-29

Final hardening release from real-project feedback.

### Added

- **`mygrace module open|close <M-XXX>`** and **`mygrace phase open|close <Phase-N>`**:
  atomic STATUS updates across the entity file and both indexes (module +
  verification + graph-index + verification-index; phase + plan-index), with
  XML validation before/after and no partial writes on missing targets.
- **`mygrace show_file` MCP ergonomics:** `file` is the canonical argument
  (`path` remains a deprecated alias); `projectRoot` stays the root.
- **Failure digest metadata:** `.mygrace/last-failures.md` now starts with
  generation timestamp and git commit SHA (when available).
- **Template MCP list deduplicated** (duplicate `mygrace_context`/`verify`/
  `find_modules` entries).

### Changed

- CLI surface 15 → **17 commands**; docs/skills/counts updated.
- `verify` exposes the v3.9 semantics in one place: all checks, REFUSED/exit 2,
  marker warnings, `--changed`, trust-gated execution.
- Skill `mygrace-cli` documents lifecycle, `trust --check/--diff/--revoke` and
  the new verify flags.

### Deferred (explicitly)

- `verify --concurrency N` (parallel modules).
- `module new` / `phase new` / `verification scaffold` generators.
- Structured `<evidence>` blocks, configurable trace requirement severity,
  and XML line/column improvements beyond the existing parser errors.

## [3.9.0] — 2026-11-29

Fixes from a real 57-module project, reproduced by its maintainer.

### P0 — correctness

- **Token-aware deny policy.** Dangerous-command matching no longer scans path
  substrings: executables/flags are inspected per argv token, so
  `features/service-desk/index.test.tsx` is not "system service control".
  Refusals name the matched token and argv index.
- **All `<check-N>` run.** `planModuleTest` plans every declared check; `verify`
  executes them sequentially and reports per-check results (`Verify: 2 ok`).
  The first check still receives `<test-files>`; later checks run exactly as
  declared (no test paths appended to `bun run typecheck`).
- **Policy refusal ≠ test failure.** Policy/shell refusals are preflighted for
  the module, marked `REFUSED (policy)`, exit **2**, and never write
  `.mygrace/last-failures.md`.
- **Lint path/test holes.** New `MODULE_PATH_MISSING` (done/wip without PATH),
  `TEST_FILE_NOT_FOUND` for `<test-files>` and path-like `<check-N>` tokens, and
  `CHECK_COMMAND_INVALID` for untokenizable commands. `impact` falls back to a
  verification `<file>` when the module has no PATH.

### P1 — agent workflow

- **Command-level trust hashing.** `.mygrace/trust.json` hashes normalized
  `<module-checks>` declarations (config testRunner stays byte-hashed), so
  editing scenarios/notes no longer forces re-trust. `mygrace trust --diff`
  prints command-level was/now. Existing records are stale once after upgrade.
- **`verify --changed [--base/--files]`** scopes through `impact`.
- **`verify --require-markers`** turns missing token-shaped
  `<required-log-markers>` into errors (default: warning); observed raw output is
  scanned before compaction.

### Deferred (tracked)

- `module/phase open|close` lifecycle and XML scaffolds.
- `verify --concurrency N`; P2 ergonomics (MCP `show_file` naming, duplicate
  MCP list in AGENTS.md, XML error line numbers, failure-report timestamp/SHA,
  structured `<evidence>`, configurable trace requirement severity).

## [3.8.0] — 2026-11-27

### Skills

- **`mygrace-show-me` (15th skill):** user-invoked visual explanations —
  pseudocode, call/component/file trees, Mermaid, focused diffs and bounded
  self-contained HTML. Adapted from HumanLayer's MIT-licensed `show-me`; see
  `THIRD_PARTY_NOTICES.md`.
- Prefers `mygrace diagram` for the docs graph and `inspect file show`/`trace`
  for facts; never invents structure. HTML goes to `.mygrace/show-me/` (local,
  gitignored), no external assets/network, opened via `present`/safe argv opener
  instead of raw `Bash(open)`.
- DSH provider now supports per-skill `modelInvocable`: `show-me` is
  user-invocable but **not** model-invocable (`disable-model-invocation: true`).
- Skill count 14 → 15; generated assets, marketplace, tables, tests and
  validators updated together. ADR-14 records the decision.

## [3.7.0] — 2026-11-27

### Skills

- **Two adapted skills** — `mygrace-grilling` (frontier-based interview before
  planning; absorbs `grill-me` and `grill-with-docs` triggers) and
  `mygrace-domain-modeling` (project glossary + sparse ADRs). Adapted from
  Matt Pocock's MIT-licensed skills; see `THIRD_PARTY_NOTICES.md`.
- The `grill-me` and `grill-with-docs` wrappers are **not shipped separately**:
  they were one-line aliases/orchestrations; MyGRACE folds them into the
  substantive skills. ADR-13 records the decision.
- DSH bundle, marketplace metadata, README/AGENTS tables, generator and
  validators now expect **14 skills**; generated assets are back in sync.

## [3.6.1] — 2026-11-27

### Fixed

- Windows CI: the registry-provenance test now has a 20 s timeout. It starts a
  local `Bun.serve` fixture and performs two fetches; the default 5 s test
  timeout was too tight on the Windows runner, while the released Linux
  artifact and v3.6.0 release remained correct.

## [3.6.0] — 2026-11-27

### Verification and coverage

- **Hard coverage gate:** `bun run coverage:check` runs the suite with coverage and
  fails below 90% functions / 85% lines; wired into CI and `release:check`
  (current: 94.08% functions, 88.34% lines).
- **MCP in-process coverage:** an `InMemoryTransport` test exercises
  `createMcpServer`, `listTools`, argument validation and tool result mapping
  without a child process.
- **New module/verification entities:** extracted `M-INSTALL-FS` and
  `M-LINT-GIT`; installer/lint re-export the public API. 33 modules / 33
  verifications / 43 declared test files; trace gaps remain 0.

### Guidance

- **Registry provenance (opt-in network):** `--lock --registry` records npm
  version, `dist.integrity` and signature count; `--check-registry` re-fetches
  and reports `GUIDANCE_REGISTRY_DRIFT`. Normal retrieval stays offline; tests
  use a local registry fixture.

### Product evidence

- **Runtime accessibility:** Playwright/Chromium headless grader
  (`scripts/a11y-runtime.ts`) checks dialog open/focus/Escape, tab keyboard
  navigation and form validity; integrated into the quality benchmark.
- **N=10 blinded dialog benchmark** across plain / MyGRACE / MyGRACE+MWG arms
  with runtime grading: static mean quality 96% / 94% / 79%, runtime 3/3 all
  arms; MyGRACE used 44 641 median tokens and 14 tool calls vs plain 45 555/22;
  MWG used 81 182/45. No consistent quality gain over plain is claimed.
- **External adoption kit:** `docs/adoption.md` and an adoption-report issue
  template. No external production adoption is claimed.

### Maintainability

- `grace-install.ts` → `grace-install-fs.ts` (atomic writes/backups) and
  `grace-lint.ts` → `grace-lint-git.ts` (changed-scope resolution), both
  re-exported for compatibility.
- Coverage gate parser is a side-effect-free module with its own test.

### Remaining (Phase-5 wip)

- External production adoption and independent long-term usage evidence.
- Larger/multi-task N≥10 runtime benchmark and assistive-technology review.
- Registry provenance is metadata attestation, not cryptographic publisher
  signature verification.

## [3.5.0] — 2026-11-26

### Security

- **Production dependencies: 40 → 0 advisories.** `bun audit fix` updated the
  lockfile (`@modelcontextprotocol/sdk` 1.30.0 → 1.32.0, `zod` 4.4.3 → 4.6.6,
  express transitives), removing 1 critical, 11 high, 25 moderate and 3 low
  advisories. New `bun run audit:prod` gate (`--production --audit-level=high`)
  runs in CI and in `release:check`; the MCP stdio tests stay green.

### Release provenance

- Tag releases now produce `SHA256SUMS` next to the tarball and attach a GitHub
  build-provenance attestation (`actions/attest-build-provenance@v2`, with
  `id-token`/`attestations` permissions). Both are uploaded as workflow
  artifacts and release assets; README/CONTRIBUTING/ROADMAP claims match the
  actual workflow.

### Verification and traceability

- **All 31 module checks are scoped:** the 20 bare `<check-1>bun test</check-1>`
  entries now name their declared test files, so `mygrace verify --module M-X`
  runs only that module's tests (verified on M-XML). A policy test rejects bare
  commands in future.
- **Trace gaps: 13 → 0.** UC-007 covers the platform/tooling modules and Phase-5
  links every module to a step; a trace-link policy test enforces both.
- **Plan/next drift fixed:** Phase-4 closed, Phase-5 opened with the remaining
  product-evidence work; `mygrace next` now points at Phase-5.
- CI runs `bun test --coverage`; current coverage is **87.39% lines / 92.76%
  functions** (754→756 tests, 39 files; coverage output is reported, not a hard
  threshold yet).

### Remaining (tracked in Phase-5, status wip)

- External adoption and larger/blinded quality evidence (N≥10, browser a11y)
  require infrastructure/time outside deterministic CI; no new code claim.
- Registry-level provenance/signature for third-party CLI packs remains
  upstream-dependent.


## [3.4.0] — 2026-11-26

### Added

- **Ed25519 lock attestation + CLI package digests (C3 residual).**
  `mygrace context guidance --keygen` creates a local private key
  (`.mygrace/guidance-signing.key`) and a committed public key
  (`mygrace.guidance.pub`); `--lock --sign` signs the canonical lockfile;
  `--check-lock --require-signature` fails on a missing/invalid signature. CLI
  lock entries now also record an npx-cache package-content digest; changed
  package files are rejected (`lock-integrity`). Residual: this attests the
  signer, not registry-level publisher provenance.
- **C1 sandbox edge.** Detection through `MYGRACE_MODERN_WEB_GUIDANCE_BIN` (a
  wrapper with no global CLI/npx) is covered by a test; no network/child process.
- **C2 quality benchmark v3.** Four artifact tasks: accessible dialog (10 checks,
  including focus-trap/escape proxies), native form validation (9, including
  `aria-live`), accessible tabs (9, Home/End) and a **Python CLI** task (8).
  Pilot N=1/task/arm: plain 96.9%, MyGRACE 96.9%, MyGRACE+MWG 90%; MWG 53 785
  median tokens / 30 tools / 256 s vs plain 22 716 / 7 / 110.5 and MyGRACE
  9 018 / 5 / 42.2. Static/runtime-proxy rubrics are not browser execution;
  real browser a11y and N≥10 are explicitly out of deterministic CI scope.

### Changed

- Roadmap Wave 7: C1 and C3 closed, C2 remains an accepted deterministic-CI
  limitation with the remaining work documented.
- Docs/ADR-12 updated for keys, signatures and package digests.


## [3.3.1] — 2026-11-26

### Fixed

- Windows CI: the CLI-pack lockfile test executes a POSIX shell fixture; mark it
  POSIX-only like the other CLI-pack tests. Local-pack lock tests stay
  cross-platform. No runtime behavior changed; v3.3.0 remains valid.


## [3.3.0] — 2026-11-26

### Added

- **Guidance lockfile / integrity (C3 closed).** `mygrace context guidance --lock`
  writes `mygrace.guidance-lock.json` with local-pack SHA-256 digests and CLI
  command hashes + `--version`; when present it is enforced before retrieval
  (changed/missing packs are skipped with coded findings). `--check-lock` exits 1
  on drift. Docs and ADR-12 updated; local packs are hash-verified, CLI packs
  record command/version for audit. Residual: a mutable server-side CLI package
  can change after locking — attestation/signature remains future work.
- **Harder quality benchmark (C2, pilot).** `scripts/web-quality-benchmark.ts`
  now runs three artifact tasks (8-check dialog, native form validation,
  accessible tabs) in an empty workspace across plain/MyGRACE/MyGRACE+MWG arms.
  Pilot N=1/task/arm: plain and MyGRACE 100% mean quality, MyGRACE+MWG 95.8%;
  MyGRACE+MWG used 61 028 median tokens / 26 tools / 151 s vs plain 21 219 / 6 /
  80 s and MyGRACE 20 738 / 7 / 75.5 s. The rubric still saturates for two arms,
  so this remains a **quality signal, not a quality claim**; larger N/blinded
  grading stay in Wave 7.

### Changed

- Agent workflow: `mygrace-cli`/`mygrace-execute`, `AGENTS.md` and its template
  mention lockfile drift and review-before-relock.
- Roadmap Wave 7: limitation 1 and 3 closed; limitation 2 remains partial with a
  concrete hardening plan.


## [3.2.2] — 2026-11-26

### Fixed

- MWG npx-cache detection no longer spawns `npx`. It now reads npm's
  `_npx/<hash>/node_modules/modern-web-guidance/package.json` cache directly,
  so `integrations status`/`doctor` stay instant (the spawned probe added ~5 s
  on Windows and tripped the doctor test timeout). No network, no child process;
  `runner: "npx"` and the cached version are still reported.
- Regression test builds a fake npx cache instead of a fake npx executable, so
  the detection test runs on every platform.

No runtime API changed; v3.2.0/v3.2.1 releases stay valid.


## [3.2.1] — 2026-11-26

### Fixed

- Regenerated `packages/dsh-skill-mygrace` after the v3.2.0 skill text change
  (`mygrace-cli` guidance section); the CI generated-assets check caught the
  drift on the tag build.
- `bun run release:check` now runs `check:generated` (example + DSH skill assets)
  before pack-smoke, so local release gates catch generated drift like CI does.

No runtime behavior changed; the v3.2.0 GitHub Release stays valid and this patch
makes tag CI green.


## [3.2.0] — 2026-11-26

### Added

- **Agent guidance workflow.** `context packet`/`focus` now list configured
  guidance packs and the exact search/retrieve commands; `mygrace-execute` and
  `mygrace-cli` skills, `AGENTS.md` and its template require agents to consult
  relevant packs and cite the pack/id. Retrieved text remains untrusted; no
  corpus is vendored.
- **npx-cache detection for Modern Web Guidance (limitation 1 closed).**
  `integrations status`/`doctor` fall back to
  `npx --no-install modern-web-guidance --version` when no global binary exists,
  reporting `runner: "npx"` and the cached version without downloading anything.
- **Supply-chain pin warnings (limitation 3, partial).** Unpinned CLI specs in
  `lintProviders`/`guidancePacks` produce `LINT_PROVIDER_UNPINNED` /
  `GUIDANCE_PACK_UNPINNED`; examples and docs use pinned versions. `mygrace trust`
  continues to hash the config.
- **Web-quality benchmark pilot (limitation 2, partial).**
  `scripts/web-quality-benchmark.ts` asks plain/MyGRACE/MyGRACE+MWG agents to
  create an accessible `dialog-demo.html` and grades a six-point static rubric
  plus tokens/tools/wall. Pilot (N=2/arm): all arms scored 6/6 (rubric saturates),
  MyGRACE-only was cheapest (7 981 tokens / 5 tools / 27 s), plain 18 547 / 10 /
  73.1 s, MyGRACE+MWG 68 351 / 39 / 245.1 s. Reported honestly; quality remains
  unproven because the rubric ceiling was reached.

### Changed

- Wave 7 in `ROADMAP.md` tracks the three professionalization limitations with
  acceptance criteria; `FOLLOWUP-PLAN.md` C1–C4 mirrors them.

### Limitations

- The quality rubric is saturated at 6/6, so it cannot distinguish arms; a
  harder multi-file/a11y rubric and larger N are required before any quality
  claim.
- Pin warnings are not a lockfile/attestation: a mutable package can still change
  server-side; reviewed trust and pinned versions are the current mitigation.
- npx detection needs a cached package and a usable npx; sandboxes without npx
  fall back to the global binary/config/env path.


## [3.1.1] — 2026-11-26

### Fixed

- Windows CI: the new guidance CLI-pack and external-provider tests use POSIX
  shell fixtures; they are now skipped on `win32` like the existing POSIX-only
  tests. No runtime behavior changed; the v3.1.0 GitHub Release stays valid and
  this patch makes the tag CI green.


## [3.1.0] — 2026-11-26

### Added

- **Modern Web Guidance detection (P0).** `mygrace integrations status` and
  `mygrace doctor` now probe the optional `modern-web-guidance` CLI
  (`>=1.0 <2`) and report it with actionable hints; no new top-level command or
  MCP tool. Detection accepts config `integrations.modernWebGuidance`, the
  `MYGRACE_MODERN_WEB_GUIDANCE_BIN` env override and PATH.
- **External lint providers (ADR-11, P1).** `mygrace.config.json` may declare up
  to 16 trust-gated scanners (`lintProviders`) with `legacy-scan` or generic
  `json-findings` adapters, `{path}` command templates, `timeoutMs` and
  `failOn: error|warning|none`. They run only under the existing trust model,
  pass the dangerous-command deny list, are audited in `.mygrace/audit.log`, and
  map to coded findings. `mygrace lint`/`mygrace ci` gained
  `--allow-commands`/`--allow-unsafe-commands` (lint) and skip providers
  cleanly when unauthorized.
- **Guidance packs (ADR-12, P2).** New `mygrace context guidance "<query>"`
  command and `mygrace_context` MCP `mode: "guidance"` search/retrieve guidance
  from local markdown packs or trust-gated CLI packs implementing
  `search "<query>" --json` / `retrieve "<id>"`. Local files are path-confined;
  external text is untrusted and never executed or persisted automatically.
  Two original example packs ship in `examples/guidance-packs/`, and
  `docs/guidance-packs.md` documents the SPI.
- **Third benchmark arm.** The external express benchmark now includes a
  `grace+mwg` arm on a web-platform dialog task. Result: 31 455 median tokens /
  20 tool calls / 81.2 s vs MyGRACE-only 6 397 / 1 / 20.5 s and plain
  11 069 / 0 / 47.4 s, all keyword-correct. It is a **negative result for token
  efficiency** (quality of the resulting design was not graded); reported in
  `analysis/external-benchmark.md`.

### Docs

- README/AGENTS/architecture updated; ADR-11 and ADR-12 added; config reference
  includes `lintProviders`/`guidancePacks`; module docs M-LINT-PROVIDERS and
  M-GUIDANCE with verifications.
- Tests: 746 tests / 37 files (new lint-provider and guidance suites, MWG
  detection, MCP guidance mapping, CI provider integration).

### Limitations

- MWG detection sees a CLI on PATH/config/env; an npx-only install is not
  auto-detected (use a `guidancePacks` CLI entry or a wrapper binary).
- External providers/CLI packs are supply-chain surfaces: pin versions, review
  commands, keep the trust gate.
- The benchmark's guidance arm is small and did not demonstrate a productivity
  gain; treat guidance as quality input, not a measured token saver.


## [3.0.0] — 2026-11-25

### Breaking changes

- **CLI: 18 → 15 top-level commands.** The four lazy reader commands are grouped
  under `mygrace inspect`:
  `inspect module index|find|show|list|shard`, `inspect phase index|show`,
  `inspect verification index`, `inspect file show <path>`. No aliases; migration:
  [`docs/migrations/v3.0.md`](docs/migrations/v3.0.md). MCP tool names are
  unchanged; only their internal CLI mapping moved. Validators now resolve
  three-level commands (`inspect module index`) correctly.

### Added

- **Expanded external benchmark:** two real OSS repositories
  (expressjs/express, psf/requests), curated MyGRACE artifacts (6 modules each,
  real upstream test files), 3 tasks per repo × 2 arms × 2 reps = 24 headless
  agent sessions plus CLI measurements. CLI: 138–218 ms / 65–82 MB on both
  repos. Agent: correctness 2/2 everywhere; cost was higher with MyGRACE in 4/6
  tasks (express routing was −22 %), so the report documents a **negative
  result** for token/effort savings — no productivity claim. Harness:
  `scripts/external-benchmark.ts`; report: `analysis/external-benchmark.md`.

### Changed

- README/AGENTS/templates/skills updated to the 15-command surface; quickstart
  and migration guides kept truthful (two commands for daily work: `next`, `ci`).
- Tests: 729 tests / 35 files; docs validators, marketplace self-test and
  three-level command resolution updated.

### Limitations

- Benchmark tasks are shallow and keyword-graded; N=2/arm/task; one model/host;
  artifacts are curated for the benchmark, not produced by users. A definitive
  productivity claim needs larger N, deeper tasks and hand-curated project docs.
- The `inspect` grouping is intentionally breaking; old spellings fail.


## [2.1.0] — 2026-11-25

### Added

- **External benchmark on a real OSS repository (expressjs/express).**
  `scripts/external-benchmark.ts` clones express, generates lint-clean MyGRACE
  artifacts (6 modules from `lib/*.js` with real upstream test files) and
  measures both the CLI and agent sessions with/without the artifacts.
  CLI: `status` 169 ms / 81.5 MB, `lint --strict` 158 ms / 80.6 MB,
  `ci` 137 ms / 82.5 MB, `trace`/`context packet` ≈105 ms / ~66 MB (median,
  warm runs). Agent (N=2/arm/task, headless DSH, keyword-graded): both arms
  correct on both tasks; `res.send` lookup slightly cheaper with MyGRACE
  (6 243 vs 6 877 tokens; 5 vs 6 tool calls), routing/architecture task more
  expensive (31 812 vs 25 340; 20 vs 18). Directions conflict — reported as a
  harness + first data point, **not** a general productivity claim.
  Report: `analysis/external-benchmark.md`.
- CI fix for the v2.0.0 marketplace self-test baseline (12 skills; the control
  run previously normalized to 15).
- README "Measured performance" now links both the self-owned and external
  benchmarks.

### Limitations

- External artifacts are generated from file layout, not curated; two shallow
  tasks, one model/host, N=2 per arm/task, keyword grading only.
- The v2.0.0 tag's CI run failed on the validator self-test only; this release
  includes the fix on `main` (all gates green).
- No curated external MyGRACE adoption yet; that is the next benchmark step.


## [2.0.0] — 2026-11-25

### Breaking changes (surface consolidation)

- **CLI: 23 → 18 top-level commands.** `mygrace test` is merged into
  `mygrace verify` (always compact; full run is the default), `packet`/`focus`/
  `context-cost` moved under `mygrace context packet|focus|cost`, and
  `init-dsh`/`install-dsh`/`doctor` moved under `mygrace setup init|install|doctor`.
  There are **no deprecated aliases**; migration table:
  [`docs/migrations/v2.0.md`](docs/migrations/v2.0.md).
- **MCP: 25 → 21 tools.** `mygrace_test` → `mygrace_verify`
  (`allowUnsafeCommands` moved with it); `mygrace_packet`/`mygrace_focus`/
  `mygrace_context_cost` → `mygrace_context {mode: "packet"|"focus"|"cost"}`;
  `mygrace_list_modules` → `mygrace_find_modules` (no query lists all).
- **Skills: 15 → 12.** `mygrace-token-budget` merged into `mygrace-cli`,
  `mygrace-setup-subagents` into `mygrace-multiagent-execute`,
  `mygrace-refresh` into `mygrace-reviewer`.
- No capability was removed; behavior, trust/deny-list/audit, JSON envelopes and
  exit codes are unchanged. The public/docs validators now enforce
  18 commands / 21 tools / 12 skills.

### Changed

- Docs, AGENTS/templates, skills, quickstart, migration guide and validators
  rewritten for the smaller surface; the quickstart keeps the daily path at
  `mygrace next` and `mygrace ci`.
- Tests: **729 tests / 35 files** (MCP catalogue/mapping, CLI entry points,
  install e2e and skill provider updated); no runtime dependency changes.

### Limitations

- v2.0 is intentionally breaking: scripts pinned to the old command/tool names
  must migrate; there is no compatibility shim.
- Consolidation is not maximal: `module`/`phase`/`verification`/`file` readers
  remain separate commands; further reduction is a later major decision.
- Benchmarks and the external/agent measurement gap are unchanged from v1.8.0.


## [1.8.0] — 2026-11-25

### Added

- **Trust-model defense in depth.** Project commands matching dangerous patterns
  (privilege escalation, network/download tools, destructive removal,
  `eval`/`exec`, encoded payloads, permission changes, device writes, publishing,
  out-of-tree redirects) are refused even behind a current trust record;
  `--allow-unsafe-commands` is an explicit one-off override on `test`, `verify`,
  `ci` and the matching MCP tools. Every execution attempt and policy/shell
  refusal appends a JSONL record to `.mygrace/audit.log` (local, gitignored).
- **Trust inspection without mutation:** `mygrace trust --check` verifies the
  record, lists every declared command and warns about deny-listed declarations
  (exit 1 when missing/stale); `--revoke` deletes the local record. The MCP
  `mygrace_trust` tool exposes `check`/`revoke`.
- **Measured core-command benchmarks:** `scripts/benchmark.ts` measures
  `status`, `lint --strict` and `ci` (7 runs, GNU time) on this repository,
  `examples/demo-store` and a generated lint-clean 70-module project. Median
  `ci` ≈ 380 ms / 109 MB (29 modules) and ≈ 419 ms / 94 MB (70 modules);
  `status`/`lint` ≈ 155–260 ms. Report: `analysis/benchmark.md`; method and
  limitations are stated explicitly (no external OSS repo or agent-task claim).
- **Quickstart and surface guidance:** `docs/quickstart.md` (five-minute path and
  the two commands that matter), README/AGENTS links, measured-performance
  section, and a note that real CLI-surface consolidation is a separate,
  breaking-change task.

### Changed

- Trust contracts/docs (M-TEST, V-M-TEST, README, AGENTS, SECURITY) now describe
  the deny list, audit log and inspection commands.
- Tests: **733 tests / 35 files** (6 new trust/policy/audit/check/revoke tests);
  CLI/MCP counts unchanged (23 commands, 25 tools).

### Limitations

- The deny list is static defense in depth, **not an OS sandbox**: commands still
  run with the invoking user's privileges. Audit logging is best-effort and local.
- Benchmarks are CLI/index latency and peak RSS only, on generated/self-owned
  projects; they are not agent-task success or token-usage measurements.
- Broad surface consolidation (fewer commands/tools/skills) is **not** done here;
  the quickstart is the first step, and removing public commands would be a
  breaking-major change.


## [1.7.2] — 2026-11-25

### Changed

- **No npm publication (owner decision).** MyGRACE is distributed as GitHub
  Releases (packed `mygrace-cli-<version>.tgz`) plus the source checkout. The
  release workflow is now gate-only + artifact + GitHub Release: on a `v*` tag it
  runs `release:check` and `publish:dry`, refuses a tag/version mismatch, packs
  the tarball, uploads it as a workflow artifact and creates a GitHub Release
  with generated notes. All npm-specific machinery was removed (`NPM_TOKEN`,
  `NPM_PUBLISH_ENABLED`, trusted publishing, `verify:npm`,
  `scripts/verify-npm-release.ts`, `publishConfig`, `prepublishOnly`), and
  README/CONTRIBUTING/ROADMAP/Phase-4 state the decision.
- **Capsule evaluation executed and reported honestly.** A pre-registered pilot
  (2 tasks × 2 arms × 3 sessions, headless DSH) measured capsule vs skill-prose
  routines: `daily-check` was worse for the capsule arm on cost (+25 %) and wall
  time; `module-onboarding` showed 17.7 % lower cost but 11 % more tool calls;
  both arms passed the objective gate. The pre-registered kill criterion was not
  met, so **capsules stay experimental and no token/cost claims are made**; the
  full N=10 run was intentionally not started. Harness:
  `scripts/run-capsule-eval.ts` + `scripts/measure-capsules.ts`; report:
  `analysis/capsule-eval/report.md`.
- README/build docs mark the distribution decision explicitly; the release
  workflow no longer needs Node/npm setup or OIDC permissions.

### Removed

- npm publication steps, registry credentials path, `publishConfig`,
  `prepublishOnly` and the npm verification script (obsolete after the
  distribution decision).

### Limitations

- Distribution is tarball/source only; there is no npm one-liner and no
  auto-update channel.
- Capsule pilot is N=3 per arm/task, one model/repo/host, unblinded, with wide
  confidence intervals; it is evidence against token-savings claims, not proof
  that capsules can never help.
- No functional CLI changes in this release (23 commands, 25 MCP tools, 727 tests).


## [1.7.1] — 2026-11-25

### Changed

- **Renamed the package to the unscoped `mygrace-cli`.** `@osovv` is a
  third-party scope (the codebase this repository started from), not owned by
  this project, and nothing was ever published there. Internal workspace packages
  are now `mygrace-dsh`, `dsh-skill-mygrace` and `dsh-mygrace-rtk`; release
  assets are `mygrace-cli-<version>.tgz`. README/license attribution keeps the
  upstream GRACE credit and states explicitly that this repository is an
  independent derivative with no affiliation to the `@osovv` npm scope.
- **Octocode graph mode verified against the real binary (M-CODE-GRAPH).** The
  "MCP never answers initialize" limitation was misdiagnosed: Octocode
  initialises its local FastEmbed model before the handshake, and the default
  Jina code model is ~612 MB (downloaded before `initialize`). With a warm cache
  the session starts in ~2 s. Root cause, evidence and the small-model recipe
  are in `analysis/octocode-startup.md` and the README setup section.
- Adapter calls fixed from the real API: `graphrag` needs `node_id` and
  `format:"json"`; symbols are read from `graphrag search` nodes
  (`source_file.symbols` + symbol-node kinds). `view_signatures` is no longer
  called because the real binary returns full file text, not JSON.
  Real-binary verification on this repository: `trace --code` resolved 8/9
  MODULE_MAP entries; `impact --code-graph` produced 4 real cross-module import
  edges.
- **npm publication hardening:** new `scripts/verify-npm-release.ts`
  (`bun run verify:npm`, checks registry name/version, tarball, integrity and
  optional provenance) and a release-workflow step that verifies the published
  release after `npm publish`. Package name/owner prerequisites are documented
  in README/CONTRIBUTING/FOLLOWUP-PLAN.
- Tests: 727 tests / 35 files (fake-Octocode contract updated for the
  `graphrag search` symbols path); no CLI command/tool count changes.
- Known limitations: npm publication remains owner-gated (npm account, 2FA,
  `NPM_TOKEN` bootstrap, `NPM_PUBLISH_ENABLED`); `trace --code` may report a
  symbol as not found when Octocode's source-file inventory omits an exported
  const (8/9 in this repo, honestly reported); Octocode 0.29.x and 0.30 cannot
  share a config file (v4 vs v3).


## [1.7.0] — 2026-11-24

### Added

- **Three diagram kinds (`mygrace diagram --kind architecture|workflow|tree`).**
  - `architecture` (unchanged): module graph with the legible primary-dependency
    backbone; full graph in JSON/Mermaid.
  - `tree` (new): parent-linked capability hierarchy — project → module `TYPE`
    groups → modules; deterministic layout, no edges.
  - `workflow` (new): the delivery plan — one swimlane per `docs/plans/Phase-*.xml`,
    one node per phase in columns 1–5 (phases beyond five are aggregated into the
    last node and called out in the cards), sequential edges routed
    `fromSide: bottom` → `toSide: top`. Mapping was validated against the real
    Archify CLI (3.2.0 and 3.3.x) before implementation; both kinds validate and
    deliver cleanly.
- Committed deterministic IRs for all three kinds
  (`docs/diagrams/architecture.json`, `tree.json`, `workflow.json`); `--check`
  now verifies **every existing committed kind** (release gate covers all three),
  and `--check --kind …` limits the check to one.
- `--format json` carries the kind-specific IR (`data.ir`), dependencies only for
  architecture; Mermaid stays architecture-only with an explicit usage error for
  tree/workflow; HTML/receipts are per-kind and route through the same Archify
  validate/deliver path.
- MCP `mygrace_diagram` accepts `architecture|workflow|tree`; the fake-Archify
  contract tests cover validate/deliver/receipt for the new kinds, and
  `bun run test:integrations:archify` now smokes **all three kinds** against a
  real binary (manual).
- 6 new diagram tests (727 tests / 35 files total); docs/README/AGENTS/skills
  describe the three kinds and their mapping rules.

### Changed

- `docs/diagrams/*.json` now includes `tree.json` and `workflow.json`; HTML and
  receipts remain gitignored. CLI/MCP counts are unchanged (23 commands, 25 tools).

### Limitations

- Workflow shows at most five phases; later phases are aggregated into the last
  node with an explicit note (Archify columns are capped at 0–5).
- Tree groups modules by capability `TYPE`, not by source-directory nesting.
- Mermaid output is architecture-only; tree/workflow use JSON or HTML.
- HTML still requires the optional Archify CLI; JSON/IR and `--check` stay
  offline and deterministic.


## [1.6.0] — 2026-11-24

### Added

- **Capsule routines (`mygrace capsule`, ADR-10, experimental).** Typed capsule
  files compile recurring read-only orchestration into an allowlisted sequence of
  `mygrace` programs (`status`, `lint`, `lint-changed`, `ci`, `next`, `impact`,
  `trace`, `packet`, `focus`) plus optional judgment steps:
  `list`/`show`/`validate`/`qualify`/`run`/`continue`. A failed program **deopts**
  to the capsule's `source_skill`; a judgment step persists state in
  `.mygrace/capsules/state/` and hands control back with a continue id.
- **Replay qualification with hashes:** `capsule qualify --fixture <project>`
  executes every program through the real child-process path and records the
  capsule sha256 in `.mygrace/capsules/qualifications.json`; editing a capsule
  invalidates the record and `run` refuses until re-qualified
  (`--allow-unqualified` is development-only). Programs and bindings are strict:
  no shell, no env-sourced values, only explicit `--module`/`--files`.
- **Three shipped capsules:** `daily-check`, `after-change` (with a judgment to
  `mygrace-fix`) and `module-onboarding` (binding `--module M-XXX`).
- **MCP surface:** `mygrace_capsule_list` and `mygrace_capsule_run`
  (25 tools total); skills `mygrace-status`, `mygrace-reviewer` and
  `mygrace-execute` gained a capsule fast path with deopt fallback.
- **Dogfood modules** `M-CAPSULE` + `V-M-CAPSULE`, 17 new tests with a fake
  `MYGRACE_BIN` (validation, qualification, run/continue, deopt, drift,
  bindings, disabled config); repo config enables capsules for dogfooding while
  generated configs keep `integrations.capsules.enabled=false`.
- **`mygrace diagram --format json --out <html>`** now also refreshes the
  committed IR without Archify, so the `diagram --check` gate is maintainable on
  machines without the optional renderer.
- `release:check` now validates the shipped capsules (`capsule validate`) in
  addition to the diagram IR check.

### Changed

- README/AGENTS/skills/architecture document 23 CLI commands and 25 MCP tools.

### Limitations

- Capsules are **experimental**: no token-savings claims, read-only programs
  only. A production quality gate still needs `mygrace ci`; capsules reduce
  repeated orchestration, they do not replace verification.
- Qualification is local per project (`.mygrace/`, gitignored); there is no
  retrieval/invalidation/security layer from the SkillCache paper in v1.6.0.
- Diagram kinds `workflow`/`tree` and the Octocode 0.29.2 MCP-startup limitation
  from v1.4.0 remain follow-ups.


## [1.5.0] — 2026-11-24

### Added

- **Archify diagram exporter (`mygrace diagram`).** The docs graph renders itself:
  deterministic architecture IR (`--format json`), a dependency-free Mermaid
  flowchart (`--format mermaid`, full declared graph), and standalone HTML
  (`--format html`) through the optional Archify CLI (`validate` → `deliver`),
  with a machine receipt (graph sha256, declared/depicted counts, Archify
  validation) and a `--check` staleness gate for the committed IR.
- **`mygrace_diagram` MCP tool** (23 tools total) and diagram counts in README,
  AGENTS, skills and architecture docs; new dogfood modules `M-DIAGRAM` with
  `V-M-DIAGRAM` (13 tests, fake Archify CLI; no real Archify needed for tests).
- **Diagram artifacts policy:** the deterministic IR is committed at
  `docs/diagrams/architecture.json` and guarded by `bun run diagram:check`
  (also part of `release:check`); HTML, Archify delivery receipts and our
  receipt stay local/gitignored.
- **Archify integration smoke** (`bun run test:integrations:archify`) and
  `integrations.archify.versionRange` re-pinned to `>=3.2 <4` after validating
  the IR against Archify CLI 3.2.0 (bundled in `@tt-a1i/archify-dsh@1.1.0`) and
  3.3.x (1.2.0).
- **Layout honesty:** Archify's clean-flow validator cannot route a dense
  27-module graph without edge/node collisions, so the HTML shows a legible
  primary-dependency backbone (one edge per module, placed by dependency depth);
  JSON/Mermaid output and the diagram cards always carry the full declared
  dependency list (113 edges on this repository: 26 drawn, 113 available).

### Changed

- `mygrace ci` (and therefore `release:check`) now verifies that the committed
  diagram IR matches the current docs graph.
- README/AGENTS/skills/architecture document 22 CLI commands and 23 MCP tools.

### Limitations

- Diagram kinds `workflow` and `tree` remain follow-ups (v1.5.x); v1.5.0 ships
  `--kind architecture`.
- The Octocode 0.29.2 MCP-startup limitation from v1.4.0 is unchanged; the
  Octocode adapter contract stays covered by recorded-payload/fake-server tests.
- Real-binary diagram smoke is manual (`test:integrations:archify`) because it
  needs an Archify installation; the fake-CLI contract runs in `bun test`.


## [1.4.0] — 2026-11-24

### Added

- **Optional integrations layer (ADR-9).** Core gates stay deterministic, offline and
  dependency-free; external tools are detected, version-pinned and read-only. New
  `mygrace integrations status [--format json]` command, `integrations.*` block in
  `mygrace.config.json`, `MYGRACE_INTEGRATIONS=off` kill switch, and findings
  `INTEGRATION_UNAVAILABLE` / `INTEGRATION_UNSUPPORTED_VERSION` (info by default,
  warning when `enabled: true`). Missing or broken tools never change a core
  command's output or exit code.
- **Octocode code-graph adapter (v1.4).** `mygrace impact --code-graph` adds real
  file-level import edges and flags `CODE_EDGE_UNDECLARED` / `DECLARED_EDGE_UNUSED`
  (info-only); `mygrace trace <ID> --code [--strict-contracts]` verifies `MODULE_MAP`
  entries against real symbols and reports `CONTRACT_SYMBOL_MISSING`. The adapter
  uses one short-lived read-only MCP session (`graphrag`, `view_signatures`), a
  scrubbed child environment, timeouts and output caps; graph/structural mode needs
  no index, embeddings or network.
- **MCP surface:** `mygrace_integrations` tool (22 tools total) plus optional
  `codeGraph` / `code` arguments on `mygrace_impact` / `mygrace_trace`.
- **Doctor** reports an "Integrations (optional)" row (versions, source, ranges);
  only actionable required-tool problems can affect the exit code.
- **Dogfood modules** `M-INTEGRATIONS` and `M-CODE-GRAPH` with verification
  files, indexes and 40+ new tests (recorded payloads + fake MCP server; no real
  Octocode required for the test suite).
- **Manual contract smoke:** `bun run test:integrations [--download]`
  (pinned Octocode 0.29.2, graph mode) and `bun run release:check` evidence.

### Changed

- README, AGENTS.md, `mygrace-cli` skill and `docs/architecture.md` document the
  21-command / 22-tool surface, the integrations contract and its limits.
- CI gains the fixture/fake-MCP contract coverage by default; the real-binary
  smoke job is intentionally **not** a CI gate in this release (see Limitations).

### Limitations

- The real-binary contract for Octocode 0.29.2 is **unverified on our dev host**:
  the pinned Linux binary starts but did not answer MCP `initialize` (CLI
  `graphrag` likewise), so the adapter's MCP contract is proven by recorded-payload
  and fake-server tests, and `test:integrations` remains a manual smoke until the
  upstream issue is understood.
- Archify is detection-only in v1.4.0; the deterministic diagram exporter is
  planned for v1.5.0 (`mygrace diagram`).
- SkillCache-style capsules remain planned/experimental (v1.6.0); nothing is
  claimed beyond the paper's cited numbers.


## [1.3.3] — 2026-11-24

### Fixed

- **The status panel follows the active DSH session on a fresh start.** When no
  project was remembered yet (no MyGRACE MCP call since the harness started) and
  the harness was launched outside a project, the card now resolves the workspace
  from the newest DSH session record
  (`$DSH_HOME/storages/session_projcache/sessions/*.json`) before falling back to
  `cwd`, instead of showing "No MyGRACE project found".

## [1.3.2] — 2026-11-24

### Changed

- **MyGRACE follows the session workspace from any launch directory.** The MCP
  server instructions now require an explicit `path` (the absolute workspace
  root) because the harness starts the server in its launch directory, not the
  project; the server also remembers the last valid project root in
  `~/.mygrace/active-project` (override: `MYGRACE_ACTIVE_PROJECT_FILE`) and falls
  back to it when `path` is omitted. The LIVE status panel uses the same
  remembered root before walking up from its own cwd, so `dsh web` no longer has
  to be started inside the project.

## [1.3.1] — 2026-11-23

Windows/CRLF correctness and CI portability; publication is now opt-in in the
release pipeline. Supersedes v1.3.0 (no CLI/JSON contract changes).

### Fixed

- **CRLF checkouts no longer break contract validation.** On Windows (git
  `core.autocrlf`) the analysis normalises line endings before parsing, so
  `MODULE_CONTRACT` fields (`PURPOSE`/`SCOPE`/`DEPENDS`/`LINKS`) and block
  markers are detected exactly as on LF checkouts — previously they were
  reported as `CONTRACT_FIELD_MISSING` warnings and `mygrace ci` failed.
- **Test suite is portable.** Native path separators are used in expectations
  (no hardcoded `/p` or concatenated `/fixtures` paths), launch/location
  assertions normalise separators, the C-5 trust fixtures execute a portable
  bun script instead of a POSIX `#!/bin/sh` script, and the genuinely POSIX-only
  cases (file-mode bits, `sh`-shim package managers, the real-DSH composition
  smoke) are skipped on Windows with a documented reason. The `os-matrix` CI job
  (ubuntu/windows/macos) is green.

### Changed

- **Release publishing is opt-in.** `release.yml` now publishes npm only when the
  repository variable `NPM_PUBLISH_ENABLED=true` is set (after configuring npm
  trusted publishing or the `NPM_TOKEN` fallback). Tag pushes before that run
  every gate, print a "publish skipped" notice and stay green — no red release
  run just because credentials are not set up yet. `CONTRIBUTING.md` documents
  the one-time setup.
- Version bumped to 1.3.1 across `package.json`, README, marketplace/plugin
  manifests and the issue template.

## [1.3.0] — 2026-11-22

Agent-advisory commands, incremental/monorepo workflows, the real status panel,
and a publish-ready release pipeline. Closes what remained of Waves 3–4.

### Added

- **`mygrace trace <ID>`** (ADR-8 JSON + text) — the traceability chain for a module or verification:
  module contract → verification file → test files (existence, line counts) → declared command
  provenance (`verification` → deprecated `module` → `config` → `default`) → requirement links →
  plan phases → dependents (direct + transitive). Coded gaps: `MISSING_VERIFICATION_REF`,
  `VERIFICATION_FILE_MISSING`, `TEST_FILE_MISSING`, `MODULE_PATH_MISSING` (errors),
  `NO_DECLARED_COMMAND`, `NO_REQUIREMENT_LINK`, `NO_PHASE_LINK` (info), plus `MODULE_FILE_MISSING`
  and `XML_INVALID`. Exit 1 on errors, 0 on info-only, 2 on usage. Never executes anything.
- **`mygrace impact [--files|--staged|--since]`** — maps changed files (git or explicit list) to direct
  modules (exact PATH, module directory, docs-entity edits), transitive dependents, the verification
  blast radius (test files), affected phases, and trust-aware suggested commands. Info-only findings;
  exit 2 only for unusable input.
- **`mygrace next`** — deterministic advice ladder for agents: `INIT_PROJECT` → `FIX_INDEX` →
  `FIX_LINT_ERRORS` → `ADD_VERIFICATION_COVERAGE` → `TRUST_COMMANDS` → `VERIFY_MODULE` →
  `REFRESH_WARNINGS` → `NEXT_PHASE`/`NOTHING_TO_DO`; text (`NEXT/WHY/RUN/IDS/CODE`) + JSON. Advice
  never fails a build (exit 0; 2 only for usage/config).
- **`mygrace projects`** — bounded monorepo discovery (BFS for `docs/graph-index.xml`, depth/cap limits
  with `truncated`, config ignores): per-project counts, lint, verification coverage, status; totals and
  aggregated findings; exit 0 clean / 1 findings / `--strict` promotes warnings.
- **`mygrace lint --changed [--base <ref>] [--files …]`** — incremental lint: git diff (default `HEAD`)
  plus untracked files, or an explicit list without git; index changes run full index checks, entity
  changes report that entity, source changes report only their markup; adds
  `Scope: N changed file(s) (scanned, skipped)` and `data.scope` in JSON.
- **4 new MCP tools** (17 → 21): `mygrace_trace`, `mygrace_impact`, `mygrace_next`, `mygrace_projects`
  (single catalog, schema validation, document-relative JSON output).
- **LIVE DSH status panel** (`install-dsh --panel`): the host plugin registers `GET /api/mygrace.status`
  through the DSH `connection` service (disposed with the plugin, `cache-control: no-store`, 5 s timeout,
  always `200` JSON), computes data from `mygrace status --format json` via `MYGRACE_BIN` /
  `$DSH_HOME/mygrace/bin/mygrace`, and the browser card fetches `api/mygrace.status` on mount, every 30 s
  and on `visibilitychange` (counts, lint/trust badges, freshness, graceful "not connected" state).
- **Release engineering**: `scripts/publish-dry-run.ts` artifact gate (pack → manifest checks → static
  import completeness via `Bun.Transpiler.scanImports` → packaged CLI smoke → offline install),
  `.github/workflows/release.yml` (tag `v*`, release gates, `npm publish --provenance --access public`,
  OIDC trusted publishing preferred with `NPM_TOKEN` fallback, dry-run input), and an OS matrix CI job
  (`ubuntu`/`windows`/`macos`). `publish:dry` and `release:full` scripts added.

### Changed

- The status-panel card is no longer decorative: docs, installer messages and package README describe the
  live data path and its prerequisites (opt-in `--panel`, package still an unpublished preview).
- Dogfood graph grows to 25 modules / 3 phases / 25 verifications; new module docs and verification
  entries for trace/impact/next/projects; phase plans updated to reflect completed waves.
- Release gate chain unchanged for authors (`release:check`) and publish-ready for CI (`release:full`).

### Fixed

- Test fixture declares its verification test files (real tests for the `mygrace-project` fixture) so
  `mygrace projects` reports it clean.
- `scripts/validate-marketplace.ts` accepts npm's normalised `bin` path spelling (`src/grace.ts`).

## [1.2.0] — 2026-11-22

Scale and portability wave: index sharding for 200+ modules, and a proven,
config-driven multi-language path.

### Added

- **Sharded indexes (ADR-6, gate G11).** A root `docs/graph-index.xml` may reference
  `<Shard href="modules/shard-<slug>.xml" count="N" />` files; every reader is shard-transparent.
  New module `src/grace-shard.ts` (M-SHARD) with `loadGraphIndex` (lenient, coded findings),
  `loadGraphIndexStrict` (typed throw for CLI paths) and the shard planner/applier.
- **`mygrace module shard [--group-by type|status|prefix] [--apply | --dry-run] [--format text|json]`** —
  dry-run by default (writes nothing); `--apply` groups deterministically, writes
  `docs/modules/shard-<slug>.xml`, rewrites the root index atomically, keeps a timestamped backup
  under `.mygrace/backups/shard-<ISO>/`, removes stale generated shards and is byte-identical on re-run.
- **Shard-aware lint** — `PATH_UNSAFE`, `SHARD_FILE_MISSING`, `SHARD_ROOT_INVALID`,
  `SHARD_COUNT_MISMATCH` (root-ref *and* shard-root counts), cross-shard `DUPLICATE_INDEX_ENTRY`,
  per-shard `INDEX_TOO_LARGE`, plus all existing drift/orphan checks applied to the union.
- **Multi-language proof (gate G12)** — `test/grace-language.test.ts` proves Python and Go layouts:
  `sourceDirs`/`markupExts`/`ignoreDirs` are honoured (ignored trees are never scanned),
  `#`, `//`, `--`, `/*`, `<!--` markup dialects parse, non-TypeScript module `PATH`s resolve, and the
  configured `testRunner` flows through planning, trust gating and execution. New `language-matrix`
  CI job (Python 3.11/3.13).
- `mygrace init-dsh` now creates (or annotates) a `.gitignore` so the ADR-1 trust record is never
  committed; dedicated `test/grace-init.test.ts` covers create/skip/`--force`/gitignore behaviour.

### Changed

- Module resolution in `test`, `verify`, `packet`, `focus`, `context-cost`, `status`, `ci` and the MCP
  tools reads the sharded union; `module show` intentionally still reads the entity file directly, and
  `module index` prints a shard summary.
- Dogfooded on this repository: 21 modules / 3 phases / 21 verifications / 27 declared test files,
  `lint --strict` 0/0 and `ci --tests` 21/21 passing; architecture/docs updated for M-SHARD.
- Release gate now includes the repository's own `mygrace ci` (`bun run check`).

### Fixed

- Shard structural errors no longer mask duplicate-id detection (both are reported independently).

## [1.1.0] — 2026-11-22

First release after the full audit (`analysis/00-EXECUTIVE-ASSESSMENT.md`):
packaging, security, enforcement and documentation rebuilt around verifiable gates.
Release gates: `bun run release:check` (typecheck, tests, demo lint, doc truth
checks, pack-smoke) plus `mygrace ci --path .` on this repository.

### Added

- `mygrace trust` — review project-declared commands and record their sha256 hashes in `.mygrace/trust.json` (gitignored local state).
- `mygrace ci` — one-command quality gate: strict lint + status + verification coverage; `--tests` adds trust-gated scoped test runs.
- MCP server: single tool catalogue (17 tools, including `mygrace_trust` and `mygrace_ci`), schema validation of arguments, no `PATH` dependency, failure output passed through, configurable timeout.
- Project configuration `mygrace.config.json` (`sourceDirs`, `markupExts`, `ignoreDirs`, `indexCaps`, `sizeBudgets`, `testRunner`, `allowCommands`, `language`); `mygrace init-dsh` writes it.
- Foundation modules: strict XML layer (`grace-xml.ts`), typed errors/exit codes and JSON envelope (`grace-errors.ts`), id/path validation (`grace-paths.ts`), config (`grace-config.ts`).
- Truth gates and CI: `scripts/validate-docs.ts`, rewritten `scripts/validate-marketplace.ts`, `scripts/pack-smoke.ts`, `.github/workflows/ci.yml`, `lefthook.yml`, `bunfig.toml`.
- Project hygiene docs: `SECURITY.md`, `CONTRIBUTING.md`, `docs/architecture.md`, issue and pull-request templates.

### Changed

- CLI surface: 16 top-level commands; all verification-ish commands honour one exit-code contract (0 ok, 1 findings, 2 usage/config/trust, 3 internal) and emit the `{ ok, exitCode, data, findings[], meta }` envelope in `--format json` mode.
- `<module-checks>` is canonical in `docs/verification/V-M-XXX.xml`; reading it from a module file is a deprecated fallback.
- `mygrace lint` now enforces structural XML validity, full index/entity field drift, duplicates, missing `PATH`/`DEPENDS`/`VERIFICATION_REF` targets, phase status/steps drift, index caps, entity size budgets and markup/contract fields; `--strict` makes warnings fail.
- `mygrace install-dsh` writes YAML-validated atomic patch edits with timestamped backups, a PATH-free MCP row, a generated launcher/state under `$DSH_HOME/mygrace/`, and a byte-identical uninstall; `--panel` installs the decorative sidebar placeholder only when explicitly requested.
- `scripts/measure-context.ts` is an honest line/byte metric with a documented `ceil(bytes/4)` token **estimate** and a 12/50/200-module sweep; docs no longer claim measured "token savings".
- README, `AGENTS.md`, templates, skills, `rules/*`, `extensions/*`, `plugins/*`, `.claude-plugin/marketplace.json` and `openpackage.yml` were rewritten to match the implemented surface (16 commands, 17 MCP tools, 15 skills, trust model, canonical command source, project config).

### Fixed

- Project commands no longer execute without an explicit trust decision (`.mygrace/trust.json`, `config.allowCommands` or `--allow-commands`); argv-only execution, shell-style commands need an additional opt-in, and `<test-files>` entries are validated against traversal and flag injection.
- MCP calls work from a plain checkout and with `PATH=""`; unknown/invalid tool arguments return a structured error instead of reaching the CLI.
- Malformed project XML is reported with line/column instead of being silently ignored; all readers use the structural parser.
- The packaged tarball contains every runtime module and the packaged CLI is exercised by `pack:smoke` (gate G1).

### Removed

- `install-dsh --bundle` (now a stub that explains and exits 2); the DSH bundle is an unpublished preview, not a supported install path.
- Legacy monolithic templates (`knowledge-graph.xml`, `development-plan.xml`, `verification-plan.xml`) and the legacy Qwen context template.
- Stale slash-command syntax, the misleading "maintained" Qwen claim, the "all phases done" plan status, and the unsupported large-percentage savings claims.

### Security

- ADR-1 trust model for project-declared commands; `.mygrace/` never committed.
- ADR-4 id/path validation (grammar checks + containment) for CLI and MCP inputs.
- No telemetry and no network calls at runtime; no shell interpolation for executed commands.

### Documentation

- Documentation truth pass: every documented command, flag, MCP tool and count is checked by `scripts/validate-docs.ts` in CI.
- `SECURITY.md` documents the threat model, trust record, supported versions and reporting process; `CONTRIBUTING.md` documents the dev loop and release gates; `docs/architecture.md` documents the module graph, ADRs and enforcement table.
- `PLAN.md` replaced with an English historical note; the current plan lives in `ROADMAP.md`.

### Internal

- Strict TypeScript (`tsconfig.json`), foundation unit tests, integration tests for trust/MCP/install, deterministic demo generation and generated-asset drift checks in CI.

## v1.0.1 (2026-11-22)

## Wave H — Caveman adapter
- **`skills/mygrace/grace-token-budget` + `packages/dsh-skill-mygrace`** — 15th bundled skill (`mygrace-token-budget`): output-side token policy — RTK for noisy commands (the bundle plugin rewrites `git status`/`bun test`/etc. automatically), compact MyGRACE reads (`mygrace test --compact`, `mygrace packet`/`focus`, `context-cost`), `/caveman-compress` for memory files (sends file text to the provider — documented caveat), `caveman browse` for web. Caveman proxy/Auto/voice intentionally not integrated: DSH uses its own LLM client (`dsh-llm-pi-ai`), no Anthropic/OpenCode provider surface; the Caveman voice skill is installable for agents that support it.

## Wave F — DSH bundle (full project as a DSH plugin)
- **`packages/dsh-skill-mygrace`** — `dsh-skill-mygrace` — bundled DSH skill provider generated from `skills/mygrace/grace-*` → `mygrace-*`; generated by `scripts/gen-dsh-skill-mygrace.ts`, modeled on `@deepseek-ai/dsh-skill-badge`. Verified live: the provider returns the skill set and `get()` returns skill file content.
- **`packages/mygrace-dsh`** — `mygrace-dsh` — the full MyGRACE project as a DSH bundle: host plugin (`mygrace-dsh`) mounts `@deepseek-ai/dsh-mcp-client` programmatically — `bun run src/grace-mcp.ts` of `mygrace-cli`, paths resolved at runtime (absolute paths live in `lib/index.js`, bundle patch stays path-free). Rows: `mygrace-host` + `mygrace-skills` + `mygrace-rtk` + `mygrace-panel`.
- **`packages/dsh-mygrace-rtk`** — `dsh-mygrace-rtk` — DSH tool-middleware plugin (row `mygrace-rtk`): rewrites noisy dev commands to `rtk` via the `tools/execute` around-dispatch hook (`git status` → `rtk git status`); pass-through when rtk is missing. RTK tokens: git/npm/npx/pnpm/yarn/bun/bunx/deno/node/cargo/go/rustc/rustup/pytest/ruff/eslint/tsc/vitest/jest/make/docker/kubectl/ls/tree/grep/rg/find/fd/cat/head/tail/sed/awk/sort/uniq/wc/nl/tar/gzip/zip/unzip/ssh/scp/curl/wget/openssl/jq/pv/less/more.
- **`mygrace install-dsh --bundle [--source <dir>] [--dsh-home <dir>]`** — installs via `dsh plugin --profile <profile> add <dir>` (pnpm in the profile dir; `--uninstall` → `dsh plugin --profile <profile> remove`). Verified live on DSH 0.2.1-rc.2 with a fake home: `dsh plugin --profile web add` → rows in `dsh --profile web --dump-config` + packages in `profiles/web/node_modules/`; `install-dsh --bundle --uninstall` → rows + packages removed. `--dsh-home` now applies to the MCP patch and the panel (legacy path). `result.error` printed when `dsh` itself fails.
- Note: some environments install `pnpm` as a shebang-less npm shim (Node `spawnSync("pnpm")` → ENOEXEC); a Node-spawnable entrypoint (e.g. `#!/usr/bin/env node` re-executing `node <...>/pnpm.mjs`) fixes it.
- **`scripts/publish-prepare.ts`** — swaps `file:` deps in `packages/mygrace-dsh/package.json` to versioned deps (`--dry-run` / `--apply`); publish order: `dsh-skill-mygrace` → `dsh-mygrace-rtk` → `mygrace-status-panel` → `mygrace-dsh` → `mygrace-cli`.

---

### Native workflow features (Wave E)
- **`mygrace doctor`** — health checks: project (modules/phases/verifications + lint errors/warnings), environment (DSH, rtk, caveman), integration (user-dsh skills, MCP row, status panel), dev tools (bun/node/pnpm/node_modules). Exit 1 on errors. JSON mode.
- **`mygrace test [--module M-AUTH] [--compact]`** — scoped module tests: scope from verification `<test-files>`, command from `<module-checks>` (default `bun test`). `--compact` — failures + summary only. Exit 1 on failure.
- **`mygrace verify [--module M-AUTH]`** — verification loop entry: scoped tests with compact digest; on failure writes `.mygrace/last-failures.md`; exit 1 on failure.
- **`mygrace packet M-AUTH`** — self-contained worker prompt: module contract + verification excerpt + dependency table. For DSH subagents (smaller context than reading several files).
- **`mygrace focus M-AUTH`** — minimal working set: Status, Contract (purpose + path), Deps (id + STATUS), Tests command.
- **`mygrace context-cost`** — context budget per operation in lines (mirrors `measure-context.ts`): Status check / Single module work / Phase execution / Full verification audit. JSON mode.
- **MCP parity** — 6 new tools: `mygrace_doctor`, `mygrace_test`, `mygrace_packet`, `mygrace_focus`, `mygrace_context_cost`, `mygrace_verify` (15 total). `mygrace_doctor` returns the report even on non-zero exit.
- **Tests: 80 → 86** (26 new: doctor 4, test 4, packet 3, context 1, verify 2, mappings 6).

### DSH-first docs
- AGENTS.dsh.md.template: "Token budget & workflow" section (doctor, test, verify, packet, context-cost); MCP list updated to all 15 tools.
- README: `doctor`/`test`/`verify`/`packet`/`focus`/`context-cost` added to the CLI table; the MCP tool list was expanded.

---

## v0.2.0 (2026-11-21)

### DeepSeek Harness — full native adaptation
- **DSH-native status panel** — `install-dsh` panel flow: `pnpm add` into the profile (DSH plugin path) + a `sidebar.footer.action` slot row; verified the slot exists on the DSH side
- **MCP parity** — `mygrace_find_modules` and `mygrace_phase_index` added (9 tools total)
- **CLI fixes (R1–R7 research findings)** — `module list --type` filter (was silently ignored: `module list --type CORE_LOGIC` returned all 12 modules instead of the 5 CORE_LOGIC ones); `module find` without a query lists all modules; `module show <missing>` prints the error without a stray header line; `file show --root` now resolves relative paths against the root (the `--root` arg was declared but unused — relative paths were read against the process CWD)
- **Skills validated against DSH** — all 14 `mygrace-*` skills pass DSH frontmatter validation (`name`, `description`, `whenToUse` — the DSH-native fields); `grace-multiagent-execute` rewritten for DSH `subagent`/`workflow` patterns, indexes read via `mygrace_phase_index`/`mygrace_find_modules` MCP tools
- **Installer hardening (R5)** — `install-dsh --dsh-home <dir>` now applies to the MCP row and the panel too (previously only the skills dir was overridden; the patch files silently went to `$DSH_HOME` or `~/.dsh`)
- **Cleanup** — removed unused legacy `templates/AGENTS.md.template`; stale slash-command references replaced with `mygrace` commands; `mygrace_show_phase` description no longer mentions a non-existent index tool
- Tests: 49 → 57 (8 new: `--type` filter, status+type filter, `module find` without query, `module show` error without header, MCP mappings for `mygrace_find_modules`/`mygrace_phase_index`, `install-dsh --dsh-home` round-trip: install → idempotent → uninstall)
- Cosmetic: `module list`/`module find` tables now adapt column widths (long `DEPENDS` no longer misaligns the PATH column); `module show` accepts unique ID prefixes (`M-EXT` → `M-EXTRA`), errors on ambiguity listing candidates; status-card wording updated to reference the `mygrace-status` skill

---

## v0.1.0 (2026-08-21)

### DeepSeek Harness — primary platform
- **`mygrace install-dsh`** — one-command integration: copies the skill set to `$DSH_HOME/skills/` (auto-discovered, appears in the Web GUI skill picker without restart), adds an idempotent MCP row to the profile's `cordis.patch.yml` **in the loader's `insert:` form** (bare `- id:` rows are dead no-ops — verified against the cordis loader), links the status-panel package via pnpm, with `--dry-run` / `--uninstall` and automatic backups
- **`mygrace init-dsh`** — non-interactive project bootstrap: docs/ index structure from templates + an AGENTS.md that DSH auto-loads
- **Skill set adapted to DSH** — DSH frontmatter (`name` / `description` / `whenToUse`), no platform-specific syntax, `multiagent` rewritten on native DSH `subagent`/`workflow`, MCP tools preferred with file-read fallback
- **`mygrace-status-panel`** — dual-face cordis package rendering a MyGRACE card in the web sidebar (`sidebar.footer.action` slot); installed by `install-dsh`, hot-applied by the live patch watcher (verified: `/plugins/mygrace-status-panel/client.js` served by the running harness without restart — F5 activates it)
- **`templates/AGENTS.dsh.md.template`** — compact DSH context file (~100 lines); the MyGRACE repository itself ships an AGENTS.md (dogfooding — the live harness picked it up immediately)

### Core fixes
- **Fixed a critical hang**: `mygrace lint` outside a MyGRACE project now fails in milliseconds with a readable error instead of looping forever (`findProjectRoot` walk was unbounded)
- **Fixed broken MCP tools**: `mygrace_show_phase` (was calling `module show --phase`), `mygrace_list_verifications` (`--priority`/`--format` now implemented in `verification index`), `mygrace_show_file` (`--root` instead of ignored `--path`)
- **Real unit tests** — tests import the actual `src/` code (17 → 49 tests), including regression tests for the hang, commented-template entries, STATUS drift, all 7 MCP tool mappings, patch add/remove round-trips
- `@modelcontextprotocol/sdk` declared as a dependency; `typescript` moved to devDependencies
- Shared helpers extracted to `src/grace-common.ts` (single `findProjectRoot` / XML parsers); XML comments ignored when parsing index entries
- Honest `--allow-missing-docs`: skips document checks on uninitialized projects (prepublish gate green)

### New commands
- **`mygrace status`** — aggregated health from the 3 indexes + lint, `--format json` for dashboards
- **`mygrace install-dsh` / `mygrace init-dsh`** — see above

### Consistency
- Markup unified: canonical `START_MODULE_CONTRACT`, legacy `=== MODULE_CONTRACT ===` accepted by lint and `file show`
- `scripts/validate-marketplace.ts` extended: skills may only reference existing CLI commands; extension manifest paths must resolve
- Fixed dangling paths in `extensions/mygrace/qwen-extension.json`; fixed dangling RTK.md reference in the Codex instructions
- Rewritten `grace-markup-validation.sh` hook: no python3 dependency, no dead checks, correct JSON output (grep -c pitfall fixed)
- `lefhook.yml` now runs `bun test` + marketplace validation

### Product artifacts
- **`examples/demo-store`** — 12-module dogfood project (lint 0/0, tests pass), regenerable via `scripts/gen-example.ts`
- **`scripts/measure-context.ts`** — reproducible context measurements: status 89%, module work 83%, phase 55% on the demo project; README cites measured numbers with methodology
- README rewritten: DeepSeek Harness quick start, honest platform matrix

## v0.0.3 (2026-04-10)

### New Platforms
- **KiloCode** — `rules/kilocode/.kilocoderules` (Cursor fork-compatible)
- **Codex (ChatGPT)** — `rules/codex/CODEX.md` (ChatGPT custom instructions / Code Interpreter)

### Total Platforms: 10
Claude Code, Qwen Code, Gemini CLI, OpenCode, Cursor, Windsurf, KiloCode, Codex (ChatGPT), GitHub Copilot, Aider

---

## v0.0.2 (2026-04-10)

### Multi-Platform Support
- **Claude Code** — `plugins/claude/.claude-plugin/plugin.json` + marketplace manifest
- **Qwen Code** — `extensions/mygrace/` extension with skills, agents, commands, hooks, MCP
- **Gemini CLI** — `plugins/gemini/.gemini-plugin/plugin.json`
- **OpenCode** — `plugins/opencode/.opencode/plugin.json`
- **Cursor** — `rules/cursor/.cursorrules`
- **Windsurf** — `rules/windsurf/.windsurfrules`
- **GitHub Copilot** — `rules/copilot/.github/copilot-instructions.md`
- **Aider** — `rules/aider/.aider.instructions.md`

### Architecture
All platforms share the same canonical skills in `skills/mygrace/`. Each platform gets its own packaging directory and platform-specific context files.

---

## v0.0.1 (2026-04-10)

Initial release of MyGRACE — scalable GRACE methodology with lazy-loading indexes.

### Architecture
- Replaced monolithic XML files (`knowledge-graph.xml`, `development-plan.xml`, `verification-plan.xml`) with index-based architecture
- `graph-index.xml` (≤100 lines) + `docs/modules/M-XXX.xml` (30-80 lines each)
- `plan-index.xml` (≤50 lines) + `docs/plans/Phase-N.xml` (50-200 lines each)
- `verification-index.xml` (≤80 lines) + `docs/verification/V-M-XXX.xml` (20-60 lines each)
- Large context-reduction claims of that era (later replaced by the measured line/byte metric)
- Scalability: degrades at ~200+ modules vs ~15 in classic GRACE

### CLI
- `mygrace module index` — show graph-index.xml
- `mygrace module find <query>` — search modules by name/path/type/status
- `mygrace module show <id>` — show per-module file
- `mygrace module show <id> --with-verification` — module + verification file
- `mygrace module list [--status=X]` — filter modules
- `mygrace phase index` — show plan-index.xml
- `mygrace phase show <name>` — show per-phase file
- `mygrace verification index` — show verification-index.xml
- `mygrace lint` — integrity check including index synchronization
- `mygrace file show <path>` — file-local markup

### Lint
- Index ↔ per-entity file consistency checks
- Semantic block pairing validation
- Unique XML tag convention checks
- MODULE_CONTRACT presence detection

### Skills (14)
All skills adapted for lazy-loading navigation:
- Always start with index files
- Read only relevant per-entity files
- Never scan monolithic XML
- Update indexes after any change

### MCP Server
- `mygrace_list_modules` — list from graph-index.xml
- `mygrace_show_module` — per-module file from docs/modules/
- `mygrace_show_phase` — per-phase file from docs/plans/
- `mygrace_list_verifications` — list from verification-index.xml
- `mygrace_lint` — integrity check
- `mygrace_show_file` — file-local markup
