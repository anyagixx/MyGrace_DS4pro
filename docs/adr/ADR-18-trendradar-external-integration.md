# ADR-18 — TrendRadar as an optional external MCP integration

- **Status:** Accepted (2026-12-16, v4.18.0); amended 2026-12-16 (v4.20.0 managed installer lifecycle)
- **Context:** MyGRACE is MIT-licensed and deterministic/offline by default.
  TrendRadar (`sansan0/TrendRadar`, GPL-3.0) offers broad hot-news, RSS,
  stored web-search and trend-analysis data through an MCP server. Copying its
  code/assets into MyGRACE would conflict with MIT distribution and GPL-3.0
  obligations.
- **Decision:** integrate TrendRadar **only as an optional external process**
  over MCP, with a read-only allowlist and no vendored code, assets, prompts or
  configs. TrendRadar stays separately installed and licensed under GPL-3.0;
  MyGRACE keeps its MIT license and release artifacts unchanged.
- **v4.20.0 amendment:** MyGRACE may explicitly install/update/uninstall the
  external application into a managed user folder (`~/.mygrace/integrations/trendradar`
  by default), selecting only tags inside the tested version ranges and
  preserving user config/output. Read-only queries and the MCP tool never
  download, install or update; there is no per-call automatic download.

## Interface

- **CLI:** `mygrace radar <mode> [flags]` (19th command). Modes: `status`,
  `tools`, `latest`, `trending`, `search`, `news-by-date`, `rss`, `rss-search`,
  `rss-status`, `web-search`, `web-search-history`, `web-search-status`,
  `dates`, `trend`, `insights`, `sentiment`, `related`, `summary`, `aggregate`,
  `compare`, `format-guide`, `range`, `call` (23 read-only modes). Explicit
  CLI-only lifecycle actions: `install [--version <tag>] [--force]`,
  `update [--check] [--version <tag>]`, `uninstall`; `status --check-updates`
  reports installed/latest compatible without installing.
- **MCP:** `mygrace_radar` (22nd tool), mapping JSON arguments to the same CLI
  query/status command; read-only; never installs or updates; no trust prompt
  and no `allowCommands`/unsafe override.
- **Integration registry:** `mygrace integrations status` and `mygrace doctor`
  report `trendradar` detection (available/supported/versions/transport/hint).
  Detection is local/read-only and never spawns a process; `mygrace radar
  status` optionally probes the MCP server and sanitizes `get_system_status`
  (drops `project_root`, cache details).

## Read-only allowlist (21 tools)

`resolve_date_range`, `get_latest_news`, `get_trending_topics`,
`get_latest_rss`, `search_rss`, `get_rss_feeds_status`,
`get_latest_web_search`, `search_web_history`, `get_web_search_status`,
`get_news_by_date`, `analyze_topic_trend`, `analyze_data_insights`,
`analyze_sentiment`, `find_related_news`, `generate_summary_report`,
`aggregate_news`, `compare_periods`, `search_news`, `get_system_status`,
`list_available_dates`, `get_channel_format_guide`.

**Excluded by design (10):** `live_web_search`, `read_article`,
`read_articles_batch` (outbound network), `trigger_crawl`,
`send_notification`, `sync_from_remote` (mutations/network/side effects),
`check_version` (network), `get_current_config`,
`get_notification_channels`, `get_storage_status` (secret-bearing
config/notification/storage data). `call` rejects anything outside the
allowlist before opening a session.

## Configuration and transports

```json
"integrations": {
  "trendradar": {
    "enabled": "auto",
    "transport": "stdio",
    "root": null,
    "bin": null,
    "installDir": null,
    "url": "http://127.0.0.1:3333/mcp",
    "versionRange": ">=6.12 <6.13",
    "mcpVersionRange": ">=4.2 <4.3",
    "timeoutMs": 15000
  }
}
```

- **Install dir / auto-detection:** `integrations.trendradar.installDir` selects
  the managed folder (null → `$HOME/.mygrace/integrations/trendradar`);
  `MYGRACE_TRENDRADAR_INSTALL_DIR` overrides it. `~` expands to home; a relative
  path resolves from the project root. When `root` is unset, detection
  auto-uses the managed folder if it exists; an explicit `root` still wins.
