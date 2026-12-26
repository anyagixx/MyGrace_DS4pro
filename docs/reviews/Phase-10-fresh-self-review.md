# Phase-10 fresh-context same-family review (follow-up)

- **Date:** 2026-12-26 · **Reviewer:** DeepSeek same-family fresh-context subagent (no shared conversation context; delegated by lead)
- **Relationship to implementer:** same model family — **not independent**; `Independent: no`
- **Head reviewed:** `9f03617` (v4.30.1); docs-only commits (`99df588`, etc.) do not change source/tests/config.
- **Verdict (same-family):** **partial** — no high-severity release blocker in the adapter allowlist/spawn boundary; medium findings and documentation gaps were found and addressed below.
- **Independent review:** still **NOT PERFORMED**; the human/other-family [review packet](Phase-10-independent-review-packet.md) remains open.

## Findings and disposition

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | medium | Project-controlled `integrations.codebaseMemory.bin` is probed/executed by `integrations status`, `doctor` and `code-memory status` without a trust gate (pre-existing ADR-9 pattern). | **Documented as trusted operator configuration** in `SECURITY.md`, `docs/harness/codebase-memory-bridge.md` and the security self-audit addendum; use absolute path/`MYGRACE_CODEBASE_MEMORY_BIN` for untrusted checkouts. Design unchanged (pre-existing pattern); residual risk accepted/documented. |
| 2 | medium | Timeout/output-cap kill only killed the direct child; a descendant inheriting stdout/stderr could keep `close()` pending (observed 3007 ms with a 200 ms timeout). | **Fixed** in `src/grace-code-memory.ts`: POSIX detached process group + group kill, stream destruction and a 250 ms settle bound after timeout/output cap; added regression test (`hang-descendant`) asserting <2 s; `bun test test/grace-code-memory.test.ts` now 41 tests / 400 expects. |
| 3 | medium | Expanded pilot reused baseline MyGRACE re-index counts and claimed they matched; actual `9f03617` re-index differs. | **Corrected** in `docs/codebase-memory-pilot-expanded.md`: baseline d70fdea 449/8,110/19,111 vs re-index 458/8,315/19,708 (DB with missed 8,334/19,726); documented Phase-10 file additions, virtual `.semantic-input` rows, and Lens onboarding screenshot caveat. |
| 4 | low | `doctor` text omitted `codebaseMemory` while JSON findings had the required-missing warning. | **Fixed** in `src/grace-doctor.ts` (entries include `codebaseMemory`); test asserts detail contains it and warning is set. Note: pre-existing `agentReach`/`trendradar` text rows remain unchanged; tracked as follow-up, not claimed fixed. |
| 5 | low | `codebaseMemory` version probe ignored caller `env`. | **Fixed**: `probeVersion(bin, timeoutMs, env)`; added POSIX fake-bin test proving HOME from supplied env drives probe output (`test/grace-integrations.test.ts`; 107 tests with config/doctor). |
| 6 | low | Stale `20` command README anchor/heading and scorecard text despite 21 commands. | **Fixed** (`README.md` `#cli-commands-21` / `(21)`; scorecard 21 commands). Validator still does not catch stale heading anchors; follow-up to add a heading/count check. |
| 7 | low | Evidence/process gaps: packet assumed HEAD=9f03617; Lens screenshot showed onboarding modal; R5 installer dry-run contradicted "installer not run"; SECURITY attributed hooks to MCP row; security self-audit had no CBM addendum. | **Fixed**: packet says review `9f03617` and `git diff 9f03617 -- src test` empty; Lens wording corrected; R5 qualification added to expanded pilot; SECURITY says installer configures hooks/clients, MCP row exposes write tools; security self-audit has Phase-10 addendum. |

## What the reviewer verified

- Exactly 13 allowlisted read-only tools match CBM 0.13.0's 17-tool list; four write tools refused before spawn; no shell interpolation; args via stdin; prototype-pollution-safe; project injection respects 64 KiB cap; child env scrubbed; telemetry opt-outs forced; output cap and error mappings exercised.
- Real CBM 0.13.0 (isolated cache copy): `--version`, `code-memory status` and `query search_graph` work; `query_graph` rejects `CREATE`/`SET`/`DELETE`/`DETACH DELETE`/`MERGE`; no repo writes or `.codebase-memory`.
- Targeted tests/typescript/lint/validators passed before the review's doc edits; tag `v4.30.1` at `9f03617`; no CBM binary tracked/shipped.
- Not verified by the reviewer: trust/verify/ci, release assets, other OS/arch, upstream CBM security/SLSA/benchmarks, cross-repo failure/YAML IaC details, daemon/write-tool flows (inspected artifacts only); Windows `.cmd` execution remains unproven (existing POSIX-gated pattern).

Qwen4 cross-family review status and its findings: see [Phase-10-qwen4-independent-review.md](Phase-10-qwen4-independent-review.md) (Qwen4 static cross-family review; current recorded verdict partial at round 3; dynamic/pen-test NOT PERFORMED). The packet was subsequently updated to `516c10d` (v4.30.3).

## Bottom line

Same-family fresh review improved robustness (hard timeout bound, doctor visibility, env consistency, accurate evidence) but **does not satisfy independent review**. The human/other-family packet remains the path to changing `Independent cross-review: NOT PERFORMED`.
