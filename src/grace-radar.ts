#!/usr/bin/env bun
/**
 * MyGRACE — optional external TrendRadar MCP integration (ADR-18).
 *
 * TrendRadar is a separately installed GPL-3.0 application; MyGRACE never
 * bundles or copies its code. This module talks to its MCP server over stdio or
 * loopback HTTP, calls only an allowlist of read-only tools, caps/timeouts every
 * call, treats responses as untrusted data, and never gates the core commands.
 * The integration is disabled unless configured; failures are typed errors or
 * advisory status, never stack traces.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Read-only TrendRadar MCP adapter (status, curated local-data queries, generic allowlisted call) over stdio or loopback HTTP.
//   SCOPE: Detection/session policy, allowlist + argument validation, defensive JSON extraction/size caps, CLI `radar`; no writes, no mutation/network tools, no core-gate changes.
//   DEPENDS: @modelcontextprotocol/sdk, citty, grace-config, grace-integrations, grace-common, grace-errors, grace-test, node:process, node:path
//   LINKS: ROADMAP.md (ADR-18), docs/adr/ADR-18-trendradar-external-integration.md
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   RADAR_ALLOWED_TOOLS     — read-only TrendRadar MCP tools this adapter may call
//   RADAR_EXCLUDED_TOOLS    — mutating/network/secret-bearing tools refused by design
//   RADAR_MODES             — curated CLI/MCP modes → allowlisted tool + argument mapping
//   RadarData/RadarResult   — stable JSON payloads for `radar`
//   runRadarStatus()        — detection + optional MCP status probe (advisory, exit 0)
//   runRadar()              — one short-lived MCP session, allowlisted query, normalized result
//   radarCommand            — `mygrace radar <mode> [flags]` (19th command)
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v4.18.0 (ADR-18) — external GPL-3.0 TrendRadar integration: stdio + loopback HTTP,
//   pinned version ranges, read-only allowlist (21 local tools + generic call),
//   22 curated modes, option/range/limit caps, typed degradation, no trust prompt.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { resolve } from "node:path";
import type { MyGraceConfig } from "./grace-config";
import { tryLoadConfig } from "./grace-config";
import { tryFindProjectRoot } from "./grace-common";
import {
  INTEGRATION_FINDING_CODES,
  integrationChildEnv,
  resolveTrendRadarIntegration,
} from "./grace-integrations";
import type { IntegrationStatus } from "./grace-integrations";
import { EXIT, MyGraceError, UsageError, createEnvelope, finding } from "./grace-errors";
import { parseOutputFormat, runCommandOutcome } from "./grace-test";
import {
  RADAR_MANAGED_ACTIONS,
  checkRadarUpdatesSafe,
  installRadar,
  uninstallRadar,
  updateRadar,
} from "./grace-radar-install";
import type { RadarInstallResult, RadarInstallDeps, RadarUpdateResult } from "./grace-radar-install";

// START_BLOCK_POLICY
/** Read-only local TrendRadar tools (ADR-18 allowlist; no network, mutation, or secret-bearing tools). */
export const RADAR_ALLOWED_TOOLS = [
  "resolve_date_range",
  "get_latest_news",
  "get_trending_topics",
  "get_latest_rss",
  "search_rss",
  "get_rss_feeds_status",
  "get_latest_web_search",
  "search_web_history",
  "get_web_search_status",
  "get_news_by_date",
  "analyze_topic_trend",
  "analyze_data_insights",
  "analyze_sentiment",
  "find_related_news",
  "generate_summary_report",
  "aggregate_news",
  "compare_periods",
  "search_news",
  "get_system_status",
  "list_available_dates",
  "get_channel_format_guide",
] as const;

/** Explicitly refused tools: side effects, outbound network, or secret-bearing config/notification data. */
export const RADAR_EXCLUDED_TOOLS = [
  "live_web_search",
  "read_article",
  "read_articles_batch",
  "trigger_crawl",
  "send_notification",
  "sync_from_remote",
  "check_version",
  "get_current_config",
  "get_notification_channels",
  "get_storage_status",
] as const;

const ALLOWED = new Set<string>(RADAR_ALLOWED_TOOLS);
const MAX_OUTPUT_BYTES = 256 * 1024;
const MAX_ARGS_BYTES = 16 * 1024;
const MAX_TEXT = 240;
const SESSION_OPEN_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 2_000;
// END_BLOCK_POLICY

