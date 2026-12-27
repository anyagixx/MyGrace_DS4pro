/**
 * MyGRACE — Agent-Reach live adapter tests (ADR-19, UC-010).
 * Pure allowlist/argv/URL tests are cross-platform; execution tests use a
 * POSIX fake Agent-Reach CLI (no network or accounts).
 */
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { cloneDefault } from "../src/grace-config";
import type { MyGraceConfig } from "../src/grace-config";
import { EXIT } from "../src/grace-errors";
import { getToolDefinition, validateToolArgs } from "../src/grace-mcp-commands";
import {
  REACH_ACTIONS,
  REACH_CHANNELS,
  REACH_ERROR_CODES,
  REACH_EXCLUDED_COMMANDS,
  REACH_LIMITS,
  reachArguments,
  runReach,
  runReachStatus,
} from "../src/grace-agent-reach";

const POSIX_ONLY = process.platform !== "win32";
const posixTest = test.skipIf(!POSIX_ONLY);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "agent-reach",
  "fake-agent-reach.mjs"
);

function makeDir(): string {
  return mkdtempSync(join(tmpdir(), "mygrace-reach-"));
}

function shQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function makeFake(options: { mode?: string; version?: string } = {}): {
  bin: string;
  log: string;
  cleanup: () => void;
  invocations: () => string[][];
} {
  const dir = makeDir();
  const log = join(dir, "invocations.log");
  writeFileSync(log, "");
  const bin = join(dir, "agent-reach");
  const script = [
    "#!/bin/sh",
    `exec ${shQuote(process.execPath)} ${shQuote(FIXTURE)} --fake-mode ${shQuote(options.mode ?? "ok")} --fake-version ${shQuote(options.version ?? "1.6.2")} --fake-log ${shQuote(log)} -- "$@"`,
    "",
  ].join("\n");
  writeFileSync(bin, script, { mode: 0o755 });
  chmodSync(bin, 0o755);
  const invocations = () =>
    readFileSync(log, "utf-8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
  return { bin, log, cleanup: () => rmSync(dir, { recursive: true, force: true }), invocations };
}

function envFor(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    // Empty PATH keeps tests isolated from a real Agent-Reach install.
    PATH: "",
    HOME: tmpdir(),
    TMPDIR: tmpdir(),
    ...overrides,
  };
}

function configWith(fake: { bin: string }, timeoutMs = 5_000, range = ">=1.6 <1.7"): MyGraceConfig {
  const config = cloneDefault();
  config.integrations.agentReach.bin = fake.bin;
  config.integrations.agentReach.timeoutMs = timeoutMs;
  config.integrations.agentReach.versionRange = range;
  return config;
}

async function thrownByAsync(fn: () => Promise<unknown>): Promise<{ code?: string; exitCode?: number; hint?: string; message?: string }> {
  try {
    await fn();
  } catch (error) {
    return error as { code?: string; exitCode?: number; hint?: string; message?: string };
  }
  throw new Error("Expected the operation to throw");
}

function thrownBy(fn: () => unknown): { code?: string; exitCode?: number; hint?: string; message?: string } {
  try {
    fn();
  } catch (error) {
    return error as { code?: string; exitCode?: number; hint?: string; message?: string };
  }
  throw new Error("Expected the operation to throw");
}

