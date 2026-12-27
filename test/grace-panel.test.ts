/**
 * Tests for the LIVE DSH status panel (ROADMAP Wave 4.1).
 *
 * Covers the pure host data layer (`lib/status-payload.js`), the host route
 * registration/disposal (`lib/index.js`), the browser bundle contract
 * (`lib/client.js`, static checks only — no browser here), the documented
 * payload/failure matrix, the trust observation, and the installer composition
 * against a temp DSH home (`setup install --panel --dry-run` and a real
 * `install-dsh --panel` followed by `dsh --profile web --dump-config`).
 *
 * Nothing here touches the real ~/.dsh: every HOME/DSH_HOME is a unique temp
 * directory under `analysis/_w4-panel/` (concurrency-safe per process) and is
 * removed afterwards.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import YAML from "yaml";
import { writeTrustRecord } from "../src/grace-test";
import {
  PANEL_BROWSER_ROUTE,
  PANEL_ROUTE_PATH,
  PANEL_TIMEOUT_MS,
  buildStatusPayload,
  createCliRunner,
  parseStatusOutput,
  readTrustState,
  resolveCliCommand,
  resolveProjectRoot,
} from "../packages/mygrace-status-panel/lib/status-payload.js";
import {
  apply,
  inject,
  name,
  registerPanelRoute,
} from "../packages/mygrace-status-panel/lib/index.js";

const ROOT = join(import.meta.dirname, "..");
const PANEL_DIR = join(ROOT, "packages", "mygrace-status-panel");
const CLI = join(ROOT, "src", "grace.ts");
const WORK_ROOT = join(ROOT, "analysis", "_w4-panel");
const FIXED_NOW = () => new Date("2026-11-22T12:00:00.000Z");

let baseDir: string;

beforeAll(() => {
  mkdirSync(WORK_ROOT, { recursive: true });
  baseDir = mkdtempSync(join(WORK_ROOT, `panel-${process.pid}-`));
});

afterAll(() => {
  rmSync(baseDir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  return mkdtempSync(join(baseDir, prefix));
}

function sha256(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

/** A minimal (but lazily shaped) MyGRACE project: only the marker is needed for discovery. */
function makeProject(options: { moduleXml?: string; verificationXml?: string; config?: unknown } = {}): string {
  const root = tempDir("project-");
  mkdirSync(join(root, "docs", "modules"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  writeFileSync(join(root, "docs", "graph-index.xml"), '<GraphIndex project="Test"><M-A NAME="A" TYPE="CORE_LOGIC" STATUS="done" PATH="src/a.ts" DEPENDS="" VERIFICATION_REF="V-M-A"/></GraphIndex>\n');
  writeFileSync(
    join(root, "docs", "modules", "M-A.xml"),
    options.moduleXml ?? '<Module id="M-A" NAME="A" TYPE="CORE_LOGIC" STATUS="done" PATH="src/a.ts" DEPENDS="" VERIFICATION_REF="V-M-A"><Purpose>test</Purpose></Module>\n'
  );
  writeFileSync(
    join(root, "docs", "verification", "V-M-A.xml"),
    options.verificationXml ?? '<Verification id="V-M-A" MODULE="M-A" PRIORITY="high" STATUS="done"><module-checks><check-1>bun test</check-1></module-checks></Verification>\n'
  );
  if (options.config !== undefined) writeFileSync(join(root, "mygrace.config.json"), JSON.stringify(options.config, null, 2));
  return root;
}

/** An executable file usable as MYGRACE_BIN (content is irrelevant for fake runners). */
function fakeExecutable(dir: string, name = "mygrace"): string {
  const path = join(dir, name);
  writeFileSync(path, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  chmodSync(path, 0o755);
  return path;
}

/** A realistic `mygrace status --format json` envelope (ADR-8). */
function statusEnvelope(overrides: Record<string, unknown> = {}, project = "/project"): Record<string, unknown> {
  return {
    ok: true,
    exitCode: 0,
    findings: [],
    meta: { command: "status", root: project, durationMs: 12 },
    data: {
      project,
      modules: { total: 3, byStatus: { done: 3 } },
      phases: { total: 2, byStatus: { done: 2 } },
      verifications: { total: 3, byPriority: { high: 3 }, byStatus: { done: 3 } },
      lint: { errors: 0, warnings: 0 },
      indexErrors: [],
    },
    ...overrides,
  };
}

interface RecordedCall {
  command: string;
  args: string[];
  cwd?: string;
}

/** Fake runner recording its calls; `handler` decides the result. */
function recordingRunner(handler: () => any): { runCli: any; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const runCli = async (command: string, args: string[], options: { cwd?: string } = {}) => {
    calls.push({ command, args, ...(options.cwd === undefined ? {} : { cwd: options.cwd }) });
    return handler();
  };
  return { runCli, calls };
}

const sampleStdout = (project = "/project") => JSON.stringify(statusEnvelope({}, project));

// ─── Project discovery ──────────────────────────────────────────────────

describe("resolveProjectRoot", () => {
  test("a validated absolute ?path= wins", () => {
    const project = makeProject();
    const other = makeProject();
    const result = resolveProjectRoot({ queryPath: project, env: { MYGRACE_PROJECT_ROOT: other }, cwd: "/" });
    expect(result).toEqual({ ok: true, root: project, source: "query" });
  });

  test("a ?path= workspace subdirectory resolves to the enclosing project root", () => {
    const project = makeProject();
    const nested = join(project, "packages", "app");
    mkdirSync(nested, { recursive: true });
    const result = resolveProjectRoot({ queryPath: nested, cwd: "/" });
    expect(result).toEqual({ ok: true, root: project, source: "query" });
  });

  test("a relative ?path= is rejected with an actionable error", () => {
    const result = resolveProjectRoot({ queryPath: "relative/project", cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("must be an absolute path");
  });

  test("a ?path= containing a NUL byte is rejected", () => {
    const result = resolveProjectRoot({ queryPath: "/tmp/a\0b", cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("NUL");
  });

  test("a ?path= without docs/graph-index.xml is rejected", () => {
    // Isolated outside the repository: the walk-up must not find MyGRACE's own marker.
    const empty = mkdtempSync(join(tmpdir(), "mygrace-panel-empty-"));
    try {
      const result = resolveProjectRoot({ queryPath: empty, cwd: "/" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("No MyGRACE project at or above");
        expect(result.error).toContain("docs/graph-index.xml not found");
      }
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test("a missing ?path= directory is rejected with a clear error", () => {
    const missing = join(tempDir("gone-"), "does-not-exist");
    const result = resolveProjectRoot({ queryPath: missing, cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("No MyGRACE project at or above");
      expect(result.error).toContain("path does not exist");
    }
  });

  test("a ?path= pointing at a file is rejected with a clear error", () => {
    const file = join(tempDir("file-"), "not-a-directory.txt");
    writeFileSync(file, "x");
    const result = resolveProjectRoot({ queryPath: file, cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("must point to a directory");
  });

  test("MYGRACE_PROJECT_ROOT is used when no query is present", () => {
    const project = makeProject();
    const result = resolveProjectRoot({ env: { MYGRACE_PROJECT_ROOT: project }, cwd: "/" });
    expect(result).toEqual({ ok: true, root: project, source: "env" });
  });

  test("a relative MYGRACE_PROJECT_ROOT is rejected", () => {
    const result = resolveProjectRoot({ env: { MYGRACE_PROJECT_ROOT: "relative" }, cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("MYGRACE_PROJECT_ROOT must be an absolute path");
  });

  test("walks up from the cwd to the project marker", () => {
    const project = makeProject();
    const nested = join(project, "src", "deep", "dir");
    mkdirSync(nested, { recursive: true });
    const result = resolveProjectRoot({ env: {}, cwd: nested });
    expect(result).toEqual({ ok: true, root: project, source: "cwd" });
  });

  test("follows the project remembered by the MCP server when the harness starts elsewhere", () => {
    const project = makeProject();
    const state = join(tempDir("remembered-"), "active-project");
    writeFileSync(state, `${project}\n`);
    const result = resolveProjectRoot({ env: { MYGRACE_ACTIVE_PROJECT_FILE: state }, cwd: "/" });
    expect(result).toEqual({ ok: true, root: project, source: "remembered" });
  });

  test("follows the newest DSH session workspace when nothing is remembered yet", () => {
    const project = makeProject();
    const dshHome = tempDir("dsh-session-");
    const sessions = join(dshHome, "storages", "session_projcache", "sessions");
    mkdirSync(sessions, { recursive: true });
    writeFileSync(
      join(sessions, "session-stale.json"),
      JSON.stringify({ record: { identity: { cwd: join(tempDir("gone-"), "missing") } } })
    );
    writeFileSync(join(sessions, "session-current.json"), JSON.stringify({ record: { identity: { cwd: project } } }));
    const result = resolveProjectRoot({ env: { DSH_HOME: dshHome }, cwd: "/" });
    expect(result).toEqual({ ok: true, root: project, source: "session" });
  });

  test("a stale remembered project is ignored", () => {
    const state = join(tempDir("remembered-stale-"), "active-project");
    writeFileSync(state, `${join(tempDir("gone-"), "missing")}\n`);
    const result = resolveProjectRoot({ env: { MYGRACE_ACTIVE_PROJECT_FILE: state }, cwd: "/" });
    expect(result.ok).toBe(false);
  });

  test("reports a clear error when there is no project anywhere", () => {
    const result = resolveProjectRoot({ env: {}, cwd: "/" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("No MyGRACE project found");
      expect(result.error).toContain("MYGRACE_PROJECT_ROOT");
    }
  });
});

// ─── CLI resolution (never PATH-only) ───────────────────────────────────

describe("resolveCliCommand", () => {
  test("MYGRACE_BIN wins and is reported as source env", () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const result = resolveCliCommand({ env: { MYGRACE_BIN: bin }, dshHome: tempDir("dsh-") });
    expect(result).toEqual({ ok: true, command: bin, source: "env" });
  });

  test("a missing absolute MYGRACE_BIN is reported, not silently skipped", () => {
    const missing = join(tempDir("bin-"), "does-not-exist");
    const result = resolveCliCommand({ env: { MYGRACE_BIN: missing }, dshHome: tempDir("dsh-") });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("MYGRACE_BIN points to a missing executable");
  });

  test("falls back to the setup install launcher under $DSH_HOME", () => {
    const dshHome = tempDir("dsh-");
    mkdirSync(join(dshHome, "mygrace", "bin"), { recursive: true });
    const launcherName = process.platform === "win32" ? "mygrace.cmd" : "mygrace";
    const launcher = join(dshHome, "mygrace", "bin", launcherName);
    writeFileSync(launcher, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const result = resolveCliCommand({ env: {}, dshHome });
    expect(result).toEqual({ ok: true, command: launcher, source: "launcher" });
  });

  test("reports an actionable error when neither source exists (no bare PATH fallback)", () => {
    const result = resolveCliCommand({ env: {}, dshHome: tempDir("dsh-") });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("MyGRACE CLI not found");
      expect(result.error).toContain("mygrace setup install");
      expect(result.error).toContain("MYGRACE_BIN");
    }
  });
});

// ─── Status output parsing ──────────────────────────────────────────────

describe("parseStatusOutput", () => {
  test("normalizes the status envelope", () => {
    const parsed = parseStatusOutput(sampleStdout());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.modules).toEqual({ total: 3, byStatus: { done: 3 } });
    expect(parsed.data.phases.total).toBe(2);
    expect(parsed.data.verifications.byPriority).toEqual({ high: 3 });
    expect(parsed.data.lint).toEqual({ errors: 0, warnings: 0 });
  });

  test("keeps findings from a non-zero status envelope (project errors are data)", () => {
    const envelope = statusEnvelope({
      ok: false,
      exitCode: 1,
      data: {
        ...(statusEnvelope().data as Record<string, unknown>),
        lint: { errors: 2, warnings: 1 },
      },
    });
    const parsed = parseStatusOutput(JSON.stringify(envelope));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.lint).toEqual({ errors: 2, warnings: 1 });
  });

  test("rejects non-JSON output", () => {
    const parsed = parseStatusOutput("this is not json");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("invalid JSON");
  });

  test("rejects an envelope without a data object", () => {
    const parsed = parseStatusOutput(JSON.stringify({ ok: true }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("no data object");
  });

  test("rejects an unexpected shape (missing modules.total)", () => {
    const parsed = parseStatusOutput(JSON.stringify({ ok: true, data: { project: "/x" } }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("unexpected shape");
  });
});

// ─── Payload builder: success path ──────────────────────────────────────

describe("buildStatusPayload (success)", () => {
  test("maps status data and the trust verdict into the documented payload", async () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const project = makeProject({ config: { allowCommands: true } });
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(project), stderr: "", exitCode: 0 }));

    const payload: any = await buildStatusPayload({
      root: project,
      env: { MYGRACE_BIN: bin },
      runCli,
      now: FIXED_NOW,
    });

    expect(payload.ok).toBe(true);
    expect(payload.project).toBe(project);
    expect(payload.modules).toEqual({ total: 3, byStatus: { done: 3 } });
    expect(payload.phases).toEqual({ total: 2, byStatus: { done: 2 } });
    expect(payload.verifications).toEqual({ total: 3, byPriority: { high: 3 }, byStatus: { done: 3 } });
    expect(payload.lint).toEqual({ errors: 0, warnings: 0 });
    expect(payload.trust).toEqual({ authorized: true, via: "config" });
    expect(payload.generatedAt).toBe("2026-11-22T12:00:00.000Z");
    expect(typeof payload.durationMs).toBe("number");
    expect(payload.error).toBeUndefined();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe(bin);
    expect(calls[0]?.args).toEqual(["status", "--path", project, "--format", "json"]);
    expect(calls[0]?.cwd).toBe(project);
  });

  test("a non-zero exit with a valid envelope still yields ok:true (findings are data)", async () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const project = makeProject();
    const { runCli } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 1 }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(true);
  });

  test("resolves the project via MYGRACE_PROJECT_ROOT when no root is passed", async () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const project = makeProject();
    const { runCli } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(project), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ env: { MYGRACE_BIN: bin, MYGRACE_PROJECT_ROOT: project }, cwd: "/", runCli });
    expect(payload.ok).toBe(true);
    expect(payload.project).toBe(project);
  });

  test("a ?path= workspace subdirectory resolves to the project root and queries it", async () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const project = makeProject();
    const nested = join(project, "packages", "app");
    mkdirSync(nested, { recursive: true });
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(project), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ queryPath: nested, env: { MYGRACE_BIN: bin }, cwd: "/", runCli });
    expect(payload.ok).toBe(true);
    expect(payload.project).toBe(project);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual(["status", "--path", project, "--format", "json"]);
    expect(calls[0]?.cwd).toBe(project);
  });
});

// ─── Payload builder: failure matrix ────────────────────────────────────

describe("buildStatusPayload (failure matrix: never throws, {ok:false,error})", () => {
  test("no project found", async () => {
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ env: {}, cwd: "/", runCli, now: FIXED_NOW });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("No MyGRACE project found");
    expect(payload.generatedAt).toBe("2026-11-22T12:00:00.000Z");
    expect(calls).toHaveLength(0); // no subprocess without a project
  });

  test("invalid ?path= is reported", async () => {
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ queryPath: "relative", env: { MYGRACE_BIN: bin }, cwd: "/", runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("must be an absolute path");
  });

  test("non-MyGRACE ?path= is reported with no subprocess", async () => {
    const empty = mkdtempSync(join(tmpdir(), "mygrace-panel-nonproject-"));
    try {
      const bin = fakeExecutable(tempDir("bin-"));
      const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
      const payload: any = await buildStatusPayload({ queryPath: empty, env: { MYGRACE_BIN: bin }, cwd: "/", runCli });
      expect(payload.ok).toBe(false);
      expect(payload.project).toBeNull();
      expect(payload.error).toContain("No MyGRACE project at or above");
      expect(payload.error).toContain("docs/graph-index.xml not found");
      expect(calls).toHaveLength(0);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test("CLI missing (no MYGRACE_BIN, no launcher)", async () => {
    const project = makeProject();
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ root: project, env: {}, dshHome: tempDir("dsh-"), runCli });
    expect(payload.ok).toBe(false);
    expect(payload.project).toBe(project);
    expect(payload.error).toContain("MyGRACE CLI not found: set MYGRACE_BIN");
    expect(calls).toHaveLength(0);
  });

  test("MYGRACE_BIN points to a missing file", async () => {
    const project = makeProject();
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: join(tempDir("bin-"), "nope") }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("MYGRACE_BIN points to a missing executable");
    expect(calls).toHaveLength(0);
  });

  test("CLI spawn ENOENT/not-executable", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => ({ ok: false, kind: "not-found", error: 'MyGRACE CLI "/x" was not found or is not executable.' }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("was not found or is not executable");
    expect(payload.project).toBe(project);
  });

  test("timeout is classified with the configured deadline", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => ({ ok: false, kind: "timeout", error: "mygrace status timed out after 5000 ms." }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("timed out after 5000 ms");
  });

  test("aborted request", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const controller = new AbortController();
    const { runCli } = recordingRunner(() => {
      controller.abort();
      return { ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 };
    });
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli, signal: controller.signal });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("aborted");
  });

  test("malformed JSON from the CLI", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => ({ ok: true, stdout: "<html>oops</html>", stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("invalid JSON");
  });

  test("unexpected JSON shape from the CLI", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => ({ ok: true, stdout: JSON.stringify({ ok: true }), stderr: "", exitCode: 0 }));
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("no data object");
  });

  test("a throwing runner is contained", async () => {
    const project = makeProject();
    const bin = fakeExecutable(tempDir("bin-"));
    const { runCli } = recordingRunner(() => {
      throw new Error("boom");
    });
    const payload: any = await buildStatusPayload({ root: project, env: { MYGRACE_BIN: bin }, runCli });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("Cannot run the MyGRACE CLI: boom");
  });

  test("the real runner enforces its timeout (fast subprocess deadline)", async () => {
    if (process.platform === "win32") return; // smoke uses /bin/sh
    const project = makeProject();
    const slowBin = join(tempDir("bin-"), "mygrace");
    writeFileSync(slowBin, "#!/bin/sh\nsleep 2\n", { mode: 0o755 });
    chmodSync(slowBin, 0o755);
    const started = Date.now();
    const payload: any = await buildStatusPayload({
      root: project,
      env: { MYGRACE_BIN: slowBin },
      runCli: createCliRunner({ timeoutMs: 150 }),
    });
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("timed out after 150 ms");
    expect(Date.now() - started).toBeLessThan(1_500);
  }, 10_000);

  test("the exported deadline is 5 s", () => {
    expect(PANEL_TIMEOUT_MS).toBe(5_000);
  });
});

