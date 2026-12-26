# Phase-11 decisions — Qwen4 final review, Octocode comparison and upstream CBM verification

**Phase:** 11 · **UC:** UC-022 · **Date:** 2026-12-27 · **Status:** closed (author-run evidence; static cross-family review; dynamic independent review NOT PERFORMED)

## Context

Phase-10 closed the optional read-only codebase-memory-mcp adapter. The operator
approved follow-up items that can be done without a human pentester: (1) a final
Qwen4 Max static cross-family review (Variant C) after fixes; (2) Octocode 0.29.2
vs CBM comparison; (3) upstream CBM v0.13.0 attestation/checksum verification.
Human/dynamic pentest and external adoption remain unavailable/deferred; other OS
test coverage is deferred. All work is Linux-amd64 only; no CBM/Octocode binary or
runtime dependency ships; no auto-install/hooks/daemon/write tools.

## Decisions

| ID | Decision | Why | Evidence |
|---|---|---|---|
| D1 | Run Qwen4 Max static review rounds 5–9 as needed; record responses verbatim; never upgrade `partial` to `pass` without Qwen4 saying pass. | Variant C approved; Qwen4 is a different model family but static-only; no human pentest now. | `docs/reviews/Phase-10-qwen4-independent-review.md` |
| D2 | Fix all round-5..8 documentation/provenance findings before the next round; keep code/test behavior unchanged. | No code/security blocker found; truth-gate honesty is the product. | architecture/MATURITY/scorecard/Phase-10 records/V-M/packet |
| D3 | Compare Octocode 0.29.2 and CBM on MyGRACE, demo-store and synthetic IaC; keep both optional; do not auto-wire CBM. | Octocode is wired for import/symbol checks; CBM covers code/IaC architecture/search; measurements show different coverage/cost. | `docs/codebase-memory-octocode-comparison.md` |
| D4 | Verify upstream CBM v0.13.0 with checksum, cosign and gh offline attestations; record VirusTotal NOT PERFORMED without key and benchmarks upstream-only. | Operator approved point 5; no API key; do not overclaim. | `docs/cbm-upstream-verification.md` |
| D5 | Add permanent validator negative fixtures and killReason precedence tests; split per-file evidence; correct scenario order/counts. | Qwen4 rounds 4–5; prevents documentation-truth regressions and makes timeout/cap decision deterministic. | `test/validate-docs.test.ts`, `test/grace-code-memory.test.ts`, `src/grace-code-memory.ts` |
| D6 | Accept/defer: Linux-amd64 only for now; human/dynamic pentest and external adoption (Phase-6, 0 external users) deferred; residual setsid/query_graph/cache risks accepted with container/least-privilege guidance. | Operator decisions; honest limits; no auto-run/write/hooks. | Phase-11 operator-decisions; SECURITY/bridge; scorecard |
| D7 | Release v4.32.0 after human trust; keep static Qwen4 review not counted for `--require-independent`/Phase-6. | Trust is a human checkpoint; static cross-family review is not dynamic verification. | V-M/reviews/scorecard; release evidence |
| D8 | Release v4.32.1 with POSIX path normalization after v4.32.0 Windows CI fixture failure. | Dynamic CI caught a real cross-platform test issue; fix is test/reporting-only, no trust-command change. | scripts/validate-docs.ts; CHANGELOG 4.32.1; Windows CI |

## What was checked

- **Author-run:** 1147 tests / 52 files, coverage 91.36% functions / 86.63% lines; 43 adapter tests / 418 expects; 5 validate-docs tests / 57 expects; 150 direct suite (43+107); typecheck; lint 0/0; validators; Octocode comparison; upstream cosign/gh/checksum evidence; manual CBM smoke.
- **Qwen4 Max static cross-family review:** rounds 1–9 recorded; current verdict **pass** at round 9 (no code/security blocker; doc fixes applied); static-only. Qwen4 executed no commands. Not satisfying `--require-independent` or Phase-6.
- **Not performed:** human/dynamic independent review or pen-test; VirusTotal scan (no API key); independent benchmark replication; non-Linux OS/arch; external adoption; audit of upstream CBM daemon/network/query_graph internals.

## Accepted risks and limits

- CBM is an optional external tool (manual pinned install); MyGRACE never bundles it. Upstream quality/security, cache sensitivity, setsid descendants and query_graph read-only semantics remain upstream/operator risks; use container/least privilege and read-only DB copies where needed.
- Octocode 0.29.2 comparison is author-run single-host; exported-const symbol false negatives, misleading 5s/10s timeout text and affected-set `DECLARED_EDGE_UNUSED` behavior are documented follow-ups, not fixed here; upstream `.sha256` asset mismatch was documented.
- Qwen4 static review remains static; human review/pentest deferred to better times; adoption gap remains Phase-6.
