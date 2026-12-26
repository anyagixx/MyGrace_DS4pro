# Octocode 0.29.2 vs codebase-memory-mcp 0.13.0 — comparison report

**Date:** 2026-12-27 (Europe/Moscow). **Reviewer:** author-run comparison by the implementer, **not independent**; not a security audit.
**Scope:** operator-approved comparison for [Phase-11](plans/Phase-11.xml) / [UC-022](requirements.xml) / [V-M-CODE-GRAPH](verification/V-M-CODE-GRAPH.xml) scenario 5.
**Related:** [CBM bridge](harness/codebase-memory-bridge.md) · [CBM pilot](codebase-memory-pilot.md) · [expanded CBM pilot](codebase-memory-pilot-expanded.md) · [CBM upstream verification](cbm-upstream-verification.md) · [M-CODE-GRAPH](modules/M-CODE-GRAPH.xml) · [M-CODE-MEMORY](modules/M-CODE-MEMORY.xml) · [Octocode setup](../README.md#octocode-setup-graph-mode) · [Octocode startup investigation](../analysis/octocode-startup.md).

**Work window:** 2026-12-27 01:18–01:30 (Europe/Moscow), about 12 minutes including downloads and local indexing.

This report records the commands actually run on 2026-12-27, with exit codes, timings and short output excerpts. All Octocode and CBM binaries/caches used for measurements were under `/tmp`; no binary was added to the repository and this task wrote only this file (no source/config/index/test edit, no `mygrace trust`/`verify`/`ci`/commit). No secrets are printed.

## Result at a glance

| Question | Octocode 0.29.2 | codebase-memory-mcp 0.13.0 |
|---|---|---|
| Role in MyGRACE | Wired optional provider for `impact --code-graph` and `trace --code` (ADR-9); one short-lived read-only MCP session | Standalone optional adapter (`mygrace code-memory status\|query`); **not** wired into `impact`/`trace`; operator indexes projects with CBM |
| Warm latency (this host) | Integrated commands: **1.2–4.2 s** (baseline commands without Octocode measured in this task: 0.10–0.16 s) | Each adapter query: **~1.0 s** internal, **~1.1 s** shell wall time |
| Import edges | Real file-level `imports` edges via `graphrag` (4 module edges on MyGRACE; raw `graphrag` confirmed `cart → catalog/money` in demo-store) | Yes (`IMPORTS` edge type: 1,073 on MyGRACE, 18 on demo-store); architecture/dependency views available |
| Symbol coverage for `MODULE_MAP` names | **False negatives on exported `const` symbols:** 4/10 found for M-CODE-MEMORY; 8/9 for M-CODE-GRAPH. `--strict-contracts` therefore exited 1 on real symbols | `search_graph` + `get_file_outline` found **10/10** and **9/9** of the same names, with labels and line ranges |
| IaC coverage | Raw MCP `graphrag` found only `app/server.mjs`; Terraform, K8s, Helm, Dockerfile, Ansible and Actions all returned `Node not found` | Indexed and graphed the fixture (YAML 5, HCL 1; 48 nodes/51 edges); Terraform/Helm files are flagged `partial` (2 files) |
| Setup cost | Binary 128.6 MB; FastEmbed cache **215 MB** (small pair) or **1.2 GB** (default); cold start is slow and can hit the adapter's 5 s session-open budget | Binary 352.5 MB; no model; operator index took 1.26–2.27 s per project; cache ~30 MB for three projects |
| Honest verdict | Keep for the wired import/symbol checks; do not treat its missing symbols or `DECLARED_EDGE_UNUSED` notes as proof | Keep as the standalone architecture/search/IaC reference; do not auto-wire it into `impact`/`trace` or treat its graph as verification evidence |

## Artifacts, provenance and environment

### Octocode

| Parameter | Value |
|---|---|
| Upstream release | [Muvon/octocode 0.29.2](https://github.com/Muvon/octocode/releases/tag/0.29.2), published 2026-11-08T07:00:04Z |
| Asset downloaded to `/tmp/octocode-compare/` | `octocode-0.29.2-x86_64-unknown-linux-musl.tar.gz` — 45,414,448 bytes |
| Archive SHA-256 (measured) | `7b4e7908b0e29544a6a5003f3e50803d540e9dc15c8223de3f19f5a626029af8` |
| Release checksum file | `x86_64-unknown-linux-musl.sha256` contains `0c012fbd5b8eb4efc5dc75ba39c0d2129854bce6d386bcb504e04a500b202ba0` |
| Extracted binary | `/tmp/octocode-compare/octocode` — 128,632,376 bytes; SHA-256 `003884b20056a5da43cd6f0c11b1a6949e2f4dd843016d7503b8dbc896fccd9f`; `--version` → `octocode 0.29.2` |
| MCP tools exposed | `graphrag`, `semantic_search`, `structural_search`, `view_signatures` (adapter allowlists the first three and uses only `graphrag`) |

**Checksum finding (important):** the requested `.sha256` verification **did not match** the `.tar.gz`. The hash in
`x86_64-unknown-linux-musl.sha256` is the digest of the *other* linux-musl asset
`octocode-0.29.2-x86_64-unknown-linux-musl.mcpb` (GitHub release API digest `sha256:0c012fbd…`), not of the `.tar.gz`. The same pattern holds for aarch64: its `.sha256` file equals the aarch64 `.mcpb` digest, not the aarch64 `.tar.gz` digest. The downloaded `.tar.gz` does match the
GitHub release API asset digest (`sha256:7b4e7908…`) and the repository's pre-existing, gitignored `.integration-tools` archive and binary have the same hashes. This is an upstream release-metadata anomaly, not a corrupt download; no upstream signature was verified here (CBM upstream evidence is separate). No Octocode binary was added to the repository.

All Octocode measurements used the `/tmp/octocode-compare/octocode` binary. The binary was not bundled or installed system-wide.

### codebase-memory-mcp

| Parameter | Value |
|---|---|
| Upstream release | [DeusData/codebase-memory-mcp v0.13.0](https://github.com/DeusData/codebase-memory-mcp/releases/tag/v0.13.0) |
| Archive `/tmp/cbm/cbm.tgz` | 50,931,535 bytes; SHA-256 `599b1acb8330842e7a696265e33fbf00b9a251a52feb7e95fbb8fc84c9d20b89` (pilot/live checksum match) |
| Binary `/tmp/cbm/codebase-memory-mcp` | 352,478,816 bytes; SHA-256 `5f0607774d6f84eabc72f1cda98f3dc8d57423a0189e4679921996753dea596e`; `--version` → `codebase-memory-mcp 0.13.0` |
| CBM cache used for queries | `/tmp/cbm-pilot-home/.cache/codebase-memory-mcp` (~30 MB; `mygrace.db` 23,527,424 B, `demo-store.db` 3,604,480 B, `iac-fixture.db` 3,211,264 B) |
| Artifact/provenance details | [bridge](harness/codebase-memory-bridge.md), [pilot](codebase-memory-pilot.md), [expanded pilot](codebase-memory-pilot-expanded.md), [upstream verification](cbm-upstream-verification.md) |

### Environment and snapshot

- Host: Linux x86_64; Bun 1.5.0; single machine, single day.
- Repository snapshot: `HEAD 0014a6b` plus uncommitted Phase-11 working-tree changes (including `src/grace-code-memory.ts` being edited concurrently); timings are single-run measurements, not statistics.
- CBM cache was operator-refreshed with CBM CLI into `/tmp/cbm-pilot-home` (cache-only; no `.codebase-memory` created): MyGRACE 464 files, 8,422 nodes, 20,072 edges, indexed at `2026-12-26T22:23:49Z`; demo-store 24 files, 266 nodes, 334 edges, indexed at `2026-12-26T22:23:51Z`; IaC fixture 48 nodes, 51 edges, indexed at `2026-12-26T22:21:09Z`. CBM reported 11 indexed files for the 8 files on disk in the fixture (virtual `.semantic-input` entries may be counted, as noted in the expanded pilot for MyGRACE).
- No `.codebase-memory` or `.octocode` directory appeared in MyGRACE, `examples/demo-store` or `/tmp/cbm-iac-fixture`.
- Octocode was tested with two isolated HOMEs: `/tmp/octocode-home-small` (configured small model pair; cache 215 MB) and `/tmp/octocode-home-default` (default models; cache 1.2 GB). Cold runs used fresh temporary HOMEs.

## Method

**Octocode.** Downloaded the pinned archive with `curl`, checked hashes, extracted it to `/tmp`, and inspected `--version`, `--help`, `mcp --help`, `models list`, `config --help`. The adapter commands were run from the repository with:

```bash
MYGRACE_OCTOCODE_BIN=/tmp/octocode-compare/octocode HOME=/tmp/octocode-home-small \
  bun run src/grace.ts impact --files src/grace-code-graph.ts --code-graph --path . --format json
MYGRACE_OCTOCODE_BIN=/tmp/octocode-compare/octocode HOME=/tmp/octocode-home-small \
  bun run src/grace.ts trace M-CODE-MEMORY --code --path . --format json
```

Small models were configured exactly as documented in the [Octocode setup section](../README.md#octocode-setup-graph-mode):

```bash
HOME=/tmp/octocode-home-small /tmp/octocode-compare/octocode config \
  --code-embedding-model fastembed:Qdrant/bge-small-en-v1.5-onnx-Q \
  --text-embedding-model fastembed:Xenova/all-MiniLM-L6-v2
```

No Octocode semantic index and no LLM calls were used; the adapter runs graph mode. First-start/warm MCP measurements used a temporary helper in `/tmp` (MCP SDK from `node_modules`) that spawns `octocode mcp --path <root>`, performs `initialize` and `tools/list`, and reports elapsed milliseconds; raw `graphrag` calls used the same temporary helper. The CLI `octocode graphrag overview` requires GraphRAG enabled and an index, so it was not usable as a read-only probe; the adapter's MCP `graphrag` worked without an index. For the IaC fixture (not a MyGRACE-governed project), `impact --code-graph`/`trace --code` cannot be used because they need MyGRACE docs; raw MCP `graphrag get-relationships` and `search` were used instead.

**CBM.** The fixture was indexed once with CBM itself (operator action, not the MyGRACE adapter):

```bash
HOME=/tmp/cbm-pilot-home CBM_LOG_LEVEL=error /tmp/cbm/codebase-memory-mcp cli --quiet \
  index_repository --repo-path /tmp/cbm-iac-fixture --name iac-fixture
# exit 0, 1.27 s, 48 nodes / 51 edges, parse_partial 2
```

All reads went through the read-only MyGRACE adapter, e.g.:

```bash
HOME=/tmp/cbm-pilot-home MYGRACE_CODEBASE_MEMORY_BIN=/tmp/cbm/codebase-memory-mcp \
  bun run src/grace.ts code-memory query get_architecture --project mygrace \
  --args '{"aspects":["languages","entry_points"]}' --path . --format json
```

No CBM write tools (`index_repository` through the adapter, `delete_project`, `manage_adr`, `ingest_traces`) were called, and only operator indexing wrote to the temp cache. Timings are from `/usr/bin/time -f 'ELAPSED=%e EXIT=%x'` and from each command's `meta.durationMs`.

## Setup and first-start cost

### Octocode

| Measurement | Small model pair | Default models |
|---|---|---|
| Model cache downloaded (`du -sh ~/.cache/octolib`) | 215 MB (`Qdrant/bge-small-en-v1.5-onnx-Q` + `Xenova/all-MiniLM-L6-v2`) | 1.2 GB (`jinaai/jina-embeddings-v2-base-code` 641,517,466 B + `nomic-ai/nomic-embed-text-v1.5` 547,310,275 B, plus small files) |
| Cold MCP handshake (isolated HOME) | `initMs` 5,007; `tools/list` done at 5,010 ms (download + init) | direct first start of `octocode mcp --path examples/demo-store </dev/null`: **exit 1 after 10.31 s**, stderr `Error: connection closed: initialize request` (stdin EOF, not a completed handshake); the cache had 1.2 GB |
| Cold `impact --code-graph` through MyGRACE | **exit 0, 7.61 s** wall / 7,515 ms envelope; `codeGraph.available=true`; cache 215 MB | **exit 0, 7.19 s** wall / 7,087 ms envelope, but `codeGraph.available=false`, note `INTEGRATION_TIMEOUT: octocode session exceeded 10000 ms.` and info `INTEGRATION_UNAVAILABLE`; cache 1.2 GB with an incomplete nomic blob (`.part` 545,994,035 of 547,310,275 B) |
| Warm MCP handshake (initialize / tools) | 1,148 / 1,154 ms | 3,389 / 3,392 ms |
| Warm `impact --files src/grace-code-graph.ts --code-graph` on MyGRACE | 3.79 s wall / 3,694 ms envelope | 6.16 s wall / 6,055 ms envelope (first warm run in that HOME) |

Notes:
- The default configuration's first query is practically a failed setup on this host: Octocode downloads 1.2 GB for longer than the adapter's 5 s session-open timeout. The observed `INTEGRATION_TIMEOUT` text says "10000 ms" because the failure is classified with `config.integrations.octocode.timeoutMs`, while the session-open deadline in `src/grace-code-graph.ts` is 5,000 ms; that message is misleading. The command still exits 0 and only emits an info finding, as designed.
- The small model pair made a cold adapter query succeed, but its cold init (~5.0 s) is close to the same 5 s session-open budget; a slower link or cold disk should be expected to fail the first query. Pre-warming the cache (or a future configurable connect budget) is required for predictable use.
- The default model cache was measured from a fresh isolated HOME; the pre-existing small-pair cache was also built from a fresh HOME. No model files were placed in the repository.

### CBM

| Measurement | Result |
|---|---|
| Binary / archive | 352,478,816 B extracted; 50,931,535 B archive; no model download |
| Operator indexing: `/tmp/cbm-iac-fixture` | 1.27 s; 48 nodes / 51 edges; `parse_partial` 2 |
| Operator indexing: MyGRACE | 2.27 s; 464 files; 8,422 nodes / 20,072 edges; `parse_partial` 14; `unresolved_calls` 125 |
| Operator indexing: `examples/demo-store` | 1.26 s; 24 files; 266 nodes / 334 edges; `parse_partial` 0; `unresolved_calls` 3 |
| Cache size for all three projects | ~30 MB (reported database sizes above) |
| Read-only query latency | every tested adapter query: ~1.02 s `meta.durationMs`, ~1.11 s wall (including Bun startup) |
| Integration status | `integrations status --format json` reports both tools available/supported from env; CBM `code-memory status` lists `demo-store`, `iac-fixture`, `mygrace`; exit 0 |

CBM indexing is an explicit operator step (and must be re-run when files change); during this task the index was refreshed after concurrent edits. CBM queries were read-only and offline. The index timestamp and `parse_partial`/`unresolved_calls` counts are visible in `index_status`/`check_index_coverage` and must be considered stale/best-effort signals.

## Target 1 — MyGRACE repository

### Octocode (warm small-model cache)

| Command (exit) | Wall / envelope | Observed |
|---|---|---|
| `impact --files src/grace-code-graph.ts --code-graph --path . --format json` (0) | 3.79 s / 3,694 ms | `codeGraph.available=true`, version `0.29.2`, 4 module edges: M-CLI→M-IMPACT, M-CLI→M-TRACE, M-IMPACT→M-CODE-GRAPH, M-TRACE→M-CODE-GRAPH; 2 info `DECLARED_EDGE_UNUSED` for M-CODE-GRAPH's declared M-INTEGRATIONS, M-CONFIG |
| same command without `--code-graph` (0) | 0.16 s / 70 ms | baseline |
| `trace M-CODE-MEMORY --code --path . --format json` (0) | 4.16 s / 4,068 ms | 4/10 MODULE_MAP entries found (`buildCodeMemoryInvocation`, `parseCodeMemoryEnvelope`, `queryCodeMemory`, `codeMemoryStatus`); 6 warnings for symbols that **do exist** in `src/grace-code-memory.ts` (`CBM_READ_ONLY_TOOLS`, `CBM_BLOCKED_TOOLS`, `CBM_ARGS_MAX_BYTES`, `CBM_OUTPUT_MAX_BYTES`, `CBM_ERROR_CODES`, `codeMemoryCommand`) |
| same command without `--code` (0) | 0.13 s / 36 ms | baseline |
| `trace M-CODE-MEMORY --code --strict-contracts --path . --format json` (**1**) | 3.43 s / 3,332 ms | the same 6 misses promoted to errors; exit 1 even though all six symbols are exported in source |
| `trace M-CODE-GRAPH --code --path . --format json` (0) | 4.15 s / 4,058 ms | 8/9 MODULE_MAP entries found; missing `READ_ONLY_TOOLS` (an exported `const` array) |

Raw Octocode MCP `graphrag get-relationships` for `src/grace-code-memory.ts` returned 50 relationships, including 7 `imports` edges (5 outgoing: `grace-common`, `grace-config`, `grace-errors`, `grace-integrations`, `grace-test`; plus imports from `src/grace.ts` and `test/grace-code-memory.test.ts`). So the import graph is correct; the gap is the **symbol inventory for exported `const` declarations**, which affects `trace --code` and `--strict-contracts`.

The two `DECLARED_EDGE_UNUSED` notes above are not evidence that M-CODE-GRAPH does not import M-INTEGRATIONS/M-CONFIG. The adapter passes only source files of affected modules (here M-CLI, M-IMPACT, M-TRACE, M-CODE-GRAPH) to `collectImportEdges`, and the parser restricts edges to both endpoints being in that supplied file set. Dependencies outside the affected set cannot appear, so a direct module's declared dependency can be reported unused. The same behavior produced zero edges for `impact --files src/cart/index.ts` on demo-store even though raw Octocode knows the imports (see Target 2). This is an integration limitation to keep in mind when reading findings.

### CBM (read-only adapter)

| Query (all exit 0) | Observed |
|---|---|
| `get_architecture --project mygrace --args '{"aspects":["languages","entry_points"]}'` | 8,422 nodes / 20,072 edges; TypeScript 126, YAML 13, JavaScript 8, TOML 2, Bash 2; 20 entry points; ~1.02 s |
| `get_architecture --project mygrace --args '{"aspects":["dependencies"]}'` | 26 edge types; `IMPORTS` 1,073, `USES` 4,331, `CALLS` 3,102, `DEFINES` 7,865, etc. |
| `search_graph --project mygrace --args '{"name_pattern":"^CBM_READ_ONLY_TOOLS$","limit":5}'` | 1 result: `mygrace.src.grace-code-memory.CBM_READ_ONLY_TOOLS` `Variable` `src/grace-code-memory.ts` lines 77–91, in=3 out=0 |
| `get_file_outline --project mygrace --args '{"file_path":"src/grace-code-memory.ts","limit":50}'` | 50 rows, including all exported constants (`CBM_ERROR_CODES` lines 63–71, `CBM_READ_ONLY_TOOLS` 77–91, `CBM_BLOCKED_TOOLS` 94–99, `CBM_ARGS_MAX_BYTES` 105, `CBM_OUTPUT_MAX_BYTES` 107) and functions (`buildCodeMemoryInvocation` 282–292, `parseCodeMemoryEnvelope` 374–417, `queryCodeMemory` 779–819, `codeMemoryStatus` 826–916, `codeMemoryCommand` 983–1043) |
| `search_graph` with a regex of the 10 M-CODE-MEMORY `MODULE_MAP` names | **10/10 found** with labels and line ranges |
| `search_graph` with a regex of the 9 M-CODE-GRAPH `MODULE_MAP` names | **9/9 found** (interfaces and variables included) |
| `trace_path --project mygrace --args '{"function_name":"buildCodeMemoryInvocation","direction":"outbound","depth":1,"limit":5}'` | callees_total 3: `invalidArgs`, `normalizeRequest`, `invocationFor` |
| `detect_changes --project mygrace --args '{"scope":"files","changed_limit":5}'` | base `main`, merge_base `0014a6bf96a5fd18e0c1dd8f52d26a6030850a08`, changed_total 18, first 5 returned are `analysis/*` diagram files, seed_symbols 0; page truncated (only a git-diff view, not MyGRACE impact) |
| `check_index_coverage --project mygrace --args '{"paths":["src/grace-code-memory.ts"],"scopes":["src"]}'` | best-effort signal; `unresolved_calls` `metadata_match`, `content_verified=true`, recommendation `read_source_and_verify_calls`; scope `src` has 38 entries (20 returned) |
| `index_status --project mygrace --args '{}'` | ready; indexed_at `2026-12-26T22:23:49Z`; parse_partial 14, unresolved_calls 125; `cross_repo: never_run`; watcher false |

CBM found the same exported constants and command object that Octocode's graphrag inventory omitted, and its `Variable`/`Function`/`Interface` labels match the source declarations. CBM's graph is a snapshot and includes best-effort coverage flags; it is not a proof chain.

## Target 2 — `examples/demo-store`

### Octocode

| Command (exit) | Wall / envelope | Observed |
|---|---|---|
| `impact --files src/money/index.ts --code-graph --path examples/demo-store --format json` (0) | 1.30 s / 1,206 ms | 3 edges, all declared: M-CART→M-CATALOG, M-CART→M-MONEY, M-CATALOG→M-MONEY; no findings |
| same command without `--code-graph` (0) | 0.11 s / 14 ms | baseline |
| `impact --files src/cart/index.ts --code-graph --path examples/demo-store --format json` (0) | 1.29 s / 1,200 ms | 0 edges; 2 info `DECLARED_EDGE_UNUSED` (M-CART's M-CATALOG, M-MONEY) — affected-set filtering described above |
| `trace M-CART --code --path examples/demo-store --format json` (0) | 1.30 s / 1,209 ms | 4/4 entries found (`createCart`, `addItem`, `subtotalCents`, `renderSubtotal`, kind function); base trace without `--code`: 0.10 s / 11 ms |
| raw MCP `graphrag get-relationships` for `src/cart/index.ts` | init 1,149 ms, call 16 ms | 11 relationships: includes imports `src/cart/index.test.ts → src/cart/index.ts`, `src/cart/index.ts → src/catalog/index.ts`, `src/cart/index.ts → src/money/index.ts`, plus `contains` symbol edges |

So on demo-store, Octocode's symbol coverage matches the module contract (4/4), and the raw graph does contain the import edges; the empty result for the cart-only `--code-graph` run is the adapter's affected-file filter, not missing Octocode data.

### CBM

| Query (all exit 0, ~1.02 s) | Observed |
|---|---|
| `get_architecture --project demo-store --args '{"aspects":["languages","entry_points"]}'` | 266 nodes / 334 edges; TypeScript 6, TOML 1; 9 entry points (cart, catalog, money) |
| `get_architecture --project demo-store --args '{"aspects":["dependencies"]}'` | 12 edge types; `IMPORTS` 18, `CALLS` 19, `DEFINES` 236, etc. |
| `get_file_outline --project demo-store --args '{"file_path":"src/cart/index.ts","limit":50}'` | 8 results: `CartItem` Interface 22–26, `Cart` Interface 28–30, `CartError` Class 32–37, constructor 33–36, `createCart` 39–41, `addItem` 49–65, `subtotalCents` 67–69, `renderSubtotal` 71–73 |
| `search_graph --project demo-store --args '{"name_pattern":"^(addItem|createCart)$","limit":5}'` | 2 results: `addItem` (49–65) and `createCart` (39–41), both Function in `src/cart/index.ts` |
| `trace_path --project demo-store --args '{"function_name":"addItem","direction":"outbound","depth":1,"limit":5}'` | callees_total 2: `CartError`, `findProduct` |
| `index_status --project demo-store --args '{}'` | ready; indexed_at `2026-12-26T22:23:51Z`; parse_partial 0, unresolved_calls 3; `cross_repo: never_run` |
| `check_index_coverage --project demo-store --args '{"paths":["src/cart/index.ts"],"scopes":["src"]}'` | best-effort; `unresolved_calls` `metadata_match`; 3 scope entries; recommendation `read_source_and_verify_calls` |

## Target 3 — `/tmp/cbm-iac-fixture`

The fixture contains 8 files on disk: `terraform/main.tf`, `k8s/deployment.yaml`, `helm/Chart.yaml`, `helm/templates/deployment.yaml`, `Dockerfile`, `ansible/deploy.yml`, `.github/workflows/deploy.yml`, and `app/server.mjs`. It has no MyGRACE docs, so Octocode was exercised only through its raw read-only MCP tools (the wired `mygrace impact`/`trace` commands require a MyGRACE docs graph). CBM indexing was done once for this task.

### Octocode raw MCP

| Call | Observed |
|---|---|
| `graphrag get-relationships` node_id `app/server.mjs` | init 1,155 ms, call 3 ms; `isError=false`; 1 relationship: `app/server.mjs → app/server.mjs::handler` (`contains`) |
| `graphrag get-relationships` node_id `terraform/main.tf` | `isError=true`: `GraphRAG operation failed: Node not found: terraform/main.tf (graphrag)` |
| same for `k8s/deployment.yaml`, `helm/templates/deployment.yaml`, `Dockerfile`, `ansible/deploy.yml`, `.github/workflows/deploy.yml` | all `isError=true` with `Node not found: <path> (graphrag)` (init ~1.1 s, call 4–8 ms each) |
| `graphrag search` query `web` | `isError=false`, text `[]` |

Conclusion: Octocode's graph mode recognized the one JavaScript source file and its symbol, but had **no graph nodes for any of the IaC files** in this fixture. We did not run `octocode index` or enable semantic/LLM features; the adapter does not use them either. This is a coverage limitation of the tested setup, not a claim that Octocode can never index YAML/HCL.

### CBM

| Query (all exit 0, ~1.02 s) | Observed |
|---|---|
| `index_repository` (operator, outside adapter; 1.27 s) | 11 files reported indexed (8 files on disk), 48 nodes / 51 edges, parse_partial 2: `helm/templates/deployment.yaml` lines 1–4 and `terraform/main.tf` line 3; status `indexed` |
| `get_architecture --project iac-fixture --args '{"aspects":["languages","entry_points","structure"]}'` | 48 nodes / 51 edges; languages YAML 5, HCL 1; entry point `iac-fixture.app.server.handler`; labels include File 8, Folder 8, Module 8, Variable 7, Class 5, Resource 3, Function 2, Image 2, Branch 1, Chart 1, EnvVar 1, Process 1, Project 1 |
| `search_graph --project iac-fixture --args '{"name_pattern":"web","limit":10}'` | 5 results: Helm Deployment resource `helm/templates/deployment.yaml`, K8s `Deployment/web` and `Service/web` in `k8s/deployment.yaml`, image `ghcr.io/example/web`, Helm `Chart` in `helm/Chart.yaml` |
| `get_file_outline --project iac-fixture --args '{"file_path":"terraform/main.tf","limit":50}'` | 5 rows: `terraform` 1, `provider.aws` 2, `variable.region` 3, `resource.aws_s3_bucket.logs` 4, `resource.aws_iam_role.app` 5–7 (label Class); the file is also flagged partial at line 3 |
| `trace_path --project iac-fixture --args '{"function_name":"handler","direction":"outbound","depth":1,"limit":5}'` | callees_total 0 (handler has no resolved outgoing calls) |
| `trace_path --project iac-fixture --args '{"function_name":"web","direction":"both","depth":2,"limit":10,"mode":"topology"}'` | callees 1: Helm Deployment `helm/templates/deployment.yaml::apps/Deployment/-/<.Release.Name>-web`; callers 1: Helm Chart file; topology names are heterogeneous and do not constitute a deploy/run plan |
| `check_index_coverage --project iac-fixture --args '{"paths":["terraform/main.tf","k8s/deployment.yaml","helm/templates/deployment.yaml","ansible/deploy.yml","Dockerfile",".github/workflows/deploy.yml"]}'` | best-effort; `terraform/main.tf` partial ranges 3–3; `helm/templates/deployment.yaml` partial ranges 1–4; the other four `no_recorded_issue`; `metadata_match` |
| `index_status --project iac-fixture --args '{}'` | ready; indexed_at `2026-12-26T22:21:09Z`; parse_partial 2; unresolved_calls 0; `cross_repo: never_run` |

CBM clearly covers the IaC object graph (Terraform resources/variables, K8s Deployment/Service, Helm chart/template, image) that Octocode's tested graph mode did not, while honestly marking partial parses in Helm/Terraform. The IaC graph is best-effort, and deploy/run/topology traces are not a substitute for reading the manifests or a real deploy plan.

## Accuracy and integration comparison

| Aspect | Octocode 0.29.2 in MyGRACE | CBM 0.13.0 in MyGRACE |
|---|---|---|
| Wiring | Direct provider for `impact --code-graph` and `trace --code`; optional env/config bin, version range `>=0.29 <0.30`, single short-lived MCP session, read-only tools allowlisted | Standalone `mygrace code-memory status|query`; 13-tool read-only allowlist, 4 write tools refused before spawn; **not** wired into `impact`/`trace`; no auto-index |
| Import graph | Accurate file-level `imports` (raw graphrag), 4 module edges on MyGRACE and 3 edges on demo-store; affected-set filtering can hide edges/dependencies and produce `DECLARED_EDGE_UNUSED` notes | `IMPORTS` edges exist (1,073 on MyGRACE, 18 on demo-store); architecture/dependency views; no MyGRACE module-aware mapping |
| Symbol/contract accuracy | Missed 6/10 M-CODE-MEMORY and 1/9 M-CODE-GRAPH exported names (all exported `const` declarations); false `CONTRACT_SYMBOL_MISSING`; `--strict-contracts` exits 1 | Found 10/10 and 9/9 of the same names via `search_graph`, with labels/lines in `get_file_outline`; best-effort coverage flags |
| Architecture / search | GraphRAG relationships & symbol search; no architecture summary in the adapter; semantic index/LLM not used | `get_architecture` (languages, packages, entry points, dependencies, etc.), `search_graph`, `search_code`, `query_graph`, `get_file_outline` |
| IaC | No graph nodes for the fixture's Terraform/K8s/Helm/Dockerfile/Ansible/Actions files in graph mode | Indexed and graphed YAML/HCL resources; parse_partial flags for Helm/Terraform; deploy/run topology limited |
| Setup / cost | 128.6 MB binary; 215 MB small model cache or 1.2 GB default; cold start can fail the 5 s session-open budget; warm integrated command 1.2–4.2 s (base 0.10–0.16 s) | 352.5 MB binary; no model; operator index 1.26–2.27 s per project; ~1.0 s per read query; cache ~30 MB for three projects |
| Trust / safety boundary | External binary and model cache are operator-trusted; read-only MCP session; output parsed defensively; no writes to repo; untrusted data | Manual pinned binary + operator-owned index; read-only adapter; scrubbed env/timeout/output cap; output untrusted; writes refused; cache may contain sensitive code |
| UX failure mode | Missing/unsupported tool degrades to notes; cold model download can look like a hang; timeout message misstates 10 s vs 5 s session budget; can produce false contract warnings | Missing binary/version exits 2 with hints; query errors typed `CBM_*`; status advisory exit 0; needs explicit indexing and re-indexing; index can be stale and carries partial/unresolved flags |

## Recommendation

**Keep both as optional tools; do not narrow to one and do not promote either into core/default behavior.** They answer different questions and both remain untrusted reference inputs; MyGRACE docs graph, `V-M-*`, `mygrace trust`, `trace`/`impact` semantics and `mygrace diagram` remain authoritative.

- **Use Octocode** when you want the existing wired enrichment: `impact --code-graph` for real import edges between affected modules and `trace --code` for `MODULE_MAP` symbol checks in a MyGRACE-governed repository. Pre-warm the model cache (the small pair is the practical default: 215 MB vs 1.2 GB) and keep it optional. Treat `CONTRACT_SYMBOL_MISSING` for `const` exports with suspicion until the symbol-inventory gap is fixed or documented; do not rely on **1** `--strict-contracts` result alone for such modules. Read `DECLARED_EDGE_UNUSED` notes in light of the affected-set filter.
- **Use CBM** when you need code/IaC architecture, overview/schema/search/outline/trace-path queries, or symbol coverage beyond the wired Octocode contract check — especially Terraform/K8s/Helm/Ansible/Dockerfile/Actions in infrastructure repositories. Accept that the operator must install the pinned binary, index and periodically re-index projects, and that `parse_partial`, `unresolved_calls` and stale indexes limit completeness. Keep it standalone and read-only; no auto-enrichment of `impact`/`trace`, no write tools/hooks/daemon, no bundled binary.
- **Follow-ups worth considering (not done in this task):** address/document the Octocode exported-`const` symbol gap before relying on `--strict-contracts`; fix the misleading session-timeout message (5 s session budget vs reported configured timeout); clarify in the adapter/UI why `impact --code-graph` can emit `DECLARED_EDGE_UNUSED` for dependencies outside the affected file set; record the upstream Octocode checksum-file mismatch (`x86_64-unknown-linux-musl.sha256` matches `.mcpb`, not `.tar.gz`) so operators do not treat it as a failed download.

## What was not tested

- **Octocode:** `octocode index`, semantic/embedding/LLM features (`semantic_search`, `view_signatures`, GraphRAG LLM), `structural_search`, watchers/multi-repo; IaC via Octocode indexing; Octocode 0.30 (config migration); other OS/architectures; slow-network model download behavior; cold-start reliability beyond the single runs above; upstream signature verification (only the release metadata/checksum observation above).
- **CBM:** cross-repo mode (the expanded pilot recorded a failure and it remains unverified), write tools (deliberately not called through MyGRACE; the expanded pilot exercised them only in an isolated cache), daemon/Lens, other OS/architectures, real production IaC repositories, large monorepos, incremental freshness/watch, and a real-binary exercise of every error/timeout path (covered by fake-binary tests, not here).
- **Both:** independent or dynamic review/pen-test **NOT PERFORMED**; this is an author-run comparison. No `mygrace trust`/`verify`/`ci`/commit was run. Timings are single-run measurements on a host with concurrent repository edits; no statistical variance or long-running performance claim is made.