export interface RadarModeInfo {
  tool: string;
  description: string;
}

/** Curated modes exposed by `mygrace radar` / `mygrace_radar`. */
export const RADAR_MODES: Record<string, RadarModeInfo> = {
  status: { tool: "get_system_status", description: "Detect TrendRadar and probe its MCP server (advisory, exit 0)" },
  tools: { tool: "", description: "List curated modes and the read-only tool allowlist" },
  latest: { tool: "get_latest_news", description: "Latest crawled hot-list news" },
  trending: { tool: "get_trending_topics", description: "Trending topic statistics" },
  search: { tool: "search_news", description: "Search news history" },
  "news-by-date": { tool: "get_news_by_date", description: "News for a date range" },
  rss: { tool: "get_latest_rss", description: "Latest RSS items" },
  "rss-search": { tool: "search_rss", description: "Search RSS items" },
  "rss-status": { tool: "get_rss_feeds_status", description: "RSS feed and data status" },
  "web-search": { tool: "get_latest_web_search", description: "Latest stored web-search results (no network)" },
  "web-search-history": { tool: "search_web_history", description: "Search stored web-search history (no network)" },
  "web-search-status": { tool: "get_web_search_status", description: "Stored web-search data status" },
  dates: { tool: "list_available_dates", description: "Available local/remote data dates" },
  trend: { tool: "analyze_topic_trend", description: "Topic trend analysis" },
  insights: { tool: "analyze_data_insights", description: "Platform/keyword data insights" },
  sentiment: { tool: "analyze_sentiment", description: "Sentiment analysis" },
  related: { tool: "find_related_news", description: "Find news related to a headline" },
  summary: { tool: "generate_summary_report", description: "Daily/weekly summary report" },
  aggregate: { tool: "aggregate_news", description: "Cross-platform news aggregation" },
  compare: { tool: "compare_periods", description: "Compare two periods" },
  "format-guide": { tool: "get_channel_format_guide", description: "Notification channel format guide (static)" },
  range: { tool: "resolve_date_range", description: "Resolve a natural-language date expression" },
  call: { tool: "", description: "Call any allowlisted read-only tool with JSON arguments (--tool, --args)" },
};

const LIMIT_DEFAULT = 20;
const LIMIT_MAX = 100;
const TOP_DEFAULT = 10;
const TOP_MAX = 50;
const DAYS_DEFAULT = 7;
const DAYS_MAX = 30;

function compact(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

function textOf(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text === "" ? undefined : text;
}

function flagText(args: Record<string, unknown>, key: string): string | undefined {
  return textOf(args, key);
}

function csv(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  if (parts.length > 50) throw new UsageError("At most 50 comma-separated values are allowed.");
  for (const part of parts) {
    if (part.length > MAX_TEXT) throw new UsageError("A comma-separated value is too long.");
  }
  return [...new Set(parts)];
}

function intInRange(name: string, raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new UsageError(`--${name} must be an integer between ${min} and ${max}.`);
  const value = Number(raw);
  if (value < min || value > max) throw new UsageError(`--${name} must be an integer between ${min} and ${max}.`);
  return value;
}

function floatInRange(name: string, raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new UsageError(`--${name} must be a number between ${min} and ${max}.`);
  }
  return value;
}

function booleanOf(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  return typeof value === "boolean" ? value : undefined;
}

function shortText(name: string, value: string | undefined, required = false): string | undefined {
  if (value === undefined) {
    if (required) throw new UsageError(`--${name} is required for this radar mode.`);
    return undefined;
  }
  if (value.length > MAX_TEXT) throw new UsageError(`--${name} is too long (max ${MAX_TEXT} characters).`);
  return value;
}

function safeStringArray(name: string, value: string | undefined): string[] | undefined {
  return csv(shortText(name, value));
}

export interface RadarData {
  source: "trendradar";
  action: string;
  tool: string | null;
  trendradarVersion: string | null;
  mcpVersion: string | null;
  transport: "stdio" | "http" | null;
  result?: unknown;
  notes?: string[];
}

export interface RadarStatusData {
  source: "trendradar";
  action: "status";
  integration: IntegrationStatus;
  connected: boolean;
  reportedVersion: string | null;
  system: unknown;
  error: string | null;
  updates?: unknown;
}

