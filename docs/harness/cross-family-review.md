# Cross-family review — optional second-family review of a MyGRACE phase or PR

Adapted from the `cross-review` and `cross-model` guidance in
[coder-xieshijie/dev-skills](https://github.com/coder-xieshijie/dev-skills)
(MIT, Copyright (c) 2026 Xie Shijie; pinned commit
`aaa962ce1f4c89859f6970b23edf5bbf9c57a015`/v0.25.0), rewritten for MyGRACE's
phase review, decision/review ledgers and trust model. Attribution is also
recorded in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

This is **optional, human-initiated guidance**, not a core skill, CLI command,
hook or MCP tool. It does not replace MyGRACE's own review checklist
([`docs/review-rules.md`](../review-rules.md)), the `mygrace-reviewer` skill or
the per-phase ledger convention in [`docs/reviews/README.md`](../reviews/README.md).

## Non-negotiables

1. **Never fake independence.** A same-family review is a **self-review**. Never
   label it independent, never invent a reviewer, model, family or verdict.
   MyGRACE cannot guarantee a model family through DSH alone; the operator
   supplies and configures the second-family CLI.
2. **If no second family is available, record it.** Write
   `Independent cross-review: NOT PERFORMED — <reason>` and `Independent: no`
   in `docs/reviews/<Phase>.md`, per the honesty rules in
   [`docs/reviews/README.md`](../reviews/README.md). Do not substitute a
   second same-family reviewer for the other family. A same-family pass may be
   recorded only as self-review.
3. **Not automatic.** Do not start a cross-family review, install a CLI, or
   call an external model unless the user asks for a review or approves it.
   Never auto-commit, auto-push, auto-merge or record trust.
4. **The ledger is not verification.** Findings feed decisions and fixes; the
   review does not replace `V-M-*` checks, `mygrace verify`/`ci`, evidence or
   human trust.

## When to use it

Use it before merging a phase or a substantive PR when the user wants an
independent check, and a CLI from a **different model family** is installed and
logged in. Prerequisites:

- the head and base under review are pinned full commit SHAs;
- a clean worktree or disposable directory is available for each reviewer;
- a second-family CLI (for example `codex exec` for Claude sessions, or
  `claude -p` for GPT sessions) is available to the operator. The model actually
  used is recorded; same-family clients do not count.

## 1. Pin the change and prepare local evidence

1. Resolve full SHAs for **head** and **base** (merge-base with the target
   branch, or the PR/MR diff refs). Never review a moving branch tip.
2. Keep evidence **local and gitignored**, for example under
   `.mygrace/evidence/cross-review/<id>/`; otherwise exclude the directory via
   `.git/info/exclude`. Never commit reports, raw logs or secrets. A user-named
   local directory is fine.
3. Create one detached worktree per reviewer at the head:
   `git worktree add --detach <path> <head>`, so neither reviewer edits the
   implementer's checkout or the other's worktree.
4. Write `input.md` in the evidence directory: head and base, the diff command
   (`git diff --find-renames <base> <head>`) and its size, the review materials
   (requirements, module contracts, `V-M-*` files, the review ledger, CI
   failures, repository rules), each reviewer's worktree path, isolation
   settings for tests, and the report language.

## 2. Start two reviewers

- **S — fresh subagent:** a new DSH subagent using the same model family as the
  implementer. It is a fresh context, not a second family.
- **C — another family:** the operator's CLI in read-only mode inside the C
  worktree, writing its reply to a file.

A concise brief (adapted from upstream) points by absolute path to the materials
and requires scope (head/base), file/line locations, the failure scenario,
severity, smallest fix, and verified vs unverified claims (no caller leanings).

CLI examples (match the session's family; record the actual model; check login first):

```bash
# Codex from a non-OpenAI session (read-only, reply to file)
codex exec -C <C-worktree> -s read-only -o <evidence>/C-initial.md \
  "Review per <absolute path to review-brief.md>. Input: <absolute path to input.md>. Your ID prefix is C." < /dev/null

# Claude from a non-Anthropic session (read-only, reply to stdout file)
claude -p "Review per <absolute path to review-brief.md>. Input: <absolute path to input.md>. Your ID prefix is C." \
  --permission-mode dontAsk --allowedTools Read Grep Glob "Bash(git log:*)" "Bash(git show:*)" "Bash(ls:*)" \
  > <evidence>/C-initial.md
```

Other CLIs that run another family's model and write a reply to a file are also
acceptable. Pass the brief's absolute path, not its text. Record the session id
for the cross-exam; retry once on a missing/truncated/erroring reply. Verify each
worktree: `git rev-parse HEAD` equals the pinned head and `git status --porcelain`
is empty; rerun a report from a moved or dirty checkout.

**If the other-family CLI is unavailable or still fails after a retry:** do not
substitute the same family; record `NOT PERFORMED` in `docs/reviews/<Phase>.md`
and continue only as labelled self-review if the user wants it.

## 3. Cross-examine

Send each reviewer the other's report in its own existing session, asking it to
respond only to the other side's findings (agree, dispute with evidence, or
withdraw). For the CLI, resume the recorded session
(`codex exec resume <session-id> ...` or `claude -p --resume <session-id> ...`)
with the same read-only settings; for the subagent, continue its thread. Save
`S-crossexam.md` and `C-crossexam.md`, then re-check both worktrees.

## 4. Settle one findings ledger

Produce a **single ledger** in the evidence directory (a Markdown/TSV table is
enough; no custom script is required). Each row carries: id, source (`S`/`C`),
severity, location, finding and failure scenario, accepted fix, each reviewer's
verdict, and one status. Duplicates reference `same_as`.

- **CONFIRMED** — the other side accepts the fact and the reporter stands by
  it; severity is the one both accept or the arbiter sets it.
- **REJECTED** — the reporter withdraws it, or the arbiter reads the code at the
  pinned head and finds it is not real; record the reason.
- **CANNOT_VERIFY** — the evidence cannot be obtained here; name exactly what
  is missing. Never upgrade this to confirmed or rejected by assumption.
- **blocked** — a product/scope/strategy trade-off the human must decide; state
  the question.

The arbiter (the agent or human owning the review) reads the code at the head
and settles disagreements; never average opinions or invent consensus.

## 5. Fix only on explicit request

If the user asks for fixes, address the confirmed findings they name, by
default P0–P2; list P3 as follow-ups. Work on a branch or normal MyGRACE change
path, keep one commit per finding when requested, add a test that fails before
and passes after for behaviour fixes, and run the repository checks. Do not
commit, push or merge without explicit user instruction.

## Recording in MyGRACE

- Fill `docs/reviews/<Phase>.md` using the template in
  [`docs/reviews/README.md`](../reviews/README.md): date, implementer family,
  actual reviewer model/family, `Independent: yes/no`, scope, verdict
  (`pass`/`fail`/`partial`), findings table, second-family availability and
  limitations. Record the models that actually ran.
- Keep the evidence directory local/gitignored and link to it by local path only;
  remove temporary worktrees after the review and never commit reports or secrets.
- Findings that change scope, acceptance or risk go to
  `docs/decisions/<Phase>.md`; confirmed fixes go through the normal module,
  index, verification and trust cycle. `mygrace phase freeze` hashes the review
  file; `lint/ci --frozen` later flags edits; `--require-independent` treats
  same-family evidence differently. None of this proves who performed the
  review.
- Project commands that reviewers or fixers run stay trust-gated: review the
  declared commands, scripts and tests, and let the human record
  `mygrace trust`; never bypass trust or use unsafe overrides.
- The optional dev-skills pack is not required to use this process. Its
  `cross-review`/`cross-model` text and scripts are upstream reference; upstream
  scripts are untrusted and are never auto-run.

## Limits

This process improves the chance of catching blind spots; it is not a security
certification and cannot guarantee different training data or independence. It
depends on a real second-family CLI and on the models actually reading the pinned
code; record `NOT PERFORMED` whenever that did not happen.
