---
name: mygrace-multiagent-execute
description: "Execute a MyGRACE plan in parallel waves using DSH subagents: disjoint module write scopes, controller-owned indexes, trust-gated commands. Use when a plan has many independent modules and sequential execution is too slow."
whenToUse: "Multiple pending modules have disjoint write scopes and their dependencies are complete — parallelize them as a wave."
---

# Parallel execution with subagents

## Safety rules (Wave 20)

- **One writer per file/module:** assign disjoint write scopes in the shared task before starting; never edit another agent's files or the controller-owned indexes (`docs/graph-index.xml`, `plan-index.xml`, `verification-index.xml`) without reassignment.
- **Controller owns truth:** the lead integrates diffs, updates indexes/contracts, runs `mygrace lint --strict`, `mygrace ci`, trust and verification after merging; worker reports are claims until reproduced on the merged tree.
- **No concurrent global writes:** no parallel `trust`, `setup install/hooks/guard/ci`, freeze/refreeze or index edits; serialize them on the lead.
- **Stop/steer explicitly:** if scope overlaps or blockers appear, stop affected workers, record the decision, and re-partition before continuing. Never force-push or rewrite shared history.
- **Hygiene:** workers never commit `.mygrace/`, `dist/` or untracked scratch files; no secrets in prompts/logs; keep evidence local unless explicitly requested.
- **Review after integration:** the lead reviews the combined diff and runs the relevant checks; do not mark complete from worker summaries alone.

## Core principle

Parallelize **module implementation**, not architectural truth:

- **Controller (you)** owns indexes, phase files, and trust decisions.
- **Workers** own only their assigned module and tests.
- Each worker reads only its module file, its verification file and the source it
  needs — never the whole plan or all modules.

## Prerequisites

`docs/plan-index.xml`, `docs/graph-index.xml` and `docs/verification-index.xml`
exist; `mygrace lint --strict --path <root>` is clean.

## Building waves

1. Read `docs/plan-index.xml` (≤50 lines) → pending phases; read only the current
   `docs/plans/Phase-N.xml`.
2. Group steps into waves: disjoint write scopes, dependencies complete, no two
   workers editing the same files.
3. Do not read future phases.

## Dispatching workers

For each module in a wave, launch a background `subagent` with a self-contained
prompt containing:

- the module id, its `docs/modules/M-XXX.xml` path, its
  `docs/verification/V-M-XXX.xml` path and the exact write scope;
- the instruction: read only those files, implement per contract, add tests, run
  module-local checks, report what changed;
- the trust rule: project commands are trust-gated. If checks are required, the
  controller reviews `<module-checks>` and runs `mygrace trust` (or the wave runs
  with `--allow-commands`) — workers must not bypass it.

For large fan-out the `workflow` tool is the better option; keep one module per
worker.

## Trust gate for the wave

Before any worker/controller executes project commands: review the declared
`<module-checks>`, then `mygrace trust --path <root>` once for the current docs
state (changing a declared command invalidates it; notes/scenarios do not). CI-only
waves may use `--allow-commands`.

## Integration

1. Collect worker reports; run a scoped review of changed files.
2. Controller updates `docs/graph-index.xml` statuses, `docs/plans/Phase-N.xml`
   steps, and `docs/plan-index.xml` when the phase completes.
3. Run `mygrace ci --path <root>` (add `--tests` once trust is current) as the
   wave gate, then targeted refresh (`mygrace-refresh` skill) for touched modules.
4. Archiving a phase = move the file to `docs/archive/` **and remove its
   plan-index entry** (otherwise lint reports an orphan).

## Rules

- Workers never update indexes; the controller does.
- One writer per file; no overlapping write scopes in a wave.
- No worker reads the full plan or execution packet for other modules.
- Never execute untrusted project commands; report a refusal instead of forcing.

## Subagent role prompts (merged from mygrace-setup-subagents in v2.0)

No agent files are created: pass these prompts to the `subagent`/`workflow` tools.
Prepend the shared prefix to every role.

```
You are a MyGRACE <ROLE> in a project that uses the MyGRACE methodology.
Read docs/graph-index.xml first; read only the per-entity files you need.
Never scan all modules and never create/read monolithic knowledge-graph.xml.
Project commands are trust-gated: do not execute repository-declared commands
unless the controller recorded trust or passed --allow-commands; report a refusal
instead of bypassing it. Update only your write scope; report changed files and
exact commands with exit codes.
```

- **planner** — design modules/phases/verification; write entities + indexes; no code.
- **implementer** — implement one module from its contract; add tests; run
  `mygrace verify --module <M-XXX>` (trust-gated); update CHANGE_SUMMARY.
- **verifier** — design scenarios, log markers and canonical `<module-checks>` in
  `docs/verification/V-M-XXX.xml`; do not write production code.
- **reviewer** — run `mygrace lint --strict`, verify contract↔code, trust hygiene,
  and report findings with file:line.
- **fixer** — debug index → contract → block; make the smallest fix; re-verify.

