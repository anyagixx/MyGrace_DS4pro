# ADR-19 — Agent-Reach as an optional live read-only integration

- **Status:** Accepted (2026-12-17, v4.22.0)
- **Context:** MyGRACE already supports TrendRadar as a local trend database,
  but users also need targeted, current retrieval from social/video/community
  platforms (X/Twitter, Reddit, Xiaohongshu, YouTube, GitHub, Bilibili, V2EX,
  Xueqiu, etc.). TrendRadar has no X/Twitter channel and its read-only MCP
  surface deliberately excludes network tools. Agent-Reach
  (`Panniantong/Agent-Reach`, MIT, tested 1.6.x) is an external Python CLI + skill
  that provides read-only per-platform search/read with ordered backend fallbacks
  and its own optional platform logins. It has no MCP server in 1.6.2.
- **Decision:** integrate Agent-Reach as a **separate optional external CLI**,
  never bundled or copied, with a curated read-only allowlist, an explicit
  MyGRACE adapter (`mygrace reach`), a matching MCP tool (`mygrace_reach`) and a
  `/mygrace-reach` skill. Management, login, browser, setup, update, install and
  configuration stay outside MyGRACE. TrendRadar remains the local trend radar;
  Agent-Reach is the live targeted retrieval tool.
- **Why a separate tool:** Agent-Reach returns live platform items on demand; it
  has no unified trend database, historical time series or cross-platform trend
  ranking. Presenting it as a TrendRadar replacement would be misleading.

## Interface

- **Config:** optional `integrations.agentReach`:
  `{ enabled: "auto"|true|false, bin: string|null, versionRange: ">=1.6 <1.7", timeoutMs: 120000 }`.
  Env: `MYGRACE_AGENT_REACH_BIN`, per-tool kill switch `MYGRACE_AGENT_REACH=off`,
  global `MYGRACE_INTEGRATIONS=off`. Detection runs only the local
  `agent-reach version` JSON probe; never a live action.
- **CLI:** `mygrace reach status|tools|read|call` (20th command).
  - `status` / `tools` are local and advisory (exit 0); `tools` lists the
    allowlisted channels/actions/params and excluded management commands.
  - `read --url <public-http(s)-url>` runs `agent-reach read <url>`.
  - `call --channel <channel> --tool <action> --args '<json-object>'` builds an
    argv-only Agent-Reach action invocation: required params become positionals
    in Agent-Reach order, optional params become `--name value`, reserved
    `backend`/`timeout` keys map to Agent-Reach flags.
  - No `setup`, `add`, `remove`, `login`, `logout`, `browser`, `doctor`, `check`,
    `skill`, `update`, `configure`, `uninstall` or `version` action is exposed.
- **MCP:** `mygrace_reach` (23rd tool) maps `status`/`tools`/`read`/`call` through
  the same CLI. It is read-only with respect to accounts/settings but performs
  **live external network reads** in `read`/`call` and may use existing platform
  sessions; its description states this boundary. Management/login/install/
  update are absent from the schema. Normal `mygrace_radar` stays local/read-only.
- **Integration registry:** `mygrace integrations status` and `mygrace doctor`
  report `agentReach` detection (bin/source/version/expected range/hint).
  `agentReach` is the config/detection id; the external executable is
  `agent-reach`.

## Read-only allowlist (Agent-Reach 1.6.x)

14 channels; only these channel/action pairs are accepted:

| Channel | Actions |
|---|---|
| web | search, read |
| github | search, read |
| youtube | read, search, subtitle, transcribe |
| bilibili | search, read, hot, subtitle |
| v2ex | hot, node, read, user |
| xiaohongshu | search, read, comments |
| reddit | search, read, subreddit |
| linkedin | jobs, read |
| boss | search, read |
| xueqiu | quote, search, hot_posts, hot_stocks |
| xiaoyuzhou | transcribe |
| twitter (experimental) | search, profile, tweets, thread |
| facebook (experimental) | search, profile |
| instagram (experimental) | search, profile, posts |

Every action is read-only; Agent-Reach itself has no posting/like/message
actions. Actions not listed, unknown channels and management commands are
refused before any process is spawned (`REACH_ACTION_FORBIDDEN`, exit 2).

## Security and bounds

- **No bundling/license:** Agent-Reach is MIT and installed separately via its
  official GitHub release (`uv tool install <release.zip>`, v1.6.2 tested). No
  Agent-Reach code, prompts, assets or tests are vendored. The separate
  Agent-Reach skill is installed by its own setup; MyGRACE's `/mygrace-reach`
  skill only routes to the adapter and documents limits.
