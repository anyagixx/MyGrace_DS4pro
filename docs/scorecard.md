# MyGRACE product scorecard (Big Tech lens)

**Snapshot:** v4.34.0 · 2026-12-27 · **Method:** evidence-based self-assessment.
**Independent review:** dynamic independent verification / external audit **NOT PERFORMED**; cross-family **static** review performed by Qwen4 Max (qwen family), recorded verdict **pass** at round 9; static-only, no commands executed, not recorded as satisfying `--require-independent`.

Status legend:

- **GREEN** — measured evidence exists and is acceptable for the current stage.
- **AMBER** — some evidence exists, but it is partial, synthetic or self-owned.
- **RED** — no sufficient evidence yet, or a known blocker to external launch.

Evidence types are labelled: *measured* (tests/CI/pilot/release), *documented*
(design/policy), *self-assessed* (author judgement), *external* (third-party).

## Executive verdict

- **Engineering quality, documentation truth, provenance and gates: strong.**
  `release:check` green, 1235 tests / 55 files (+18 demo), coverage 91.79% funcs / 86.88% lines, CI matrix (Linux/macOS/Windows),
  trust-gated verification, deterministic diagrams, `validate:docs`,
  `validate:skills`, release checksums + build provenance, and an honest
  limitations policy.
- **Product evidence: internal alpha / design-partner stage.** External users
  are **0**; no real retention, time-saved or defect-reduction data; the only
  evaluations are author-run (`pallets/click`, web benchmark, synthetic guard
  pilot, Oracles/Playwright scratch pilots). Phase-6 tracks the external work;
  this is not a GA-ready product scorecard yet.
- **What a Big Tech launch review would likely say:** engineering design review
  and internal-tool security baseline are close to passable; a **GA launch
  review would be blocked** on external value/adoption evidence, independent
  security review, accessibility, bus factor and real multi-repo pilot data.
  Stage recommendation: **internal alpha / design partners**, not general
  availability.

## Scorecard

