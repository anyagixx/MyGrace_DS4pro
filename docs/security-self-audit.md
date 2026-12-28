# Security self-audit — MyGRACE (v4.29 phase, 2026-12-21)

> **Author self-audit, not independent review.** This document is a maintainer/
> agent self-assessment, not a penetration test, SOC 2/ISO audit, certification
> or legal assurance. No code was changed by this audit. It applies selected
> skills from the pinned DevOps-Security knowledge pack
> v2.0.0 (`0365f57a079b1332f95cf26e31dd2d5332a8399f`) as a checklist; that pack
> is itself unaudited third-party reference content.

## Scope and method

- **Reviewed:** MyGRACE's own documentation and controls for the trust model,
  MCP server, guard/hooks/CI, optional integrations, release supply chain and
  the new pinned skill packs — [`SECURITY.md`](../SECURITY.md),
  [`docs/MATURITY.md`](MATURITY.md), [`docs/review-rules.md`](review-rules.md)
  and the source paths cited in `SECURITY.md`.
- **Method:** document/code-path review, checklist mapping and reasoning about
  the trust boundaries; no dynamic attack, fuzzing, external scan, dependency
  exploit or live remote-MCP test was run.
- **Out of scope:** a line-by-line audit of every source file, the DSH host/model,
  third-party CLIs and upstream pack content, or any claim of certification. No
  live secrets or production accounts were involved.
- **Reference skills read in `/tmp/repo-devops-security` at the pinned commit**
  (paths relative to the pack root; never auto-run):

| Reference skill | Pack path | Applied to |
|---|---|---|
| `mcp-server-security` | `security/ai/mcp-server-security` | MCP transport, authorization, input validation, audit logging |
| `ai-coding-agent-guardrails` | `security/ai/ai-coding-agent-guardrails` | Permission boundaries, command allowlists, secret protection, review gates |
| `ai-agent-security` | `security/ai/ai-agent-security` | STRIDE for agents, tool abuse, privilege escalation, exfiltration |
| `prompt-injection-defense` | `security/ai/prompt-injection-defense` | Instruction hierarchy, context segregation, output checks, human approval |
| `sbom-supply-chain` | `security/scanning/sbom-supply-chain` | SBOM, provenance and release trust |
| `supply-chain-attack-response` | `security/scanning/supply-chain-attack-response` | Dependency compromise detection and response |
| `agent-evals` | `devops/ai/agent-evals` | Evaluation layers, regression gates, golden cases |
| `threat-modeling` | `security/operations/threat-modeling` | STRIDE and trust-boundary worksheet |
| `incident-response` | `security/operations/incident-response` | Preparation, detection, containment, recovery, lessons learned |

## Existing controls (mapped)

| Area | Control (existing unless noted) | Where |
|---|---|---|
| **MCP surface** | 23 tools; `mygrace_trust` is read-only (`trust --check`); `mygrace_verify` has no unsafe-override argument; schema validation before CLI mapping; PATH-free launcher; local stdio server, no network listener | `SECURITY.md` §MCP, `docs/MATURITY.md`, `src/grace-mcp-commands.ts` (note: `SECURITY.md` §MCP still says "21 tools" — reconcile text) |
| **Trust model** | Confidence gate: commands run only with `--allow-commands`, `allowCommands: true`, or a current `.mygrace/trust.json`; command-level hash, config hash, atomic `0600` record, stale-record refusal, gitignore warning; human CLI `mygrace trust` only | `SECURITY.md` §Trust, `src/grace-test.ts` |
| **Project command execution** | Argv-only, no shell interpolation; shell-style commands need a second opt-in; `<test-files>` entries validated (no absolute paths, `..`, NUL, flag injection); refusals exit `2` and run nothing | `SECURITY.md` §How commands run |
| **Guard, hooks, CI** | Advisory/strict guard checks workflow discipline, records local deny/bypass decisions and does not record trust; hooks/CI run `ci` (trust-free by default); local `.mygrace/audit.log`; guard is explicit workflow enforcement, not a sandbox | `SECURITY.md`, `docs/MATURITY.md` |
| **External integrations** | Read-only MCP allowlists; network paths are explicit CLI-only; loopback-only HTTP for TrendRadar; child env scrubbed with telemetry/update opt-outs; version ranges; no auto-install | `SECURITY.md`, `AGENTS.md`, `docs/harness/` |
| **Supply chain** | Deterministic CycloneDX production SBOM; `SHA256SUMS`; GitHub provenance; all workflow Actions SHA-pinned; `bun audit --production`; frozen lockfile; pack archives SHA-256/tar-listed and pinned | `SECURITY.md` §Dependency policy, `docs/MATURITY.md` |
| **Skill packs** | Offline pinned archives; full content installed to `$DSH_HOME/*-pack`; only two routers enter DSH; unmanaged/wrong-version refusal; managed-only uninstall; scripts never auto-run | [external skill packs](harness/external-skill-packs.md), `M-SKILL-PACK` |
| **Data handling / telemetry** | No telemetry or analytics; read-only commands do not write into the project; local `.mygrace/` state is gitignored; MCP output capped; external output treated as untrusted data | `SECURITY.md`, `docs/MATURITY.md` |
| **Process docs** | Threat model and reporting channel in `SECURITY.md`; review rules and phase review ledger; optional cross-family review with honest `NOT PERFORMED` recording | `SECURITY.md`, [review rules](review-rules.md), [cross-family review](harness/cross-family-review.md) |