/** Build the tool arguments for a curated mode; validates required flags and caps. */
export function radarArguments(action: string, args: Record<string, unknown>): { tool: string; callArgs: Record<string, unknown> } {
  if (action === "call") {
    const tool = shortText("tool", flagText(args, "tool"), true)!;
    if (!ALLOWED.has(tool)) {
      const excluded = (RADAR_EXCLUDED_TOOLS as readonly string[]).includes(tool);
      throw new UsageError(
        excluded
          ? `Tool "${tool}" is excluded: only read-only local tools are allowed (no network, mutations, secrets).`
          : `Tool "${tool}" is not in the read-only allowlist. Run \`mygrace radar tools\` to list allowed tools.`
      );
    }
    const raw = flagText(args, "args");
    if (raw === undefined) return { tool, callArgs: {} };
    if (Buffer.byteLength(raw, "utf8") > MAX_ARGS_BYTES) throw new UsageError(`--args is too large (max ${MAX_ARGS_BYTES} bytes).`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new UsageError("--args must be valid JSON.");
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new UsageError("--args must be a JSON object.");
    }
    return { tool, callArgs: parsed as Record<string, unknown> };
  }
  const info = RADAR_MODES[action];
  if (info === undefined || action === "status" || action === "tools") {
    throw new UsageError(`Unknown radar mode "${action}". Run \`mygrace radar tools\` for the list.`);
  }
  const platforms = safeStringArray("platforms", flagText(args, "platforms"));
  const feeds = safeStringArray("feeds", flagText(args, "feeds"));
  const topics = safeStringArray("topics", flagText(args, "topics"));
  const range = shortText("range", flagText(args, "range"));
  const mode = shortText("mode", flagText(args, "mode"));
  const limit = intInRange("limit", flagText(args, "limit"), LIMIT_DEFAULT, 1, LIMIT_MAX);
  const top = intInRange("top", flagText(args, "top"), TOP_DEFAULT, 1, TOP_MAX);
  const days = intInRange("days", flagText(args, "days"), DAYS_DEFAULT, 1, DAYS_MAX);
  const includeUrl = booleanOf(args, "include-urls") === true ? true : undefined;
  const includeSummary = booleanOf(args, "include-summary") === true ? true : undefined;
  const query = () => shortText("query", flagText(args, "query"), true)!;
  const topic = () => shortText("topic", flagText(args, "topic"), true)!;
  const threshold = (fallback: number) => floatInRange("threshold", flagText(args, "threshold"), fallback, 0, 1);
  let callArgs: Record<string, unknown>;
  switch (action) {
    case "latest":
      callArgs = { platforms, limit, include_url: includeUrl };
      break;
    case "trending":
      callArgs = {
        top_n: top,
        mode: mode ?? "current",
        extract_mode: flagText(args, "extract") === "auto" ? "auto_extract" : flagText(args, "extract") ?? "keywords",
      };
      break;
    case "search":
      callArgs = {
        query: query(),
        search_mode: mode ?? "keyword",
        date_range: range,
        platforms,
        limit,
        include_url: includeUrl,
      };
      break;
    case "news-by-date":
      callArgs = { date_range: range, platforms, limit, include_url: includeUrl };
      break;
    case "rss":
      callArgs = { feeds, days, limit, include_summary: includeSummary };
      break;
    case "rss-search":
      callArgs = { keyword: query(), feeds, days, limit, include_summary: includeSummary };
      break;
    case "rss-status":
      callArgs = {};
      break;
    case "web-search":
      callArgs = { topics, days, limit, include_summary: includeSummary };
      break;
    case "web-search-history":
      callArgs = { keyword: query(), topics, days, limit, include_summary: includeSummary };
      break;
    case "web-search-status":
      callArgs = {};
      break;
    case "dates":
      callArgs = { source: flagText(args, "source") ?? "both" };
      break;
    case "trend":
      callArgs = {
        topic: topic(),
        analysis_type: mode ?? "trend",
        date_range: range,
        granularity: flagText(args, "granularity"),
      };
      break;
    case "insights":
      callArgs = {
        insight_type: mode ?? "platform_compare",
        topic: shortText("topic", flagText(args, "topic")),
        date_range: range,
        top_n: top,
      };
      break;
    case "sentiment":
      callArgs = { topic: topic(), platforms, date_range: range, limit, include_url: includeUrl };
      break;
    case "related":
      callArgs = {
        reference_title: query(),
        date_range: range,
        threshold: threshold(0.5),
        limit,
        include_url: includeUrl,
      };
      break;
    case "summary":
      callArgs = { report_type: mode ?? "daily", date_range: range };
      break;
    case "aggregate":
      callArgs = {
        date_range: range,
        platforms,
        similarity_threshold: threshold(0.7),
        limit,
        include_url: includeUrl,
      };
      break;
    case "compare":
      callArgs = {
        period1: shortText("range1", flagText(args, "range1"), true)!,
        period2: shortText("range2", flagText(args, "range2"), true)!,
        topic: shortText("topic", flagText(args, "topic")),
        compare_type: mode ?? "overview",
        platforms,
        top_n: top,
      };
      break;
    case "format-guide":
      callArgs = { channel: shortText("channel", flagText(args, "channel")) };
      break;
    case "range":
      callArgs = { expression: query() };
      break;
    default:
      throw new UsageError(`Unknown radar mode "${action}". Run \`mygrace radar tools\` for the list.`);
  }
  return { tool: info.tool, callArgs: compact(callArgs) };
}