- **stdio (default):** uses `root`, or the auto-detected managed folder when
  `root` is unset. Launcher order:
  `integrations.trendradar.bin` → `MYGRACE_TRENDRADAR_BIN` →
  `<root>/.venv/bin/python` (or Windows `Scripts/python.exe`) → `uv` on PATH.
  Python/uv launch `-m mcp_server.server --project-root <root>`; other
  executables are treated as wrappers. `cwd=root`, argv-only, `shell:false`,
  scrubbed child env (`integrationChildEnv`), no MyGRACE secrets forwarded.
- **HTTP:** `transport="http"` connects to a loopback URL only
  (`127.0.0.1`, `localhost`, `::1`); non-loopback env/config URLs are rejected.
  `root` is still required for version verification (`version`/`version_mcp`);
  without it detection reports unverified and queries refuse.
- **Env:** `MYGRACE_TRENDRADAR=off` (local kill switch),
  `MYGRACE_TRENDRADAR_ROOT`, `MYGRACE_TRENDRADAR_BIN`,
  `MYGRACE_TRENDRADAR_URL`, `MYGRACE_TRENDRADAR_INSTALL_DIR`,
  `MYGRACE_TRENDRADAR_UV`; global `MYGRACE_INTEGRATIONS=off` also disables it.
- **Caps:** output ≤256 KB, `--args` ≤16 KB, text flags ≤240 chars, limit
  1–100 (default 20), top 1–50 (default 10), days 1–30 (default 7), threshold
  0–1; one short-lived MCP session per invocation, timeout from config, always
  closed. External content is untrusted data (no auto-persist/execute).

## Managed install/update lifecycle (v4.20.0)

The managed lifecycle exists so the external checkout does not become a stale
`/tmp` copy, without turning every model call into a network/install action.

- **Source and version choice:** GitHub Releases for TrendRadar has no assets;
  the installer reads semver tags from `api.github.com/repos/sansan0/TrendRadar/tags`,
  reads `version`/`version_mcp` from each tag's raw files, and selects the
  newest tag satisfying both tested ranges. `--version` names an existing tag
  and is also range-checked; out-of-range tags fail `RADAR_VERSION_UNSUPPORTED`
  (exit 2) until MyGRACE's tested ranges are deliberately updated. No `master`
  download and no untested version.
- **Download/verify/install:** the official codeload tag tarball is capped at
  128 MB; tar entry names with absolute paths or `..` are refused; extraction
  uses `--strip-components=1` and argv-only `tar`. The staged tree must contain
  `version`, `version_mcp`, `mcp_server/`, and the version files must match the
  selected tag. `uv sync` runs in the staging folder (`uv` from
  `MYGRACE_TRENDRADAR_UV` or PATH; absence is exit 2 before download; failure or
  timeout leaves the old install untouched).
- **User data and atomic swap:** existing `config/`, `output/` and `.env` are
  copied into staging before `uv sync`; the staged tree receives `state.json`
  (schema/tag/version/mcpVersion/commit/source/installedAt/installedBy) and is
  swapped into place by rename. The previous managed folder is kept as
  `.trendradar-backup-*` next to `installDir`; on failure staging is removed and
  the previous install restored. The installer refuses a pre-existing unmanaged
  folder, the filesystem root, the project root, and already-installed/non-installed
  misuse (typed exit-2 errors).
- **Check vs. update:** `update --check` is read-only (no download) and returns
  installed/latest/updateAvailable plus latestTag/version/mcpVersion;
  `update` is a no-op when already current. `status --check-updates` attaches
  an update check to the advisory status, reporting errors as data. Uninstall
  removes only a managed folder.
- **Network boundary:** explicit network operations are `radar install`,
  `update [--check]`, `status --check-updates` (GitHub API/raw/codeload) and the
  child `uv sync` (PyPI). Read-only queries, MCP `mygrace_radar`, `integrations
  status`, `doctor`, lint/ci/verify/trust and all core gates do not download or
  update external code. Each per-call download/auto-update would require a new
  ADR and threat-model review.
- **Freshness limit:** code/dependency updates are not news refreshes; the
  user's TrendRadar crawler/RSS/web-search schedule must populate local data.
  MyGRACE never crawls and never auto-fetches news.
