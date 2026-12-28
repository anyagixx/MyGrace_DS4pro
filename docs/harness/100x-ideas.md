# 100x ideas bridge — receipts, mutation proofs and security design

**Status:** conceptual adaptation only. MyGRACE does **not** embed
[`DeadInternetStudios/100x-engineer-skill`](https://github.com/DeadInternetStudios/100x-engineer-skill)
(100x) code, CLI, DSH plugin, 14 skills, judge/formal checker, Playwright,
Cursor SDK or model dependencies. Upstream is MIT-licensed (Copyright (c) 2026
Dead Internet Studios); attribution is in `THIRD_PARTY_NOTICES.md`.

## What was adapted

1. **Receipt, not promise** → `mygrace receipt` (M-RECEIPT).
   The receipt is assembled by MyGRACE from real gate/test/mutation state, with
   explicit `notChecked` items; it does not rely on agent memory or AI narration.
   Raw stdout/stderr is omitted (potential secrets); commands, exit codes,
   durations, check results and output SHA-256 digests are stored.
2. **Mutation-proof ledger** → `mygrace mutation status|run` (M-MUTATION).
   A proof declares one exact `find` → `replace` mutation in a file and a
   module whose existing checks must catch it. The runner copies the project to
   a temp directory (original untouched), applies exactly one edit, runs only
   the trust-gated module checks, records red/survived/error plus spec/covers
   hashes, and marks the proof stale when covered code or the spec changes.
3. **Security design** → `SECURITY.md` "Security design" + threat-model
   invariants. Rules are adapted in MyGRACE's own words: repository content is
   data, settings that authorize commands are not read from project files,
   paths are contained, commands are argv arrays, receipts/mutation results are
   evidence for a reader and **not signatures**, and AI/human independence is
   still separate.

## What was not adopted

- 100x's DSH plugin, its 14 skills, the `100x` command/shim, `verify/ledger.tsv`
  shell commands, judge rounds, formal property checker/mutation engine,
  screenshots/Playwright, Cursor SDK, preview deploy, watchdogs and model routes.
- Any runtime dependency, network call, model call, auto-install or auto-run in
  MyGRACE. 100x remains an external tool; its DSH plugin is currently declared
  for DSH 0.3.x and is not integrated with our DSH 0.4.0-rc.1.

## Boundaries

- MyGRACE docs/V-M/trust remain authoritative; receipts and mutation proofs never
  replace `mygrace verify`, `mygrace ci --tests` or human review, and are not
  counted for `--require-independent`, Phase-6 dynamic verification or a
  security audit.
- A red proof is a sample of one single-edit defect caught by a check, not proof
  of all defects or of code correctness. Receipts are not signed; hashes make
  tampering visible to a reader but do not authenticate the author.
- No shell command is introduced by a mutation spec; it can only select an
  existing trust-gated module check. `mygrace mutation run` respects the same
  trust/--allow-commands rules as `verify`; `mutation status` and `mygrace
  receipt --no-tests` are read-only.
- Phase-6 external adoption, human pentest and dynamic independent verification
  remain NOT PERFORMED; receipts explicitly list these as not checked.
