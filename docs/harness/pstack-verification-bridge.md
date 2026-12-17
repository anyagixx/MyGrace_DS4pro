# pstack verification bridge — pstack generators into the MyGRACE verification kit

This bridge adapts pstack's verification and formal-verification generators to
MyGRACE. It is part of the optional pstack companion pack; it does **not** add
core skills, change the 17-skill count, or create a second verification system.
**Status:** delivered as an adapter/bridge guide (also shipped in the pack as
`PSTACK_VERIFICATION_BRIDGE.md`); an end-to-end verification-generator pilot
and an opt-in TLA+/statechart formal pilot were executed in scratch on
2026-12-17 — see [pstack-verification-poc.md](../pstack-verification-poc.md).
Formal tools remain opt-in and are never part of the default gates.
Read it before running `/create-verification-skill`,
`/maintain-verification-skill`, `/create-formal-verification-skill`,
`/maintain-formal-verification-skill` or `/statechart` inside a MyGRACE project.

## Non-negotiables

1. **No `.cursor` outputs.** pstack generates `.cursor/skills/verify-<app>/`
   and `.cursor` rules. In MyGRACE those outputs map to the existing
   verification kit: `docs/verification/PLAYBOOK.md`,
   `docs/verification/features/`, `docs/verification/scenarios/`,
   `scripts/mygrace-verify/` and `V-M-*` entries. Never create or edit
   `.cursor/` paths.
2. **No parallel source of truth.** `V-M-*` files remain canonical for
   `<module-checks>`, `<test-files>` and scenarios. Feature maps add the
   user-entry-point view and must follow the MyGRACE map format. pstack's
   project-local skill is adapted into the playbook + maps + scenario scripts;
   it is not registered as another skill in the DSH catalog.
3. **Controller ownership.** Indexes, V-M files and requirements are
   controller-owned. pstack's source readers and maintainers are read-only;
   workers report findings and never rewrite indexes. Product code is never
   edited by a maintenance pass.
4. **Trust stays human.** Scenario scripts and `scripts/mygrace-verify/verify.mjs`
   are project commands. Review them, then run `mygrace trust` (or explicitly
   use the documented config override) before `mygrace verify`. The agent never
   records trust. Evidence belongs under `.mygrace/evidence/<run-id>/` and is
   gitignored; never commit evidence or secrets.
5. **No weakening to make a run pass.** A precondition the seed data lacks is a
   failure with a named prerequisite, not a reason to narrow a journey. Mock
   only at an existing production boundary; prefer the real entry point.

## Output mapping

| pstack output | MyGRACE destination |
|---|---|
| `.cursor/skills/verify-<app>/SKILL.md` — Launch, Doctor, Drive, Evidence, Cleanup, Helpers | `docs/verification/PLAYBOOK.md`: merge/append those sections as the project playbook. Keep launch/doctor/drive concrete and grounded in this repo. Do not create a project-local skill. |
| `features/README.md` + one file per user-facing feature | `docs/verification/features/README.md` plus `docs/verification/features/<feature>/feature-map/<map>.md`, using the required MyGRACE map format below. |
| Feature user paths and gotchas | Keep pstack's `How to get to it (user POV)` and `Gotchas` as additional H2 sections inside the MyGRACE feature map; they supplement, never replace, `## Sub-features` and `## Not covered`. |
| Scenario/harness helper scripts | Scripts under `docs/verification/scenarios/<map>/`, importing `../_kit.mjs` where useful (`runCommand`, `freePort`, `startService`, `requestJson`, `tmpDir`, `writeEvidence`). Make executable and show the invocation in `PLAYBOOK.md`. No `.cursor` helpers. |
| Screenshots/transcripts/JSON/logs | `.mygrace/evidence/<run-id>/` via `writeEvidence` or `MYGRACE_EVIDENCE_DIR`. Commit only conclusions/IDs, never raw evidence or secrets. |
| Scenario runner | Use the project runner `scripts/mygrace-verify/verify.mjs` when present (`setup init --from-code --verify-kit` writes it); register it as a `<check-N>` in the relevant `V-M-*` only after review and a trust cycle. |
| Formal verification skill/spec/proof records | Optional `docs/verification/formal/<area>/README.md` plus specs/proofs if the user opts in; see the formal section. Never `.cursor`. |
| statechart charts/reports | Generated under a scratch directory outside the repository (or `.mygrace/` if explicitly desired). Treat as evidence/report, not a gate. |

### MyGRACE feature map format (required by `mygrace lint`)

```md
# Map: cart

Module: M-CART
Entry points: cli, http
Requirements: UC-004

## Sub-features

### cli
- `cart.remove#1` — removing a missing item exits non-zero with a coded error; scenario: `docs/verification/scenarios/cart/remove-missing.mjs`