export interface RadarSessionOptions {
  root: string;
  config: MyGraceConfig;
  env?: NodeJS.ProcessEnv;
}

type SessionOutcome =
  | { ok: true; client: Client; status: IntegrationStatus; timeoutMs: number }
  | { ok: false; error: MyGraceError; status: IntegrationStatus };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstLine(text: string): string {
  return (text.split(/\r?\n/)[0] ?? "").slice(0, 200);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`${label} timed out after ${ms} ms`)), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        rejectPromise(error);
      }
    );
  });
}

async function closeQuietly(client: Client): Promise<void> {
  try {
    await withTimeout(client.close(), CLOSE_TIMEOUT_MS, "client.close");
  } catch {
    // best effort
  }
}

function radarError(code: string, message: string, status: IntegrationStatus, exitCode: number = EXIT.FINDINGS): MyGraceError {
  return new MyGraceError(code, message, { exitCode: exitCode as 1 | 2, hint: status.hint ?? undefined });
}

function unavailableError(status: IntegrationStatus): MyGraceError {
  if (!status.enabled) {
    return new MyGraceError("INTEGRATION_UNAVAILABLE", `TrendRadar integration is disabled.`, {
      exitCode: EXIT.USAGE,
      hint: status.hint ?? "Set integrations.trendradar.enabled or unset the kill switch.",
    });
  }
  if (!status.available) {
    return new MyGraceError("INTEGRATION_UNAVAILABLE", `TrendRadar is not available.`, {
      exitCode: EXIT.USAGE,
      hint: status.hint ?? "Configure integrations.trendradar and install TrendRadar.",
    });
  }
  if (!status.supported) {
    return new MyGraceError(
      "INTEGRATION_UNSUPPORTED_VERSION",
      `TrendRadar version is not verified as supported (expected ${status.expectedRange} / MCP ${status.mcpExpectedRange ?? "?"}).`,
      { exitCode: EXIT.USAGE, hint: status.hint ?? undefined }
    );
  }
  return new MyGraceError("INTEGRATION_UNAVAILABLE", "TrendRadar is unavailable.", { exitCode: EXIT.USAGE });
}

function isPython(bin: string): boolean {
  return /(^|[\\/])python(\d+(\.\d+)?)?(\.exe)?$/i.test(bin);
}

function isUv(bin: string): boolean {
  return /(^|[\\/])uv(\.exe)?$/i.test(bin);
}

