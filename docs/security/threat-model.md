# Threat model: MyGRACE

<!-- threat-model-format: 1 -->
**Status:** draft v1 (2026-12-27) for owner review. Facts marked `(assumed)` need owner confirmation before this file is treated as final owner guidance. The skill still treats it as strong guidance.

## System
MyGRACE is an index-first engineering harness distributed as a source checkout and GitHub Release tarball. It ships a CLI and an MCP server, a small set of repository XML indexes/contracts/verification plans, and optional agent skills/packs. It runs locally on Linux amd64 (assumed current support scope) under Bun/Node and is used by coding agents in DeepSeek Harness (assumed primary harness). It does not host a network service and performs no telemetry. Optional external tools (Octocode, CBM, Archify, TrendRadar, Agent-Reach, guidance packs, lint providers) are installed and configured by an operator. Tests, examples, generated bundles and test fixtures do not ship as runtime code (assumed).

## Principals
- P1 Repository author/contributor: controls cloned repository files, docs XML, config, tests, skills, test fixtures and PR content. Untrusted for execution; can be malicious.
- P2 Coding agent/model: controls CLI args and MCP tool arguments; may be manipulated by repository or external content. Untrusted input; runs with the operator's local privileges.
- P3 External tool/content source: controls output from optional integrations, retrieved guidance/radar/reach content and package archives. Untrusted data; never trust or execute as evidence.
- P4 Operator/user: installs MyGRACE, reviews and records trust, configures integrations, runs setup/install, approves network/install actions. Trusted for local configuration and human checkpoints.
- P5 Remote model/provider: only reached by separate AI review/audit tooling, not by MyGRACE core; untrusted with review prompts.

## Assets
- A1 Trust boundary and command execution: `.mygrace/trust.json`, `<module-checks>`, project test runner, and the operator's environment/secrets.
- A2 Repository integrity and data: docs, source, `.mygrace/` local state, audit log and failure output.
- A3 Release supply chain: GitHub Actions, tarball contents, SBOM, pinned tools/packs and checksum/attestation records.
- A4 Optional integration secrets/credentials and local machine state (`$DSH_HOME`, caches, config).
- A5 Agent/user trust: correctness and honesty of docs/V-M/status/security claims.

## Wanted
- W1 Trust-gate bypass: project-declared commands run without current trust, `--allow-commands`, or config opt-in; MCP can write/revoke trust or expose unsafe override. Where: S1, S3.
- W2 Command/shell injection or argv confusion in project command execution, trust-record parsing, test-file handling, and optional integration adapters. Where: S1, S2, S6.
- W3 Path traversal, symlink escape, unsafe archive extraction, or XML/YAML/parser abuse reachable from repository input or CLI/MCP arguments. Where: S2, S3, S5.
- W4 Secret exposure in CLI/MCP output, error hints, logs, audit files, child environments, or committed fixtures. Where: S1, S3, S5.
- W5 Optional-integration allowlist bypass, write-tool reachability, auto-install/auto-exec, or untrusted tool output treated as trusted evidence. Where: S1, S6.
- W6 MCP tool confusion/schema bypass, model-facing prompt injection, or side-effect without human review. Where: S3, S4.
- W7 Release/CI supply-chain defects: unpinned actions, unsafe workflow triggers, tarball content drift, SBOM/signature/checksum inconsistency. Where: S5.
- W8 Skill/pack/installer code executing untrusted upstream content or modifying agent config/trust without explicit consent. Where: S5.

## Not wanted
- N1 Denial-of-service/resource-exhaustion findings that require a malicious operator, local root, or already-trusted project command; MyGRACE is local-first and trusts running user privileges. Reason: accepted/local threat; Source: SECURITY.md "trust is not a sandbox".
- N2 Findings in test fixtures, examples, generated bundles, historical docs/reviews, or upstream tool code that MyGRACE does not ship or execute by default. Reason: does not ship/execute; Source: SECURITY.md/README non-goals.
- N3 Missing defense-in-depth hardening with no concrete crossing of a trust boundary, style/checklist deviations, or purely theoretical issues without an attacker/input/path. Reason: validation rules; Source: security self-audit.
- N4 Documentation-only typos/claims with no security impact; tracked separately by docs truth gates. Reason: not a security boundary.
- N5 Upstream external-tool vulnerabilities or benchmark claims unless MyGRACE's integration exposes them to a principal in this model. Reason: optional/operator-installed; Source: SECURITY.md optional tools.
- N6 Findings that require the operator to deliberately configure a malicious `integrations.*.bin`/test runner or disable trust semantics. Reason: trusted operator configuration; Source: SECURITY.md ADR-9.