## Not covered
- payment-provider webhook — no local entry point; substitute: `test/webhook.test.ts`
```

The map name is kebab-case, criteria IDs start with `<map>.` and reference
existing scenario scripts, and `## Not covered` lists gaps or explicitly says
`- none`. pstack's four H2s may be added as extra sections, but the two
MyGRACE headings and criterion/scenario links are mandatory. A `Module:` line,
when present, must be a valid module id from `docs/graph-index.xml`.

## `create-verification-skill` adaptation

Follow pstack's interview and generation rigor, with these substitutions:

1. **Interview the repo from source** — entry points, start/run commands,
   isolation, observable evidence. Navigate via MyGRACE indexes
   (`docs/graph-index.xml`, requirements, module contracts) and only the
   affected source. Do not ask the user what the code can answer.
2. **Generate the playbook, not a project skill.** If
   `docs/verification/PLAYBOOK.md` exists, merge into it; if absent, create it
   from `templates/verify-kit/playbook.md.template` or the existing project kit
   and clearly mark new sections as a draft. Record launch, doctor, drive,
   evidence, cleanup and helper invocations in the playbook.
3. **Seed MyGRACE feature maps.** Start with the top 3–5 user-facing features
   (routes, commands, menus); write `docs/verification/features/README.md` and
   one map file per feature in the required format. Each criterion must name
   the scenario script that proves it. List unscripted criteria as gaps in
   `## Not covered` rather than inventing a passing proof.
4. **Write real scenario scripts.** Use `_kit.mjs` helpers, fresh ports/temp
   dirs, real user paths and cleanup that stops only what the run started.
   Respect existing `scripts/mygrace-verify/verify.mjs` conventions.
5. **Wire and prove.** Add scenario coverage to the relevant `V-M-*` (controller
   or explicitly delegated owner), review the runner/scenarios, then ask the
   human to trust commands. Prove at least one mapped feature end to end via
   the runner, confirm evidence survives cleanup, and report the result and
   gaps honestly. A generated kit that was never run is a draft.
6. **No automatic PR/commit.** pstack's ship/PR advice is skipped unless the
   user asks; a changed verification kit may be committed only after review,
   with trust recorded by a human when commands changed.

## `maintain-verification-skill` adaptation

- Keep pstack's outcome vocabulary: **clean** (no branch/commit), **changed**
  (only verification-kit corrections), **blocked** (name the blocker).
- Source wave: read-only readers per feature map, using MyGRACE indexes; each
  returns source entry points, likely drift and a live recipe. No edits.
- Reconcile and live pass: the coordinator owns all driving; doctor before
  first drive and after failures; evidence survives every cleanup; clean up
  only instances the run started. Refuse to double-drive shared instances.
- **Edit scope:** only `docs/verification/PLAYBOOK.md`, feature maps,
  `docs/verification/scenarios/`, helper scripts and (if explicitly assigned)
  V-M notes/scenarios. Never edit product code, module contracts, indexes or
  trust during a maintenance run. A product regression is reported, not
  papered over.
- Map "changed" to a reviewable diff/commit after user approval; no PR/commit
  tooling is assumed. MyGRACE stays the source of truth for `V-M-*` checks.

## Formal verification and `statechart` (opt-in only)

pstack's formal generators (`create-formal-verification-skill`,
`maintain-formal-verification-skill`) and `statechart` are **not** part of the
default MyGRACE verification path. They are opt-in after explicit user request:

- **No automatic toolchain installation or network access.** `statechart` may
  install TLC/Java via `mise` and requires network on first TLA+ use; Lean checks
  require Lean 4.34.1 (or a supported pinned setup). Never install Java, TLC,
  Lean, mise or dependencies, and never run a formal check merely because a
  pstack playbook suggests it. Report missing tools honestly.
- **Do not create `.cursor` skills.** If the user opts in, record the target,
  plain-English property and harm, bounds/assumptions, chosen tool/version,
  exact command, coverage (files/functions), sync commit and last run result in
  `docs/verification/formal/<area>/README.md`; keep specs/proofs under that
  directory if they are meant to be committed. Link the record from the
  relevant `V-M-*` notes/scenarios when it is used as evidence.
- **Formal checks are optional evidence, not default gates.** Adding a formal
  check to `<module-checks>` makes it a trust-gated project command; it must be
  reviewed by a human, kept cheap/reproducible, and still fail honestly on real
  counterexamples. `statechart` charts are reports/visualizations, not a new
  gate; put generated output in a scratch directory, not the repository.
- **Proof standards.** State what is verified and what is left out; a pass
  covers only the stated model/bound; do not weaken a property to make it hold;
  show a broken variant can fail; report counterexamples in the code's terms;
  keep the sync commit current only after confirming the model still describes
  the code.
- **Findings stay findings.** Formal runs never authorize product-code edits
  unless the user asks; hand off counterexamples and coverage gaps.

## Related

- [DSH pstack adapter](pstack-dsh.md)
- [ADR-20 — pstack companion pack](../adr/ADR-20-pstack-optional-companion-pack.md)
- [Phase 2 report](../pstack-agent-poc.md)
