# ADR-18 — TrendRadar as an optional external MCP integration

- **Status:** Accepted (2026-12-16, v4.18.0)
- **Context:** MyGRACE is MIT-licensed and deterministic/offline by default.
  TrendRadar (`sansan0/TrendRadar`, GPL-3.0) offers broad hot-news, RSS,
  stored web-search and trend-analysis data through an MCP server. Copying its
  code/assets into MyGRACE would conflict with MIT distribution and GPL-3.0
  obligations.
- **Decision:** integrate TrendRadar **only as an optional external process**
  over MCP, with a read-only allowlist and no vendored code, assets, prompts or
  configs. TrendRadar stays separately installed and licensed under GPL-3.0;
  MyGRACE keeps its MIT license and release artifacts unchanged.

## Interface

- **CLI:** `mygrace radar <mode> [flags]` (19th command). Modes: `status`,
  `tools`, `latest`, `trending`, `search`, `news-by-date`, `rss`, `rss-search`,
  `rss-status`, `web-search`, `web-search-history`, `web-search-status`,
  `dates`, `trend`, `insights`, `sentiment`, `related`, `summary`, `aggregate`,
  `compare`, `format-guide`, `range`, `call` (23 modes).
- **MCP:** `mygrace_radar` (22nd tool), mapping JSON arguments to the same CLI
  command; read-only; no trust prompt and no `allowCommands`/unsafe override.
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
    "root": "/path/to/TrendRadar",
    "bin": null,
    "url": "http://127.0.0.1:3333/mcp",
    "versionRange": ">=6.12 <6.13",
    "mcpVersionRange": ">=4.2 <4.3",
    "timeoutMs": 15000
  }
}
```

- **stdio (default):** requires `root` (TrendRadar checkout). Launcher order:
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
  `MYGRACE_TRENDRADAR_URL`; global `MYGRACE_INTEGRATIONS=off` also disables it.
- **Caps:** output ≤256 KB, `--args` ≤16 KB, text flags ≤240 chars, limit
  1–100 (default 20), top 1–50 (default 10), days 1–30 (default 7), threshold
  0–1; one short-lived MCP session per invocation, timeout from config, always
  closed. External content is untrusted data (no auto-persist/execute).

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
- Core gates (`lint`, `ci`, `verify`, `trust`, status, etc.) never depend on
  TrendRadar and are unchanged when it is absent.

## Tests and real-install smoke

- CI: `test/grace-radar.test.ts` (14 tests) uses fake stdio and Streamable HTTP
  MCP servers plus CLI E2E; `test/grace-mcp-runtime.test.ts` covers `mygrace_radar`
  schema/argv. Policy/detection tests run cross-platform. No real TrendRadar in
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
- **Operational:** users install/run TrendRadar themselves (Python/uv checkout
  or loopback HTTP MCP server); MyGRACE reports actionable hints when missing.
- **Future:** network-bearing TrendRadar tools, notification dispatch, a
  dedicated config UI or live web search need a new ADR with explicit opt-in
  and a threat-model review.