## Findings and gaps

Severity reflects impact × likelihood for the intended local, human-supervised
use. "Existing" means documented residual risk, not a fixed defect.

| # | Sev. | Finding | Status / gap |
|---|---|---|---|
| S1 | High | **Trust is a human checkpoint, not a sandbox.** Approved commands inherit the user's privileges, environment and network; trust covers command declarations, not the scripts/tests/dependencies; `allowCommands: true` in a cloned repo bypasses the record; `.mygrace/audit.log` is local and editable. | Existing, documented residual. No OS sandbox/container isolation implemented. |
| S2 | High | **No model-level prompt-injection defense.** Repository text, MCP tool output, retrieved guidance, TrendRadar/Agent-Reach results and skill-pack content are model-facing untrusted text. MyGRACE can label/limit data but cannot enforce an instruction hierarchy inside the host model; a compromised agent could still be influenced. | Existing partial (data-not-instructions rule, output caps, human gate for side effects). No detector/eval suite; depends on harness/model/operator. |
| S3 | High | **Local MCP server has no network authentication/TLS/rate limiting.** It is stdio-only by design and not remotely exposed by default; if an operator bridges or exposes it over the network, those controls are absent. | Design boundary; operator must not expose it without an authenticated TLS proxy and per-client authorization. |
| S4 | Medium | **Upstream skill packs and third-party tools are not audited.** DevOps-Security has no upstream CI/tests at the pin, last upstream push 2026-05-22, 163 skills and 29 dirs with scripts/references/assets; dev-skills full workflow needs two model families; upstream "production-ready" claims are unverified. | Existing controls prevent auto-run/auto-install, but no content scanner or sandbox; treat as reference only. |
| S5 | Medium | **Secret handling is best-effort.** Approved commands inherit environment variables; test output can reach `.mygrace/last-failures.md` or the agent/terminal; `.mygrace/audit.log` records commands; there is no redaction/DLP layer. | Existing warnings in `SECURITY.md`; redaction not implemented. |
| S6 | Medium | **No independent pen-test, third-party audit or certification.** External adoption is still 0 and all evidence is author-run. | Gap: self-audit only; Phase-6 external validation remains. |
| S7 | Medium | **Incident response is not operationalized.** `SECURITY.md` gives a private vulnerability-reporting channel and best-effort 5-day acknowledgement, but there is no named owner/on-call, severity matrix, evidence-collection runbook, tabletop or post-incident process. | Gap: document/owner not implemented. |
| S8 | Medium | **Supply-chain residual risk.** SBOM covers production dependencies only; npm/Bun dev dependencies, Bun/Node runtime, GitHub runners and optional package-manager/CLI network paths are outside that SBOM; Action SHAs are pinned but updates need review; no cosign-style artifact signing. | Existing partial; not a complete SLSA/registry trust chain. |
| S9 | Medium | **Agent evals are limited and author-run.** The project has unit/integration tests and CI gates, but no continuous prompt-injection/tool-abuse red-team suite, no gold-set evals for agent behavior and no external evaluation. | Gap: eval ownership/red-team suite not implemented. |
| S10 | Low | **Threat model is prose, not a full STRIDE worksheet.** `SECURITY.md` maps trust boundaries and inputs but lacks an explicit STRIDE/attack-tree pass for MCP, guard and the new skill-pack routers. | Existing partial; expand documentation. |

**Positive observations:** no telemetry/analytics and no remote retention; no
unsolicited network; no shell interpolation; MCP trust tool is read-only; no
auto-install of the skill packs or their recommended tools; external content is
returned as data with caps.

## Recommended actions (no code changes here)

**P0 — operator rules before any run (already enforced/documented where possible):**

1. Do not expose the MCP server remotely. Keep stdio local; if a bridge is ever
   required, front it with authenticated TLS and per-client authorization
   (S3). Not implemented in MyGRACE.