describe("Agent-Reach allowlist and arguments", () => {
  test("exposes 14 read-only channels and excludes management commands", () => {
    expect(REACH_CHANNELS).toHaveLength(14);
    for (const channel of ["web", "github", "youtube", "bilibili", "v2ex", "twitter", "reddit"]) {
      expect(REACH_CHANNELS as readonly string[]).toContain(channel);
    }
    for (const forbidden of REACH_EXCLUDED_COMMANDS) {
      expect(REACH_CHANNELS as readonly string[]).not.toContain(forbidden);
    }
    for (const command of ["setup", "add", "remove", "login", "logout", "browser", "doctor", "check", "skill", "update", "configure", "uninstall", "version"]) {
      expect((REACH_EXCLUDED_COMMANDS as readonly string[]).includes(command)).toBe(true);
    }
    expect(REACH_ACTIONS.web.actions.search?.params.map((param) => param.name)).toEqual(["query", "limit"]);
    expect(REACH_ACTIONS.web.actions.read?.params.map((param) => param.name)).toEqual(["target"]);
    expect(REACH_ACTIONS.twitter.actions.search?.params.map((param) => param.name)).toEqual(["query", "limit"]);
  });

  test("maps every allowlisted channel/action using metadata-derived required params", () => {
    for (const channel of REACH_CHANNELS) {
      const info = REACH_ACTIONS[channel];
      for (const action of Object.keys(info.actions)) {
        const actionInfo = info.actions[action];
        const args: Record<string, string> = {};
        for (const param of actionInfo.params) {
          if (!param.required) continue;
          if (channel === "web" && action === "read" && param.name === "target") {
            args[param.name] = "https://example.com/article";
          } else if (param.name === "target") {
            args[param.name] = "https://example.com/item";
          } else if (param.name === "query") {
            args[param.name] = "deepseek harness";
          } else if (param.name === "username") {
            args[param.name] = "example";
          } else if (param.name === "symbol") {
            args[param.name] = "AAPL";
          } else {
            args[param.name] = "sample";
          }
        }
        const invocation = reachArguments("call", { channel, tool: action, args: JSON.stringify(args) });
        expect(invocation.mode).toBe("call");
        expect(invocation.channel).toBe(channel);
        expect(invocation.tool).toBe(action);
        expect(invocation.argv[0]).toBe(channel);
        expect(invocation.argv[1]).toBe(action);
      }
    }
  });

  test("builds positional required params and optional flags in declaration order", () => {
    expect(reachArguments("call", { channel: "web", tool: "search", args: '{"query":"DeepSeek Harness","limit":3}' })).toEqual({
      mode: "call",
      channel: "web",
      tool: "search",
      params: { query: "DeepSeek Harness", limit: "3" },
      argv: ["web", "search", "DeepSeek Harness", "--limit", "3"],
    });
    expect(reachArguments("call", { channel: "linkedin", tool: "jobs", args: { query: "engineer", location: "Moscow", limit: "2" } }).argv).toEqual([
      "linkedin", "jobs", "engineer", "--location", "Moscow", "--limit", "2",
    ]);
    expect(reachArguments("call", { channel: "v2ex", tool: "hot", args: { limit: 5 } }).argv).toEqual([
      "v2ex", "hot", "--limit", "5",
    ]);
    expect(reachArguments("call", { channel: "web", tool: "search", args: '{"query":"-dash"}' }).argv).toEqual([
      "web", "search", "--", "-dash",
    ]);
    expect(reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x","backend":"public-web","timeout":12.5}' }).argv).toEqual([
      "web", "search", "x", "--backend", "public-web", "--timeout", "12.5",
    ]);
  });

  test("rejects unknown/missing/wrong-typed args and over-cap values", () => {
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x","nope":1}' })).code).toBe("USAGE");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: "{}" })).message).toContain("Missing required parameter \"query\"");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x","limit":0}' })).message).toContain("positive integer");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: `{"query":"x","limit":${REACH_LIMITS.limitMax + 1}}` })).message).toContain("between 1 and");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":123}' })).message).toContain("must be a string");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"' + "x".repeat(REACH_LIMITS.argsBytes + 1) + '"}' })).message).toContain("too large");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: "not json" })).message).toContain("valid JSON");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x","timeout":0}' })).message).toContain("between 0 and");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x","backend":"bad backend"}' })).message).toContain("backend label");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: `{"query":"${"x".repeat(REACH_LIMITS.valueChars + 1)}"}` })).message).toContain("too long");
  });

  test("refuses management commands, unknown channels/actions and invalid modes before spawn", () => {
    for (const forbidden of ["setup", "login", "update", "version"]) {
      expect(thrownBy(() => reachArguments(forbidden, {})).code).toBe(REACH_ERROR_CODES.actionForbidden);
    }
    expect(thrownBy(() => reachArguments("nope", {})).code).toBe("USAGE");
    expect(thrownBy(() => reachArguments("call", { channel: "setup", tool: "x" })).code).toBe(REACH_ERROR_CODES.actionForbidden);
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "login" })).code).toBe(REACH_ERROR_CODES.actionForbidden);
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "read-evil" })).code).toBe(REACH_ERROR_CODES.actionForbidden);
    expect(thrownBy(() => reachArguments("read", { channel: "web", url: "https://example.com" })).message).toContain("accepts only --url");
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "search", args: '{"query":"x"}', url: "https://example.com" })).message).toContain("--url is only valid");
  });

  test("validates read URLs and URL-shaped targets", () => {
    expect(reachArguments("read", { url: "https://example.com/a?b=1" }).argv).toEqual(["read", "https://example.com/a?b=1"]);
    const badUrls = [
      "ftp://example.com/a",
      "example.com/a",
      "http://localhost/a",
      "http://127.0.0.1/a",
      "http://10.0.0.1/a",
      "http://172.16.0.1/a",
      "http://192.168.1.1/a",
      "http://169.254.169.254/latest/meta-data",
      "http://2130706433/a",
      "http://0177.0.0.1/a",
      "http://0x7f000001/a",
      "http://127.1/a",
      "http://0x7f.1/a",
      "http://127.0.0.1./a",
      "http://[::1]/a",
      "http://[fc00::1]/a",
      "http://[fe80::1]/a",
      "http://0.0.0.0/a",
      "http://user:pass@example.com/a",
      "https://example.com:443/a\\b",
    ];
    for (const url of badUrls) {
      expect(thrownBy(() => reachArguments("read", { url })).code).toBe(REACH_ERROR_CODES.invalidUrl);
    }
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "read", args: '{"target":"http://127.0.0.1/private"}' })).code).toBe(REACH_ERROR_CODES.invalidUrl);
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "read", args: '{"target":"http://0x7f000001/private"}' })).code).toBe(REACH_ERROR_CODES.invalidUrl);
    expect(thrownBy(() => reachArguments("call", { channel: "web", tool: "read", args: '{"target":"http://0177.0.0.1/private"}' })).code).toBe(REACH_ERROR_CODES.invalidUrl);
    expect(thrownBy(() => reachArguments("call", { channel: "github", tool: "read", args: '{"target":"http://10.0.0.2/x"}' })).code).toBe(REACH_ERROR_CODES.invalidUrl);
    expect(reachArguments("read", { url: "http://93.184.216.34/a" }).argv).toEqual(["read", "http://93.184.216.34/a"]);
    expect(reachArguments("call", { channel: "web", tool: "read", args: '{"target":"https://example.com/a"}' }).argv).toEqual(["web", "read", "https://example.com/a"]);
    expect(reachArguments("call", { channel: "github", tool: "read", args: '{"target":"owner/repo"}' }).argv).toEqual(["github", "read", "owner/repo"]);
  });
});