| # | Criterion | Key metrics | Current evidence (v4.34.0) | Status | Gap | Next step (priority) |
|---|---|---|---|---|---|---|
| 1 | **User value / outcome** | Task success, time-to-first-value, time saved, defect/regression reduction | Author-run `pallets/click` verify-kit case study (`docs/case-studies/pallets-click.md`); internal dogfooding; synthetic guard pilot; benchmark harnesses (`analysis/`) | AMBER | No real team outcome; benchmarks are author-run; no controlled before/after study | **P0:** 3–5 design partners; measure baseline vs after (setup time, first `ci` PASS, time saved, defects caught) |
| 2 | **Adoption** | Target users activated, weekly active developers, repos onboarded | External production users: **0** (`docs/adoption.md`, `ROADMAP.md`); install docs/quickstart/CLI exist | RED | No external adoption; no activation definition; no telemetry by design | **P0:** recruit design partners; opt-in pilot agreement + activation definition (e.g. first green `ci` + one verify cycle) |
| 3 | **Retention / engagement** | 4/12-week retention, repeat use, workflows per week | No external cohort; internal repo only | RED | No cohort data; local-only design intentionally has no telemetry | **P0:** cohort tracking via human surveys/pilot notes, not hidden telemetry |
| 4 | **Business / strategic value** | Sponsor, budget, cost avoidance, willingness to pay/adopt | Open-source release, MIT, GitHub Releases; strategic fit with DSH/agent governance; no pricing/market validation | AMBER | No quantified cost avoidance, market sizing or sponsor commitment | **P1:** define adoption model (internal platform vs OSS), quantify cost avoidance with design partners |
| 5 | **Engineering quality / delivery** | Tests, coverage, lint errors, CI pass, release artifacts, change failure rate, lead time | **Measured:** 1235 tests / 55 files (+18 demo / 3), coverage 91.79% funcs / 86.88% lines (measured at v4.34.0 for the current numbers; historical v4.31.0: 1140 tests / 51 files, coverage 91.35%/87.12%; above 90/85 thresholds), 44 modules / 13 phases (12 done, 1 pending) / 44 verifications, `lint --strict` 0/0, `release:check` + `publish:dry` + pack-smoke, deterministic SBOM + SHA-pinned Actions, Phase-13 freeze pending; Phase-12 frozen; Phase-11 frozen; Phase-10 frozen; Phase-13 adds receipts/mutation-proof ledger/security design (concepts from 100x; no plugin/dependency); Phase-12 adds threat model + scoped Qwen4 security audit (4 high/7 medium fixed; raw report private; accepted radar DNS/file-show/operator residuals; no human pentest); v4.30.0 adds optional read-only codebase-memory-mcp 0.13.x detection and `mygrace code-memory status|query` (13 read-only tools, 4 write tools refused, no bundled binary/auto-install/hooks/daemon), real-binary pilot report and bridge; v4.29.0 adds full pinned dev-skills 0.25.0 + DevOps-Security 2.0.0 packs with router-only catalog exposure, cross-family review guide, security self-audit and reviewer criteria; v4.28.0 adds offline pinned Archify 3.4.0 pack (archify + archify-pr), pack detection/range, workflow schema v2, `--check-artifacts`, real-binary CI smoke and opt-in bridge; v4.27.0 adds MWG child telemetry opt-out, pinned 1.0.5 docs and opt-in bridge; v4.26.1 adds requirement/scenario integrity, 11 critical V-M counterexamples, Playwright/Oracles pilot follow-through, coverage uplift; v4.25.0 adds optional Oracles/Playwright templates + pinned pilot; v4.24.0 adds manual pstack activation + startup prompt; v4.23.1 fixes demo-store stock/catalog/whitespace; v4.23.0 adds the opt-in pstack companion pack + verification bridge, first-class `M-PANEL` module and multi-main-view fix; v4.22.0 added the workspace-aware panel, CLI-only TrendRadar live/crawl and live Agent-Reach adapter | GREEN | DORA metrics for a real deployment/service are not measured (local CLI, releases only); coverage is a guide, not proof | **P1:** track release cadence, rollback/change-failure rate, time-to-restore via releases/issues |
| 6 | **Reliability / operations** | Availability/SLO, error budget, incidents, MTTR, scale/recovery | Local CLI; CI gates; Node bundle smoke; `verify --all` hook; guard pilot; no hosted service | AMBER | No SLO/on-call/DR; no large-repo or long-run scale test; no production incident history | **P1:** define CLI/release SLO, add scale test on a large/sharded repo, document incident/rollback drill |
| 7 | **Security / privacy / compliance** | Audit results, vuln SLA, pen-test, trust boundary, data handling, certifications | `bun audit --production` gate; strict trust checkpoint; dangerous-command policy; release SHA-256 + attestation; no telemetry; `SECURITY.md`; deterministic production SBOM + SHA-pinned Actions + provenance/freeze/reviews; `validate:docs/skills`; v4.17.0 removed the MCP `mygrace_ci` unsafe-command override (CLI-only); v4.18.0 adds optional external GPL-3.0 TrendRadar MCP adapter; v4.19.0 fixes review-reported next/ci honesty, blind-spot/tests validation, planned test placeholders and --from-code JS/TS detection; v4.20.0 adds explicit CLI-only managed TrendRadar install/update/uninstall (tested tags, verified staging, preserved config/output, backup, read-only MCP) with pinned ranges, stdio/loopback HTTP, no bundled code and no auto-download on queries | AMBER | No external pen-test, SOC 2/ISO 27001, independent SBOM/signing review or vendor-risk package; guard is workflow enforcement, **not a sandbox**; trust is a human checkpoint; child env forces telemetry/update-check opt-outs (`DISABLE_TELEMETRY`/`DO_NOT_TRACK`/`ARCHIFY_UPDATE_CHECK_DISABLED`) but upstream network behavior is not audited; Archify pack skills run outside `mygrace trust` | **P0:** external security review/threat-model update; **P1:** SBOM/signing certification review and enterprise security questionnaire |
| 8 | **AI-specific safety / evals** | Task success of governed agents, false positives/negatives, bypass, guardrails, red-team, provenance honesty | Guard live pilot in booted DSH sessions (advisory + strict; edit/commit/push gates; trust hook); 8 guard unit tests; `--require-independent`, freeze, decisions/reviews; 17 skills; no hidden model training | AMBER | No real agent eval/red-team benchmark; guard covers `edit`/`write` only; flat graph only; provenance is metadata, not cryptographic; M2/M4 unmeasured on real usage | **P1:** red-team guard bypasses; extend tool coverage; real 2-week M1–M4 pilot; publish eval protocol and raw counts |
| 9 | **UX / DX / time-to-value** | Time to first green `ci`, task success, onboarding friction, docs/skills usefulness | Quickstart, 23 CLI commands, 23 MCP tools, 17 skills, `setup init --from-code --verify-kit`, error hints, `next`, playbook; docs truth validated | AMBER | No usability study or measured TTV; 23 commands and XML artifacts have a learning curve; no telemetry to observe drop-off | **P1:** 5-user onboarding study; measure time-to-first-green-`ci`; simplify first-run path |
| 10 | **Accessibility / localization** | WCAG/VPAT, keyboard/screen-reader, i18n, local docs | CLI text output; optional status panel (UI); docs in English; no i18n | RED | No accessibility audit or VPAT for the optional panel; no localization/translation process | **P2:** audit optional status panel against WCAG; document CLI accessibility; decide i18n scope |
| 11 | **Cost / efficiency** | Cost per user/repo/request, infra cost, token cost, maintenance cost, TCO | No server/infra; local Bun/Node; 896 KB tarball; no telemetry; benchmark token measurements exist but are not a broad savings claim; capsule pilot inconclusive | AMBER | No measured TCO or token/time savings per team; no model of maintenance/on-call cost | **P1:** TCO model per pilot team; measure setup/run time and token use; avoid unmeasured savings claims |
| 12 | **Ecosystem / integrations** | Supported harnesses, MCP/skills, community integrations | DSH plugin + skill bundle + MCP server; Node/Bun runtime; Claude/Gemini/OpenCode plugin manifests; `pallets/click` evaluation; optional Archify/Octocode/MWG | AMBER | No external integration adoption or community; compatibility limited to tested versions; optional tools degrade honestly | **P2:** verify another harness end-to-end; publish compatibility matrix; seek community contributions |
| 13 | **Maintenance / support / bus factor** | Maintainers, response time, SLA, external contributors, triage | `MAINTAINERS.md` (single maintainer); best-effort support, no SLA; issue templates, SECURITY/SUPPORT; release engineering automated | RED | Bus factor 1; no external maintainers/contributors; no SLA or support capacity | **P0:** recruit a second maintainer/reviewer; define triage/support expectations; **P1:** contributor onboarding |
| 14 | **Trust, honesty, documentation truth** | Doc-truth checks, false claims, provenance/limitations, independent review | `validate:docs --all` and `validate:skills` in CI; generated skills verified; explicit limits in MATURITY/adoption/guard-pilot; cross-family static Qwen4 review recorded (pass round 9; static-only) and Phase-12 scoped Qwen4 security audit (high/medium fixes; raw report private); dynamic independent verification/pen-test NOT PERFORMED; freeze/decision/review ledgers; live pilot results recorded with raw counts; M1 bug fixed when found | GREEN | Dynamic independent verification and external review are still absent; freeze is drift discipline, not immutable | **P0:** independent security/product review when available; keep evidence links current |