/** Spawn/connect one short-lived MCP session. Supports stdio (external process) and loopback HTTP. */
async function openRadarSession(options: RadarSessionOptions, status: IntegrationStatus): Promise<SessionOutcome> {
  const timeoutMs = status.timeoutMs;
  const client = new Client({ name: "mygrace-radar", version: "4.18.0" }, { capabilities: {} });
  try {
    if (status.transport === "http") {
      if (status.url === null || status.url === undefined) {
        return { ok: false, error: radarError("INTEGRATION_UNAVAILABLE", "TrendRadar HTTP URL is missing.", status, EXIT.USAGE), status };
      }
      const transport = new StreamableHTTPClientTransport(new URL(status.url));
      await withTimeout(client.connect(transport), Math.max(1000, timeoutMs), "trendradar initialize");
      return { ok: true, client, status, timeoutMs };
    }
    if (status.bin === null || status.root === null || status.root === undefined) {
      return { ok: false, error: radarError("INTEGRATION_UNAVAILABLE", "TrendRadar stdio launcher or root is missing.", status, EXIT.USAGE), status };
    }
    let argv: string[];
    if (isUv(status.bin)) {
      argv = ["run", "--project", status.root, "python", "-m", "mcp_server.server", "--project-root", status.root];
    } else if (isPython(status.bin)) {
      argv = ["-m", "mcp_server.server", "--project-root", status.root];
    } else {
      argv = [];
    }
    const transport = new StdioClientTransport({
      command: status.bin,
      args: argv,
      env: integrationChildEnv({ PYTHONUNBUFFERED: "1" }),
      cwd: status.root,
      stderr: "ignore",
    });
    await withTimeout(client.connect(transport), Math.max(1000, timeoutMs), "trendradar initialize");
    return { ok: true, client, status, timeoutMs };
  } catch (error) {
    await closeQuietly(client);
    const message = errorMessage(error);
    const code = /timed? ?out|timeout/iu.test(message)
      ? INTEGRATION_FINDING_CODES.timeout
      : INTEGRATION_FINDING_CODES.unavailable;
    return { ok: false, error: radarError(code, `TrendRadar MCP session failed: ${firstLine(message)}`, status, EXIT.FINDINGS), status };
  }
}

/** Extract and bound the text payload of a `tools/call` result (untrusted external data). */
function extractTextResult(result: unknown): { ok: true; text: string } | { ok: false; error: MyGraceError; status: IntegrationStatus } {
  const record = result !== null && typeof result === "object" ? (result as Record<string, unknown>) : null;
  const content = record?.content;
  const parts: string[] = [];
  if (Array.isArray(content)) {
    for (const item of content) {
      if (item !== null && typeof item === "object" && (item as Record<string, unknown>).type === "text") {
        const text = (item as Record<string, unknown>).text;
        if (typeof text === "string") parts.push(text);
      }
    }
  }
  if (parts.length === 0 && record?.structuredContent !== undefined) {
    parts.push(JSON.stringify(record.structuredContent));
  }
  return { ok: true, text: parts.join("\n") };
}

function classifyCallError(error: unknown, status: IntegrationStatus): MyGraceError {
  const message = errorMessage(error);
  if (/timed? ?out|timeout/iu.test(message)) {
    return radarError(INTEGRATION_FINDING_CODES.timeout, `TrendRadar call timed out after ${status.timeoutMs} ms.`, status, EXIT.FINDINGS);
  }
  return radarError(INTEGRATION_FINDING_CODES.invalidOutput, `TrendRadar call failed: ${firstLine(message)}`, status, EXIT.FINDINGS);
}

/** Call one allowlisted tool in an existing session, parse JSON defensively and cap output. */
async function callRadarTool(
  client: Client,
  tool: string,
  callArgs: Record<string, unknown>,
  status: IntegrationStatus
): Promise<unknown> {
  let raw: unknown;
  try {
    raw = await withTimeout(
      client.callTool({ name: tool, arguments: callArgs }, CallToolResultSchema, { timeout: status.timeoutMs }),
      status.timeoutMs + 750,
      tool
    );
  } catch (error) {
    throw classifyCallError(error, status);
  }
  const extracted = extractTextResult(raw);
  if (!extracted.ok) throw extracted.error;
  if (Buffer.byteLength(extracted.text, "utf8") > MAX_OUTPUT_BYTES) {
    throw radarError(INTEGRATION_FINDING_CODES.invalidOutput, `TrendRadar response exceeded ${MAX_OUTPUT_BYTES} bytes.`, status, EXIT.FINDINGS);
  }
  const text = extracted.text.trim();
  if (text === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw radarError(INTEGRATION_FINDING_CODES.invalidOutput, "TrendRadar returned non-JSON tool output.", status, EXIT.FINDINGS);
  }
}

function sanitizeSystemStatus(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const root = value as Record<string, unknown>;
  const system = root.system !== null && typeof root.system === "object" ? (root.system as Record<string, unknown>) : null;
  const data = root.data !== null && typeof root.data === "object" ? (root.data as Record<string, unknown>) : null;
  const safe: Record<string, unknown> = {};
  if (system !== null && typeof system.version === "string") safe.version = system.version;
  if (typeof root.health === "string") safe.health = root.health;
  if (data !== null) {
    const picked: Record<string, unknown> = {};
    for (const key of ["oldest_record", "latest_record", "total_storage"]) {
      if (data[key] !== undefined) picked[key] = data[key];
    }
    safe.data = picked;
  }
  return safe;
}

