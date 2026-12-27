# Phase-12 review — threat model and scoped security audit

**Scope:** Phase-12/UC-023; Linux amd64; owner-approved scoped AI-assisted security audit of `src/` plus threat model/bridge; no target code executed; no human pentest.

## Verdict
- **Audit execution:** pass for the scoped method (read-only unit review + second check; Qwen4 Max, different family); **partial coverage** — cross-unit, dependency check/parsers, lifecycle, history, variant search, chain and six-phase sandbox reproduction were NOT run. Raw reports private under `.mygrace/security-audit/`.
- **Fix/validation:** all confirmed high findings fixed; 7 medium fixed, 1 medium accepted (upstream DNS/redirect); low/primitive/unclear fixes and accepted not-security items recorded. Tests 1189/53, coverage 91.48%/86.76%, typecheck/lint/validators green.
- **Independent verification:** AI-assisted static/read-only audit only (Qwen4 is a different family but not a human or dynamic verifier); **human pentest/dynamic independent verification and Phase-6 external adoption remain NOT PERFORMED**. Not counted for `--require-independent` or Phase-6.

## Findings and triage (sanitized)
| Area | Initial check | Resolution |
|---|---|---|
| Trust hash/review omits `<test-files>` argv (high/medium) | confirmed | Fixed: canonical declaration hash/display includes test-file entries/planned status; tests updated; panel observer synced; trust must be re-recorded. |
| MCP `mygrace_ci` exposed `allowCommands` (high) | confirmed | Fixed: removed from schema/mapping; unknown arg rejected; CLI-only override; tests. |
| Generated workflow mutable actions + unverified tarball (high) | confirmed | Fixed: full-SHA action pins + release SHA256SUMS verification before extraction; YAML/test validation. |
| Repository-relative integration bins probed (high) | confirmed | Fixed: config-relative bins refused as unverified (absolute/PATH/env operator bins only); tests. |
| Capsule runId traversal, context tags, guidance symlinks, trace/module PATH, impact VERIFICATION_REF, feature-map scenario, shard symlinks (medium/low/unclear) | confirmed/unclear | Fixed with grammar/containment/realpath checks + tests; `file show` accepted local-operator by design; root graph-index symlink residual noted. |
| Agent-Reach numeric IPv4 SSRF, radar/archify archive link entries, XML entity limits, lint-provider command echo/output cap (medium/low/primitive/refuted) | confirmed/primitive/unclear/refuted | Fixed with canonicalization/link-type checks/entity limits/fixed untrusted hints/explicit maxBuffer + tests. |
| Radar read-article DNS/redirect SSRF (medium) | confirmed | **Accepted residual:** authoritative fetch/connect is in external TrendRadar; MyGRACE would only add TOCTOU; use container/egress controls; documented. |
| Scaffold XML escaping/transactional/replacement (not-security) | not-security | Accepted; correctness/hygiene follow-ups. |
| Audit scope gaps | — | Cross-unit, dependency, lifecycle, history, variant, chain, six-phase not run; shallow clone; disclosed. |

## Artifacts
- Threat model: [`docs/security/threat-model.md`](../security/threat-model.md) (draft; owner should correct `(assumed)` facts).
- Bridge/attribution: [`docs/harness/security-audit-skill.md`](../harness/security-audit-skill.md); THIRD_PARTY_NOTICES; SECURITY/security-self-audit links.
- Raw audit (private, not committed): `.mygrace/security-audit/mygrace-audit-output2/{report.md,findings.json,baseline.json}` and planner/results/check dirs.
- Tests: 1189 pass / 53 files / 9746 expects; coverage 91.48% functions, 86.76% lines; typecheck; lint 0/0.
- No runtime dependency, CLI/MCP/trust surface addition, or auto-install; diff-review CI documented only, not active.
