/**
 * MyGRACE — TrendRadar external integration tests (ADR-18).
 * Pure detection/config/mapping tests are cross-platform; stdio sessions use a
 * POSIX fake executable + fake MCP server (no real TrendRadar, no network).
 */
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cloneDefault } from "../src/grace-config";
import { buildIntegrationsStatus, resolveTrendRadarIntegration } from "../src/grace-integrations";
import { getToolDefinition, validateToolArgs } from "../src/grace-mcp-commands";
import {
  RADAR_ALLOWED_TOOLS,
  RADAR_EXCLUDED_TOOLS,
  RADAR_LIVE_CLI_MODES,
  RADAR_MODES,
  radarCommand,
  radarArguments,
  runRadar,
  runRadarStatus,
} from "../src/grace-radar";
import { RADAR_RAW_BASE, RADAR_TAGS_URL } from "../src/grace-radar-install";

const POSIX_ONLY = process.platform !== "win32";
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "trendradar", "fake-trendradar-mcp.mjs");
const FIXTURE_HTTP = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "trendradar", "fake-trendradar-http.mjs");
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function makeRoot(appVersion = "6.12.0", mcpVersion = "4.2.0"): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-trendradar-"));
  writeFileSync(join(root, "version"), `${appVersion}\n`);
  writeFileSync(join(root, "version_mcp"), `${mcpVersion}\n`);
  return root;
}