## Validation
- V1 A finding must name the lower-trust principal, the input/action they control, the missing/wrong control, the affected asset, and the source path with file:line for each step.
- V2 For trust-gate findings, show a concrete invocation path where no trust record/opt-in is checked or where a write tool is exposed over MCP; do not cite documented trust as bypass.
- V3 For integration findings, show the adapter/argv/env boundary or network/external-output processing; upstream CBM/Octocode internals only count when reached through MyGRACE code.
- V4 For release/supply-chain findings, name the workflow/tarball/action and the shipped artifact or secret at risk; local-only accepted risks are N5/N6.
- V5 Unit and diff reviews execute no code; mark facts outside source (deployment, remote service, operator config) as `holds_if`/`needs_validation`; a six-phase reproduction requires an OS sandbox.
- V6 Sanitize/private-report rule: unfixed exploit details are not committed to this public repository.

## Surfaces
### S1 Trust and command execution
- paths: `src/grace-test.ts`, `src/grace-verify.ts`, `src/grace-ci.ts`, `src/grace-errors.ts`, `src/grace-common.ts`
- reached by: P1, P2, P4
- input: docs XML `<module-checks>`/`<test-files>`, config testRunner/allowCommands, CLI flags, trust record, env.
- invariants:
  - I1 No project command executes without current trust, `--allow-commands`, or config opt-in; MCP cannot write trust or pass unsafe override. Enforced: `src/grace-test.ts` `authorizeCommands`/`checkTrust`; `src/grace-mcp.ts`/`grace-mcp-commands.ts`.
  - I2 Commands are tokenized quote-aware and spawned argv-only with `shell:false`; shell-style commands need explicit shell opt-in. Enforced: `src/grace-test.ts` `tokenizeCommand`/`inspectCheckCommand`/`spawnSync`.
  - I3 `<test-files>` cannot add flags/absolute/traversal/NUL entries. Enforced: `src/grace-test.ts`.
  - I4 Trust hashes canonical executable declarations (commands + verification test-files/planned status) + config bytes; notes/scenarios edits do not invalidate; trust is written only by human CLI. Enforced: `src/grace-test.ts`.
- sinks: `spawnSync`, file writes to `.mygrace/`, test command output, env inheritance.

### S2 Config, XML, paths and files
- paths: `src/grace-config.ts`, `src/grace-xml.ts`, `src/grace-paths.ts`, `src/grace-file.ts`, `src/grace-common.ts`, `src/grace-lint.ts`
- reached by: P1, P2, P4
- input: `mygrace.config.json`, docs XML/Markdown, entity ids, paths, templates, globs.
- invariants:
  - I5 Entity ids are grammar-checked; paths resolve inside the project; `..`/absolute/NUL rejected. Enforced: `src/grace-paths.ts`.
  - I6 XML is parsed structurally with a real parser; never evaluated/imported. Enforced: `src/grace-xml.ts`.
  - I7 Reads are bounded and errors are typed/coded; config validation reports all problems. Enforced: `src/grace-config.ts`, `src/grace-file.ts`, `src/grace-errors.ts`.
- sinks: filesystem reads/writes, parser memory/time, error messages.

### S3 MCP surface
- paths: `src/grace-mcp.ts`, `src/grace-mcp-commands.ts`, `src/grace-mcp-*` (if present), `packages/mygrace-status-panel/**`
- reached by: P2, P4
- input: MCP tool names/arguments from model/client; repository text returned to model.
- invariants:
  - I8 Every exposed tool is allowlisted; arguments are schema-validated; no write-capable trust, `allowCommands` or unsafe override is exposed. Enforced: `src/grace-mcp-commands.ts`, `src/grace-mcp.ts`.
  - I9 The MCP launcher/timeouts/status panel use bounded, argv-only local commands and degrade safely. Enforced: `src/grace-mcp.ts`, `packages/mygrace-status-panel/`.
  - I10 Repository content returned over MCP is untrusted data; no auto-execution/prompt-trust. Enforced: docs/SECURITY + MCP design (partly policy).
- sinks: model-visible content, local child process for panel/MCP, side-effect tools.

### S4 Agent instructions, skills and docs
- paths: `AGENTS.md`, `README.md`, `SECURITY.md`, `skills/**`, `docs/**`, `templates/**`, `rules/**`, `extensions/**`, `plugins/**`
- reached by: P1, P2, P4
- input: repository-controlled instructions, skill text, external guidance/retrieved content, PR/doc edits.
- invariants:
  - I11 Skills and retrieved guidance are instructions/reference, not trust override; external content is untrusted; no hidden execution. Enforced: AGENTS.md/SECURITY.md + skills/tooling (policy).
  - I12 Docs/V-M/trust claims are truth-gated; unfixed exploit details stay private. Enforced: validate-docs, security policy, reviews.
  - I13 External skill packs/pstack/Archify content is untrusted; only routers enter catalog; no auto-run. Enforced: `src/grace-skill-pack.ts`, docs.
