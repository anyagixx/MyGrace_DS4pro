# Security-audit-skill bridge (optional, methodology only)

**Status:** optional external methodology; not a MyGRACE runtime dependency and not
auto-installed. Adopted from Cloudflare's
[`security-audit-skill`](https://github.com/cloudflare/security-audit-skill)
(MIT, pinned in this pilot at commit `ff8913c`), with the Cloudflare MIT notice
in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

## What it is

A coding-agent skill (not a standalone scanner) for reading a codebase and
reporting security defects with a trust-boundary path, second check, and
machine-readable findings. It offers unit review, diff review, threat-model
drafting, and a six-phase sandboxed audit. It has zero-dependency Node scripts
for planning/merging/gating; the reviewer is an AI agent.

## How MyGRACE uses it

- **Threat model:** [`docs/security/threat-model.md`](../security/threat-model.md)
  is in the skill's `THREAT-MODEL.md` format. Facts marked `(assumed)` require
  owner confirmation before being treated as final guidance.
- **Scoped audit:** `advise.cjs` and `plan-units.cjs` plan the units; review
  packets embed the unit files. The Phase-12 pilot runs the scoped `src/` review
  with Qwen4 Max through a direct read-only API wrapper (no shell/write/network
  tools exposed to the reviewer), then merges and applies the second check where
  feasible. Raw reports/findings stay under `.mygrace/security-audit/`
  (gitignored) because they may list unfixed defects.
- **Diff review:** documented as an optional future CI workflow. It is **not**
  active in MyGRACE CI: no validated harness/model credential is configured, and
  the skill's official tested harnesses do not include DeepSeek Harness. Do not
  activate it on untrusted/forks PRs without a read-only reviewer job, pinned
  skill copy, threat model, separate comment job and model credential review.
- **Methodology/checklists:** attack classes in the skill (AI/LLM, supply chain,
  data isolation, resource exhaustion, local IPC, etc.) can inform
  `SECURITY.md`, `docs/security-self-audit.md` and `mygrace-reviewer`; no code or
  prompt is vendored into the product.

## Security rules

- Audit units/diff reviews are **read-only** and execute no target code; the
  six-phase reproduction needs a separate OS-enforced sandbox.
- Use a disposable container/VM for the agent session when reading untrusted
  repositories; never mount the host home/credentials; give the reviewer only
  the model credential and read-only tools.
- AI findings are **leads**, not proof, never V-M/trust evidence and never an
  independent human review. Qwen4 (qwen family) is a different family from
  DeepSeek but this remains a static/read-only AI audit; human pentest/dynamic
  independent verification and external adoption remain NOT PERFORMED.
- Do not commit raw findings with unfixed exploit details to this public repo.
- No auto-install, no core dependency, no CLI/MCP/trust change.

## License

The external skill is MIT-licensed by Cloudflare, Inc. The threat model format
and methodology are adapted with attribution; MyGRACE does not redistribute the
skill directory as a runtime asset.
