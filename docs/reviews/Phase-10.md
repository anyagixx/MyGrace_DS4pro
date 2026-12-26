# Cross-review — Phase-10

- **Date:** 2026-12-26
- **Implementer family:** deepseek
- **Reviewer:** deepseek self-review (same family; assistant lead), **not independent**; plus cross-family **static** review by Qwen4 Max (`qwen4-max`, qwen family), independent of implementer
- **Independent:** static cross-family review: **yes (Qwen4 Max, verdict partial round 7; round 8 requested)**; dynamic independent verification/pen-test: **no / NOT PERFORMED**
- **Scope:** Phase-10 (UC-021) optional codebase-memory-mcp detection, read-only adapter, CLI `code-memory`, docs/pilot, release v4.30.0.
- **Verdict:** pass for technical acceptance gates (internal self-review); independent/external evidence remains in Phase-6.

## Independent cross-review status

**Independent cross-family static review: PERFORMED by Qwen4 Max (qwen family, direct qwen.ai subscription call, no shared context) — see [`Phase-10-qwen4-independent-review.md`](Phase-10-qwen4-independent-review.md).** Current recorded verdict is **partial** at round 7 (round 8 requested); Qwen4 did not execute commands, and this static review is **not** recorded as satisfying `--require-independent` or Phase-6 dynamic verification. Dynamic independent verification/pen-test remains **NOT PERFORMED**. The pilot is author-run on one repo/platform; its results do not claim independent validation.

## Findings

| # | Severity | Finding | Status / evidence |
|---|---|---|---|
| R1 | high | Bundling a 50 MB native binary or exposing all 17 CBM MCP tools (4 write tools: index_repository/delete_project/manage_adr/ingest_traces) would violate MyGRACE's lightness, read-only/trust boundary and auto-install rules. | Addressed: no binary/assets shipped; manual pinned v0.13.0 only; adapter allowlists 13 read-only tools and refuses the 4 write tools before spawn; no MCP tools added; tests cover refusal before spawn. |
| R2 | medium | CBM CLI quirk: `list_projects` with `{"format":"json"}` via stdin returns a human table, not structuredContent; status could lose indexed projects on the real binary. | Addressed: adapter includes a conservative table fallback; manual real v0.13.0 smoke shows `mygrace code-memory status` exit 0 listing `mygrace [main]`; fake-binary tests cover status. |
| R3 | medium | DSH is not an official CBM client; upstream installer configures hooks/clients and MCP config exposes write tools. | Documented honestly in bridge/SECURITY/pilot; no auto-config/install; prefer CLI adapter; manual MCP row requires review. |
| R4 | medium | Pilot is narrow: single repo/platform/day, no Octocode comparison at Phase-10 time (performed later in Phase-11; see docs/codebase-memory-octocode-comparison.md), no IaC/cross-repo, no Lens/hooks/daemon/write-tool test; upstream benchmark/security claims unverified. | Pilot "not measured" list and decisions record gaps; no overclaim; future-provider criteria require independent evaluation. |
| R5 | low | Writer docs task-51 ran `/tmp/cbm/codebase-memory-mcp install -n --dry-run` while inspecting installer behavior (outside its allowed read-only command list), though it made no file changes (verified no binary/config/mtime changes). | Recorded transparently; no repo/system side effect observed; process reminder: no install/dry-run installer invocations without explicit approval. |
| R6 | medium | New config key/CLI command touch docs/validators/trust; stale counts (20 CLI, 41 modules, 1088 tests) could drift. | Historical v4.30.x update: 21 CLI, 42 modules, 10 phases, 42 verifications, 1140 tests/51 files, coverage 91.35/87.12 (initial review at 9f03617; v4.30.3/516c10d; current tree: 42 modules, 11 phases, 42 verifications, 1147 tests/52 files, coverage 91.36/86.63 at v4.32.0/ebdae04; Phase-11 frozen); validators pass. |

## Second-family availability

- **Available:** yes for static cross-family review (Qwen4 Max, qwen family); no for dynamic independent verification/human pen-test.
- **If no dynamic:** static cross-family review recorded separately; dynamic verification/pen-test and external adoption remain Phase-6. Static review is not recorded as satisfying `--require-independent`.

## Limitations

- Real-binary smoke covered `status` and `query search_graph` only; all other allowlisted tools and error paths are verified with fake binaries, not the real 352 MB binary.
- No live comparison with Octocode at Phase-10 time (performed later in Phase-11; see docs/codebase-memory-octocode-comparison.md), no CBM Lens/model download, no CBM hooks/daemon/watcher/auto-index/write tools, no cross-repo/IaC repo pilot, no Windows/macOS/arm64 runs.
- CBM static-analysis coverage is not proof of completeness; upstream SLSA/cosign/VirusTotal/benchmark claims are external and unverified independently.
- Security self-audit remains author-only; `mygrace trust` does not cover CBM; dynamic independent verification/pen-test remains NOT PERFORMED. Cross-family static review by Qwen4 Max was performed (static only; see linked record).
- `phase freeze` detects drift, not reviewer identity; Phase-10 freeze replaces the Phase-9 record after explicit review.


## Follow-up (2026-12-26) — fresh-context same-family review

A fresh-context DeepSeek reviewer (same family, **not independent**) reviewed `9f03617`; findings/fixes are recorded in
[`docs/reviews/Phase-10-fresh-self-review.md`](Phase-10-fresh-self-review.md). No high-severity adapter blocker was found;
medium findings (timeout hard bound, project-relative `integrations.*.bin` trust documentation, pilot count accuracy) and
low findings (doctor text, probe env, stale docs, evidence wording) were addressed or documented. Independent cross-review
remains **NOT PERFORMED** for dynamic evidence; the human/other-family packet is still open (a static Qwen4 cross-family review is recorded separately).
