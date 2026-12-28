# External adoption and validation kit

MyGRACE's product claim is governance, not magic: contracts, indexes, scoped
verification and explicit trust. That claim needs external evidence, not only
self-owned benchmarks.

## Validate on a real repository (read-only)

1. Clone a real OSS project you do not own (for example `expressjs/express` or
   `psf/requests`) into a scratch directory.
2. Generate artifacts over the real layout:
   ```bash
   mygrace setup init --from-code --path /tmp/oss-project --name OSSProject
   # review the drafted modules/tests/Phase-1 and docs/adoption-report.md; add missing tests/verification
   # (or setup init + manual entities for a hand-curated benchmark)
   mygrace lint --strict --path /tmp/oss-project
   mygrace ci --path /tmp/oss-project
   ```
3. Run the benchmark harnesses:
   ```bash
   DEEPSEEK_API_KEY=... bun run scripts/external-benchmark.ts --reps 2
   DEEPSEEK_API_KEY=... bun run scripts/web-quality-benchmark.ts --tasks dialog --reps 10 --runtime
   ```
4. Record results and limitations in an issue using the "Adoption report"
   template.

## Current evidence (v4.34.0)

- v4.34.0 Phase-13 evidence (author-run, not external adoption): receipt/mutation-proof/security-design concepts adapted from 100x-engineer-skill (MIT; no plugin/code/model/network dependency); 2 new modules/CLI commands, tests/verifiers, Phase-13 frozen; no human pentest/external adoption. Prior v4.33.0 Phase-12 evidence (author-run, not external adoption): threat model + bridge + scoped Qwen4 read-only audit (15 units, second check; raw report private; 4 high/7 medium fixed, radar DNS/file-show/operator residuals accepted; no human pentest). 1235 root tests / 55 files, coverage 91.79% functions / 86.88% lines; Phase-12 frozen. Prior v4.32.1 Phase-11 evidence (author-run, not external adoption): Octocode 0.29.2 vs CBM comparison (keep both optional; Octocode wired import/symbol checks; CBM code/IaC architecture/search), upstream CBM v0.13.0 checksum/cosign/gh attestation verification (VirusTotal no key; benchmarks upstream-only), permanent validator negative fixtures and killReason tests, Qwen4 static cross-family reviews rounds 1–9 recorded (current verdict pass at round 9; no code/security blockers; static-only). Current v4.34.0: 1235 root tests / 55 files, coverage 91.79% functions / 86.88% lines, Phase-13 frozen; Linux-amd64 only for now; dynamic human pentest and external adoption remain deferred/NOT PERFORMED (Phase-6, 0 external users).

Product scorecard (Big Tech lens, evidence-based RAG): [`docs/scorecard.md`](scorecard.md).

- CLI on real OSS: 105–237 ms / 65–83 MB (express, requests); see
  `analysis/external-benchmark.md`.
- Artifact quality: N=10 per arm on the dialog task with Chromium runtime
  checks — plain 96%, MyGRACE 94%, MWG 79% static; runtime 3/3 all arms.
  MyGRACE used fewer tokens/tools than plain; MWG was more expensive. See
  `analysis/web-quality-benchmark.md`.
- No external production user has adopted MyGRACE yet. Until one does, claims are
  limited to measured benchmarks and reproducible gates — do not present them as
  market validation. The protocol and report templates are in
  [`docs/adoption-kit.md`](adoption-kit.md); contributions are welcome via the
  External case study / External security review issue templates.
