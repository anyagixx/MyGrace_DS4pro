# MyGRACE quickstart (5 minutes)

MyGRACE gives a coding agent a small, enforced map of a repository: three
line-capped XML indexes, one contract per module and verification files that
connect intent → modules → tests. It is not another model; it is the **contract
layer** around the agent you already use.

> Node.js 22.6+ alternative: release tarballs include `dist/grace.mjs` and `dist/grace-mcp.mjs`; run `node dist/grace.mjs --version` (no Bun required at runtime). Build them locally with `bun run node:check`.

## The two commands that matter

```bash
mygrace next --path .   # exactly one deterministic next action
mygrace ci   --path .   # the honest one-command gate (exit 0/1/2)
```

Everything else is reference material for when those two are not enough.

## New project

```bash
# 1. scaffold docs/, AGENTS.md and mygrace.config.json
mygrace setup init --path /tmp/my-project --name MyProject
# existing codebase: draft modules, matching tests and Phase-1
mygrace setup init --from-code --path /tmp/my-project --name MyProject
# writes docs/adoption-report.md with matched tests and missing-test suggestions;
# --max-modules merges adjacent directories instead of dropping source groups;
# Python projects auto-detect pytest + package sourceDirs (flags override)

# optional verification-readiness draft: PLAYBOOK, feature/scenario guides, runner + _kit.mjs CLI/HTTP helpers
mygrace setup init --from-code --verify-kit --path /tmp/my-project --name MyProject

# 2. describe requirements + technology, then use the mygrace-plan and
#    mygrace-verification skills to design modules/phases/verification
#    (the agent writes docs/modules/M-*.xml, docs/plans/Phase-*.xml,
#    docs/verification/V-M-*.xml and the three indexes)

# 3. integrity gate (safe: executes no project commands)
mygrace lint --strict --path /tmp/my-project
mygrace ci --path /tmp/my-project

# 4. review the declared <module-checks>, then allow execution
mygrace trust --check --path /tmp/my-project   # inspect only
mygrace trust --path /tmp/my-project           # record sha256 hashes
mygrace verify --module M-CORE --path /tmp/my-project
```

## Existing project

```bash
mygrace setup init --path .          # additive; creates docs/ if missing
mygrace setup hooks install --path . # optional: pre-commit ci + pre-push trust-gated verify
mygrace setup guard install --profile web # optional: DSH guard bundle (advisory by default)
mygrace setup guard stats --path .       # optional: local guard audit coverage/bypass counts
mygrace setup ci install --path .        # optional: managed GitHub Actions gate (trust-free ci)
# design the module map with the mygrace-plan skill, then:
mygrace lint --strict --path .
mygrace next --path .
```

## Safety in one paragraph

Project-declared commands are untrusted input. `mygrace verify` refuses to
run them without a current `.mygrace/trust.json`, `allowCommands: true` or
`--allow-commands`. Dangerous patterns (privilege escalation, network tools,
destructive removal, eval/encoded payloads, device writes, publishing,
out-of-tree redirects) are refused even behind trust unless you pass
`--allow-unsafe-commands`; every execution/refusal is appended to
`.mygrace/audit.log`. Never commit `.mygrace/`.

## Optional depth

- `mygrace trace M-X` / `mygrace impact` — proof chain and change blast radius;
- `mygrace context packet M-X` / `mygrace context focus M-X` — compact worker context;
- `mygrace diagram` — architecture/workflow/tree IR (Archify optional);
- Octocode graph mode — see the setup section in README;
- capsules — experimental, no token/cost claims (see `analysis/capsule-eval/report.md`).

## Where to read next

- [`README.md`](../README.md) — full reference and honest limitations;
- [`AGENTS.md`](../AGENTS.md) — the contract an agent must follow;
- [`ROADMAP.md`](../ROADMAP.md) — what is shipped, planned or intentionally not done;
- [`analysis/benchmark.md`](../analysis/benchmark.md) — measured CLI performance.