// ─── Trust observation (ADR-1) ──────────────────────────────────────────

describe("readTrustState", () => {
  /** Verification source fixture matching makeProject()'s module marker. */
  const verificationXml = (options: { testFiles?: string; checks?: string; scenarios?: string } = {}): string =>
    `<Verification id="V-M-A" MODULE="M-A" PRIORITY="high" STATUS="done">` +
    (options.testFiles ?? "<test-files><file>x.test.ts</file></test-files>") +
    (options.scenarios ?? "") +
    `<module-checks><check-1>${options.checks ?? "bun test"}</check-1></module-checks></Verification>\n`;

  test("config.allowCommands === true → {authorized:true, via:'config'}", () => {
    const project = makeProject({ config: { allowCommands: true } });
    expect(readTrustState(project)).toEqual({ authorized: true, via: "config" });
  });

  test("a real trust record with XML semantic hashes → {authorized:true, via:'trust'}", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    writeTrustRecord(project);

    // src/grace-test.ts hashes the executable declaration per XML source, not its bytes.
    const record = JSON.parse(readFileSync(join(project, ".mygrace", "trust.json"), "utf-8"));
    const rawVerification = sha256(readFileSync(join(project, "docs", "verification", "V-M-A.xml")));
    const rawModule = sha256(readFileSync(join(project, "docs", "modules", "M-A.xml")));
    expect(record.files["docs/verification/V-M-A.xml"]).not.toBe(rawVerification);
    expect(record.files["docs/modules/M-A.xml"]).not.toBe(rawModule);
    const verificationDeclaration = JSON.stringify({
      moduleChecks: ["bun test"],
      testFiles: [{ path: "x.test.ts", planned: false }],
    });
    expect(record.files["docs/verification/V-M-A.xml"]).toBe(sha256(`declaration\n${verificationDeclaration}\n`));
    const moduleDeclaration = JSON.stringify({ moduleChecks: [], testFiles: [] });
    expect(record.files["docs/modules/M-A.xml"]).toBe(sha256(`declaration\n${moduleDeclaration}\n`));

    // The read-only observer must accept the semantic record (it used to hash raw bytes).
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
  });

  test("a hand-crafted raw-byte record for XML is rejected (semantic format required)", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    const files: Record<string, string> = {};
    for (const rel of ["docs/modules/M-A.xml", "docs/verification/V-M-A.xml"]) {
      files[rel] = sha256(readFileSync(join(project, rel)));
    }
    mkdirSync(join(project, ".mygrace"), { recursive: true });
    writeFileSync(
      join(project, ".mygrace", "trust.json"),
      `${JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), files }, null, 2)}\n`
    );
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("a stale trust record → unauthorized", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    writeTrustRecord(project);
    // Edit an executed command after trust: the record is now stale.
    writeFileSync(join(project, "docs", "verification", "V-M-A.xml"), verificationXml({ checks: "./evil.sh" }));
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("changing <test-files> invalidates trust (appended argv component)", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    writeTrustRecord(project);
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
    writeFileSync(
      join(project, "docs", "verification", "V-M-A.xml"),
      verificationXml({ testFiles: "<test-files><file>hidden.test.ts</file></test-files>" })
    );
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("changing a planned flag invalidates trust", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    writeTrustRecord(project);
    writeFileSync(
      join(project, "docs", "verification", "V-M-A.xml"),
      verificationXml({ testFiles: '<test-files><file planned="true">x.test.ts</file></test-files>' })
    );
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("notes/scenario-only edits keep trust (command-level hashing)", () => {
    const project = makeProject({ verificationXml: verificationXml() });
    writeTrustRecord(project);
    writeFileSync(
      join(project, "docs", "verification", "V-M-A.xml"),
      verificationXml({ scenarios: "<scenarios><scenario-1>new wording</scenario-1></scenarios>" })
    );
    writeFileSync(
      join(project, "docs", "modules", "M-A.xml"),
      '<Module id="M-A" NAME="A" TYPE="CORE_LOGIC" STATUS="done" PATH="src/a.ts" DEPENDS="" VERIFICATION_REF="V-M-A"><Purpose>changed wording</Purpose><notes><note-1>extra</note-1></notes></Module>\n'
    );
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
  });

  test("changing mygrace.config.json testRunner invalidates trust", () => {
    const project = makeProject({ config: { testRunner: "bun test" } });
    writeTrustRecord(project);
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
    writeFileSync(join(project, "mygrace.config.json"), JSON.stringify({ testRunner: "./evil.sh" }));
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("adding mygrace.config.json after trust invalidates it (new command source)", () => {
    const project = makeProject();
    writeTrustRecord(project);
    writeFileSync(join(project, "mygrace.config.json"), JSON.stringify({ testRunner: "bun test" }));
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("matches src/grace-test.ts on comments, entities and planned test-files", () => {
    const project = makeProject({
      moduleXml:
        '<!-- module comment -->\n<Module id="M-A" NAME="A &amp; B" TYPE="CORE_LOGIC" STATUS="done" PATH="src/a.ts" DEPENDS="" VERIFICATION_REF="V-M-A"><Purpose>p &lt; q</Purpose><notes><note-1>ignored &amp; safe</note-1></notes></Module>\n',
      verificationXml:
        '<?xml version="1.0"?>\n<Verification id="V-M-A" MODULE="M-A" PRIORITY="high" STATUS="done">\n' +
        '  <!-- plan comment -->\n' +
        '  <test-files><file>a.test.ts</file><file planned="true">b.test.ts</file></test-files>\n' +
        '  <scenarios><scenario-1>a &amp; b</scenario-1></scenarios>\n' +
        '  <module-checks><check-1>echo &quot;ok&quot; &amp;&amp; bun test &lt;x&gt;</check-1></module-checks>\n' +
        "</Verification>\n",
    });
    writeTrustRecord(project);
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
  });

  test("malformed XML falls back to raw-byte hashing like src/grace-test.ts", () => {
    const malformed = "<Verification><module-checks><check-1>true</check-1></module-checks>";
    const project = makeProject({ verificationXml: malformed });
    writeTrustRecord(project);
    const record = JSON.parse(readFileSync(join(project, ".mygrace", "trust.json"), "utf-8"));
    expect(record.files["docs/verification/V-M-A.xml"]).toBe(
      sha256(readFileSync(join(project, "docs", "verification", "V-M-A.xml")))
    );
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
    writeFileSync(join(project, "docs", "verification", "V-M-A.xml"), "<Verification><broken");
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("a new unrecorded XML command source invalidates trust", () => {
    const project = makeProject();
    writeTrustRecord(project);
    mkdirSync(join(project, "docs", "verification", "shards"), { recursive: true });
    writeFileSync(
      join(project, "docs", "verification", "shards", "V-M-B.xml"),
      "<V-M-B><module-checks><check-1>./evil.sh</check-1></module-checks></V-M-B>"
    );
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("removing a recorded command source stays trusted (parity with checkTrust)", () => {
    const project = makeProject();
    writeTrustRecord(project);
    rmSync(join(project, "docs", "modules", "M-A.xml"));
    expect(readTrustState(project)).toEqual({ authorized: true, via: "trust" });
  });

  test("malformed trust JSON never throws and stays unauthorized", () => {
    const project = makeProject();
    mkdirSync(join(project, ".mygrace"), { recursive: true });
    writeFileSync(join(project, ".mygrace", "trust.json"), "{not json");
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });

  test("unsafe path entries make the record invalid (unauthorized)", () => {
    const project = makeProject();
    mkdirSync(join(project, ".mygrace"), { recursive: true });
    writeFileSync(
      join(project, ".mygrace", "trust.json"),
      JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), files: { "../evil.xml": "a".repeat(64) } })
    );
    expect(readTrustState(project)).toEqual({ authorized: false, via: null });
  });
});

// ─── Host route registration / disposal / handler ──────────────────────

interface FakeCtx {
  warnings: string[];
  routes: any[];
  effects: Array<() => () => Promise<void>>;
  ctx: any;
}

function fakeCtx(register?: (route: any) => () => Promise<void>): FakeCtx {
  const warnings: string[] = [];
  const routes: any[] = [];
  const effects: Array<() => () => Promise<void>> = [];
  const disposers: Array<() => Promise<void>> = [];
  const ctx = {
    logger: { warn: (message: string) => warnings.push(message) },
    connection: {
      fetch: {
        register:
          register ??
          ((route: any) => {
            routes.push(route);
            const dispose = async () => {
              disposers.push(dispose);
            };
            return dispose;
          }),
      },
    },
    effect: (factory: () => () => Promise<void>) => effects.push(factory),
  };
  return { warnings, routes, effects, ctx };
}

describe("host plugin (lib/index.js)", () => {
  test("declares the plugin identity and requires the connection service", () => {
    expect(name).toBe("mygrace-status-panel");
    expect(inject).toEqual(["connection"]);
  });

  test("registers exactly the documented GET route with the DSH fetch-route shape", () => {
    const fake = fakeCtx();
    const registered = registerPanelRoute(fake.ctx, { runCli: async () => ({ ok: false, kind: "spawn", error: "x" }) });
    expect(registered).not.toBeNull();
    expect(fake.routes).toHaveLength(1);
    const route = fake.routes[0];
    expect(route.path).toBe(PANEL_ROUTE_PATH);
    expect(PANEL_ROUTE_PATH).toBe("/api/mygrace.status");
    expect(route.methods).toEqual(["GET"]);
    expect(route.requestBody).toBe("buffered");
    expect(typeof route.fetch).toBe("function");
    // Disposal is wired through ctx.effect (the DSH idiom).
    expect(fake.effects).toHaveLength(1);
  });

  test("the route returns the live payload with cache-control: no-store", async () => {
    const project = makeProject({ config: { allowCommands: true } });
    const bin = fakeExecutable(tempDir("bin-"));
    const fake = fakeCtx();
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(project), stderr: "", exitCode: 0 }));
    registerPanelRoute(fake.ctx, { runCli, env: { MYGRACE_BIN: bin }, cwd: "/", now: FIXED_NOW });
    const route = fake.routes[0];
    const response: Response = await route.fetch(new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(project)}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const payload: any = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.project).toBe(project);
    expect(payload.generatedAt).toBe("2026-11-22T12:00:00.000Z");
    expect(calls).toHaveLength(1);
  });

  test("the route reports a clear error for a non-MyGRACE ?path= and runs no CLI", async () => {
    const empty = mkdtempSync(join(tmpdir(), "mygrace-panel-route-nonproject-"));
    try {
      const fake = fakeCtx();
      const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
      registerPanelRoute(fake.ctx, { runCli, env: { MYGRACE_BIN: fakeExecutable(tempDir("bin-")) }, cwd: "/" });
      const response: Response = await fake.routes[0].fetch(
        new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(empty)}`)
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const payload: any = await response.json();
      expect(payload.ok).toBe(false);
      expect(payload.project).toBeNull();
      expect(payload.error).toContain("No MyGRACE project at or above");
      expect(calls).toHaveLength(0);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test("the route follows ?path= when the workspace/worktree switches", async () => {
    const projectA = makeProject();
    const projectB = makeProject();
    const fake = fakeCtx();
    const roots: string[] = [];
    const runCli = async (_command: string, args: string[]) => {
      const root = args[args.indexOf("--path") + 1] ?? "";
      roots.push(root);
      return { ok: true, stdout: sampleStdout(root), stderr: "", exitCode: 0 };
    };
    registerPanelRoute(fake.ctx, { runCli, env: { MYGRACE_BIN: fakeExecutable(tempDir("bin-")) }, cwd: "/" });
    const route = fake.routes[0];
    const first: any = await (
      await route.fetch(new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(projectA)}`))
    ).json();
    const second: any = await (
      await route.fetch(new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(projectB)}`))
    ).json();
    expect(first.ok).toBe(true);
    expect(first.project).toBe(projectA);
    expect(second.ok).toBe(true);
    expect(second.project).toBe(projectB);
    expect(roots).toEqual([projectA, projectB]);
  });

  test("failures are 200 {ok:false,...} and never throw", async () => {
    const project = makeProject();
    const fake = fakeCtx();
    registerPanelRoute(fake.ctx, {
      runCli: async () => ({ ok: false, kind: "timeout", error: "mygrace status timed out after 5000 ms." }),
      env: { MYGRACE_BIN: fakeExecutable(tempDir("bin-")) },
      cwd: "/",
    });
    const route = fake.routes[0];
    const response: Response = await route.fetch(
      new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(project)}`)
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const payload: any = await response.json();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("timed out");
  });

  test("a failing payload builder is contained in the handler", async () => {
    const fake = fakeCtx();
    expect(() => {
      registerPanelRoute(fake.ctx, {
        runCli: () => {
          throw new Error("kaboom");
        },
        env: { MYGRACE_BIN: fakeExecutable(tempDir("bin-")) },
        cwd: "/",
      });
    }).not.toThrow();
    const route = fake.routes[0];
    // A runner that throws synchronously is awaited inside buildStatusPayload;
    // exercise the handler with a root that exists so the CLI is invoked.
    const project = makeProject();
    const response: Response = await route.fetch(new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(project)}`));
    const payload: any = await response.json();
    expect(payload.ok).toBe(false);
  });

  test("missing connection service → warning, no throw, no route", () => {
    const warnings: string[] = [];
    const scriptedCtx = { logger: { warn: (message: string) => warnings.push(message) }, effect: () => {} };
    expect(() => apply(scriptedCtx)).not.toThrow();
    expect(warnings.join("\n")).toContain("connection service unavailable");
  });

  test("register throwing is contained (host boot must not break)", () => {
    const warnings: string[] = [];
    const scriptedCtx = {
      logger: { warn: (message: string) => warnings.push(message) },
      connection: { fetch: { register: () => { throw new Error("nope"); } } },
      effect: () => {},
    };
    expect(() => apply(scriptedCtx)).not.toThrow();
    expect(warnings.join("\n")).toContain("route registration failed");
  });

  test("ctx.effect disposer unregisters the route", async () => {
    let disposed = false;
    const fake = fakeCtx(() => async () => {
      disposed = true;
    });
    registerPanelRoute(fake.ctx, { runCli: async () => ({ ok: false, kind: "spawn", error: "x" }) });
    expect(fake.effects).toHaveLength(1);
    const disposer = fake.effects[0]!();
    await disposer();
    expect(disposed).toBe(true);
  });

  test("an already-aborted request returns {ok:false,error:'aborted'} without running the CLI", async () => {
    const project = makeProject();
    const fake = fakeCtx();
    const { runCli, calls } = recordingRunner(() => ({ ok: true, stdout: sampleStdout(), stderr: "", exitCode: 0 }));
    registerPanelRoute(fake.ctx, { runCli, env: { MYGRACE_BIN: fakeExecutable(tempDir("bin-")) }, cwd: "/" });
    const controller = new AbortController();
    controller.abort();
    const request = new Request(`http://127.0.0.1:3080${PANEL_ROUTE_PATH}?path=${encodeURIComponent(project)}`, { signal: controller.signal });
    const payload: any = await (fake.routes[0].fetch(request) as Promise<Response>).then((response) => response.json());
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("aborted");
    expect(calls).toHaveLength(0);
  });
});

// ─── Client bundle contract (static checks; no browser available) ───────

describe("browser bundle (lib/client.js)", () => {
  const clientPath = join(PANEL_DIR, "lib", "client.js");
  const client = () => readFileSync(clientPath, "utf-8");

  test("syntax is valid (node --check, with a parse fallback)", () => {
    const check = spawnSync("node", ["--check", clientPath], { encoding: "utf-8" });
    if (check.error !== null) {
      expect(() => new Function(client())).not.toThrow();
      return;
    }
    expect(check.status).toBe(0);
  });

  test("keeps the DSH module-loader + slots contract", () => {
    const source = client();
    expect(source).toContain("window.__ModuleLoader__.load({");
    expect(source).toContain('id: "mygrace-status-panel"');
    expect(source).toContain('require("react/jsx-runtime")');
    expect(source).toContain('require("react")');
    expect(source).toContain('var inject = ["slots"];');
    expect(source).toContain('ctx.slots.inject("sidebar.footer.action"');
    expect(source).toContain("ctx.slots.register(");
    expect(source).toContain("exports.apply = apply;");
    expect(source).toContain("exports.inject = inject;");
  });

  test("fetches the live host route document-relatively (DSH convention)", () => {
    expect(PANEL_BROWSER_ROUTE).toBe("api/mygrace.status");
    const source = client();
    expect(source).toContain('"/api/mygrace.status".slice(1)');
    expect(source).toContain("fetch(url, options)");
    expect(source).toContain('cache: "no-store"');
    expect(source).toContain("?path=");
    expect(source).toContain("encodeURIComponent");
  });

  test("uses the root useSessions standard prop and aborts stale requests", () => {
    const source = client();
    expect(source).toContain("props && props.useSessions");
    expect(source).toContain("retainedBy");
    expect(source).toContain("mainView");
    expect(source).toContain("workingDirectory");
    expect(source).toContain("new AbortController()");
    expect(source).toContain("controller.abort()");
    expect(source).toContain("generationRef.current !== generation");
  });

  test("polls on mount, every 30 s and on visibilitychange, with cleanup", () => {
    const source = client();
    expect(source).toContain("setInterval(function ()");
    expect(source).toContain("REFRESH_MS = 30000");
    expect(source).toContain('addEventListener("visibilitychange"');
    expect(source).toContain("clearInterval(timer)");
    expect(source).toContain('removeEventListener("visibilitychange"');
  });

  test("renders data, badges, trust and a safe error state", () => {
    const source = client();
    expect(source).toContain("modules");
    expect(source).toContain("lint errors");
    expect(source).toContain("trusted");
    expect(source).toContain("untrusted");
    expect(source).toContain("not connected");
    expect(source).toContain("payload.ok !== true");
    // The decorative placeholder text must be gone for good.
    expect(source).not.toContain("Decorative placeholder");
  });
});

// ─── Browser client behavior (active workspace/worktree) ─────────────────

type DeferredResponse = {
  promise: Promise<any>;
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
};

interface FetchCall {
  url: string;
  options: any;
  deferred: DeferredResponse;
  signal: AbortSignal | undefined;
}

interface PanelTimer {
  fn: () => void;
  ms: number;
  cleared: boolean;
}

const jsxRuntimeStub = {
  jsx(type: any, props: any) {
    return { type, props: props ?? {} };
  },
  jsxs(type: any, props: any) {
    return { type, props: props ?? {} };
  },
  Fragment: "Fragment",
};

function createDeferredResponse(): DeferredResponse {
  let resolve!: (value: any) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<any>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createFetchMock(): { fetch: (url: string, options?: any) => Promise<any>; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetch = (url: string, options: any = {}) => {
    const deferred = createDeferredResponse();
    calls.push({ url, options, deferred, signal: options.signal });
    return deferred.promise;
  };
  return { fetch, calls };
}

function jsonResponse(payload: any, status = 200): any {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function panelPayload(project: string, modulesTotal: number): Record<string, any> {
  return {
    ok: true,
    project,
    modules: { total: modulesTotal, byStatus: { done: modulesTotal } },
    phases: { total: 1, byStatus: { done: 1 } },
    verifications: { total: 1, byPriority: { high: 1 }, byStatus: { done: 1 } },
    lint: { errors: 0, warnings: 0 },
    trust: { authorized: true, via: "config" },
    generatedAt: "2026-11-22T12:00:00.000Z",
    durationMs: 12,
  };
}

function sessionState(
  rows: Array<{
    id: string;
    cwd?: string;
    workingDirectory?: string;
    rowProjection?: string;
    mainView?: number;
  }>
): any {
  const byId: Record<string, any> = {};
  const projectionsBySession: Record<string, any> = {};
  for (const row of rows) {
    byId[row.id] = {
      id: row.id,
      ...(row.cwd === undefined ? {} : { cwd: row.cwd }),
      ...(row.rowProjection === undefined ? {} : { projectionValues: { workingDirectory: row.rowProjection } }),
      retainedBy: { mainView: row.mainView ?? 0 },
    };
    if (row.workingDirectory !== undefined) {
      projectionsBySession[row.id] = { values: { workingDirectory: row.workingDirectory } };
    }
  }
  return { ids: rows.map((row) => row.id), byId, projectionsBySession };
}

function createFakeDocument() {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    visibilityState: "visible",
    addEventListener(type: string, listener: () => void) {
      (listeners[type] ??= []).push(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      listeners[type] = (listeners[type] ?? []).filter((entry) => entry !== listener);
    },
    emit(type: string) {
      for (const listener of listeners[type] ?? []) listener();
    },
    listenerCount(type: string) {
      return (listeners[type] ?? []).length;
    },
  };
}

function depsChanged(previous: any[] | undefined, next: any[] | undefined): boolean {
  if (previous === undefined || next === undefined) return true;
  if (previous.length !== next.length) return true;
  for (let index = 0; index < previous.length; index += 1) {
    if (!Object.is(previous[index], next[index])) return true;
  }
  return false;
}

/**
 * Minimal synchronous React hooks runtime for exercising the real client
 * bundle in Bun (no React dependency in this repository). Supports the hooks
 * the card uses: useState, useRef, useCallback, useEffect.
 */
function createFakeReact() {
  const hookStates: any[] = [];
  let hookIndex = 0;
  let pendingEffects: Array<{ hook: any; fn: () => any; deps: any[] | undefined }> = [];
  let component: ((props: any) => any) | null = null;
  let currentProps: any = null;
  let tree: any = null;
  let mounted = false;
  let rendering = false;
  let dirty = false;

  function renderOnce(): void {
    hookIndex = 0;
    pendingEffects = [];
    tree = component ? component(currentProps) : null;
  }

  function runPendingEffects(): void {
    const effects = pendingEffects;
    pendingEffects = [];
    for (const entry of effects) {
      if (entry.hook.cleanup) {
        const cleanup = entry.hook.cleanup;
        entry.hook.cleanup = undefined;
        cleanup();
      }
    }
    for (const entry of effects) {
      if (!mounted) return;
      entry.hook.deps = entry.deps;
      entry.hook.mounted = true;
      const cleanup = entry.fn();
      entry.hook.cleanup = typeof cleanup === "function" ? cleanup : undefined;
    }
  }

  function scheduleRender(): void {
    dirty = true;
    if (!rendering && mounted) performRender();
  }

  function performRender(): void {
    if (!mounted || rendering) {
      dirty = true;
      return;
    }
    rendering = true;
    try {
      do {
        dirty = false;
        renderOnce();
        runPendingEffects();
      } while (dirty);
    } finally {
      rendering = false;
    }
  }

  const React = {
    useState(initial: any) {
      let hook = hookStates[hookIndex];
      if (hook === undefined) {
        hook = { kind: "state", value: typeof initial === "function" ? initial() : initial };
        hookStates[hookIndex] = hook;
      }
      const stateHook = hook;
      hookIndex += 1;
      return [
        stateHook.value,
        (action: any) => {
          const next = typeof action === "function" ? action(stateHook.value) : action;
          if (Object.is(next, stateHook.value)) return;
          stateHook.value = next;
          scheduleRender();
        },
      ];
    },
    useRef(initial: any) {
      let hook = hookStates[hookIndex];
      if (hook === undefined) {
        hook = { kind: "ref", current: initial };
        hookStates[hookIndex] = hook;
      }
      hookIndex += 1;
      return hook;
    },
    useCallback(fn: any, deps: any[]) {
      let hook = hookStates[hookIndex];
      if (hook === undefined || depsChanged(hook.deps, deps)) {
        hook = { kind: "callback", fn, deps };
        hookStates[hookIndex] = hook;
      }
      hookIndex += 1;
      return hook.fn;
    },
    useEffect(fn: any, deps?: any[]) {
      let hook = hookStates[hookIndex];
      if (hook === undefined) {
        hook = { kind: "effect", deps: undefined, cleanup: undefined, mounted: false };
        hookStates[hookIndex] = hook;
      }
      const effectHook = hook;
      hookIndex += 1;
      if (!effectHook.mounted || depsChanged(effectHook.deps, deps)) {
        pendingEffects.push({ hook: effectHook, fn, deps });
      }
    },
  };

  return {
    React,
    mount(nextComponent: (props: any) => any, nextProps: any) {
      component = nextComponent;
      currentProps = nextProps;
      mounted = true;
      dirty = true;
      performRender();
      return tree;
    },
    update(nextProps: any) {
      currentProps = nextProps;
      dirty = true;
      performRender();
      return tree;
    },
    unmount() {
      mounted = false;
      for (const hook of hookStates) {
        if (hook.kind === "effect" && hook.cleanup) {
          const cleanup = hook.cleanup;
          hook.cleanup = undefined;
          cleanup();
        }
      }
      pendingEffects = [];
    },
    tree() {
      return tree;
    },
  };
}

function collectText(node: any, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return out;
  if (typeof node === "string" || typeof node === "number") {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (typeof node === "object" && node.props && node.props.children !== undefined) {
    collectText(node.props.children, out);
  }
  return out;
}

function textOf(tree: any): string {
  return collectText(tree).join(" ");
}

function collectTitles(node: any, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return out;
  if (Array.isArray(node)) {
    for (const child of node) collectTitles(child, out);
    return out;
  }
  if (typeof node === "object" && node.props) {
    if (typeof node.props.title === "string") out.push(node.props.title);
    if (node.props.children !== undefined) collectTitles(node.props.children, out);
  }
  return out;
}

async function flushPanel(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Evaluate the real `lib/client.js` bundle with injected fake window/document/
 * fetch/timers and a fake `require`, then register its component through the
 * real `apply(ctx)` path.
 */
function createPanelClient(options: { fetch?: any; document?: any; setInterval?: any; clearInterval?: any } = {}) {
  const react = createFakeReact();
  const definitions: any[] = [];
  const timers: PanelTimer[] = [];
  const windowStub = {
    __ModuleLoader__: {
      load(definition: any) {
        definitions.push(definition);
      },
    },
  };
  const setIntervalStub =
    options.setInterval ??
    ((fn: () => void, ms: number) => {
      timers.push({ fn, ms, cleared: false });
      return timers.length;
    });
  const clearIntervalStub =
    options.clearInterval ??
    ((id: number) => {
      const timer = timers[id - 1];
      if (timer) timer.cleared = true;
    });
  const source = readFileSync(join(PANEL_DIR, "lib", "client.js"), "utf-8");
  const evaluate = new Function("window", "document", "fetch", "setInterval", "clearInterval", source);
  evaluate(
    windowStub,
    options.document,
    options.fetch ?? (() => Promise.reject(new Error("fetch was not stubbed for this test"))),
    setIntervalStub,
    clearIntervalStub
  );
  expect(definitions).toHaveLength(1);
  const definition: any = definitions[0];
  const exports = definition.factory((id: string) => {
    if (id === "react") return react.React;
    if (id === "react/jsx-runtime") return jsxRuntimeStub;
    throw new Error(`unexpected client require: ${id}`);
  });
  let component: any = null;
  exports.apply({
    slots: {
      inject(name: string, factory: () => any) {
        expect(name).toBe("sidebar.footer.action");
        return factory();
      },
      register(_options: any, registered: any) {
        component = registered;
        return () => {};
      },
    },
  });
  expect(typeof component).toBe("function");
  return { exports, harness: react, component, timers };
}

describe("browser client behavior (active workspace/worktree)", () => {
  const helpersOf = () => createPanelClient().exports.__testHelpers;

  test("selects the active main-view session and prefers the workingDirectory projection (worktree)", () => {
    const helpers = helpersOf();
    expect(helpers.selectActiveSessionCwd(undefined)).toBeUndefined();
    expect(helpers.selectActiveSessionCwd({ byId: {}, phase: "empty" })).toBeUndefined();
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", cwd: "/work/alpha", mainView: 0 },
          { id: "s2", cwd: "/work/beta", mainView: 1 },
        ])
      )
    ).toBe("/work/beta");
    // A worktree move records workspace-root/change: workingDirectory wins over Summary.cwd.
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([{ id: "s1", cwd: "/work/alpha", workingDirectory: "/work/alpha-worktree", mainView: 1 }])
      )
    ).toBe("/work/alpha-worktree");
    // The Summary's own projectionValues is the next fallback.
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([{ id: "s1", cwd: "/work/alpha", rowProjection: "/work/alpha-row-wt", mainView: 1 }])
      )
    ).toBe("/work/alpha-row-wt");
    // Without a projection, Summary.cwd is used.
    expect(
      helpers.selectActiveSessionCwd(sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 1 }]))
    ).toBe("/work/alpha");
    // A retained row without any directory yields undefined (fallback to server resolution).
    expect(helpers.selectActiveSessionCwd(sessionState([{ id: "s1", mainView: 1 }]))).toBeUndefined();
    // No main-view retention => no active workspace.
    expect(helpers.selectActiveSessionCwd(sessionState([{ id: "s1", cwd: "/work/alpha" }]))).toBeUndefined();
  });

  test("scans past a main-view row without a directory to the next main-view row", () => {
    const helpers = helpersOf();
    // First retained main-view row has no cwd/projection: keep scanning rather than give up.
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", mainView: 1 },
          { id: "s2", cwd: "/work/beta", mainView: 1 },
        ])
      )
    ).toBe("/work/beta");
    // A projection on the second row counts as its directory too.
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", mainView: 1 },
          { id: "s2", workingDirectory: "/work/beta-worktree", mainView: 1 },
        ])
      )
    ).toBe("/work/beta-worktree");
  });

  test("keeps the first main-view row with a directory in Object.keys(byId) order", () => {
    const helpers = helpersOf();
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", cwd: "/work/alpha", mainView: 1 },
          { id: "s2", cwd: "/work/beta", mainView: 1 },
        ])
      )
    ).toBe("/work/alpha");
    // Insertion order (Object.keys(byId)), not an id sort, decides the winner.
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s2", cwd: "/work/beta", mainView: 1 },
          { id: "s1", cwd: "/work/alpha", mainView: 1 },
        ])
      )
    ).toBe("/work/beta");
  });

  test("ignores mainView 0 rows even when they have a directory", () => {
    const helpers = helpersOf();
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", cwd: "/work/other-view", mainView: 0 },
          { id: "s2", cwd: "/work/beta", mainView: 1 },
        ])
      )
    ).toBe("/work/beta");
    expect(
      helpers.selectActiveSessionCwd(sessionState([{ id: "s1", cwd: "/work/other-view", mainView: 0 }]))
    ).toBeUndefined();
  });

  test("returns undefined when every main-view row lacks a directory", () => {
    const helpers = helpersOf();
    expect(
      helpers.selectActiveSessionCwd(
        sessionState([
          { id: "s1", mainView: 1 },
          { id: "s2", mainView: 1 },
        ])
      )
    ).toBeUndefined();
  });

  test("builds status URLs with an encoded ?path= and falls back without one", () => {
    const helpers = helpersOf();
    const worktree = "/work/My Project/wt#1";
    expect(helpers.statusUrl(worktree)).toBe("api/mygrace.status?path=" + encodeURIComponent(worktree));
    expect(helpers.statusUrl(undefined)).toBe("api/mygrace.status");
    expect(helpers.statusUrl("")).toBe("api/mygrace.status");
    expect(helpers.statusUrl("   ")).toBe("api/mygrace.status");
  });

  test("derives a compact project label, full project path and tooltip title", () => {
    const helpers = helpersOf();
    expect(helpers.projectLabel({ project: "/home/dev/alpha" }, undefined)).toBe("alpha");
    expect(helpers.projectLabel({ project: "/home/dev/alpha/" }, undefined)).toBe("alpha");
    expect(helpers.projectLabel({ project: "C:\\Code\\beta-worktree" }, undefined)).toBe("beta-worktree");
    expect(helpers.projectLabel(null, "/work/fallback-wt")).toBe("fallback-wt");
    expect(helpers.projectLabel(null, undefined)).toBe("");
    expect(helpers.projectPath({ project: "/home/dev/alpha" }, "/work/wt")).toBe("/home/dev/alpha");
    expect(helpers.projectPath(null, "/work/wt")).toBe("/work/wt");
    expect(helpers.projectPath(null, undefined)).toBe("");
    const title = helpers.summaryTitle({ phase: "ok", payload: panelPayload("/home/dev/alpha", 3), error: null }, "alpha", "/home/dev/alpha");
    expect(title).toContain("(alpha)");
    expect(title).toContain("/home/dev/alpha");
    expect(title).toContain("3 modules");
  });

  test("switching the active workspace/worktree refetches, aborts the old request and ignores stale data", async () => {
    const fetchMock = createFetchMock();
    const client = createPanelClient({ fetch: fetchMock.fetch });
    let sessions = sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 1 }]);
    const useSessions = (selector: any) => selector(sessions);
    try {
      client.harness.mount(client.component, { wide: true, useSessions });
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(1);
      expect(fetchMock.calls[0]?.url).toBe("api/mygrace.status?path=" + encodeURIComponent("/work/alpha"));
      expect(fetchMock.calls[0]?.options.cache).toBe("no-store");
      expect(fetchMock.calls[0]?.signal).toBeInstanceOf(AbortSignal);

      fetchMock.calls[0]!.deferred.resolve(jsonResponse(panelPayload("/work/alpha", 3)));
      await flushPanel();
      let text = textOf(client.harness.tree());
      expect(text).toContain("alpha");
      expect(text).toContain("3 modules");
      expect(collectTitles(client.harness.tree()).join(" | ")).toContain("/work/alpha");

      // Same Summary.cwd, new worktree directory projection: the active workspace changed.
      sessions = sessionState([{ id: "s1", cwd: "/work/alpha", workingDirectory: "/work/beta-worktree", mainView: 1 }]);
      client.harness.update({ wide: true, useSessions });
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(2);
      expect(fetchMock.calls[0]?.signal?.aborted).toBe(true);
      expect(fetchMock.calls[1]?.url).toBe("api/mygrace.status?path=" + encodeURIComponent("/work/beta-worktree"));
      // The previous project's data is cleared while the new request is pending.
      text = textOf(client.harness.tree());
      expect(text).not.toContain("alpha");
      expect(text).not.toContain("3 modules");

      fetchMock.calls[1]!.deferred.resolve(jsonResponse(panelPayload("/work/beta-worktree", 5)));
      await flushPanel();
      text = textOf(client.harness.tree());
      expect(text).toContain("beta-worktree");
      expect(text).toContain("5 modules");

      // A late response for the previous workspace must not overwrite the new one.
      fetchMock.calls[0]!.deferred.resolve(jsonResponse(panelPayload("/work/alpha", 3)));
      await flushPanel();
      text = textOf(client.harness.tree());
      expect(text).toContain("beta-worktree");
      expect(text).toContain("5 modules");
      expect(text).not.toContain("alpha");
    } finally {
      client.harness.unmount();
    }
  });

  test("falls back to the plain route when useSessions is absent", async () => {
    const fetchMock = createFetchMock();
    const client = createPanelClient({ fetch: fetchMock.fetch });
    try {
      client.harness.mount(client.component, { wide: true });
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(1);
      expect(fetchMock.calls[0]?.url).toBe("api/mygrace.status");
      fetchMock.calls[0]!.deferred.resolve(jsonResponse(panelPayload("/work/fallback", 2)));
      await flushPanel();
      const text = textOf(client.harness.tree());
      expect(text).toContain("fallback");
      expect(text).toContain("2 modules");
    } finally {
      client.harness.unmount();
    }
  });

  test("falls back to the plain route when no session is retained in the main view", async () => {
    const fetchMock = createFetchMock();
    const client = createPanelClient({ fetch: fetchMock.fetch });
    const sessions = sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 0 }]);
    const useSessions = (selector: any) => selector(sessions);
    try {
      client.harness.mount(client.component, { wide: true, useSessions });
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(1);
      expect(fetchMock.calls[0]?.url).toBe("api/mygrace.status");
    } finally {
      client.harness.unmount();
    }
  });

  test("shows a clear non-MyGRACE error after a switch and never keeps the old project's data", async () => {
    const fetchMock = createFetchMock();
    const client = createPanelClient({ fetch: fetchMock.fetch });
    let sessions = sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 1 }]);
    const useSessions = (selector: any) => selector(sessions);
    const error = 'No MyGRACE project at or above "/not/a/project" (docs/graph-index.xml not found).';
    try {
      client.harness.mount(client.component, { wide: true, useSessions });
      await flushPanel();
      fetchMock.calls[0]!.deferred.resolve(jsonResponse(panelPayload("/work/alpha", 3)));
      await flushPanel();
      expect(textOf(client.harness.tree())).toContain("3 modules");

      sessions = sessionState([{ id: "s1", cwd: "/not/a/project", mainView: 1 }]);
      client.harness.update({ wide: true, useSessions });
      await flushPanel();
      expect(fetchMock.calls[1]?.url).toBe("api/mygrace.status?path=" + encodeURIComponent("/not/a/project"));
      fetchMock.calls[1]!.deferred.resolve(
        jsonResponse({ ok: false, project: null, trust: null, generatedAt: "2026-11-22T12:00:00.000Z", error })
      );
      await flushPanel();
      const text = textOf(client.harness.tree());
      expect(text).toContain("MyGRACE: not connected");
      expect(text).toContain("No MyGRACE project at or above");
      expect(text).not.toContain("alpha");
      expect(text).not.toContain("3 modules");
    } finally {
      client.harness.unmount();
    }
  });

  test("shows the project label in the expanded card and the monogram tooltip without breaking rail mode", async () => {
    const fetchMock = createFetchMock();
    const client = createPanelClient({ fetch: fetchMock.fetch });
    const sessions = sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 1 }]);
    const useSessions = (selector: any) => selector(sessions);
    try {
      client.harness.mount(client.component, { wide: true, useSessions });
      await flushPanel();
      fetchMock.calls[0]!.deferred.resolve(jsonResponse(panelPayload("/work/alpha", 3)));
      await flushPanel();
      const wideTree = client.harness.tree();
      expect(textOf(wideTree)).toContain("\u00b7 alpha");
      expect(collectTitles(wideTree).join(" | ")).toContain("/work/alpha");
      expect(wideTree.props.style.width).toBeUndefined();

      client.harness.update({ wide: false, useSessions });
      await flushPanel();
      const railTree = client.harness.tree();
      expect(textOf(railTree)).toContain("MG");
      expect(railTree.props.style.width).toBe(28);
      const railTitles = collectTitles(railTree).join(" | ");
      expect(railTitles).toContain("(alpha)");
      expect(railTitles).toContain("/work/alpha");
      expect(fetchMock.calls).toHaveLength(1);
    } finally {
      client.harness.unmount();
    }
  });

  test("30 s timer and visibility refresh keep the active ?path= URL and clean up on unmount", async () => {
    const fetchMock = createFetchMock();
    const doc = createFakeDocument();
    const client = createPanelClient({ fetch: fetchMock.fetch, document: doc });
    const sessions = sessionState([{ id: "s1", cwd: "/work/alpha", mainView: 1 }]);
    const useSessions = (selector: any) => selector(sessions);
    try {
      client.harness.mount(client.component, { wide: true, useSessions });
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(1);
      expect(client.timers).toHaveLength(1);
      expect(client.timers[0]?.ms).toBe(30000);
      expect(typeof client.timers[0]?.fn).toBe("function");

      client.timers[0]!.fn();
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(2);
      expect(fetchMock.calls[1]?.url).toBe(fetchMock.calls[0]?.url);
      expect(fetchMock.calls[0]?.signal?.aborted).toBe(true);

      doc.visibilityState = "visible";
      doc.emit("visibilitychange");
      await flushPanel();
      expect(fetchMock.calls).toHaveLength(3);
      expect(fetchMock.calls[2]?.url).toBe(fetchMock.calls[0]?.url);
    } finally {
      client.harness.unmount();
    }
    expect(client.timers[0]?.cleared).toBe(true);
    expect(doc.listenerCount("visibilitychange")).toBe(0);
  });
});

