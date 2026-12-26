# Phase-11 review — Qwen4 final review, Octocode comparison and upstream CBM evidence

**Scope:** Phase-11/UC-022; Linux-amd64; author-run evidence plus Qwen4 Max static cross-family review; no dynamic human verification.

## Verdict

- **Author-run evidence:** pass for the narrow claims (comparison/upstream reports honest, tests/validators green, no binary shipped).
- **Qwen4 Max static review:** rounds 1–7 recorded; current verdict **partial** at round 7 (no code/security blocker; documentation/provenance fixes made; round 8 requested). Static-only; not counted for `--require-independent` or Phase-6.
- **Dynamic independent review/pen-test:** **NOT PERFORMED** (deferred; no human pentester; Qwen4 static only).
- **External adoption:** **NOT PERFORMED** (Phase-6 gap; 0 external users).

## Findings and fixes

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R1 | medium | Architecture snapshot mixed 51/52 test files. | Fixed to 52; validator negative fixtures cover wrapped/Cyrillic/English count drift. |
| R2 | medium | MATURITY prematurely claimed Phase-11 frozen. | Corrected; Phase-11 is now closed/frozen; statement matches freeze. |
| R3 | medium | Scorecard row 5 attributed v4.32.0 numbers to old code head. | Attributed to v4.32.0/ebdae04; v4.31.0 historical numbers labelled. |
| R4 | low | Historical labels in R6/decisions/adoption/function-matrix. | Historical vs current separated; function-matrix footer v4.32.0. |
| R5 | low | Forward-dated round-5 record. | Rounds 5–7 appended verbatim before final wording; round 8 pending. |
| R6 | low | V-M-SUPPLY scenario-8 success evidence as counterexample; scenario order/evidence split; SECURITY list mismatch; packet stale; validator dedup/line mapping; count-class coverage. | Counterexample removed + note-6; scenario ordering/evidence split/counts fixed (150 direct); SECURITY lists all four; packet pinned ebdae04/v4.32.0; validator dedup/count-class follow-up documented. |

## Verification surface

- `test/validate-docs.test.ts` (5 tests / 53 expects): wrapped/stale/count negative fixtures + false-positive guard.
- `test/grace-code-memory.test.ts` (43 / 422): adapter, allowlist/spawn, timeout/output cap, classifyCodeMemoryOutcome precedence.
- Full suite 1147 tests / 52 files; coverage 91.36% functions / 86.63% lines; `validate:docs`, `validate:skills`, typecheck, lint 0/0; reports `docs/codebase-memory-octocode-comparison.md`, `docs/cbm-upstream-verification.md`.
- Octocode comparison: warm init ~1.1 s; MyGRACE impact 3.69 s vs CBM ~1 s; trace M-CODE-MEMORY 4/10 vs CBM 10/10; Octocode IaC unsupported vs CBM 48/51; keep both optional, no auto-wiring.
- Upstream: archive SHA-256 matches checksums/release API/SLSA subject; cosign v3.1.7 verify-blob archive+checksums Verified OK; gh 2.108.0 offline SLSA/SPDX exit 0; VirusTotal NOT PERFORMED; benchmarks upstream-only.

## Limits

Linux-amd64 only; human/dynamic pentest deferred; external adoption gap; CBM residual risks (setsid descendants, query_graph upstream semantics, cache sensitivity, no CBM audit log) accepted with container/least-privilege guidance; Octocode exported-const false negatives and timeout message are documented follow-ups; Qwen4 static review executed no commands and is not a security audit.
