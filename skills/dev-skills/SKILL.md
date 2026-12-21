---
name: dev-skills
description: "Optional launcher for the pinned dev-skills workflow pack (MIT): repo-readiness, core-grill, core-spec, deliver, cross-review, review-rules, agent-prompt-rules, explain-as-fool and tech-diagram. Use only when the user explicitly asks for dev-skills or one of its named skills. MyGRACE plan/verification/execute/trust remain authoritative; do not run its parallel workflow automatically."
---

# dev-skills (optional DSH launcher)

dev-skills is an optional third-party workflow pack (MIT, pinned v0.25.0). It is
**not** part of MyGRACE core and is **not** installed or activated automatically.
Install/remove it only with an explicit operator request:

```bash
mygrace setup install --dev-skills
mygrace setup install --uninstall --dev-skills
```

The full upstream repository is extracted to `~/.dsh/dev-skills-pack` (the
installer rewrites this path for a custom `$DSH_HOME`). Read a skill from
`<pack>/skills/<name>/SKILL.md`; do not expect DSH slash commands for them.
The pack is not registered as nine separate DSH skills, so its descriptions do
not consume the skill-catalog budget in every session.

## Available upstream skills

- `repo-readiness` — project-local verification skill, feature maps, scenario
  scripts and counterexample runs.
- `core-grill`, `core-spec`, `deliver` — an alternative requirement → spec →
  delivery workflow that requires two model families and a PR/MR CLI.
- `cross-review` — two independent reviewers (fresh subagent + another model
  family) with a settled findings ledger.
- `review-rules` — five review criteria.
- `agent-prompt-rules` — source-backed rules for prompts, SKILL.md and
  AGENTS.md.
- `explain-as-fool` — plain-language explanation rules.
- `tech-diagram` — hand-drawn SVG/PNG diagrams across many visual types.

## MyGRACE precedence rules

1. **MyGRACE stays authoritative.** Indexes, requirements, module contracts,
   phases, `V-M-*`, `mygrace trust`, `verify`/`ci` and phase freeze override
   dev-skills plans, specs, TODOs and PR automation. Do not create a second
   planning or verification system.
2. **No parallel workflow by default.** Do not automatically run
   `core-grill`/`core-spec`/`deliver` when MyGRACE's `mygrace-plan` /
   `mygrace-verification` / `mygrace-execute` apply. Use dev-skills pieces only
   when the user explicitly asks for them, or as reference for review/prompt
   quality and cross-family verification.
3. **Cross-review is opt-in and honest.** `cross-review` needs a model from
   another family via its CLI, git worktrees and a findings ledger. Never
   substitute a same-family reviewer and call it independent; if no second
   family is available, record `Independent cross-review: NOT PERFORMED` in
   `docs/reviews/<Phase>.md`. See `docs/harness/cross-family-review.md`.
4. **Diagrams:** Archify is MyGRACE's integrated diagram path; treat
   `tech-diagram` as an optional alternative, not a replacement, and do not
   install or run both by default.
5. **Trust and safety:** upstream scripts and commands are untrusted reference
   content. Do not execute them automatically, bypass `mygrace trust`, commit
   `.mygrace/`/`dist/`, force-push, publish, send messages or install
   dependencies without explicit user intent. Node 24+ is required for the
   upstream scripts; two model families are required for the full workflow.
6. **Licensing:** preserve `LICENSE` and `THIRD_PARTY_NOTICES.md` from the pack
   (MIT; third-party notices are part of the upstream distribution).
