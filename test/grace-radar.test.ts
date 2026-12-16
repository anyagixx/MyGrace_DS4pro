/**
 * MyGRACE — TrendRadar external integration tests (ADR-18).
 * Pure detection/config/mapping tests are cross-platform; stdio sessions use a
 * POSIX fake executable + fake MCP server (no real TrendRadar, no network).
 */
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cloneDefault } from "../src/grace-config";
import { buildIntegrationsStatus, resolveTrendRadarIntegration } from "../src/grace-integrations";
import {
  RADAR_ALLOWED_TOOLS,
  RADAR_EXCLUDED_TOOLS,
  radarArguments,
  runRadar,
  runRadarStatus,
} from "../src/grace-radar";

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

function configWith(root: string, bin: string, timeoutMs = 5_000) {
  const config = cloneDefault();
  config.integrations.trendradar.root = root;
  config.integrations.trendradar.bin = bin;
  config.integrations.trendradar.timeoutMs = timeoutMs;
  return config;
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
    for (const tool of ["trigger_crawl", "get_current_config", "live_web_search", "unknown_tool"]) {
      expect(() => radarArguments("call", { tool })).toThrow(/excluded|not in the read-only allowlist/);
    }
    expect(radarArguments("call", { tool: "search_news", args: '{"query":"ai"}' }).callArgs).toEqual({ query: "ai" });
    expect(() => radarArguments("call", { tool: "search_news", args: "[]" })).toThrow(/JSON object/);
    expect(() => radarArguments("call", { tool: "search_news", args: "{bad" })).toThrow(/valid JSON/);
    expect(() => radarArguments("nope", {})).toThrow(/Unknown radar mode/);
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
    } finally {
      fake.cleanup();
    }
    await expect(runRadar("latest", {}, { root: makeRoot(), config: cloneDefault(), env: { PATH: "", HOME: "/tmp", TMPDIR: tmpdir() } }))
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
      const toolsParsed = JSON.parse(tools.stdout) as { data: { allowedTools: string[]; excludedTools: string[] } };
      expect(toolsParsed.data.allowedTools.length).toBe(21);
      expect(toolsParsed.data.excludedTools.length).toBe(10);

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