- **Residual supply-chain risk:** the installer trusts official GitHub TLS/tag
  resolution and the upstream repository; TrendRadar publishes no signed
  release assets or independent checksums. It verifies the staged
  `version`/`version_mcp`/`mcp_server` contents and tested ranges, but an
  upstream compromise within a compatible tag would still be installed. That is
  why installation/update is an explicit operator action (never automatic on a
  query), why read-only MCP has no lifecycle actions, and why updating to new
  tested ranges should be reviewed in a MyGRACE change.
- **Real install smoke (2026-12-16, managed default folder
  `~/.mygrace/integrations/trendradar`, GPL-3.0 external):**
  - `mygrace radar install --format json` → exit 0, installed 6.12.0 / MCP 4.2.0
    (`v6.12.0`), state committed, `uv sync` succeeded (232 MB including `.venv`).
  - `mygrace radar status --check-updates --format json` → exit 0,
    `connected: true`, `managed: true`, root the managed folder, versions
    6.12.0/4.2.0, `updateAvailable: false`; `update --check` → exit 0,
    "up to date (latest tested v6.12.0)".
  - `mygrace radar news-by-date --range "2025-12-27" --limit 2 --format json`
    → exit 0, `get_news_by_date` success with 2 stored demo items (no mutation,
    no query-time network). Real current-data queries still depend on
    TrendRadar's own collection schedule.

## Version pinning

Both `version` (TrendRadar app) and `version_mcp` (MCP server) files in `root`
must parse and satisfy the configured ranges. Current tested ranges:
TrendRadar `>=6.12 <6.13`, MCP `>=4.2 <4.3` (6.12.0 / 4.2.0). Missing or
out-of-range versions → `INTEGRATION_UNSUPPORTED_VERSION` (exit 2 for queries);
unsupported stdio versions are never spawned.

## Error behavior

- `status`: advisory exit 0; `tools`: local list, exit 0.
- Queries: disabled/unavailable/unsupported → exit 2 (`INTEGRATION_*`);
  MCP timeout/initialize failure/non-JSON/oversized output → exit 1; TrendRadar
  `success:false` → exit 1 with `RADAR_TOOL_ERROR` finding and `data.result`
  preserved; usage/required-flag/excluded-tool errors → exit 2.
- Managed lifecycle: typed `RADAR_INSTALL_*` / `RADAR_VERSION_*` /
  `RADAR_ALREADY_INSTALLED` / `RADAR_NOT_INSTALLED` errors (exit 2 for missing
  uv, unsafe/unmanaged dirs, unsupported/missing tags, misuse; exit 1 for
  network/archive/uv-sync failures), with `hint` and no partial replacement.
- Core gates (`lint`, `ci`, `verify`, `trust`, status, etc.) never depend on
  TrendRadar and are unchanged when it is absent.

## Tests and real-install smoke

- CI: `test/grace-radar.test.ts` (14 tests) uses fake stdio and Streamable HTTP
  MCP servers plus CLI E2E; `test/grace-mcp-runtime.test.ts` covers `mygrace_radar`
  schema/argv; `test/grace-radar-install.test.ts` (11 tests) injects fetch/uv/tar
  side effects for managed release selection, staging/preservation/backup,
  check/update/uninstall, errors and tar safety (one tiny real tar fixture).
  Policy/detection tests run cross-platform. No real TrendRadar/GitHub/uv in
  CI, no network.
- **Real smoke (2026-12-16, `/tmp/trendradar`, GPL-3.0 checkout, `uv sync`,
  TrendRadar 6.12.0 / MCP 4.2.0, stdio via `.venv/bin/python`):**
  - `MYGRACE_TRENDRADAR_ROOT=/tmp/trendradar mygrace radar status --format json`
    → exit 0, `connected: true`, versions 6.12.0/4.2.0, `supported: true`.
  - `... radar range --query "today" --format json` → exit 0, returned
    `date_range` 2026-12-16..2026-12-16.
  - `... radar news-by-date --range "2025-12-27" --limit 2 --format json` →
    exit 0, returned stored demo news items (no mutation, no network).
  - `... radar latest --limit 2 --format json` → exit 1 with
    `RADAR_TOOL_ERROR`: the checkout has only 2025-12-21..27 demo data, so there
    is no current batch; recorded honestly, not a hidden failure.
  - Re-runnable script: `MYGRACE_TRENDRADAR_ROOT=/tmp/trendradar bun run
    test:integrations:trendradar` (status + range required; news/latest reported
    honestly). Passed on 2026-12-16: `connected=true app=6.12.0 mcp=4.2.0
    supported=true`, `range: success=true`, `news-by-date: success=true items=2`.
