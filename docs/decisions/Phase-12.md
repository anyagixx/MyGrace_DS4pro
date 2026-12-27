# Phase-12 decisions — threat model and scoped security audit

**Phase:** 12 · **UC:** UC-023 · **Date:** 2026-12-27 · **Status:** closed (author-run scoped audit + Qwen4 static/read-only; human pentest/dynamic independent verification and adoption NOT PERFORMED)

## Context
Operator approved all security-audit proposals: write a threat model in the Cloudflare security-audit-skill format, add a bridge document, run a scoped audit of `src/`, and triage findings. The external skill is methodology only (pinned `ff8913c`, MIT); no runtime dependency, no vendored skill, no auto-install. Qwen4 Max (different family) reviewed read-only packets through a direct API wrapper without shell/write/network tools; target code was not executed.

## Decisions
| ID | Decision | Why | Evidence |
|---|---|---|---|
| D1 | Add `docs/security/threat-model.md` (owner-reviewable draft; assumed owner facts marked) and link from SECURITY/README/AGENTS. | Owners' guidance improves future reviews; no runtime effect. | `docs/security/threat-model.md`; SECURITY.md; THIRD_PARTY_NOTICES.md |
| D2 | Add `docs/harness/security-audit-skill.md` with pinned source/commit, MIT attribution, read-only/no-exec method, container/credential rules, and that AI findings are leads not V-M/trust evidence. | Preserve usefulness without dependency or overclaim. | bridge doc; AGENTS.md |
| D3 | Run scoped `src/` audit (15 units/39 files) via skill planner/merge scripts + Qwen4 Max direct read-only wrapper; second check; raw reports private in `.mygrace/security-audit/`. | Real different-family review; keep unfixed exploit details out of public repo. | private raw report; Phase-12 review; V-M-CI |
| D4 | Fix all confirmed high findings: trust hashing/display includes `<test-files>`/planned status; MCP `mygrace_ci` no `allowCommands`; generated workflow full-SHA pins + SHA256SUMS verification; repo-relative integration bins refused. | Actual trust-boundary/CI risks; preserve CLI-only overrides. | src/grace-test.ts, grace-mcp-commands.ts, grace-install.ts, grace-integrations.ts; tests |
| D5 | Fix confirmed medium/low path/archive/SSRF/parser issues: capsule runId, context tags, guidance symlinks, trace/impact/lint paths, radar/archify archive link entries, Agent-Reach numeric IPv4, XML entity limits, lint-provider hints/output cap. | Defense-in-depth and clear boundary crossings; testable without network. | src changes + tests; Phase-12 review |
| D6 | Accept residual findings: radar read-article DNS/redirect SSRF (external TrendRadar fetcher; no DNS/connect control in MyGRACE), `file show` arbitrary local path (documented local-operator capability; MCP relative-path gap noted), shard root-index symlink pre-existing pattern, scaffold XML escaping/transactional/replacement not-security. | Cannot fix authoritative layer without upstream/egress; local operator already has file access; record honestly. | Phase-12 review; threat model N1/N5 |
| D7 | Do not activate diff-review CI without a validated harness/model credential; document optional workflow and security requirements only. | DSH not in skill's tested harnesses; no model credential configured; avoid a nonfunctional/unsafe CI gate. | bridge doc; Phase-12 review |
| D8 | Do not claim human pentest, dynamic independent verification, or Phase-6 closure; Qwen4 audit remains AI-assisted static/read-only. | Honesty; Phase-6 external-only gate remains. | reviews; scorecard; adoption |

## What was checked
- Scoped unit review + second check (Qwen4 Max, different family, read-only; no target execution): 23 initial candidates → 16 confirmed, 1 primitive, 1 refuted, 3 not-security, 2 unclear; 4 high, 8 medium, 6 low categories in the final report. Raw report private.
- Not run: cross-unit, dependency check/parsers, lifecycle, history lens, variant search, chain step, six-phase sandbox reproduction (partial scoped audit; shallow clone history noted).
- Author tests: 1189 tests / 53 files, 9746 expects, coverage 91.48% functions / 86.76% lines; typecheck; lint/validators.
- Triage: 4 high fixed; 7 medium fixed; 1 medium accepted (upstream DNS/redirect); 4 low confirmed fixed; 1 low accepted local-operator; 1 primitive fixed; 1 refuted (provider output cap added anyway); 2 unclear fixed; 2 not-security accepted.

## Accepted risks
- TrendRadar read-article hostname DNS/redirect SSRF conditional on upstream fetcher; use container/egress controls; no DNS resolution in MyGRACE.
- `inspect file show` arbitrary local path is documented local-operator behavior ("absolute paths win"); MCP relative-path gap remains a follow-up.
- Root `docs/graph-index.xml` symlink read is pre-existing; shard targets are now realpath-contained.
- Scaffold XML escaping/transactional writes/replacement patterns are correctness/not-security findings; optional hygiene follow-ups.
- AI audit is not human review, not dynamic verification, not adoption; Phase-6 remains pending; no raw exploit details committed.