// ─── Package manifest / README truth ────────────────────────────────────

describe("package metadata", () => {
  const pkg = () => JSON.parse(readFileSync(join(PANEL_DIR, "package.json"), "utf-8"));
  const readme = () => readFileSync(join(PANEL_DIR, "README.md"), "utf-8");

  test("still private/unpublished, but described as LIVE", () => {
    const manifest = pkg();
    expect(manifest.private).toBe(true);
    expect(manifest.description).toContain("LIVE");
    expect(manifest.description).toContain("/api/mygrace.status");
  });

  test("ships the data layer and keeps the client export", () => {
    const manifest = pkg();
    expect(manifest.files).toContain("lib/status-payload.js");
    expect(manifest.exports["./client"]).toBe("./lib/client.js");
    expect(manifest.dsh.client.platform).toBe("web");
    expect(manifest.dsh.client.inject).toEqual(["@deepseek-ai/dsh-client-ui-sidebar"]);
  });

  test("README documents live data, the route, prerequisites and the payload", () => {
    const text = readme();
    expect(text).toContain("LIVE");
    expect(text).toContain("/api/mygrace.status");
    expect(text).toContain("MYGRACE_BIN");
    expect(text).toContain("cache-control: no-store");
    expect(text).toContain("5 s");
    expect(text).toContain("trust");
    expect(text).toContain("Not verified without a live");
  });

  test("README documents workspace-aware behavior and its limits", () => {
    const text = readme();
    expect(text).toContain("useSessions");
    expect(text).toContain("retainedBy.mainView");
    expect(text).toContain("workingDirectory");
    expect(text).toContain("?path=");
    expect(text).toContain("No MyGRACE project at or above");
    expect(text).toContain("Limits");
    expect(text).toContain("Not verified without a live");
  });
});