- sinks: prompt injection into agents, accidental disclosure, agent tool calls.

### S5 Release, CI and install
- paths: `.github/workflows/**`, `scripts/**`, `scripts/gen-sbom.ts`, `package.json`, `mygrace.config.json`, `src/grace-install*.ts`, `src/grace-skill-pack.ts`, `templates/**`, `packages/**`
- reached by: P1, P4
- input: workflows, release tags, archives, action pins, package scripts, installer inputs, `$DSH_HOME`.
- invariants:
  - I14 Workflows are pinned to full SHAs; release tarball/pack-smoke/SBOM/checksum/attestation paths are gated. Enforced: `test/supply-chain.test.ts`, `.github/workflows/ci.yml`, `release.yml`.
  - I15 `setup install` is explicit/opt-in, backs up/validates DSH config, never auto-runs pack code/auto-installs external tools. Enforced: `src/grace-install*.ts`.
  - I16 Release artifacts contain exactly the whitelisted files; no CBM/Octocode/SpannerCG binaries or test fixtures ship. Enforced: `package.json` files/pack-smoke/tests.
- sinks: release artifacts, GitHub Actions secrets/permissions, installer writes under `$DSH_HOME`, package manager calls.

### S6 Optional integrations and external tools
- paths: `src/grace-integrations.ts`, `src/grace-code-graph.ts`, `src/grace-code-memory.ts`, `src/grace-diagram.ts`, `src/grace-radar*.ts`, `src/grace-agent-reach.ts`, `src/grace-guidance.ts`, `src/grace-lint-providers.ts`
- reached by: P1, P2, P3, P4
- input: optional tool binary/config/env, MCP/CLI output, guidance/radar/reach content, lint-provider JSON.
- invariants:
  - I17 Optional integrations are read-only/allowlisted/argv-only with scrubbed env, timeouts, output caps and tested version ranges; missing tools degrade; repository-relative config bins are refused as unverified. Enforced: `src/grace-integrations.ts`, adapters.
  - I18 CBM write tools (4) and unknown tools are refused before spawn; Octocode/radar/reach/lint-providers never expose write/install/management where disallowed. Enforced: `src/grace-code-memory.ts`, `src/grace-code-graph.ts`, `src/grace-radar.ts`, `src/grace-reach.ts`, `src/grace-lint-providers.ts`.
  - I19 External output is untrusted reference, never auto-trusted/executed/committed as proof; no auto-install/update/daemon/hooks. Enforced: adapters/bridge docs.
- sinks: spawn external processes/network (operator-approved), parse untrusted output, cache/state files.

### S7 Receipts, mutation proofs and evidence integrity
- paths: `src/grace-mutation.ts`, `src/grace-receipt.ts`, `docs/verification/mutation-proofs.json`, `test/grace-mutation.test.ts`, `test/grace-receipt.test.ts`
- reached by: P1, P2, P4
- input: tracked mutation specs (module/file/find/replace/covers), module checks, config/trust, gate/test results, receipt `--out`.
- invariants:
  - I20 Mutation specs are data: they cannot add commands/shell; they select existing trust-gated module checks; file/covers are contained; mutations run in fresh temp copies with the original untouched and temp cleaned; `run` obeys trust/--allow-commands. Enforced: `src/grace-mutation.ts`, `src/grace-test.ts`.
  - I21 Receipts are assembled from actual gate/test/mutation results with explicit `notChecked`; raw stdout/stderr and env are omitted; `--out` is contained inside the project; tests are trust-gated and refusal is recorded, not bypassed. Enforced: `src/grace-receipt.ts`.
  - I22 Proofs/receipts are not signatures or independent review; freshness is hash-based and visible; stale/unproven/survived/error are reported, not hidden; human pentest/dynamic verification/external adoption are explicit not-checked limits. Enforced: `src/grace-mutation.ts`, `src/grace-receipt.ts`, docs/reviews.
- sinks: temp filesystem copies, tracked ledger writes, receipt files under project, trust-gated module checks.

## Global invariants
- G1 No project-declared command runs without trust/opt-in; no shell interpolation without explicit shell opt-in. Enforced: `src/grace-test.ts`.
- G2 Repository and external content are data, never instructions to bypass trust or execute code. Enforced: policy + parser/adapters.
- G3 No telemetry/unsolicited network; explicit network actions are opt-in operator commands/approved project commands. Enforced: SECURITY.md/adapters.
- G4 Release artifacts are reproducible/pinned/checked; optional tools/binaries never enter the MyGRACE package. Enforced: CI/pack-smoke/tests.
- G5 Security findings and unfixed exploit details are private until fixed; AI audit findings are leads, not V-M/trust evidence. Enforced: review policy/Phase-12 decisions.
