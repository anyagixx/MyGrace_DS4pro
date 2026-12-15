#!/usr/bin/env bun
/**
 * Optional real-install smoke for the external TrendRadar MCP integration (ADR-18).
 *
 * Requires a separately installed GPL-3.0 TrendRadar checkout:
 *   MYGRACE_TRENDRADAR_ROOT=/path/to/TrendRadar bun run test:integrations:trendradar
 *
 * No TrendRadar code is copied into MyGRACE; this only talks to its MCP server
 * over stdio. CI keeps using the fake MCP fixtures in test/grace-radar.test.ts.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { cloneDefault } from "../src/grace-config";
import { runRadar, runRadarStatus } from "../src/grace-radar";

const rootEnv = process.env.MYGRACE_TRENDRADAR_ROOT;
if (rootEnv === undefined || rootEnv.trim() === "") {
  console.error("MYGRACE_TRENDRADAR_ROOT is required (path to a TrendRadar checkout).");
  process.exit(2);
}
const trendradarRoot = resolve(rootEnv.trim());
if (!existsSync(trendradarRoot)) {
  console.error(`TrendRadar root not found: ${trendradarRoot}`);
  process.exit(2);
}
const config = cloneDefault();
config.integrations.trendradar.enabled = true;
config.integrations.trendradar.root = trendradarRoot;
const env = process.env;
let failed = false;

const status = await runRadarStatus(trendradarRoot, config, env);
const integration = status.data.integration;
console.log(`status: connected=${String(status.data.connected)} app=${integration.version ?? "?"} mcp=${integration.mcpVersion ?? "?"} supported=${String(integration.supported)}`);
if (!status.data.connected || !integration.supported) {
  console.error(`status failed: ${status.data.error ?? integration.error ?? "not connected/supported"}`);
  process.exit(1);
}

try {
  const range = await runRadar("range", { query: "today" }, { root: trendradarRoot, config, env });
  const result = range.data.result as { success?: boolean; date_range?: { start?: string; end?: string } } | undefined;
  console.log(`range: success=${String(result?.success)} ${result?.date_range?.start ?? "?"}..${result?.date_range?.end ?? "?"}`);
  if (result?.success !== true) failed = true;
} catch (error) {
  failed = true;
  console.error(`range failed: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const news = await runRadar("news-by-date", { range: "2025-12-27", limit: "2" }, { root: trendradarRoot, config, env });
  const result = news.data.result as { success?: boolean; error?: unknown; data?: unknown[] } | undefined;
  if (result?.success === true) {
    const count = Array.isArray(result.data) ? result.data.length : 0;
    console.log(`news-by-date(2025-12-27): success=true items=${count}`);
  } else {
    // A checkout without recent/demo data is a legitimate tool-level result; report it honestly.
    console.log(`news-by-date(2025-12-27): tool-reported failure=${JSON.stringify(result?.error ?? result ?? null)}`);
  }
} catch (error) {
  console.log(`news-by-date(2025-12-27): could not run (${error instanceof Error ? error.message : String(error)})`);
}

try {
  const latest = await runRadar("latest", { limit: "2" }, { root: trendradarRoot, config, env });
  const result = latest.data.result as { success?: boolean } | undefined;
  console.log(`latest: success=${String(result?.success)}${result?.success === true ? "" : " (no current data in this checkout — honest tool-level failure)"}`);
} catch (error) {
  console.log(`latest: unavailable (${error instanceof Error ? error.message : String(error)})`);
}

if (failed) {
  console.error("TrendRadar real smoke failed (status/range).");
  process.exit(1);
}
console.log("TrendRadar real smoke passed: status + range (external GPL process; no code copied).");