/** `radar status`: local detection + optional MCP probe; always advisory. */
export async function runRadarStatus(
  root: string,
  config: MyGraceConfig,
  env: NodeJS.ProcessEnv = process.env,
  options: { checkUpdates?: boolean; deps?: RadarInstallDeps } = {}
): Promise<{ envelope: ReturnType<typeof createEnvelope<RadarStatusData>>; data: RadarStatusData }> {
  const status = resolveTrendRadarIntegration(config, root, env);
  let connected = false;
  let reportedVersion: string | null = null;
  let system: unknown = null;
  let error: string | null = null;
  const shouldProbe = status.enabled && status.available && (status.transport === "http" || status.supported);
  if (shouldProbe) {
    const opened = await openRadarSession({ root, config, env }, status);
    if (opened.ok) {
      try {
        const value = await callRadarTool(opened.client, "get_system_status", {}, status);
        connected = true;
        system = sanitizeSystemStatus(value);
        if (system !== null && typeof system === "object" && typeof (system as Record<string, unknown>).version === "string") {
          reportedVersion = (system as Record<string, unknown>).version as string;
        }
        error = null;
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      } finally {
        await closeQuietly(opened.client);
      }
    } else {
      error = opened.error.message;
    }
  }
  if (error === null) {
    if (!status.enabled) error = status.hint;
    else if (!status.available) error = status.error ?? status.hint;
    else if (!status.supported && status.transport !== "http") error = status.hint ?? status.error;
  }
  const data: RadarStatusData = {
    source: "trendradar",
    action: "status",
    integration: status,
    connected,
    reportedVersion,
    system,
    error,
  };
  if (options.checkUpdates === true) {
    data.updates = await checkRadarUpdatesSafe({ root, config, env, deps: options.deps });
  }
  const findings = [];
  if (!status.enabled) {
    findings.push(finding("info", INTEGRATION_FINDING_CODES.unavailable, "TrendRadar integration is disabled.", { hint: status.hint ?? undefined }));
  } else if (!status.available) {
    findings.push(finding(status.required ? "warning" : "info", INTEGRATION_FINDING_CODES.unavailable, "TrendRadar is not configured or not available.", { hint: status.hint ?? undefined }));
  } else if (!status.supported) {
    findings.push(finding("warning", INTEGRATION_FINDING_CODES.unsupportedVersion, `TrendRadar ${status.version ?? "(unknown)"} / MCP ${status.mcpVersion ?? "(unknown)"} is outside the tested range.`, { hint: status.hint ?? undefined }));
  }
  const envelope = createEnvelope({ data, findings, meta: { command: "radar", root } });
  envelope.exitCode = EXIT.OK;
  return { envelope, data };
}

/** Run one curated radar query or generic allowlisted call. Returns a data payload; throws typed errors. */
export async function runRadar(
  action: string,
  flags: Record<string, unknown>,
  options: RadarSessionOptions
): Promise<{ data: RadarData; envelope: ReturnType<typeof createEnvelope<RadarData>> }> {
  const { root, config } = options;
  const env = options.env ?? process.env;
  const status = resolveTrendRadarIntegration(config, root, env);
  if (!status.enabled || !status.available || !status.supported) {
    throw unavailableError(status);
  }
  const { tool, callArgs } = radarArguments(action, flags);
  const opened = await openRadarSession(options, status);
  if (!opened.ok) throw opened.error;
  let result: unknown;
  try {
    result = await callRadarTool(opened.client, tool, callArgs, status);
  } finally {
    await closeQuietly(opened.client);
  }
  const data: RadarData = {
    source: "trendradar",
    action,
    tool,
    trendradarVersion: status.version,
    mcpVersion: status.mcpVersion ?? null,
    transport: status.transport ?? null,
    result,
    notes: [],
  };
  const findings = [];
  if (result !== null && typeof result === "object" && !Array.isArray(result) && (result as Record<string, unknown>).success === false) {
    findings.push(finding("error", "RADAR_TOOL_ERROR", `TrendRadar tool "${tool}" reported failure.`, {
      hint: "Inspect data.result.error in the envelope; fix TrendRadar config/data and retry.",
    }));
  }
  const envelope = createEnvelope({ data, findings, meta: { command: "radar" } });
  return { data, envelope };
}