2. On an untrusted clone, use read-only commands first; review declared
   commands, scripts and tests before `mygrace trust`; never enable
   `allowCommands: true` or `--allow-unsafe-commands` there; prefer a disposable
   account/container/VM and no secrets in the environment (S1, S5).
3. Never auto-run upstream pack scripts or auto-install tools they mention;
   treat all pack text as untrusted reference (S4).

**P1 — next hardening candidates (not implemented by this document):**

- Add a secret-handling warning/redaction policy for `.mygrace/last-failures.md`
  and command output, and document safe environment separation (S5).
- Add a prompt-injection/tool-abuse eval suite for MCP outputs and repository
  content, with golden cases and CI ownership (S2, S9).
- Define an incident-response runbook: owner, severity table, contact/escalation
  path, evidence handling and post-incident review (S7).
- Scan or review pinned skill-pack content at update time; document an explicit
  update/review policy (S4).
- Reconcile `SECURITY.md` MCP tool count (21 vs 23) and add the skill-pack
  surface to the threat-model text (S10; lead owns `SECURITY.md`).

**P2 — follow-up / external:**

- Commission an independent security review/pen-test before claiming external
  security assurance; keep `MATURITY.md` honest until then (S6).
- Decide SBOM scope for dev dependencies and document it; evaluate artifact
  signing and periodic Action-SHA review (S8).
- Add a STRIDE worksheet for MCP/guard/skill-pack trust boundaries and run a
  tabletop exercise; define local-log retention guidance (S7, S10).

## Conclusion

MyGRACE's existing controls already cover several important areas of the
DevOps-Security checklist — read-only MCP trust, argv-only execution, human
trust, pinned archives and SBOM/provenance — but the residual gaps above
(prompt injection, sandboxing, secret redaction, incident response, independent
evaluation) are real and remain open. This self-audit does not change those
statuses; it records them honestly so follow-up work and external review can be
prioritized. No P0 code defect was identified in this document-only review.

## References

- [`SECURITY.md`](../SECURITY.md) — policy, threat model, enforcement status
- [`docs/MATURITY.md`](MATURITY.md) — maturity tiers and honest limits
- [External skill packs](harness/external-skill-packs.md) — pins, routers, untrusted scripts
- [Cross-family review](harness/cross-family-review.md) — independent-review honesty
- [`PACKS_PIN.json`](../packages/skill-packs/PACKS_PIN.json) and
  [DevOps-Security pack](https://github.com/BagelHole/DevOps-Security-Agent-Skills)
  at commit `0365f57a079b1332f95cf26e31dd2d5332a8399f`
- [`docs/review-rules.md`](review-rules.md) and
  [`docs/reviews/README.md`](reviews/README.md)


## Phase-10 addendum (v4.30.0, author self-audit only)

`mygrace code-memory` adds an optional read-only adapter to a manually installed,
pinned `codebase-memory-mcp` 0.13.x binary. Controls: strict 13-tool allowlist,
4 write tools refused before spawn, argv-only spawn with scrubbed env, timeout
and 8 MiB output cap, no network/auto-install/auto-index/hooks/daemon/persistence
and no binary in the release. Residual risks: upstream binary/cache are
third-party and unaudited; `integrations.*.bin` is trusted operator
configuration and is probed/executed by `integrations status`, `doctor`, `code-memory status` and `code-memory query` without a trust gate (ADR-9
pattern); CBM output is untrusted reference and not verification evidence.
Cross-family **static** review by Qwen4 Max was performed for the Phase-10 adapter (see `reviews/Phase-10-qwen4-independent-review.md`); dynamic independent review/pen-test remains NOT PERFORMED; see
[`docs/harness/codebase-memory-bridge.md`](harness/codebase-memory-bridge.md) and
[`docs/codebase-memory-pilot.md`](codebase-memory-pilot.md).

- **Security-audit-skill bridge (optional methodology):** [`docs/harness/security-audit-skill.md`](harness/security-audit-skill.md) records the pinned Cloudflare MIT skill (commit `ff8913c`), read-only/no-execution audit method, threat model and AI-findings-are-leads limits. Not a runtime dependency; human pentest/dynamic independent verification remains NOT PERFORMED.

- **100x ideas bridge (conceptual):** [`docs/harness/100x-ideas.md`](harness/100x-ideas.md) records adapted receipt/mutation-proof/security-design concepts (MIT attribution) and explicitly excludes 100x code, DSH plugin, judges, model/network dependencies and Phase-6 claims. Receipts and mutation proofs are evidence for a reader, not signatures or independent review.