- Not exercised in Phase 1: live network reads (`live_web_search`,
  `read_article`), notifications, crawling, sync, remote storage, config
  inspection, HTTP against a real Docker TrendRadar (fake HTTP server covers the
  transport), Windows launcher paths (unit logic only).

## Consequences and limits

- **License:** no TrendRadar code/assets/prompts/tests are in MyGRACE; only
  protocol calls and independently written adapter code. TrendRadar's GPL-3.0
  terms remain with its own distribution; this ADR is an engineering boundary,
  not legal advice.
- **Trust/security:** external news content can contain prompt-injection text;
  it is labeled untrusted, returned as data only and never executed or
  persisted automatically. Tool output is capped and parsed defensively.
- **Operational:** users may run `mygrace radar install` (needs `uv` and `tar`)
  or manage their own checkout/loopback HTTP server; the read-only resolver
  auto-detects the managed folder when `root` is unset. `radar update --check`
  shows compatible updates; MyGRACE never updates on ordinary queries.
- **Future:** network-bearing TrendRadar tools, notification dispatch, automatic
  per-query download/update, a dedicated config UI or live web search need a
  new ADR with explicit opt-in and a threat-model review.

## v4.22.0 amendment — explicit CLI-only live/crawl actions

The original decision excluded `trigger_crawl`, `live_web_search`,
`read_article` and `read_articles_batch` from normal queries and MCP. The user
asked for an online TrendRadar radar while keeping the local read-only query
surface intact, so v4.22.0 adds three **explicit CLI-only** actions:

- `mygrace radar collect` → `trigger_crawl` (`save_to_local: true`; optional
  `--platforms`, `--include-urls`).
- `mygrace radar live-search --query … [--limit …] [--days …]` →
  `live_web_search` (query/count/freshness_days; provider errors preserved).
- `mygrace radar read-article --url …` → `read_article` (absolute public HTTP(S)
  URL only; credentials/loopback/private/link-local/multicast/unspecified hosts
  refused before spawn as `RADAR_INVALID_URL`, exit 2).

Boundary preserved: `RADAR_ALLOWED_TOOLS` remains the same 21 local tools;
`RADAR_MODES` remains 23; the three actions are absent from MCP `mygrace_radar`,
the `call` allowlist and `tools` normal allowlist. They are advertised as
`liveModes` in `radar tools` and documented as CLI-only. Live actions use
`max(config.integrations.trendradar.timeoutMs, 180000)` for MCP connect/call;
normal queries keep the configured timeout. `send_notification`,
`sync_from_remote`, `check_version`, config/notification/storage tools and
`read_articles_batch` remain excluded. This is an explicit operator action, not
a per-query auto-fetch.

Live smoke on 2026-12-17 (managed TrendRadar 6.12.0 / MCP 4.2.0):

- `mygrace radar collect --format json` → exit 0, `status: completed`, 11
  platforms / 254 items, saved to SQLite and `output/txt|html/2026-12-17`;
  `radar dates` then reported fresh date `2026-12-17`.
- `radar live-search --query "DeepSeek Harness"` → exit 1 with
  `RADAR_TOOL_ERROR` preserving TrendRadar's `API_KEY_MISSING` (no
  `WEB_SEARCH_API_KEY`/provider key configured); this is an honest provider
  prerequisite, not a network bypass.
- `radar read-article --url https://example.com` → exit 1 with
  `RADAR_TOOL_ERROR` preserving `FETCH_FAILED` (Jina HTTP 403 in this
  environment); Agent-Reach `read` is the fallback for public article reading.

Live search/read-article remain subject to TrendRadar's configured provider and
network reachability; `collect` is the working online refresh path in this
installation. Future broader network exposure still needs a new ADR/opt-in.