function makeFake(mode = "ok", appVersion = "6.12.0"): { bin: string; root: string; cleanup: () => void } {
  const root = makeRoot(appVersion);
  const bin = join(root, "fake-radar");
  const script = [
    "#!/bin/sh",
    `exec '${process.execPath.replaceAll("'", `'\\''`)}' '${FIXTURE.replaceAll("'", `'\\''`)}' --fake-mode '${mode}' --fake-version '${appVersion}' "$@"`,
    "",
  ].join("\n");
  writeFileSync(bin, script, { mode: 0o755 });
  chmodSync(bin, 0o755);
  return { bin, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function makeSlowFake(delaySeconds = "2"): { bin: string; root: string; cleanup: () => void } {
  const root = makeRoot();
  const bin = join(root, "slow-radar");
  const script = [
    "#!/bin/sh",
    `sleep ${delaySeconds}`,
    `exec '${process.execPath.replaceAll("'", `'\\''`)}' '${FIXTURE.replaceAll("'", `'\\''`)}' --fake-mode 'ok' --fake-version '6.12.0' "$@"`,
    "",
  ].join("\n");
  writeFileSync(bin, script, { mode: 0o755 });
  chmodSync(bin, 0o755);
  return { bin, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function configWith(root: string, bin: string, timeoutMs = 5_000) {
  const config = cloneDefault();
  config.integrations.trendradar.root = root;
  config.integrations.trendradar.bin = bin;
  config.integrations.trendradar.timeoutMs = timeoutMs;
  return config;
}

function thrownBy(fn: () => unknown): { code?: string; exitCode?: number } {
  try {
    fn();
  } catch (error) {
    return error as { code?: string; exitCode?: number };
  }
  throw new Error("Expected function to throw");
}

describe("radar policy", () => {
  test("allowlist and excluded tools are disjoint and cover the read-only local surface", () => {
    const allowed = new Set<string>(RADAR_ALLOWED_TOOLS);
    for (const tool of RADAR_EXCLUDED_TOOLS) expect(allowed.has(tool)).toBe(false);
    for (const tool of ["get_latest_news", "search_news", "analyze_sentiment", "get_system_status", "list_available_dates"]) {
      expect(allowed.has(tool)).toBe(true);
    }
    for (const tool of ["trigger_crawl", "send_notification", "live_web_search", "get_current_config", "read_article"]) {
      expect((RADAR_EXCLUDED_TOOLS as readonly string[]).includes(tool)).toBe(true);
    }
  });

  test("curated modes map to allowlisted tools and cap limits", () => {
    expect(radarArguments("latest", { limit: "5", platforms: "zhihu, weibo" })).toEqual({
      tool: "get_latest_news",
      callArgs: { platforms: ["zhihu", "weibo"], limit: 5 },
    });
    expect(() => radarArguments("latest", { limit: "101" })).toThrow(/between 1 and 100/);
    expect(() => radarArguments("search", {})).toThrow(/--query is required/);
    expect(() => radarArguments("search", { query: "ai", limit: "0" })).toThrow(/between 1 and 100/);
    expect(() => radarArguments("search", { query: "ai", limit: "abc" })).toThrow(/integer/);
    expect(radarArguments("trending", { extract: "auto" }).callArgs.extract_mode).toBe("auto_extract");
    expect(radarArguments("compare", { range1: "today", range2: "yesterday" }).callArgs.compare_type).toBe("overview");
  });

  test("call mode refuses non-allowlisted and secret-bearing tools and validates JSON args", () => {
    for (const tool of ["trigger_crawl", "get_current_config", "live_web_search", "read_article", "unknown_tool"]) {
      expect(() => radarArguments("call", { tool })).toThrow(/excluded|not in the read-only allowlist/);
    }
    expect(radarArguments("call", { tool: "search_news", args: '{"query":"ai"}' }).callArgs).toEqual({ query: "ai" });
    expect(() => radarArguments("call", { tool: "search_news", args: "[]" })).toThrow(/JSON object/);
    expect(() => radarArguments("call", { tool: "search_news", args: "{bad" })).toThrow(/valid JSON/);
    expect(() => radarArguments("nope", {})).toThrow(/Unknown radar mode/);
  });

  test("live/crawl modes are CLI-only and absent from MCP, the allowlist and call", () => {
    expect(Object.keys(RADAR_LIVE_CLI_MODES).sort()).toEqual(["collect", "live-search", "read-article"]);
    expect(RADAR_LIVE_CLI_MODES.collect.tool).toBe("trigger_crawl");
    expect(RADAR_LIVE_CLI_MODES["live-search"].tool).toBe("live_web_search");
    expect(RADAR_LIVE_CLI_MODES["read-article"].tool).toBe("read_article");
    const allowed = new Set<string>(RADAR_ALLOWED_TOOLS);
    const excluded = new Set<string>(RADAR_EXCLUDED_TOOLS);
    for (const info of Object.values(RADAR_LIVE_CLI_MODES)) {
      expect(allowed.has(info.tool)).toBe(false);
      expect(excluded.has(info.tool)).toBe(true);
      expect(() => radarArguments("call", { tool: info.tool })).toThrow(/excluded/);
    }
    for (const mode of Object.keys(RADAR_LIVE_CLI_MODES)) {
      expect(Object.prototype.hasOwnProperty.call(RADAR_MODES, mode)).toBe(false);
    }
    const radarTool = getToolDefinition("mygrace_radar");
    expect(radarTool).toBeDefined();
    const actionSchema = radarTool!.inputSchema.properties.action;
    expect(actionSchema.enum).toEqual(Object.keys(RADAR_MODES));
    expect(radarTool!.inputSchema.properties.url).toBeUndefined();
    for (const mode of Object.keys(RADAR_LIVE_CLI_MODES)) {
      expect(actionSchema.enum).not.toContain(mode);
      expect(validateToolArgs("mygrace_radar", { action: mode }).ok).toBe(false);
    }
  });

  test("live/crawl modes map to explicit network tools and cap query/limit/days", () => {
    expect(radarArguments("collect", {})).toEqual({
      tool: "trigger_crawl",
      callArgs: { save_to_local: true },
    });
    expect(radarArguments("collect", { platforms: "zhihu, weibo", "include-urls": true })).toEqual({
      tool: "trigger_crawl",
      callArgs: { platforms: ["zhihu", "weibo"], save_to_local: true, include_url: true },
    });
    expect(radarArguments("collect", { platforms: "zhihu", "include-urls": false }).callArgs).toEqual({
      platforms: ["zhihu"],
      save_to_local: true,
    });

    expect(radarArguments("live-search", { query: "ai" })).toEqual({
      tool: "live_web_search",
      callArgs: { query: "ai", count: 10, freshness_days: 7 },
    });
    expect(radarArguments("live-search", { query: " ai ", limit: "5", days: "0" }).callArgs).toEqual({
      query: "ai",
      count: 5,
      freshness_days: 0,
    });
    expect(radarArguments("live-search", { query: "ai", limit: "50", days: "30" }).callArgs).toEqual({
      query: "ai",
      count: 50,
      freshness_days: 30,
    });
    expect(() => radarArguments("live-search", {})).toThrow(/--query is required/);
    expect(() => radarArguments("live-search", { query: "ai", limit: "0" })).toThrow(/between 1 and 50/);
    expect(() => radarArguments("live-search", { query: "ai", limit: "51" })).toThrow(/between 1 and 50/);
    expect(() => radarArguments("live-search", { query: "ai", limit: "abc" })).toThrow(/integer/);
    expect(() => radarArguments("live-search", { query: "ai", days: "-1" })).toThrow(/between 0 and 30/);
    expect(() => radarArguments("live-search", { query: "ai", days: "31" })).toThrow(/between 0 and 30/);

    expect(radarArguments("read-article", { url: "https://example.com/news/123" })).toEqual({
      tool: "read_article",
      callArgs: { url: "https://example.com/news/123" },
    });
    expect(() => radarArguments("read-article", {})).toThrow(/--url is required/);

    // Existing read-only query modes stay unchanged and mapped to local tools.
    expect(radarArguments("latest", { limit: "5" }).tool).toBe("get_latest_news");
    expect(radarArguments("search", { query: "ai" }).tool).toBe("search_news");
  });

  test("read-article URL guard refuses non-public, credential and non-HTTP(S) URLs", () => {
    const refused = [
      "ftp://example.com/article",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "example.com/article",
      "//example.com/article",
      "http://user:pass@example.com/article",
      "https://user@example.com/article",
      "http://localhost/article",
      "http://localhost./article",
      "http://api.localhost/article",
      "http://printer.local/article",
      "http://127.0.0.1/article",
      "http://127.1/article",
      "http://2130706433/article",
      "http://0.0.0.0/article",
      "http://10.0.0.1/article",
      "http://172.16.0.1/article",
      "http://192.168.1.1/article",
      "http://169.254.169.254/latest/meta-data",
      "http://224.0.0.1/article",
      "http://[::1]/article",
      "http://[::]/article",
      "http://[fe80::1]/article",
      "http://[fc00::1]/article",
      "http://[ff02::1]/article",
      "http://[::ffff:127.0.0.1]/article",
      "http://example.com\\@127.0.0.1/article",
      `https://example.com/${"a".repeat(2048)}`,
    ];
    for (const url of refused) {
      const error = thrownBy(() => radarArguments("read-article", { url }));
      expect(error.code).toBe("RADAR_INVALID_URL");
      expect(error.exitCode).toBe(2);
    }
    for (const url of [
      "https://example.com/news/123",
      "http://news.example.org/article?q=1",
      "https://8.8.8.8/article",
      "https://[2606:4700:4700::1111]/article",
    ]) {
      expect(radarArguments("read-article", { url }).callArgs.url).toBe(url);
    }
  });
});

describe("radar detection", () => {
  test("missing root is unavailable but advisory; version files are checked when present", () => {
    const root = makeRoot();
    try {
      const status = resolveTrendRadarIntegration(cloneDefault(), root, { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(status.id).toBe("trendradar");
      expect(status.available).toBe(false);
      expect(status.hint).toContain("TrendRadar");
      const data = buildIntegrationsStatus(root, cloneDefault(), { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(data.trendradar.id).toBe("trendradar");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("unsupported version is detected from version/version_mcp (no spawn)", () => {
    const root = makeRoot("6.11.0", "4.2.0");
    try {
      const config = cloneDefault();
      config.integrations.trendradar.root = root;
      const status = resolveTrendRadarIntegration(config, root, { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(status.supported).toBe(false);
      expect(status.version).toBe("6.11.0");
      expect(status.mcpVersion).toBe("4.2.0");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("kill switches disable TrendRadar without affecting other integrations", () => {
    const root = makeRoot();
    try {
      const config = cloneDefault();
      config.integrations.trendradar.root = root;
      const status = resolveTrendRadarIntegration(config, root, { PATH: "", HOME: root, TMPDIR: tmpdir(), MYGRACE_TRENDRADAR: "off" });
      expect(status.enabled).toBe(false);
      expect(status.hint).toContain("MYGRACE_TRENDRADAR");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("HTTP URLs are restricted to loopback", () => {
    const root = makeRoot();
    try {
      const config = cloneDefault();
      config.integrations.trendradar.transport = "http";
      config.integrations.trendradar.root = root;
      config.integrations.trendradar.url = "http://example.com:3333/mcp";
      const status = resolveTrendRadarIntegration(config, root, { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(status.available).toBe(false);
      expect(status.error).toContain("loopback");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const posixTest = test.skipIf(!POSIX_ONLY);

describe("radar sessions against fake MCP", () => {
  posixTest("status probes get_system_status and sanitizes project_root", async () => {
    const fake = makeFake("ok");
    try {
      const config = configWith(fake.root, fake.bin);
      const { envelope, data } = await runRadarStatus(fake.root, config, { PATH: "", HOME: fake.root, TMPDIR: tmpdir() });
      expect(envelope.exitCode).toBe(0);
      expect(data.connected).toBe(true);
      expect(data.reportedVersion).toBe("6.12.0");
      expect(JSON.stringify(data.system)).not.toContain("secret/project/root");
    } finally {
      fake.cleanup();
    }
  });

  posixTest("latest maps curated args and returns normalized data", async () => {
    const fake = makeFake("ok");
    try {
      const config = configWith(fake.root, fake.bin);
      const { data, envelope } = await runRadar("latest", { platforms: "zhihu", limit: "2", "include-urls": true }, {
        root: fake.root,
        config,
        env: { PATH: "", HOME: fake.root, TMPDIR: tmpdir() },
      });
      expect(envelope.exitCode).toBe(0);
      expect(data.source).toBe("trendradar");
      expect(data.tool).toBe("get_latest_news");
      expect(data.result).toMatchObject({ success: true, tool: "get_latest_news", arguments: { platforms: ["zhihu"], limit: 2, include_url: true } });
    } finally {
      fake.cleanup();
    }
  });

  posixTest("generic call works for allowlisted tools and never reaches forbidden tools", async () => {
    const fake = makeFake("ok");
    try {
      const config = configWith(fake.root, fake.bin);
      const env = { PATH: "", HOME: fake.root, TMPDIR: tmpdir() };
      const { data } = await runRadar("call", { tool: "get_rss_feeds_status", args: "{}" }, { root: fake.root, config, env });
      expect(data.tool).toBe("get_rss_feeds_status");
      await expect(runRadar("call", { tool: "trigger_crawl", args: "{}" }, { root: fake.root, config, env })).rejects.toThrow(/excluded/);
    } finally {
      fake.cleanup();
    }
  });

  posixTest("live/crawl actions map to TrendRadar network tools over MCP", async () => {
    const fake = makeFake("ok");
    try {
      const config = configWith(fake.root, fake.bin);
      const env = { PATH: "", HOME: fake.root, TMPDIR: tmpdir() };

      const collect = await runRadar("collect", { platforms: "zhihu,weibo", "include-urls": true }, { root: fake.root, config, env });
      expect(collect.envelope.exitCode).toBe(0);
      expect(collect.data.action).toBe("collect");
      expect(collect.data.tool).toBe("trigger_crawl");
      expect(collect.data.result).toMatchObject({
        success: true,
        tool: "trigger_crawl",
        arguments: { platforms: ["zhihu", "weibo"], save_to_local: true, include_url: true },
      });
      expect(collect.data.notes?.length).toBeGreaterThan(0);

      const live = await runRadar("live-search", { query: "ai", limit: "3", days: "2" }, { root: fake.root, config, env });
      expect(live.envelope.exitCode).toBe(0);
      expect(live.data.tool).toBe("live_web_search");
      expect(live.data.result).toMatchObject({
        success: true,
        tool: "live_web_search",
        arguments: { query: "ai", count: 3, freshness_days: 2 },
      });

      const article = await runRadar("read-article", { url: "https://example.com/news/123" }, { root: fake.root, config, env });
      expect(article.envelope.exitCode).toBe(0);
      expect(article.data.tool).toBe("read_article");
      expect(article.data.result).toMatchObject({
        success: true,
        tool: "read_article",
        arguments: { url: "https://example.com/news/123" },
      });
      expect(article.data.notes?.length).toBeGreaterThan(0);
    } finally {
      fake.cleanup();
    }
  });

  posixTest("read-article validates its URL before any MCP process is spawned", async () => {
    const root = makeRoot();
    const bin = join(root, "marker-radar");
    const marker = join(root, "spawned");
    writeFileSync(
      bin,
      `#!/bin/sh\ntouch '${marker.replaceAll("'", "'\\''")}'\nexit 1\n`,
      { mode: 0o755 }
    );
    chmodSync(bin, 0o755);
    const config = configWith(root, bin);
    const env = { PATH: "", HOME: root, TMPDIR: tmpdir() };
    try {
      await expect(runRadar("read-article", { url: "http://127.0.0.1/private" }, { root, config, env }))
        .rejects.toMatchObject({ code: "RADAR_INVALID_URL", exitCode: 2 });
      expect(existsSync(marker)).toBe(false);
      await expect(runRadar("read-article", {}, { root, config, env }))
        .rejects.toMatchObject({ code: "USAGE", exitCode: 2 });
      expect(existsSync(marker)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("live actions preserve upstream and output errors as typed failures", async () => {
    const failFake = makeFake("fail");
    try {
      const config = configWith(failFake.root, failFake.bin);
      const env = { PATH: "", HOME: failFake.root, TMPDIR: tmpdir() };
      const { data, envelope } = await runRadar("live-search", { query: "ai" }, { root: failFake.root, config, env });
      expect(envelope.exitCode).toBe(1);
      expect(envelope.findings.some((item) => item.code === "RADAR_TOOL_ERROR")).toBe(true);
      expect(data.result).toMatchObject({ success: false, error: { code: "FAKE_ERROR", message: "boom" } });
    } finally {
      failFake.cleanup();
    }
    const invalidFake = makeFake("invalid");
    try {
      const config = configWith(invalidFake.root, invalidFake.bin);
      const env = { PATH: "", HOME: invalidFake.root, TMPDIR: tmpdir() };
      await expect(
        runRadar("read-article", { url: "https://example.com/news/123" }, { root: invalidFake.root, config, env })
      ).rejects.toMatchObject({ code: "INTEGRATION_INVALID_OUTPUT" });
    } finally {
      invalidFake.cleanup();
    }
  });

  posixTest(
    "live actions use a live-safe timeout while normal queries keep the configured timeout",
    async () => {
      // Tool-call path: the fake delays every call by 5s. A normal query with a
      // 100ms configured timeout fails fast; collect gets max(100ms, 180000ms)
      // and waits out the fake.
      const slowCallFake = makeFake("timeout");
      try {
        const config = configWith(slowCallFake.root, slowCallFake.bin, 100);
        const env = { PATH: "", HOME: slowCallFake.root, TMPDIR: tmpdir() };
        const startedAt = Date.now();
        await expect(runRadar("latest", {}, { root: slowCallFake.root, config, env }))
          .rejects.toMatchObject({ code: "INTEGRATION_TIMEOUT" });
        expect(Date.now() - startedAt).toBeLessThan(4_000);
        const collect = await runRadar("collect", {}, { root: slowCallFake.root, config, env });
        expect(collect.envelope.exitCode).toBe(0);
        expect(collect.data.tool).toBe("trigger_crawl");
      } finally {
        slowCallFake.cleanup();
      }

      // Session-initialize path: the launcher sleeps 2s before starting MCP.
      // Normal sessions keep the configured timeout (1s connect floor) and fail;
      // live read-article uses the 180s floor and connects.
      const slowConnectFake = makeSlowFake("2");
      try {
        const config = configWith(slowConnectFake.root, slowConnectFake.bin, 100);
        const env = { PATH: "", HOME: slowConnectFake.root, TMPDIR: tmpdir() };
        await expect(runRadar("latest", {}, { root: slowConnectFake.root, config, env }))
          .rejects.toMatchObject({ code: "INTEGRATION_TIMEOUT" });
        const article = await runRadar("read-article", { url: "https://example.com/news/123" }, { root: slowConnectFake.root, config, env });
        expect(article.envelope.exitCode).toBe(0);
        expect(article.data.tool).toBe("read_article");
      } finally {
        slowConnectFake.cleanup();
      }
    },
    20_000
  );

  posixTest("tool failure, invalid output and timeout degrade to typed errors", async () => {
    for (const [mode, timeoutMs, code] of [["fail", 5_000, "RADAR_TOOL_ERROR"], ["invalid", 5_000, "INTEGRATION_INVALID_OUTPUT"], ["timeout", 100, "INTEGRATION_TIMEOUT"]] as const) {
      const fake = makeFake(mode);
      try {
        const config = configWith(fake.root, fake.bin, timeoutMs);
        const env = { PATH: "", HOME: fake.root, TMPDIR: tmpdir() };
        if (mode === "fail") {
          const { envelope } = await runRadar("latest", {}, { root: fake.root, config, env });
          expect(envelope.exitCode).toBe(1);
          expect(envelope.findings.some((item) => item.code === "RADAR_TOOL_ERROR")).toBe(true);
        } else {
          await expect(runRadar("latest", {}, { root: fake.root, config, env })).rejects.toMatchObject({ code });
        }
      } finally {
        fake.cleanup();
      }
    }
  });

  posixTest("unsupported version and missing root refuse queries with exit 2", async () => {
    const fake = makeFake("ok", "6.11.0");
    try {
      const config = configWith(fake.root, fake.bin);
      await expect(runRadar("latest", {}, { root: fake.root, config, env: { PATH: "", HOME: fake.root, TMPDIR: tmpdir() } }))
        .rejects.toMatchObject({ code: "INTEGRATION_UNSUPPORTED_VERSION", exitCode: 2 });
      await expect(runRadar("collect", {}, { root: fake.root, config, env: { PATH: "", HOME: fake.root, TMPDIR: tmpdir() } }))
        .rejects.toMatchObject({ code: "INTEGRATION_UNSUPPORTED_VERSION", exitCode: 2 });
    } finally {
      fake.cleanup();
    }
    await expect(runRadar("latest", {}, { root: makeRoot(), config: cloneDefault(), env: { PATH: "", HOME: "/tmp", TMPDIR: tmpdir() } }))
      .rejects.toMatchObject({ code: "INTEGRATION_UNAVAILABLE", exitCode: 2 });
    await expect(runRadar("read-article", { url: "https://example.com/a" }, { root: makeRoot(), config: cloneDefault(), env: { PATH: "", HOME: "/tmp", TMPDIR: tmpdir() } }))
      .rejects.toMatchObject({ code: "INTEGRATION_UNAVAILABLE", exitCode: 2 });
  });
});

/** Start the fake Streamable HTTP server and wait for its ephemeral port. */
async function startHttpFake(): Promise<{ url: string; stop: () => void }> {
  const child = spawn(process.execPath, [FIXTURE_HTTP], { stdio: ["ignore", "pipe", "pipe"] });
  const port = await new Promise<number>((resolvePort, rejectPort) => {
    const timer = setTimeout(() => rejectPort(new Error("fake HTTP server did not start")), 10_000);
    let stderr = "";
    child.stderr?.on("data", (chunk) => { stderr += String(chunk); });
    child.stdout?.on("data", (chunk) => {
      const match = /PORT=(\d+)/.exec(String(chunk));
      if (match !== null) {
        clearTimeout(timer);
        resolvePort(Number(match[1]));
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      rejectPort(new Error(`fake HTTP server exited ${code}: ${stderr}`));
    });
  });
  return { url: `http://127.0.0.1:${port}/mcp`, stop: () => child.kill() };
}

describe("radar HTTP loopback", () => {
  test("connects to a loopback Streamable HTTP MCP server", async () => {
    const fake = await startHttpFake();
    const root = makeRoot();
    try {
      const config = cloneDefault();
      config.integrations.trendradar.transport = "http";
      config.integrations.trendradar.url = fake.url;
      config.integrations.trendradar.root = root;
      const env = { PATH: "", HOME: root, TMPDIR: tmpdir() };
      const status = resolveTrendRadarIntegration(config, root, env);
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      const { data } = await runRadar("latest", {}, { root, config, env });
      expect(data.transport).toBe("http");
      expect(data.result).toMatchObject({ success: true, tool: "get_latest_news" });
    } finally {
      fake.stop();
      rmSync(root, { recursive: true, force: true });
    }
  }, 20000);
});

describe("radar CLI end-to-end", () => {
  posixTest("cli status/latest/tools and unavailable exit codes", () => {
    const fake = makeFake("ok");
    try {
      const env = { ...process.env, MYGRACE_TRENDRADAR_ROOT: fake.root, MYGRACE_TRENDRADAR_BIN: fake.bin };
      const latest = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "latest", "--limit", "2", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(latest.status).toBe(0);
      const parsed = JSON.parse(latest.stdout) as { data: { tool: string; result: { arguments: { limit: number } } } };
      expect(parsed.data.tool).toBe("get_latest_news");
      expect(parsed.data.result.arguments.limit).toBe(2);

      const status = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "status", "--format", "text", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(status.status).toBe(0);
      expect(status.stdout).toContain("MyGRACE TrendRadar");
      expect(status.stdout).toContain("Connected:  yes");

      const auto = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "status", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env: {
          ...process.env,
          HOME: fake.root,
          MYGRACE_TRENDRADAR_ROOT: "",
          MYGRACE_TRENDRADAR_INSTALL_DIR: fake.root,
          MYGRACE_TRENDRADAR_BIN: fake.bin,
        },
        encoding: "utf-8",
      });
      expect(auto.status).toBe(0);
      const autoParsed = JSON.parse(auto.stdout) as { data: { integration: { managed: boolean; root: string }; connected: boolean } };
      expect(autoParsed.data.integration.managed).toBe(true);
      expect(autoParsed.data.integration.root).toBe(fake.root);
      expect(autoParsed.data.connected).toBe(true);

      const tools = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "tools", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(tools.status).toBe(0);
      const toolsParsed = JSON.parse(tools.stdout) as {
        data: {
          allowedTools: string[];
          excludedTools: string[];
          modes: Array<{ mode: string }>;
          liveModes: Array<{ mode: string; tool: string | null }>;
        };
      };
      expect(toolsParsed.data.allowedTools.length).toBe(21);
      expect(toolsParsed.data.excludedTools.length).toBe(10);
      expect(toolsParsed.data.allowedTools).not.toContain("trigger_crawl");
      expect(toolsParsed.data.allowedTools).not.toContain("live_web_search");
      expect(toolsParsed.data.allowedTools).not.toContain("read_article");
      expect(toolsParsed.data.liveModes.map((row) => row.mode)).toEqual(["collect", "live-search", "read-article"]);
      expect(toolsParsed.data.liveModes.map((row) => row.tool)).toEqual(["trigger_crawl", "live_web_search", "read_article"]);
      const modeNames = toolsParsed.data.modes.map((row) => row.mode);
      for (const mode of Object.keys(RADAR_LIVE_CLI_MODES)) expect(modeNames).not.toContain(mode);

      const collect = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "collect", "--platforms", "zhihu", "--include-urls", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(collect.status).toBe(0);
      const collectParsed = JSON.parse(collect.stdout) as {
        data: { tool: string; result: { arguments: { platforms: string[]; save_to_local: boolean; include_url: boolean } } };
      };
      expect(collectParsed.data.tool).toBe("trigger_crawl");
      expect(collectParsed.data.result.arguments).toEqual({ platforms: ["zhihu"], save_to_local: true, include_url: true });

      const article = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "read-article", "--url", "https://example.com/news/123", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(article.status).toBe(0);
      const articleParsed = JSON.parse(article.stdout) as { data: { tool: string; result: { arguments: { url: string } } } };
      expect(articleParsed.data.tool).toBe("read_article");
      expect(articleParsed.data.result.arguments.url).toBe("https://example.com/news/123");

      const refused = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "read-article", "--url", "http://127.0.0.1/private", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env,
        encoding: "utf-8",
      });
      expect(refused.status).toBe(2);
      const refusedParsed = JSON.parse(refused.stdout) as { error: { code: string } };
      expect(refusedParsed.error.code).toBe("RADAR_INVALID_URL");

      const unavailable = spawnSync(process.execPath, ["run", "src/grace.ts", "radar", "latest", "--format", "json", "--path", REPO], {
        cwd: REPO,
        env: {
          ...process.env,
          MYGRACE_TRENDRADAR_ROOT: "",
          MYGRACE_TRENDRADAR_BIN: "",
          MYGRACE_TRENDRADAR_INSTALL_DIR: join(fake.root, "no-managed-install"),
          HOME: fake.root,
        },
        encoding: "utf-8",
      });
      expect(unavailable.status).toBe(2);
      const unavailableParsed = JSON.parse(unavailable.stdout) as { error: { code: string } };
      expect(unavailableParsed.error.code).toBe("INTEGRATION_UNAVAILABLE");
    } finally {
      fake.cleanup();
    }
  });
});

// ─── Curated mode mapping coverage (all local modes) ───────────────────

describe("radar curated mode mapping", () => {
  test("every local mode maps to its allowlisted tool with defaults and curated flags", () => {
    expect(radarArguments("latest", {})).toEqual({ tool: "get_latest_news", callArgs: { limit: 20 } });
    expect(radarArguments("latest", { platforms: "zhihu, weibo", limit: "5", "include-urls": true })).toEqual({
      tool: "get_latest_news",
      callArgs: { platforms: ["zhihu", "weibo"], limit: 5, include_url: true },
    });
    expect(radarArguments("trending", {})).toEqual({
      tool: "get_trending_topics",
      callArgs: { top_n: 10, mode: "current", extract_mode: "keywords" },
    });
    expect(radarArguments("trending", { extract: "auto" }).callArgs.extract_mode).toBe("auto_extract");
    expect(radarArguments("search", {
      query: "ai",
      platforms: "zhihu, weibo",
      limit: "5",
      range: "today",
      "include-urls": true,
    })).toEqual({
      tool: "search_news",
      callArgs: {
        query: "ai",
        search_mode: "keyword",
        date_range: "today",
        platforms: ["zhihu", "weibo"],
        limit: 5,
        include_url: true,
      },
    });
    expect(radarArguments("news-by-date", { range: "2026-12-01", platforms: "zhihu", limit: "3", "include-urls": true })).toEqual({
      tool: "get_news_by_date",
      callArgs: { date_range: "2026-12-01", platforms: ["zhihu"], limit: 3, include_url: true },
    });
    expect(radarArguments("rss", { feeds: "a,b", days: "2", limit: "4", "include-summary": true })).toEqual({
      tool: "get_latest_rss",
      callArgs: { feeds: ["a", "b"], days: 2, limit: 4, include_summary: true },
    });
    expect(radarArguments("rss-search", { query: "ai", feeds: "a", days: "2", limit: "4", "include-summary": true })).toEqual({
      tool: "search_rss",
      callArgs: { keyword: "ai", feeds: ["a"], days: 2, limit: 4, include_summary: true },
    });
    expect(radarArguments("rss-status", {})).toEqual({ tool: "get_rss_feeds_status", callArgs: {} });
    expect(radarArguments("web-search", { topics: "t1,t2", days: "3", limit: "4", "include-summary": true })).toEqual({
      tool: "get_latest_web_search",
      callArgs: { topics: ["t1", "t2"], days: 3, limit: 4, include_summary: true },
    });
    expect(radarArguments("web-search-history", { query: "ai", topics: "t1", days: "3", limit: "4", "include-summary": true })).toEqual({
      tool: "search_web_history",
      callArgs: { keyword: "ai", topics: ["t1"], days: 3, limit: 4, include_summary: true },
    });
    expect(radarArguments("web-search-status", {})).toEqual({ tool: "get_web_search_status", callArgs: {} });
    expect(radarArguments("dates", {})).toEqual({ tool: "list_available_dates", callArgs: { source: "both" } });
    expect(radarArguments("dates", { source: "local" })).toEqual({ tool: "list_available_dates", callArgs: { source: "local" } });
    expect(radarArguments("trend", { topic: "ai", mode: "rising", range: "7d", granularity: "hour" })).toEqual({
      tool: "analyze_topic_trend",
      callArgs: { topic: "ai", analysis_type: "rising", date_range: "7d", granularity: "hour" },
    });
    expect(radarArguments("insights", { mode: "keyword", topic: "ai", range: "7d", top: "5" })).toEqual({
      tool: "analyze_data_insights",
      callArgs: { insight_type: "keyword", topic: "ai", date_range: "7d", top_n: 5 },
    });
    expect(radarArguments("sentiment", { topic: "ai", platforms: "zhihu", range: "7d", limit: "5", "include-urls": true })).toEqual({
      tool: "analyze_sentiment",
      callArgs: { topic: "ai", platforms: ["zhihu"], date_range: "7d", limit: 5, include_url: true },
    });
    expect(radarArguments("related", { query: "headline", range: "7d", threshold: "0.8", limit: "5", "include-urls": true })).toEqual({
      tool: "find_related_news",
      callArgs: { reference_title: "headline", date_range: "7d", threshold: 0.8, limit: 5, include_url: true },
    });
    expect(radarArguments("summary", { mode: "weekly", range: "7d" })).toEqual({
      tool: "generate_summary_report",
      callArgs: { report_type: "weekly", date_range: "7d" },
    });
    expect(radarArguments("aggregate", { range: "7d", platforms: "zhihu", threshold: "0.6", limit: "5", "include-urls": true })).toEqual({
      tool: "aggregate_news",
      callArgs: { date_range: "7d", platforms: ["zhihu"], similarity_threshold: 0.6, limit: 5, include_url: true },
    });
    expect(radarArguments("compare", { range1: "today", range2: "yesterday", topic: "ai", mode: "detail", platforms: "zhihu", top: "5" })).toEqual({
      tool: "compare_periods",
      callArgs: {
        period1: "today",
        period2: "yesterday",
        topic: "ai",
        compare_type: "detail",
        platforms: ["zhihu"],
        top_n: 5,
      },
    });
    expect(radarArguments("format-guide", { channel: "wecom" })).toEqual({
      tool: "get_channel_format_guide",
      callArgs: { channel: "wecom" },
    });
    expect(radarArguments("range", { query: "last week" })).toEqual({
      tool: "resolve_date_range",
      callArgs: { expression: "last week" },
    });
  });

  test("mode-specific flags are validated with actionable usage errors", () => {
    expect(() => radarArguments("call", {})).toThrow(/--tool is required/);
    expect(() => radarArguments("call", { tool: "search_news", args: `{"q":"${"x".repeat(16 * 1024)}"}` }))
      .toThrow(/--args is too large/);
    expect(() => radarArguments("call", { tool: "x".repeat(241) })).toThrow(/--tool is too long/);

    expect(() => radarArguments("search", {})).toThrow(/--query is required/);
    expect(() => radarArguments("rss-search", {})).toThrow(/--query is required/);
    expect(() => radarArguments("web-search-history", {})).toThrow(/--query is required/);
    expect(() => radarArguments("related", {})).toThrow(/--query is required/);
    expect(() => radarArguments("range", {})).toThrow(/--query is required/);
    expect(() => radarArguments("trend", {})).toThrow(/--topic is required/);
    expect(() => radarArguments("sentiment", {})).toThrow(/--topic is required/);
    expect(() => radarArguments("compare", { range2: "today" })).toThrow(/--range1 is required/);
    expect(() => radarArguments("compare", { range1: "today" })).toThrow(/--range2 is required/);
    expect(() => radarArguments("latest", { top: "51" })).toThrow(/--top must be an integer between 1 and 50/);
    expect(() => radarArguments("rss", { days: "0" })).toThrow(/--days must be an integer between 1 and 30/);
    expect(() => radarArguments("related", { query: "x", threshold: "1.5" }))
      .toThrow(/--threshold must be a number between 0 and 1/);
    expect(() => radarArguments("aggregate", { threshold: "abc" }))
      .toThrow(/--threshold must be a number between 0 and 1/);
    expect(() => radarArguments("search", { query: "x".repeat(241) })).toThrow(/--query is too long/);
    expect(() => radarArguments("latest", { platforms: Array.from({ length: 51 }, (_, index) => `p${index + 1}`).join(",") }))
      .toThrow(/At most 50 comma-separated values/);
    // Empty comma-separated values collapse to undefined instead of an empty list.
    expect(radarArguments("latest", { platforms: " , " })).toEqual({ tool: "get_latest_news", callArgs: { limit: 20 } });
    expect(radarArguments("latest", { platforms: "zhihu, zhihu" }).callArgs.platforms).toEqual(["zhihu"]);
  });

  test("read-article URL guard covers documentation, benchmarking, NAT64/6to4/Teredo and IPv4/IPv6 ranges", () => {
    const refused = [
      "http://.../article",
      "not a url",
      "https://example.com/\u0001article",
      "http://100.64.0.1/article",
      "http://192.0.0.1/article",
      "http://192.0.2.1/article",
      "http://192.88.99.1/article",
      "http://198.18.0.1/article",
      "http://198.51.100.1/article",
      "http://203.0.113.1/article",
      "http://255.255.255.255/article",
      "http://printer.internal/article",
      "http://printer.home.arpa/article",
      "http://printer.lan/article",
      "http://exa_mple.com/article",
      "http://-bad.example.com/article",
      "http://[::ffff:192.168.1.1]/article",
      "http://[2002:c000:0201::]/article",
      "http://[2001:0::1]/article",
      "http://[2001:db8::1]/article",
      "http://[64:ff9b::7f00:1]/article",
    ];
    for (const url of refused) {
      const error = thrownBy(() => radarArguments("read-article", { url }));
      expect(error.code).toBe("RADAR_INVALID_URL");
      expect(error.exitCode).toBe(2);
    }
    for (const [url, normalized] of [
      ["https://example.com./article", "https://example.com./article"],
      ["http://[::ffff:8.8.8.8]/article", "http://[::ffff:808:808]/article"],
      ["http://[2002:0808:0808::]/article", "http://[2002:808:808::]/article"],
      ["http://[64:ff9b::808:808]/article", "http://[64:ff9b::808:808]/article"],
    ] as const) {
      expect(radarArguments("read-article", { url }).callArgs.url).toBe(normalized);
    }
  });
});

// ─── Status advisory branches and update checks ────────────────────────

describe("radar status advisory branches", () => {
  test("disabled, unavailable and unsupported states stay exit 0 with typed findings", async () => {
    const root = makeRoot();
    try {
      const env = { PATH: "", HOME: root, TMPDIR: tmpdir(), MYGRACE_TRENDRADAR: "off" };
      const disabled = await runRadarStatus(root, cloneDefault(), env);
      expect(disabled.envelope.exitCode).toBe(0);
      expect(disabled.data.connected).toBe(false);
      expect(disabled.data.error).toContain("MYGRACE_TRENDRADAR");
      expect(disabled.envelope.findings[0]?.code).toBe("INTEGRATION_UNAVAILABLE");
      expect(disabled.envelope.findings[0]?.severity).toBe("info");

      const unavailableConfig = cloneDefault();
      unavailableConfig.integrations.trendradar.root = join(root, "missing-root");
      const unavailable = await runRadarStatus(root, unavailableConfig, { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(unavailable.envelope.exitCode).toBe(0);
      expect(unavailable.data.error).toContain("root not found");
      expect(unavailable.envelope.findings[0]?.code).toBe("INTEGRATION_UNAVAILABLE");
      expect(unavailable.envelope.findings[0]?.severity).toBe("info");

      const requiredConfig = cloneDefault();
      requiredConfig.integrations.trendradar.enabled = true;
      requiredConfig.integrations.trendradar.root = join(root, "missing-root");
      const required = await runRadarStatus(root, requiredConfig, { PATH: "", HOME: root, TMPDIR: tmpdir() });
      expect(required.envelope.findings[0]?.severity).toBe("warning");

      const unsupportedRoot = makeRoot("6.11.0", "4.2.0");
      try {
        const bin = join(unsupportedRoot, "fake-bin");
        writeFileSync(bin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
        const unsupportedConfig = cloneDefault();
        unsupportedConfig.integrations.trendradar.root = unsupportedRoot;
        unsupportedConfig.integrations.trendradar.bin = bin;
        const unsupported = await runRadarStatus(unsupportedRoot, unsupportedConfig, {
          PATH: "",
          HOME: unsupportedRoot,
          TMPDIR: tmpdir(),
        });
        expect(unsupported.envelope.exitCode).toBe(0);
        expect(unsupported.data.connected).toBe(false);
        expect(unsupported.data.error).toContain("Expected TrendRadar");
        expect(unsupported.envelope.findings[0]?.code).toBe("INTEGRATION_UNSUPPORTED_VERSION");
        expect(unsupported.envelope.findings[0]?.severity).toBe("warning");
      } finally {
        rmSync(unsupportedRoot, { recursive: true, force: true });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("status --check-updates runs an injected offline update check", async () => {
    const root = makeRoot();
    const installDir = join(root, "managed-install");
    const config = cloneDefault();
    config.integrations.trendradar.installDir = installDir;
    const bytes = (value: string) => new TextEncoder().encode(value).buffer;
    const fetchImpl = (async (url: string) => {
      if (url === RADAR_TAGS_URL) {
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          arrayBuffer: async () => bytes(JSON.stringify([{ name: "v6.12.0", commit: { sha: "a".repeat(40) } }])),
        };
      }
      if (url === `${RADAR_RAW_BASE}/v6.12.0/version`) {
        return { ok: true, status: 200, statusText: "OK", arrayBuffer: async () => bytes("6.12.0\n") };
      }
      if (url === `${RADAR_RAW_BASE}/v6.12.0/version_mcp`) {
        return { ok: true, status: 200, statusText: "OK", arrayBuffer: async () => bytes("4.2.0\n") };
      }
      return { ok: false, status: 404, statusText: "Not Found", arrayBuffer: async () => bytes("") };
    }) as never;
    try {
      const env = { PATH: "", HOME: root, TMPDIR: tmpdir(), MYGRACE_TRENDRADAR: "off" };
      const { envelope, data } = await runRadarStatus(root, config, env, {
        checkUpdates: true,
        deps: { fetchImpl },
      });
      expect(envelope.exitCode).toBe(0);
      expect(data.updates).toMatchObject({
        installDir,
        installed: null,
        updateAvailable: true,
        latest: { tag: "v6.12.0", version: "6.12.0", mcpVersion: "4.2.0" },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a disabled integration refuses queries with exit 2 before spawning anything", async () => {
    const root = makeRoot();
    try {
      const config = cloneDefault();
      const env = { PATH: "", HOME: root, TMPDIR: tmpdir(), MYGRACE_TRENDRADAR: "off" };
      await expect(runRadar("latest", {}, { root, config, env })).rejects.toMatchObject({
        code: "INTEGRATION_UNAVAILABLE",
        exitCode: 2,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("status probe failures are advisory: missing launcher scripts and tool timeouts", async () => {
    const root = makeRoot();
    try {
      for (const [name, expectedArgs] of [
        ["python", ["-m", "mcp_server.server", "--project-root", root]],
        ["uv", ["run", "--project", root, "python", "-m", "mcp_server.server", "--project-root", root]],
      ] as const) {
        const bin = join(root, name);
        const log = join(root, `${name}.args`);
        const quotedLog = log.replaceAll("'", `'\\''`);
        writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > '${quotedLog}'\nexit 1\n`, { mode: 0o755 });
        chmodSync(bin, 0o755);
        const config = configWith(root, bin);
        const { envelope, data } = await runRadarStatus(root, config, { PATH: "", HOME: root, TMPDIR: tmpdir() });
        expect(envelope.exitCode).toBe(0);
        expect(data.connected).toBe(false);
        expect(data.error).toContain("TrendRadar MCP session failed");
        expect(readFileSync(log, "utf-8").trim().split("\n")).toEqual([...expectedArgs]);
      }

      const slow = makeFake("timeout");
      try {
        const config = configWith(slow.root, slow.bin, 100);
        const { envelope, data } = await runRadarStatus(slow.root, config, {
          PATH: "",
          HOME: slow.root,
          TMPDIR: tmpdir(),
        });
        expect(envelope.exitCode).toBe(0);
        expect(data.connected).toBe(false);
        expect(data.error).toMatch(/timed out|timeout/i);
      } finally {
        slow.cleanup();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);
});

// ─── CLI command in-process coverage ────────────────────────────────────

class RadarExitSignal extends Error {}

interface RadarCommandRun {
  exit: number;
  stdout: string;
  stderr: string;
  thrown: unknown;
}

async function runRadarCommand(fn: () => Promise<unknown>): Promise<RadarCommandRun> {
  const originalExit = process.exit;
  const originalLog = console.log;
  const originalError = console.error;
  const originalStdoutWrite = process.stdout.write;
  const originalStderrWrite = process.stderr.write;
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode: number | undefined;
  let thrown: unknown;
  process.exit = ((code?: number) => {
    exitCode = code ?? 0;
    throw new RadarExitSignal(`exit:${code ?? 0}`);
  }) as never;
  console.log = ((...values: unknown[]) => {
    stdout.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.log;
  console.error = ((...values: unknown[]) => {
    stderr.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.error;
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof RadarExitSignal)) thrown = error;
  } finally {
    process.exit = originalExit;
    console.log = originalLog;
    console.error = originalError;
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
  return { exit: exitCode ?? 0, stdout: stdout.join(""), stderr: stderr.join(""), thrown };
}

async function withRadarEnv<T>(patch: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(patch)) previous[key] = process.env[key];
  try {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe("radar CLI command (in-process)", () => {
  test("tools action prints the mode catalogue and allowlists in text and JSON", async () => {
    const text = await runRadarCommand(() =>
      radarCommand.run!({ args: { action: "tools", path: REPO, format: "text" } } as never)
    );
    expect(text.thrown).toBeUndefined();
    expect(text.exit).toBe(0);
    expect(text.stdout).toContain("MyGRACE radar modes");
    expect(text.stdout).toContain("CLI-only live/crawl actions");
    expect(text.stdout).toContain("Allowed tools (21)");
    expect(text.stdout).toContain("Managed actions");

    const json = await runRadarCommand(() =>
      radarCommand.run!({ args: { action: "tools", path: REPO, format: "json" } } as never)
    );
    expect(json.thrown).toBeUndefined();
    expect(json.exit).toBe(0);
    const envelope = JSON.parse(json.stdout) as {
      ok: boolean;
      data: {
        modes: Array<{ mode: string }>;
        liveModes: Array<{ mode: string }>;
        allowedTools: string[];
        managedActions: string[];
      };
    };
    expect(envelope.ok).toBe(true);
    expect(envelope.data.modes.map((row) => row.mode)).toEqual(Object.keys(RADAR_MODES));
    expect(envelope.data.liveModes.map((row) => row.mode)).toEqual(["collect", "live-search", "read-article"]);
    expect(envelope.data.allowedTools).toHaveLength(21);
    expect(envelope.data.managedActions).toEqual(["install", "update", "uninstall"]);
  });

  test("install --check is rejected and uninstall reports a missing managed install", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mygrace-radar-cli-"));
    const installDir = join(dir, "managed-install");
    try {
      const invalid = await runRadarCommand(() =>
        radarCommand.run!({ args: { action: "install", check: true, path: REPO, format: "text" } } as never)
      );
      expect(invalid.thrown).toBeDefined();
      expect((invalid.thrown as { message?: string }).message).toContain("--check is only valid");

      await withRadarEnv({ MYGRACE_TRENDRADAR_INSTALL_DIR: installDir }, async () => {
        const uninstall = await runRadarCommand(() =>
          radarCommand.run!({ args: { action: "uninstall", path: REPO, format: "text" } } as never)
        );
        expect(uninstall.thrown).toBeUndefined();
        expect(uninstall.exit).toBe(0);
        expect(uninstall.stdout).toContain("No managed TrendRadar install found");
        expect(uninstall.stdout).toContain("dir:     ");

        const invalidVersion = await runRadarCommand(() =>
          radarCommand.run!({ args: { action: "install", version: "bogus", path: REPO, format: "text" } } as never)
        );
        expect((invalidVersion.thrown as { code?: string }).code).toBe("USAGE");
        expect((invalidVersion.thrown as { message?: string }).message).toContain("must look like 6.12.0");

        const missingUpdate = await runRadarCommand(() =>
          radarCommand.run!({ args: { action: "update", check: true, path: REPO, format: "text" } } as never)
        );
        expect((missingUpdate.thrown as { code?: string }).code).toBe("RADAR_NOT_INSTALLED");
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("invalid project config surfaces a typed config error before any integration work", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mygrace-radar-config-"));
    try {
      writeFileSync(join(dir, "mygrace.config.json"), "{ not valid json");
      const result = await runRadarCommand(() =>
        radarCommand.run!({ args: { action: "tools", path: dir, format: "text" } } as never)
      );
      expect(result.thrown).toBeInstanceOf(Error);
      expect((result.thrown as { code?: string }).code).toBe("CONFIG_INVALID");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("status action prints an advisory disabled report", async () => {
    await withRadarEnv({ MYGRACE_TRENDRADAR: "off" }, async () => {
      const result = await runRadarCommand(() =>
        radarCommand.run!({ args: { action: "status", path: REPO, format: "text" } } as never)
      );
      expect(result.thrown).toBeUndefined();
      expect(result.exit).toBe(0);
      expect(result.stdout).toContain("MyGRACE TrendRadar");
      expect(result.stdout).toContain("State:      disabled");
      expect(result.stdout).toContain("Connected:  no");
      expect(result.stdout).toContain("Note:");
      expect(result.stdout).toContain("Hint:");
      expect(result.stdout).toContain("Status is advisory");
    });
  });

  posixTest("status, query and live actions print status details and results through the CLI", async () => {
    const fake = makeFake("ok");
    try {
      await withRadarEnv(
        { MYGRACE_TRENDRADAR_ROOT: fake.root, MYGRACE_TRENDRADAR_BIN: fake.bin },
        async () => {
          const status = await runRadarCommand(() =>
            radarCommand.run!({ args: { action: "status", path: REPO, format: "text" } } as never)
          );
          expect(status.thrown).toBeUndefined();
          expect(status.exit).toBe(0);
          expect(status.stdout).toContain("Connected:  yes");
          expect(status.stdout).toContain("System:     ");
          expect(status.stdout).toContain("Reported:   6.12.0");

          const latest = await runRadarCommand(() =>
            radarCommand.run!({ args: { action: "latest", path: REPO, format: "text", limit: "2" } } as never)
          );
          expect(latest.thrown).toBeUndefined();
          expect(latest.exit).toBe(0);
          expect(latest.stdout).toContain("TrendRadar get_latest_news —");
          expect(latest.stdout).toContain("\"tool\": \"get_latest_news\"");

          const collect = await runRadarCommand(() =>
            radarCommand.run!({ args: { action: "collect", path: REPO, format: "text", platforms: "zhihu" } } as never)
          );
          expect(collect.thrown).toBeUndefined();
          expect(collect.exit).toBe(0);
          expect(collect.stdout).toContain("CLI-only live action; network");
          expect(collect.stdout).toContain("\"tool\": \"trigger_crawl\"");
        }
      );
    } finally {
      fake.cleanup();
    }
  }, 15_000);
});