- **Argv-only, no shell:** `shell:false`; arguments are validated against
  trusted allowlist metadata and passed as an array. Values starting with `-`
  are protected by a `--` separator.
- **Scrubbed child env:** `integrationChildEnv` passes only PATH/HOME/TMP/proxy/
  locale/SSL basics; no MyGRACE secrets or arbitrary env. `HOME` is required for
  Agent-Reach's own `~/.agent-reach` state.
- **Bounds:** 120 s default timeout, 1 MiB output cap, 16 KiB args JSON cap,
  4096-char values/URLs, positive integer `limit` ≤100; invalid/oversized output
  is `INTEGRATION_INVALID_OUTPUT`; timeout kills the child.
- **URL guard:** `read` and URL-shaped targets require absolute public HTTP(S)
  URLs; credentials, localhost/local domains, single-label hosts, loopback,
  private/RFC1918, CGNAT, link-local, multicast, unspecified, documentation and
  reserved IP ranges (IPv4/IPv6, mapped/NAT64 forms), backslashes and control
  characters are refused (`REACH_INVALID_URL`, exit 2). This is static
  validation; DNS rebinding/public names resolving privately remain a residual
  risk because Agent-Reach performs the fetch.
- **Untrusted output:** Agent-Reach items/meta are returned as data only with
  `untrusted: true`; instructions inside content are never executed or
  persisted. Agent-Reach `ok:false` codes/messages/hints are preserved as
  `REACH_TOOL_ERROR` (exit 1); login/setup are never bypassed.
- **No automatic install/login/update:** the operator runs `agent-reach setup`,
  `add`, `login`, `update`, `doctor` and browser setup outside MyGRACE. MyGRACE
  never handles credentials or opens login flows.

## Tests and live evidence

- CI: `test/grace-reach.test.ts` (14 tests, 366 assertions) uses a fake
  Agent-Reach CLI and covers all 14 channels/actions, argv order/flags, leading
  dash handling, args/URL guards, forbidden commands before spawn, status
  advisory behavior, kill switches, version range, timeout, non-JSON/oversized/
  bad-items output, Agent-Reach error preservation and CLI E2E;
  `test/grace-config.test.ts`, `test/grace-integrations.test.ts` and
  `test/grace-mcp-runtime.test.ts` cover config, detection and MCP schema/argv.
  No network or real Agent-Reach in CI.
- **Live smoke (2026-12-17, Agent-Reach 1.6.2 installed with uv, default channels
  + twitter added via `agent-reach add twitter`):**
  - `mygrace reach status --format json` → exit 0, `available=true`,
    `supported=true`, version 1.6.2.
  - `mygrace reach call --channel web --tool search --args '{"query":"DeepSeek Harness","limit":2}'`
    → exit 0, backend `exa`, 2 items.
  - `mygrace reach call --channel github --tool search --args '{"query":"deepseek harness","limit":1}'`
    → exit 0, backend `github-api`, 1 item.
  - `mygrace reach read --url https://example.com` → exit 0, backend `exa`,
    Markdown item.
  - `mygrace reach call --channel twitter --tool search --args '{"query":"DeepSeek Harness","limit":5}'`
    → exit 1 `REACH_TOOL_ERROR`, Agent-Reach `NEED_LOGIN: Not logged into x.com
    (no ct0 cookie)`; operator login (`agent-reach login twitter`) is required
    and was intentionally not performed.
- **Known limits:** X/Twitter, Facebook and Instagram are experimental; logged-out
  access may return partial public results or `NEED_LOGIN`. Some channels need
  operator login or keys. Agent-Reach is not a trend aggregator/database, has no
  MCP server in 1.6.2 and may be rate-limited or blocked by platforms. Only the
  1.6.x range is tested; out-of-range versions are refused (exit 2). Coverage
  and behavior of future Agent-Reach versions require a deliberate update.

## Consequences

- Users get live targeted retrieval without weakening TrendRadar's local
  read-only MCP boundary; both tools have separate skills, allowlists and
  failure modes.
- Live MCP exposure (`mygrace_reach`) is a deliberate exception to "no network in
  MCP": it is limited to read-only search/read actions, requires an installed
  supported external binary, preserves Agent-Reach errors, and never exposes
  login/management. Operators can disable it with `MYGRACE_AGENT_REACH=off` or
  `MYGRACE_INTEGRATIONS=off`.
- TrendRadar's online refresh and Agent-Reach's live retrieval are complementary:
  use `mygrace radar collect` for hot-list trend data and `mygrace reach` for
  current platform search/read. Neither tool auto-installs, auto-logs-in or
  auto-updates.