- v4.30.0 code-intelligence evidence (author-run, not external adoption): pinned codebase-memory-mcp 0.13.0 manually downloaded and SHA-256 verified; cache-only pilot on MyGRACE indexed 449 files, 8,110 nodes, 19,111 edges in 2.26 s with no repo writes; read-only adapter `mygrace code-memory status|query` (13-tool allowlist, 4 write tools refused) tested with 41 fake-binary tests / 400 expects (after review fixes) and a manual real-binary smoke; no CBM binary bundled, no auto-install/hooks/daemon/index; DSH is not an official CBM client. Measurement epochs: v4.30.0 feature release — 40 adapter tests, 1138 tests / 51 files, coverage 91.43%/87.13%; v4.30.2–v4.30.3 — 41 adapter tests / 400 expects, 1140 tests / 51 files, coverage 91.35%/87.12%; current v4.34.0 — 43 adapter tests / 418 expects, 5 validate-docs tests / 57 expects, 1235 tests / 55 files, coverage 91.79%/86.88%; Phase-12, Phase-11 and Phase-10 frozen; Phase-13 freeze pending. Cross-family **static** review performed by Qwen4 Max (qwen family), recorded verdict pass at round 9; Qwen4 executed no commands, so dynamic independent verification/pen-test and external adoption remain NOT PERFORMED (Phase-6, 0 external users).
- v4.29.0 knowledge/review evidence (author-run, not external adoption): pinned MIT dev-skills 0.25.0 and DevOps-Security 2.0.0 packs installed as full on-disk content with one router skill each, no catalog bloat; cross-family review guide (requires another model family; independent review NOT PERFORMED), reviewer criteria and author security self-audit; 1088 root tests / 50 files, coverage 91.6% functions / 87.2% lines, Phase-9 frozen; external adoption/independent review remain Phase-6 (0 external users).
- v4.28.0 integration evidence (author-run, not external adoption): full optional Archify 3.4.0 skill pack (`archify` + `archify-pr`, offline pinned archive with Apache-2.0/MIT notices), `setup install --archify`, pack detection with range `>=3.4 <4`, workflow schema v2 + `--check-artifacts`, real Archify 3.4.0 validate/deliver smoke in CI/release, 1061 root tests / 49 files, coverage 91.51% functions / 87.36% lines, Phase-8 frozen; direct Archify skill runs remain outside `mygrace trust`; external adoption/independent review remain Phase-6 (0 external users).
- v4.27.0 hardening evidence (author-run, not external adoption): Modern Web Guidance bridge (`docs/harness/modern-web-guidance-bridge.md`), forced `DISABLE_TELEMETRY=1`/`DO_NOT_TRACK=1` child env, pinned docs/hints/benchmarks `modern-web-guidance@1.0.5` with 1.0.2 compatibility, 1017 root tests / 48 files, coverage 91.4% functions / 87.55% lines, Phase-7 frozen; no new dependency/auto-install/vendoring; external adoption and independent review remain Phase-6 (0 external users).
- v4.26.1 hardening evidence (author-run, not external adoption): deterministic production SBOM attached to releases, SHA-pinned GitHub Actions, 11 critical V-M counterexamples/self-review evidence (independent review NOT PERFORMED), real Chromium headless-shell Playwright pilot (`docs/playwright-pilot.md`), Oracles strict-gap closure (`docs/oracles-pilot.md`), 1012 root tests / 48 files, coverage 91.4% functions / 87.54% lines, Phase-5 frozen; external adoption/independent review remain Phase-6 (0 external users).
- Internal evaluation on a real OSS repo: [`docs/case-studies/pallets-click.md`](case-studies/pallets-click.md) (author-run, **not** an external user/evaluator) — used to find and fix test-mapping and verification-budget bugs.
- Independent tokenizer library measurement (`gpt-tokenizer` o200k_base, author-run): real token reductions 91/54/44/0% on the 3-module demo, see README.
- v4.1.0–v4.6.0 adds `setup init --from-code` onboarding; it drafts a lint-clean map
  (modules by directory, tests by stem, `Phase-1`; `--max-modules` merges
  adjacent directories rather than dropping source groups; Python projects
  auto-detect pytest + package sourceDirs) and never edits source code.

## What to report

- repository/commit, language, size;
- commands run and timings;
- lint/CI findings (coded);
- whether artifacts were generated or hand-curated;
- trust/security observations and any blockers.