## Guard pilot snapshot (M1–M4, synthetic probes)

| Metric | Advisory | Strict | Caveat |
|---|---|---|---|
| Live booted-session verification | `guard_warn` ×1, `guard_edit` ×2, `guard_gate_cleared` ×2 | unmapped writes denied ×2, stale commit denied ×2, stale push denied ×1, mapped edits allowed ×4, gate clears ×5 | Synthetic 1-module / 2-test project, one day; trust gate verified before/after human `mygrace trust`; push verified to local bare remote |
| **M1 edit coverage** | 2/3 (67%) | 4/6 (67%) | Probe artifacts (deliberate unmapped writes, reverts); not a real-usage quality claim; M1 now excludes commit/push denials |
| **M2 gate pass** | not measured | not measured | Trust-gated `pre-push` verified manually (exit 2 before trust; exit 0 after); no rate over real commits |
| **M3 bypass** | 0 observed | 0 observed | Bypass path unit-tested only; not exercised live |
| **M4 false positives** | 0 observed | 0 observed | No real-usage sample |
| Decision | — | **remain advisory by default** | Strict stays opt-in; revisit after real 2-week, >=2-repo pilot with M1 >=90%, M2 >=95%, M3 <=5%, M4 <=2% |

Full detail: `docs/guard-pilot.md`.

## Big Tech-style review summary (assessment, not external audit)

| Review gate | Likely outcome | Reason |
|---|---|---|
| Design review | Pass with conditions | Clear contracts, ADRs, architecture, trust model, explicit limits |
| Engineering quality review | Pass | Strong automated gates, tests, CI matrix, release provenance, docs truth |
| Security baseline | Conditional pass | Audit/trust/provenance present; external pen-test, SBOM/compliance package and guard boundary review still needed |
| Internal-tool readiness | Ready for internal alpha | Dogfooded, deterministic CLI, install docs, release automation; real pilot data still needed |
| External GA / enterprise launch | **Blocked** | Adoption 0, no measured value/retention, independent review absent, accessibility/i18n absent, bus factor 1, real multi-repo pilot not done |

## Next 90 days (proposed)

- **P0 — external evidence:** 3–5 design partners on real repositories; baseline and
  after metrics (time-to-first-green `ci`, setup time, defects caught, time
  saved, 4-week retention); opt-in surveys, no hidden telemetry.
- **P0 — independence & durability:** independent security/product review;
  second maintainer/reviewer; publish SBOM + threat-model update.
- **P1 — real guard pilot:** 2-week advisory→strict run on >=2 repos; M1–M4 raw
  counts; shard support; tool coverage beyond `edit`/`write`; advisory inline
  feedback.
- **P1 — operational proof:** large-repo scale test; release SLO/rollback drill;
  TCO model; onboarding usability study; accessibility audit of optional panel.
- **P2 — ecosystem/i18n:** second harness verification, compatibility matrix,
  localization decision, community contribution path.

**Scorecard rule:** no status upgrade without linked evidence; report raw counts
for small samples; keep "not performed" explicit. Update at every release.