describe("Agent-Reach status and execution (fake CLI)", () => {
  test("status is advisory, uses local version detection and reports missing/unsupported tools", () => {
    const root = makeDir();
    const missing = join(root, "missing-agent-reach");
    try {
      const config = cloneDefault();
      config.integrations.agentReach.bin = missing;
      const missingStatus = runReachStatus(root, config, envFor());
      expect(missingStatus.envelope.ok).toBe(true);
      expect(missingStatus.envelope.exitCode).toBe(EXIT.OK);
      expect(missingStatus.data.available).toBe(false);
      expect(missingStatus.envelope.findings.some((item) => item.code === "INTEGRATION_UNAVAILABLE")).toBe(true);

      const fake = makeFake({ version: "1.5.0" });
      try {
        const unsupported = runReachStatus(root, configWith(fake), envFor());
        expect(unsupported.envelope.ok).toBe(true);
        expect(unsupported.data.available).toBe(true);
        expect(unsupported.data.supported).toBe(false);
        expect(unsupported.envelope.findings.some((item) => item.code === "INTEGRATION_UNSUPPORTED_VERSION")).toBe(true);
      } finally {
        fake.cleanup();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("status/tools are local; status detects supported fake without live action", () => {
    const fake = makeFake();
    const root = makeDir();
    try {
      const status = runReachStatus(root, configWith(fake), envFor());
      expect(status.envelope.ok).toBe(true);
      expect(status.data.enabled).toBe(true);
      expect(status.data.available).toBe(true);
      expect(status.data.supported).toBe(true);
      expect(status.data.version).toBe("1.6.2");
      expect(status.data.integration.bin).toBe(fake.bin);
      expect(fake.invocations()).toEqual([["version"]]);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("call and read spawn argv-only Agent-Reach and normalize the live envelope", async () => {
    const fake = makeFake();
    const root = makeDir();
    try {
      const config = configWith(fake);
      const call = await runReach("call", { channel: "web", tool: "search", args: '{"query":"DeepSeek Harness","limit":2}' }, { root, config, env: envFor() });
      expect(call.envelope.ok).toBe(true);
      expect(call.data.source).toBe("agent-reach");
      expect(call.data.channel).toBe("web");
      expect(call.data.tool).toBe("search");
      expect(call.data.backend).toBe("fake");
      expect(call.data.items).toHaveLength(1);
      expect(call.data.meta).toEqual({ elapsed_ms: 1, argv: ["web", "search", "DeepSeek Harness", "--limit", "2"] });
      expect(call.data.untrusted).toBe(true);
      expect(call.data.reachVersion).toBe("1.6.2");

      const read = await runReach("read", { url: "https://example.com/article" }, { root, config, env: envFor() });
      expect(read.data.action).toBe("read");
      expect(read.data.channel).toBe("web");
      expect(read.data.tool).toBe("read");
      const actions = fake.invocations().filter((argv) => argv[0] !== "version");
      expect(actions).toEqual([
        ["web", "search", "DeepSeek Harness", "--limit", "2"],
        ["read", "https://example.com/article"],
      ]);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("preserves Agent-Reach errors and rejects invalid/oversized output", async () => {
    const root = makeDir();
    try {
      const errFake = makeFake({ mode: "tool-error" });
      try {
        const config = configWith(errFake);
        const error = await thrownByAsync(() =>
          runReach("call", { channel: "twitter", tool: "search", args: '{"query":"x"}' }, { root, config, env: envFor() })
        );
        expect(error.code).toBe(REACH_ERROR_CODES.toolError);
        expect(error.exitCode).toBe(EXIT.FINDINGS);
        expect(error.message).toContain("NEED_LOGIN");
        expect(error.message).toContain("login required");
        expect(error.hint).toBe("fake login hint");
      } finally {
        errFake.cleanup();
      }
      for (const mode of ["nonjson", "empty", "oversize", "ok-nonzero", "bad-items", "bad-meta"]) {
        const fake = makeFake({ mode });
        try {
          const config = configWith(fake);
          const error = await thrownByAsync(() =>
            runReach("call", { channel: "web", tool: "search", args: '{"query":"x"}' }, { root, config, env: envFor() })
          );
          expect(error.code).toBe("INTEGRATION_INVALID_OUTPUT");
          expect(error.exitCode).toBe(EXIT.FINDINGS);
        } finally {
          fake.cleanup();
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("unavailable, disabled, unsupported and forbidden requests fail before an action spawn", async () => {
    const root = makeDir();
    const missing = makeFake({ mode: "ok" });
    try {
      const unavailable = await thrownByAsync(() =>
        runReach("call", { channel: "web", tool: "search", args: '{"query":"x"}' }, {
          root,
          config: configWith({ bin: join(root, "missing") }),
          env: envFor(),
        })
      );
      expect(unavailable.code).toBe("INTEGRATION_UNAVAILABLE");
      expect(unavailable.exitCode).toBe(EXIT.USAGE);

      const unsupportedFake = makeFake({ version: "1.5.0" });
      try {
        const unsupported = await thrownByAsync(() =>
          runReach("call", { channel: "web", tool: "search", args: '{"query":"x"}' }, {
            root,
            config: configWith(unsupportedFake),
            env: envFor(),
          })
        );
        expect(unsupported.code).toBe("INTEGRATION_UNSUPPORTED_VERSION");
        expect(unsupported.exitCode).toBe(EXIT.USAGE);
        expect(unsupportedFake.invocations().filter((argv) => argv[0] !== "version")).toEqual([]);
      } finally {
        unsupportedFake.cleanup();
      }

      const disabled = await thrownByAsync(() =>
        runReach("call", { channel: "web", tool: "search", args: '{"query":"x"}' }, {
          root,
          config: configWith(missing),
          env: envFor({ MYGRACE_AGENT_REACH: "off" }),
        })
      );
      expect(disabled.code).toBe("INTEGRATION_UNAVAILABLE");
      expect(disabled.exitCode).toBe(EXIT.USAGE);
      expect(missing.invocations()).toEqual([]);

      const forbidden = await thrownByAsync(() =>
        runReach("login", {}, { root, config: configWith(missing), env: envFor() })
      );
      expect(forbidden.code).toBe(REACH_ERROR_CODES.actionForbidden);
      expect(forbidden.exitCode).toBe(EXIT.USAGE);
      const forbiddenCall = await thrownByAsync(() =>
        runReach("call", { channel: "web", tool: "login" }, { root, config: configWith(missing), env: envFor() })
      );
      expect(forbiddenCall.code).toBe(REACH_ERROR_CODES.actionForbidden);
      expect(missing.invocations()).toEqual([]);
    } finally {
      missing.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("a slow Agent-Reach is killed at the configured timeout", async () => {
    const fake = makeFake({ mode: "slow" });
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        runReach("call", { channel: "web", tool: "search", args: '{"query":"x"}' }, {
          root,
          config: configWith(fake, 100),
          env: envFor(),
        })
      );
      expect(error.code).toBe("INTEGRATION_TIMEOUT");
      expect(error.exitCode).toBe(EXIT.FINDINGS);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("Agent-Reach CLI/MCP surfaces", () => {
  posixTest("mygrace reach CLI runs a live call and refuses management modes", () => {
    const fake = makeFake();
    const root = makeDir();
    try {
      const env = {
        ...process.env,
        HOME: tmpdir(),
        TMPDIR: tmpdir(),
        MYGRACE_AGENT_REACH_BIN: fake.bin,
      };
      const call = spawnSync(
        process.execPath,
        [join(REPO, "src", "grace.ts"), "reach", "call", "--channel", "web", "--tool", "search", "--args", '{"query":"CLI"}', "--path", REPO, "--format", "json"],
        { cwd: REPO, env, encoding: "utf-8" }
      );
      expect(call.status).toBe(0);
      const callJson = JSON.parse(call.stdout);
      expect(callJson.ok).toBe(true);
      expect(callJson.data.channel).toBe("web");
      expect(callJson.data.tool).toBe("search");

      const forbidden = spawnSync(
        process.execPath,
        [join(REPO, "src", "grace.ts"), "reach", "login", "--path", REPO, "--format", "json"],
        { cwd: REPO, env, encoding: "utf-8" }
      );
      expect(forbidden.status).toBe(2);
      const forbiddenJson = JSON.parse(forbidden.stdout);
      expect(forbiddenJson.error.code).toBe(REACH_ERROR_CODES.actionForbidden);
      expect(fake.invocations().flat().includes("login")).toBe(false);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("MCP mygrace_reach exposes only read/call/status/tools and maps the CLI", () => {
    const tool = getToolDefinition("mygrace_reach")!;
    expect(tool.inputSchema.properties.action.enum).toEqual(["status", "tools", "read", "call"]);
    for (const forbidden of REACH_EXCLUDED_COMMANDS) {
      expect(tool.inputSchema.properties.action.enum).not.toContain(forbidden);
    }
    expect(tool.description).toContain("LIVE external network reads");
    expect(tool.description).toContain("never exposed");
    expect(validateToolArgs("mygrace_reach", { action: "login", path: REPO }).ok).toBe(false);
    expect(validateToolArgs("mygrace_reach", { action: "call", channel: "web", tool: "login", path: REPO }).ok).toBe(false);
    expect(validateToolArgs("mygrace_reach", { action: "read", url: "https://example.com/a", path: REPO }).ok).toBe(true);
  });
});