/** Local list of curated modes and the allowlist (no MCP connection). */
function toolsPayload(): Record<string, unknown> {
  return {
    source: "trendradar",
    modes: Object.entries(RADAR_MODES).map(([name, info]) => ({ mode: name, tool: info.tool || null, description: info.description })),
    allowedTools: [...RADAR_ALLOWED_TOOLS],
    excludedTools: [...RADAR_EXCLUDED_TOOLS],
    managedActions: [...RADAR_MANAGED_ACTIONS],
  };
}

function flag(args: Record<string, unknown>, key: string): string | undefined {
  return flagText(args, key);
}

function printStatus(data: RadarStatusData, root: string): void {
  const status = data.integration;
  const lines = [
    "MyGRACE TrendRadar (optional external integration)",
    "=================================================",
    `Project:    ${root}`,
    `Transport:  ${status.transport ?? "?"}${status.transport === "http" ? ` ${status.url ?? ""}` : status.root === null ? "" : ` root=${status.root}`}`,
    `State:      ${!status.enabled ? "disabled" : !status.available ? "not configured" : status.supported ? "supported" : "unsupported/unverified"}`,
    `Versions:   TrendRadar ${status.version ?? "(unknown)"} (expected ${status.expectedRange}) / MCP ${status.mcpVersion ?? "(unknown)"} (expected ${status.mcpExpectedRange ?? "?"})`,
    `Connected:  ${data.connected ? "yes" : "no"}`,
    `Reported:   ${data.reportedVersion ?? "(none)"}`,
  ];
  if (data.system !== null) lines.push(`System:     ${JSON.stringify(data.system)}`);
  if (data.updates !== undefined) lines.push(`Updates:    ${JSON.stringify(data.updates)}`);
  if (data.error !== null) lines.push(`Note:       ${data.error}`);
  if (status.hint !== null) lines.push(`Hint:       ${status.hint}`);
  lines.push("", "Status is advisory; queries require a configured, available, version-verified TrendRadar.");
  console.log(lines.join("\n"));
}

function printManaged(data: RadarInstallResult | RadarUpdateResult): void {
  console.log(data.message);
  console.log(`  dir:     ${data.installDir}`);
  if (data.version !== null) console.log(`  installed: TrendRadar ${data.version} / MCP ${data.mcpVersion ?? "?"} (${data.tag ?? "?"})`);
  if (data.previousVersion !== null && data.changed) console.log(`  previous: ${data.previousVersion}`);
  if (data.backup !== null) console.log(`  backup:  ${data.backup}`);
  if (data.changed) console.log("  next:    mygrace radar status --path . --format json");
}