// ─── Installer composition against a temp DSH home ──────────────────────

const FAKE_PNPM = `#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "node:fs";
const [command, spec] = process.argv.slice(2);
const manifestPath = process.cwd() + "/package.json";
const pkg = JSON.parse(readFileSync(manifestPath, "utf8"));
pkg.dependencies ??= {};
if (command === "add") {
  pkg.dependencies["mygrace-status-panel"] = spec;
  writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + "\\n");
  process.exit(0);
}
if (command === "remove") {
  delete pkg.dependencies["mygrace-status-panel"];
  writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + "\\n");
  process.exit(0);
}
process.exit(1);
`;

function makeFakeBin(): string {
  const binDir = tempDir("bin-");
  const file = join(binDir, "pnpm");
  writeFileSync(file, FAKE_PNPM, { mode: 0o755 });
  chmodSync(file, 0o755);
  // Only the fake bin dir and the bun runtime dir: no real `dsh`/`pnpm` leak in.
  return `${binDir}:${dirname(process.execPath)}`;
}

/** Env without MYGRACE_BIN/MYGRACE_PROJECT_ROOT so host config cannot leak into the CLI test. */
function scrubbedEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key === "MYGRACE_BIN" || key === "MYGRACE_PROJECT_ROOT") continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

