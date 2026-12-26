# Decisions — Phase-10

- **Date:** 2026-12-26 · **Author/implementer family:** deepseek
- **Scope:** Phase-10 (UC-021) optional codebase-memory-mcp pilot and read-only adapter.

## Decisions

| # | Decision | Why | Evidence / link |
|---|---|---|---|
| D1 | Integrate codebase-memory-mcp **as an optional external read-only CLI adapter**, not as a bundled pack, runtime dependency, MCP-tool surface or default. | CBM brings a rich code/docs/IaC graph (17 MCP tools, 165 languages, local SQLite), but its archive is 50 MB (352 MB uncompressed) and its installer configures hooks/clients; MyGRACE must stay light, offline and deterministic. | `src/grace-code-memory.ts`; `docs/harness/codebase-memory-bridge.md`; V-M-CODE-MEMORY |
| D2 | Pin the pilot/evaluation to **v0.13.0** (linux-amd64 archive 50,931,535 bytes, SHA-256 `599b1acb…d20b89`; binary 352,478,816 bytes; `--version` 0.13.0); tested range `>=0.13 <0.14`. No binary/assets are shipped. | Reproducible manual install with checksum verification; operator owns download/SLSA/cosign/VirusTotal verification. Upstream artifacts are external evidence, not independently verified. | `docs/codebase-memory-pilot.md`; config `integrations.codebaseMemory`; 25 codebaseMemory-specific cases within 107 integration/config/doctor tests |
| D3 | Expose only **13 read-only CBM tools**; refuse `index_repository`, `delete_project`, `manage_adr`, `ingest_traces` and unknown tools before spawn. Args JSON ≤64 KiB via stdin; argv-only spawn, scrubbed env, 30 s default timeout, 8 MiB cap. | CBM MCP has write tools and hooks; MyGRACE must not let an agent auto-index, mutate ADR sidecars, ingest traces or delete projects. Read-only boundary is explicit and tested. | `CBM_READ_ONLY_TOOLS`/`CBM_BLOCKED_TOOLS`; V-M-CODE-MEMORY scenarios 3–4 |
| D4 | Provide two CLI surfaces: `mygrace code-memory status` (advisory exit 0, integration + indexed projects) and `mygrace code-memory query <tool>` (preconditions exit 2, runtime failures exit 1). CLI count becomes 21; MCP remains 23; core skills 17. | Gives agents a governed entrypoint without adding MyGRACE MCP tools or broad CBM MCP exposure; follows ADR-3/ADR-9 conventions. | `src/grace-code-memory.ts`; `src/grace.ts`; V-M-CLI |
| D5 | Do **not** wire CBM into `impact --code-graph` or `trace --code` in this phase; Octocode stays the provider. CBM output is untrusted reference evidence, not docs/V-M/trust proof; it does not replace Archify or docs graph. | Different semantics (code graph vs MyGRACE proof chain); pilot lacked a real Octocode comparison (performed later in Phase-11) and cross-repo/IaC test; avoid overclaiming provider integration. | Decisions D5; scorecard; adoption; pilot "not measured" |
| D6 | DSH is **not** an official CBM client (46 surfaces, none DSH). Prefer the MyGRACE CLI adapter; a manual CBM MCP row is user-owned and exposes write tools unless restricted. MyGRACE does not run the CBM installer or auto-configure anything. | Honest compatibility boundary; upstream installer enables hooks by default; manually adding all 17 tools would conflict with MyGRACE's read-only/trust posture. | Bridge; SECURITY.md; pilot DSH check |
| D7 | Close/refreeze Phase-10 and request human trust for the new `test/grace-code-memory.test.ts` command; release v4.30.0. | V-M/module/config changed; trust is a human checkpoint. | `docs/freeze.json`; `docs/reviews/Phase-10.md` |

## Accepted risks / debt

- CBM binary is large (~50 MB archive / 352 MB binary) and complex (daemon/watcher/hooks/UI); manual operator install and upstream security/quality remain external risks. 510 open upstream issues as of 2026-12-25.
- Local CBM cache (~22 MB on MyGRACE) may contain sensitive source/docs; persistence `.codebase-memory` is never enabled by MyGRACE.
- Static analysis is best-effort (14 XML parse partials, 122 unresolved calls in the pilot); coverage/graph output is not proof of completeness. Upstream 10x/2.1x claims are unverified and Smart CI is experimental C/C++ only.
- No Octocode comparison (performed later in Phase-11; see docs/codebase-memory-octocode-comparison.md), no other OS/architectures/repos/IaC/cross-repo/Lens/hooks/daemon/write-tool testing; pilot is author-run, single repo, single platform, one day.
- Dynamic independent verification/security audit NOT PERFORMED; a static cross-family review by Qwen4 Max was performed (verdict partial at round 7; see Qwen review; static only, not a substitute for dynamic verification); DSH support absent; CLI surface grows to 21 and docs/trust require upkeep; historical v4.30.3/516c10d coverage 91.35% funcs / 87.12% lines (above gates but lower than v4.29.1); current v4.32.0/ebdae04: 91.36% funcs / 86.63% lines, 1147 tests / 52 files (initial v4.30.0 feature release, then v4.30.1 radar fix, v4.30.2 review fixes, v4.30.3 Windows test cleanup; v4.32.0 Phase-11 closes Qwen4/Octocode/upstream evidence).

## Independent verification

- **Status:** cross-family static review **performed** by Qwen4 Max (qwen family), independent of implementer, verdict **partial** at round 7 (round 8 final pass requested; see docs/reviews/Phase-10-qwen4-independent-review.md). Dynamic independent verification/pen-test remains **NOT PERFORMED**; this static review is **not** recorded as satisfying `--require-independent`/Phase-6 dynamic verification. Same-family fresh review was also performed (not independent).
- **Verifier:** Qwen4 Max (`qwen4-max`, `qwen` family) for static cross-family review; no human/dynamic verifier.
- **Implementer checks (author-run):** internal self-review of the Phase-10 diff, 150 direct tests (43 adapter + 107 config/integration/doctor); validate-docs 5 tests counted separately; real v0.13.0 read-only smoke, docs/validators/lint/tests; current suite 1147 tests/52 files.
- **Qwen4 static review:** diff + docs/scripts/config supplied; no commands executed by Qwen4; rounds 1–7 findings recorded in docs/reviews/Phase-10-qwen4-independent-review.md.
- **Known gaps:** dynamic independent verification/pen-test, Octocode comparison (performed later in Phase-11; see docs/codebase-memory-octocode-comparison.md), IaC/cross-repo pilot, other platforms, upstream security/benchmark claims; Qwen4 static review could not execute commands or verify tarball/upstream CBM.