export const radarCommand = defineCommand({
  meta: {
    name: "radar",
    description:
      "Optional external TrendRadar MCP integration (ADR-18): read-only status, local-data queries and allowlisted calls over stdio or loopback HTTP; explicit CLI-only managed install/update/uninstall; GPL-3.0 tool stays external",
  },
  args: {
    action: { type: "positional", description: "Radar mode (status, tools, latest, trending, search, ...)", default: "status" },
    path: { type: "string", default: ".", description: "Project root (optional; defaults to the nearest MyGRACE project)" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
    query: { type: "string", description: "Query string (search, rss-search, web-search-history, related, range)" },
    topic: { type: "string", description: "Topic (trend, insights, sentiment, compare)" },
    platforms: { type: "string", description: "Comma-separated TrendRadar platform IDs" },
    feeds: { type: "string", description: "Comma-separated RSS feed IDs" },
    topics: { type: "string", description: "Comma-separated web-search topic IDs" },
    limit: { type: "string", description: `Result limit 1-${LIMIT_MAX} (default ${LIMIT_DEFAULT})` },
    top: { type: "string", description: `Top N 1-${TOP_MAX} (default ${TOP_DEFAULT})` },
    days: { type: "string", description: `Days 1-${DAYS_MAX} (default ${DAYS_DEFAULT})` },
    range: { type: "string", description: "Natural-language or YYYY-MM-DD date range passed to TrendRadar" },
    range1: { type: "string", description: "First period for compare" },
    range2: { type: "string", description: "Second period for compare" },
    mode: { type: "string", description: "Mode-specific variant (search_mode, analysis_type, insight_type, report_type, compare_type)" },
    extract: { type: "string", description: "Trending extraction: keywords or auto" },
    granularity: { type: "string", description: "Trend granularity: day or hour" },
    source: { type: "string", description: "Dates source: local, remote or both" },
    channel: { type: "string", description: "Channel for format-guide" },
    threshold: { type: "string", description: "Similarity threshold 0-1" },
    "include-urls": { type: "boolean", default: false, description: "Include URLs in items (default false)" },
    "include-summary": { type: "boolean", default: false, description: "Include summaries for RSS/web-search items" },
    tool: { type: "string", description: "Tool name for call mode (must be allowlisted)" },
    args: { type: "string", description: "JSON object arguments for call mode" },
    version: { type: "string", description: "TrendRadar tag/version for install/update (e.g. v6.12.0; must satisfy tested ranges)" },
    check: { type: "boolean", default: false, description: "With update: only check whether a compatible update is available (no writes)" },
    "check-updates": { type: "boolean", default: false, description: "With status: also check the latest compatible tag on GitHub (network)" },
    force: { type: "boolean", default: false, description: "With install: reinstall an existing managed install (preserves config/output)" },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    const raw = args as Record<string, unknown>;
    const input = typeof raw.path === "string" ? raw.path : ".";
    await runCommandOutcome<RadarData | RadarStatusData | RadarInstallResult | RadarUpdateResult | Record<string, unknown>>(format, { command: "radar" }, async () => {
      const root = tryFindProjectRoot(input) ?? resolve(input);
      const loaded = tryLoadConfig(root);
      if (!loaded.ok) throw loaded.error;
      const action = typeof raw.action === "string" && raw.action.trim() !== "" ? raw.action.trim() : "status";
      if (action === "tools") {
        const data = toolsPayload();
        return {
          envelope: createEnvelope({ data, meta: { command: "radar", root } }),
          print: () => {
            console.log("MyGRACE radar modes (read-only external TrendRadar MCP)");
            for (const row of data.modes as Array<{ mode: string; tool: string | null; description: string }>) {
              console.log(`  ${row.mode.padEnd(18)} ${row.tool ?? "—"}  — ${row.description}`);
            }
            console.log(`\nAllowed tools (${RADAR_ALLOWED_TOOLS.length}): ${RADAR_ALLOWED_TOOLS.join(", ")}`);
            console.log(`Excluded by design: ${RADAR_EXCLUDED_TOOLS.join(", ")}`);
            console.log(`Managed actions (CLI only, never downloads on query): ${RADAR_MANAGED_ACTIONS.join(", ")}`);
          },
        };
      }
      if (action === "install" || action === "update" || action === "uninstall") {
        if (action === "install" && raw.check === true) {
          throw new UsageError("--check is only valid with `mygrace radar update`.");
        }
        const releaseVersion = typeof raw.version === "string" && raw.version.trim() !== "" ? raw.version.trim() : undefined;
        const force = raw.force === true;
        if (action === "install") {
          const data = await installRadar({ root, config: loaded.result.config, env: process.env, version: releaseVersion, force });
          return {
            envelope: createEnvelope({ data, meta: { command: "radar", root } }),
            print: () => printManaged(data),
          };
        }
        if (action === "update") {
          const data = await updateRadar({ root, config: loaded.result.config, env: process.env, version: releaseVersion, force, check: raw.check === true });
          return {
            envelope: createEnvelope({ data, meta: { command: "radar", root } }),
            print: () => printManaged(data),
          };
        }
        const data = uninstallRadar({ root, config: loaded.result.config, env: process.env });
        return {
          envelope: createEnvelope({ data, meta: { command: "radar", root } }),
          print: () => printManaged(data),
        };
      }
      if (action === "status") {
        const { envelope, data } = await runRadarStatus(root, loaded.result.config, process.env, {
          checkUpdates: raw["check-updates"] === true,
        });
        return { envelope, print: () => printStatus(data, root) };
      }
      const { data, envelope } = await runRadar(action, raw, { root, config: loaded.result.config });
      return {
        envelope,
        print: () => {
          console.log(`TrendRadar ${data.tool} — v${data.trendradarVersion ?? "?"} / MCP ${data.mcpVersion ?? "?"} (${data.transport ?? "?"})`);
          console.log(JSON.stringify(data.result, null, 2));
        },
      };
    });
  },
});