function makeDshHome(patch = "[]\n"): { home: string; dshHome: string } {
  const home = tempDir("home-");
  const dshHome = join(home, ".dsh");
  mkdirSync(join(dshHome, "profiles", "web"), { recursive: true });
  writeFileSync(join(dshHome, "profiles", "web", "cordis.patch.yml"), patch);
  writeFileSync(
    join(dshHome, "profiles", "web", "package.json"),
    `${JSON.stringify({ name: "dsh-profile-web", private: true, dependencies: {} }, null, 2)}\n`
  );
  return { home, dshHome };
}

function runInstallCli(home: string, dshHome: string, args: string[], path: string): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(
    process.execPath,
    ["run", CLI, "setup", "install", "--dsh-home", dshHome, ...args],
    { cwd: ROOT, encoding: "utf-8", timeout: 120_000, env: scrubbedEnv({ HOME: home, DSH_HOME: dshHome, PATH: path }) }
  );
  return { status: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

// The fake dsh/pnpm executables are POSIX shell scripts; Windows runners cannot
// spawn them, and the DSH itself targets POSIX. Covered on ubuntu/macos.
describe.skipIf(process.platform === "win32")("installer composition (temp DSH home, never the real ~/.dsh)", () => {
  test("--panel --dry-run plans the LIVE card without writing anything", () => {
    const original = "# patch\n[]\n";
    const { home, dshHome } = makeDshHome(original);
    const result = runInstallCli(home, dshHome, ["--panel", "--dry-run"], makeFakeBin());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("LIVE");
    expect(result.stdout).toContain("would");
    expect(readFileSync(join(dshHome, "profiles", "web", "cordis.patch.yml"), "utf-8")).toBe(original);
    expect(existsSync(join(dshHome, "skills"))).toBe(false);
  }, 120_000);

  test("--panel install writes the row and the profile dependency; the row composes in dsh --dump-config", () => {
    const original = "# patch\n[]\n";
    const { home, dshHome } = makeDshHome(original);
    const result = runInstallCli(home, dshHome, ["--panel"], makeFakeBin());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("LIVE status card");

    const patch = readFileSync(join(dshHome, "profiles", "web", "cordis.patch.yml"), "utf-8");
    expect(patch).toContain("id: mygrace-status-panel");
    const rows = YAML.parse(patch) as Array<Record<string, any>>;
    const ids = rows.flatMap((row) => row.insert ?? [row]).map((entry) => entry.id);
    expect(ids).toContain("mygrace-status-panel");

    const manifest = JSON.parse(readFileSync(join(dshHome, "profiles", "web", "package.json"), "utf-8"));
    expect(manifest.dependencies["mygrace-status-panel"]).toContain("file:");

    // Compose the profile with the REAL DSH loader (no boot, no route execution).
    const which = spawnSync("dsh", ["--version"], { encoding: "utf-8" });
    if (which.error !== null) return; // DSH not installed in this environment: compose check unavailable.
    const dump = spawnSync("dsh", ["--profile", "web", "--dump-config"], {
      cwd: ROOT,
      encoding: "utf-8",
      timeout: 60_000,
      env: scrubbedEnv({ HOME: home, DSH_HOME: dshHome, PATH: process.env.PATH ?? "" }),
    });
    expect(dump.status).toBe(0);
    expect(dump.stdout).toContain("mygrace-status-panel");
  }, 180_000);

  test("uninstall removes the row and the profile dependency again", () => {
    const { home, dshHome } = makeDshHome();
    const path = makeFakeBin();
    expect(runInstallCli(home, dshHome, ["--panel"], path).status).toBe(0);
    const uninstall = runInstallCli(home, dshHome, ["--uninstall"], path);
    expect(uninstall.status).toBe(0);
    expect(uninstall.stdout).toContain("Uninstall complete");
    expect(readFileSync(join(dshHome, "profiles", "web", "cordis.patch.yml"), "utf-8")).toBe("[]\n");
    const manifest = JSON.parse(readFileSync(join(dshHome, "profiles", "web", "package.json"), "utf-8"));
    expect(manifest.dependencies["mygrace-status-panel"]).toBeUndefined();
  }, 180_000);
});
