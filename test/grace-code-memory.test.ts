/**
 * MyGRACE — codebase-memory-mcp read-only adapter tests (M-CODE-MEMORY, UC-021).
 *
 * Pure allowlist/args/envelope tests run on every platform. Execution cases
 * use a generated fake CBM executable (Node ESM script behind a POSIX wrapper)
 * and temp homes, so no real CBM binary (352 MB) or network is required.
 * Like the Octocode/Agent-Reach fixtures, the wrapper is POSIX-only; tests that
 * execute it are guarded with `posixTest`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { cloneDefault } from "../src/grace-config";
import type { MyGraceConfig } from "../src/grace-config";
import { EXIT } from "../src/grace-errors";
import {
  CBM_ARGS_MAX_BYTES,
  CBM_BLOCKED_TOOLS,
  CBM_ERROR_CODES,
  CBM_OUTPUT_MAX_BYTES,
  CBM_READ_ONLY_TOOLS,
  buildCodeMemoryInvocation,
  classifyCodeMemoryOutcome,
  codeMemoryStatus,
  parseCodeMemoryEnvelope,
  queryCodeMemory,
} from "../src/grace-code-memory";

const POSIX_ONLY = process.platform !== "win32";
const posixTest = test.skipIf(!POSIX_ONLY);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEST_HOME = mkdtempSync(join(tmpdir(), "mygrace-cbm-home-"));
afterAll(() => rmSync(TEST_HOME, { recursive: true, force: true }));

function makeDir(prefix = "mygrace-cbm-root-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function envFor(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    // Empty PATH keeps tests isolated from a real codebase-memory-mcp install.
    PATH: "",
    HOME: TEST_HOME,
    TMPDIR: TEST_HOME,
    DSH_HOME: join(TEST_HOME, ".dsh"),
    ...overrides,
  };
}

function configWith(
  fake: { bin: string } | null,
  overrides: { timeoutMs?: number; versionRange?: string; enabled?: "auto" | boolean } = {}
): MyGraceConfig {
  const config = cloneDefault();
  config.integrations.codebaseMemory.bin = fake?.bin ?? join(TEST_HOME, "missing-codebase-memory-mcp");
  if (overrides.timeoutMs !== undefined) config.integrations.codebaseMemory.timeoutMs = overrides.timeoutMs;
  if (overrides.versionRange !== undefined) config.integrations.codebaseMemory.versionRange = overrides.versionRange;
  if (overrides.enabled !== undefined) config.integrations.codebaseMemory.enabled = overrides.enabled;
  return config;
}

function shQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function thrownBy(fn: () => unknown): { code?: string; exitCode?: number; hint?: string; message?: string } {
  try {
    fn();
  } catch (error) {
    return error as { code?: string; exitCode?: number; hint?: string; message?: string };
  }
  throw new Error("Expected the operation to throw");
}

async function thrownByAsync(
  fn: () => Promise<unknown>
): Promise<{ code?: string; exitCode?: number; hint?: string; message?: string }> {
  try {
    await fn();
  } catch (error) {
    return error as { code?: string; exitCode?: number; hint?: string; message?: string };
  }
  throw new Error("Expected the operation to throw");
}

// ─── Fake codebase-memory-mcp ───────────────────────────────────────────

type FakeCbmMode =
  | "ok"
  | "json-text"
  | "plain-text"
  | "table"
  | "is-error"
  | "nonzero"
  | "nonjson"
  | "empty"
  | "oversize"
  | "slow"
  | "hang-descendant";

interface FakeCbm {
  bin: string;
  dir: string;
  /** Marker/log file written by the fake binary on any invocation (including --version). */
  log: string;
  /** Last observed child environment (JSON), written by CLI invocations. */
  envLog: string;
  invocations(): Array<{ argv: string[]; stdin: string }>;
  childEnv(): Record<string, string>;
  cleanup(): void;
}

const FAKE_SCRIPT = String.raw`import { appendFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";

const CONFIG = __CONFIG__;
const argv = process.argv.slice(2);
const entry = { argv, stdin: "" };
function record() {
  appendFileSync(CONFIG.log, JSON.stringify(entry) + "\n");
}

if (argv.length === 1 && argv[0] === "--version") {
  record();
  process.stdout.write("codebase-memory-mcp " + CONFIG.version + "\n");
  process.exit(0);
}

let stdin = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { stdin += chunk; });
process.stdin.on("end", () => {
  entry.stdin = stdin;
  record();
  try { writeFileSync(CONFIG.envLog, JSON.stringify(process.env)); } catch {}
  const tool = argv[3];
  let args = {};
  try { args = JSON.parse(stdin || "{}"); } catch {}
  const emit = (payload, code = 0) => {
    process.stdout.write(JSON.stringify(payload) + "\n");
    process.exit(code);
  };
  const wrap = (result) => ({
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result,
    isError: false,
  });
  if (CONFIG.mode === "slow") {
    setTimeout(() => emit(wrap({ tool, args }), 0), 5000);
    return;
  }
  if (CONFIG.mode === "hang-descendant") {
    // A descendant that inherits stdout/stderr keeps the pipe open after this
    // process exits; without a process-group kill the adapter's close event
    // would wait for it (regression for the hard timeout bound).
    const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    holder.unref();
    process.stdout.write(JSON.stringify(wrap({ tool, args })) + "\n", () => process.exit(0));
    return;
  }
  if (CONFIG.mode === "nonjson") {
    process.stdout.write("not-json\n");
    process.exit(0);
  }
  if (CONFIG.mode === "empty") process.exit(0);
  if (CONFIG.mode === "oversize") {
    process.stdout.on("error", () => process.exit(0));
    process.stdout.write("x".repeat(CONFIG.outputBytes), () => process.exit(0));
    return;
  }
  if (CONFIG.mode === "is-error") {
    emit({
      content: [{ type: "text", text: JSON.stringify({ error: "project not found or not indexed", hint: "fake cbm hint" }) }],
      structuredContent: { error: "project not found or not indexed", hint: "fake cbm hint" },
      isError: true,
    }, 0);
    return;
  }
  if (CONFIG.mode === "nonzero") {
    process.stderr.write("fake cbm crashed: disk I/O error\n");
    process.exit(2);
  }
  if (CONFIG.mode === "json-text") {
    emit({ content: [{ type: "text", text: JSON.stringify({ tool, args, value: "from-json-text" }) }], isError: false });
    return;
  }
  if (CONFIG.mode === "plain-text") {
    emit({ content: [{ type: "text", text: "plain text result for " + tool }], isError: false });
    return;
  }
  if (CONFIG.mode === "table") {
    emit({
      content: [{ type: "text", text: "projects: 1  (cols: name root_path branch)\n  mygrace /repo/mygrace main\ntotal: 1\nreturned: 1\nhas_more: false\n" }],
      isError: false,
    });
    return;
  }
  if (tool === "list_projects") {
    emit(wrap({
      projects: [{ name: "mygrace", root_path: "/repo/mygrace", branch: "main" }],
      total: 1,
      offset: 0,
      limit: 50,
      returned: 1,
      has_more: false,
    }));
    return;
  }
  emit(wrap({
    tool,
    args,
    matches: [{ name: "fake_symbol", file_path: "src/fake.ts", line: 1 }],
  }));
});
`;

function makeFakeCbm(
  options: { mode?: FakeCbmMode; version?: string; outputBytes?: number; dirPrefix?: string } = {}
): FakeCbm {
  const dir = mkdtempSync(join(tmpdir(), options.dirPrefix ?? "mygrace-cbm-"));
  const log = join(dir, "invocations.log");
  const envLog = join(dir, "env.json");
  const script = join(dir, "fake-cbm.mjs");
  const config = {
    mode: options.mode ?? "ok",
    version: options.version ?? "0.13.0",
    log,
    envLog,
    outputBytes: options.outputBytes ?? CBM_OUTPUT_MAX_BYTES + 4096,
  };
  writeFileSync(script, FAKE_SCRIPT.replace("__CONFIG__", JSON.stringify(config)), "utf-8");
  const bin = join(dir, "codebase-memory-mcp");
  writeFileSync(
    bin,
    [
      "#!/bin/sh",
      "# Generated by test/grace-code-memory.test.ts — fake codebase-memory-mcp for tests.",
      `exec ${shQuote(process.execPath)} ${shQuote(script)} "$@"`,
      "",
    ].join("\n"),
    { encoding: "utf-8", mode: 0o755 }
  );
  chmodSync(bin, 0o755);
  return {
    bin,
    dir,
    log,
    envLog,
    invocations: () => {
      if (!existsSync(log)) return [];
      return readFileSync(log, "utf-8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { argv: string[]; stdin: string });
    },
    childEnv: () => JSON.parse(readFileSync(envLog, "utf-8")) as Record<string, string>,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

// ─── Allowlist, limits and invocation building ──────────────────────────

describe("CBM allowlist, limits and invocation building", () => {
  test("exposes exactly the 13 read-only tools and 4 blocked write tools", () => {
    expect([...CBM_READ_ONLY_TOOLS]).toEqual([
      "list_projects",
      "index_status",
      "check_index_coverage",
      "get_graph_schema",
      "get_architecture",
      "get_file_outline",
      "get_code_snippet",
      "search_graph",
      "search_code",
      "trace_path",
      "query_graph",
      "detect_changes",
      "compare_graphs",
    ]);
    expect(CBM_READ_ONLY_TOOLS).toHaveLength(13);
    expect([...CBM_BLOCKED_TOOLS]).toEqual([
      "index_repository",
      "delete_project",
      "manage_adr",
      "ingest_traces",
    ]);
    expect(CBM_BLOCKED_TOOLS).toHaveLength(4);
    const overlap = CBM_READ_ONLY_TOOLS.filter((tool) =>
      (CBM_BLOCKED_TOOLS as readonly string[]).includes(tool)
    );
    expect(overlap).toEqual([]);
    expect(CBM_ARGS_MAX_BYTES).toBe(65_536);
    expect(CBM_OUTPUT_MAX_BYTES).toBe(8 * 1024 * 1024);
  });

  test("builds argv-only CBM CLI invocations and sends JSON args via stdin", () => {
    const bin = "/opt/cbm/codebase-memory-mcp";
    const defaults = buildCodeMemoryInvocation(bin, "search_graph");
    expect(defaults.argv).toEqual([bin, "cli", "--quiet", "--json", "search_graph"]);
    expect(defaults.stdin).toBe("{}");
    expect(defaults.args).toEqual({});
    expect(defaults.project).toBeNull();
    expect(defaults.tool).toBe("search_graph");

    const withProject = buildCodeMemoryInvocation(bin, "search_graph", {
      args: '{"query":"handleRequest","limit":3}',
      project: "mygrace",
    });
    expect(withProject.argv).toEqual([bin, "cli", "--quiet", "--json", "search_graph"]);
    expect(withProject.project).toBe("mygrace");
    expect(JSON.parse(withProject.stdin)).toEqual({ query: "handleRequest", limit: 3, project: "mygrace" });
    expect(withProject.args).toEqual({ query: "handleRequest", limit: 3, project: "mygrace" });

    const objectArgs = { query: "x", nested: { a: 1 } };
    const fromObject = buildCodeMemoryInvocation(bin, "query_graph", { args: objectArgs });
    expect(JSON.parse(fromObject.stdin)).toEqual(objectArgs);
    expect(fromObject.project).toBeNull();

    // An explicit args.project wins over --project; --project is never injected twice.
    const explicit = buildCodeMemoryInvocation(bin, "get_architecture", {
      args: '{"project":"from-args","format":"json"}',
      project: "from-flag",
    });
    expect(explicit.project).toBe("from-args");
    expect(JSON.parse(explicit.stdin)).toEqual({ project: "from-args", format: "json" });
    expect(explicit.stdin).not.toContain("from-flag");

    // --project is trimmed and absent project stays absent.
    const trimmed = buildCodeMemoryInvocation(bin, "trace_path", { project: " mygrace " });
    expect(trimmed.project).toBe("mygrace");
    expect(JSON.parse(trimmed.stdin)).toEqual({ project: "mygrace" });
    const emptyFlag = buildCodeMemoryInvocation(bin, "trace_path", { project: "   " });
    expect(emptyFlag.project).toBeNull();
    expect(emptyFlag.stdin).toBe("{}");

    for (const tool of CBM_READ_ONLY_TOOLS) {
      expect(buildCodeMemoryInvocation(bin, tool).argv).toEqual([bin, "cli", "--quiet", "--json", tool]);
    }
  });

  test("does not mutate a caller-owned args object", () => {
    const args: Record<string, unknown> = { query: "x" };
    buildCodeMemoryInvocation("/bin/cbm", "search_graph", { args, project: "mygrace" });
    expect(args).toEqual({ query: "x" });
  });

  test("refuses mutating and unknown tools before any spawn", () => {
    const bin = "/opt/cbm/codebase-memory-mcp";
    for (const blocked of CBM_BLOCKED_TOOLS) {
      const error = thrownBy(() => buildCodeMemoryInvocation(bin, blocked));
      expect(error.code).toBe(CBM_ERROR_CODES.toolNotAllowed);
      expect(error.exitCode).toBe(EXIT.USAGE);
      expect(error.message).toContain("mutates the code graph");
      expect(error.hint).toContain("read-only");
    }
    for (const unknown of ["", "   ", "unknown_tool", "search_graph; rm -rf /", "SEARCH_GRAPH", "--help"]) {
      const error = thrownBy(() => buildCodeMemoryInvocation(bin, unknown));
      expect(error.code).toBe(CBM_ERROR_CODES.toolNotAllowed);
      expect(error.exitCode).toBe(EXIT.USAGE);
      expect(error.hint).toContain("list_projects");
    }
  });

  test("validates --args as a bounded JSON object with a valid project shape", () => {
    const bin = "/opt/cbm/codebase-memory-mcp";
    const malformed = ['{bad}', "", "[]", "null", "42", '"text"', "true"];
    for (const raw of malformed) {
      const error = thrownBy(() => buildCodeMemoryInvocation(bin, "search_graph", { args: raw }));
      expect(error.code).toBe(CBM_ERROR_CODES.invalidArgs);
      expect(error.exitCode).toBe(EXIT.USAGE);
    }
    // Programmatic non-object args.
    for (const raw of [42, true, ["x"], () => ({}), Symbol("x")] as unknown[]) {
      const error = thrownBy(() =>
        buildCodeMemoryInvocation(bin, "search_graph", { args: raw as Record<string, unknown> })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.invalidArgs);
      expect(error.exitCode).toBe(EXIT.USAGE);
    }
    // Oversized string args (> 64 KiB) and oversized object args.
    const oversizedRaw = `{"query":"${"x".repeat(CBM_ARGS_MAX_BYTES)}"}`;
    expect(Buffer.byteLength(oversizedRaw, "utf8")).toBeGreaterThan(CBM_ARGS_MAX_BYTES);
    const tooLargeString = thrownBy(() => buildCodeMemoryInvocation(bin, "search_graph", { args: oversizedRaw }));
    expect(tooLargeString.code).toBe(CBM_ERROR_CODES.invalidArgs);
    expect(tooLargeString.message).toContain("too large");
    const tooLargeObject = thrownBy(() =>
      buildCodeMemoryInvocation(bin, "search_graph", { args: { blob: "x".repeat(CBM_ARGS_MAX_BYTES) } })
    );
    expect(tooLargeObject.code).toBe(CBM_ERROR_CODES.invalidArgs);
    expect(tooLargeObject.message).toContain("too large");

    // Fits before project injection, exceeds the cap after injection.
    const nearLimit = { blob: "x".repeat(CBM_ARGS_MAX_BYTES - 12) };
    expect(Buffer.byteLength(JSON.stringify(nearLimit), "utf8")).toBeLessThanOrEqual(CBM_ARGS_MAX_BYTES);
    const injectedTooLarge = thrownBy(() =>
      buildCodeMemoryInvocation(bin, "search_graph", { args: nearLimit, project: "p" })
    );
    expect(injectedTooLarge.code).toBe(CBM_ERROR_CODES.invalidArgs);
    expect(injectedTooLarge.message).toContain("after project injection");

    // Invalid project shape/type.
    for (const badArgs of ['{"project":123}', '{"project":""}', '{"project":null}', '{"project":"a\\u0000b"}']) {
      const error = thrownBy(() => buildCodeMemoryInvocation(bin, "search_graph", { args: badArgs }));
      expect(error.code).toBe(CBM_ERROR_CODES.invalidArgs);
      expect(error.exitCode).toBe(EXIT.USAGE);
    }
    const badFlag = thrownBy(() =>
      buildCodeMemoryInvocation(bin, "search_graph", { project: 42 as unknown as string })
    );
    expect(badFlag.code).toBe(CBM_ERROR_CODES.invalidArgs);
    const controlFlag = thrownBy(() =>
      buildCodeMemoryInvocation(bin, "search_graph", { project: "my\u0007grace" })
    );
    expect(controlFlag.code).toBe(CBM_ERROR_CODES.invalidArgs);
    // Missing executable.
    const noBin = thrownBy(() => buildCodeMemoryInvocation("", "search_graph"));
    expect(noBin.code).toBe(CBM_ERROR_CODES.invalidArgs);
  });
});

// ─── MCP envelope parsing ───────────────────────────────────────────────

describe("parseCodeMemoryEnvelope", () => {
  test("prefers structuredContent, then JSON content text, then plain text", () => {
    const structured = parseCodeMemoryEnvelope(
      JSON.stringify({
        content: [{ type: "text", text: '{"ignored":true}' }],
        structuredContent: { projects: [{ name: "mygrace" }] },
        isError: false,
      })
    );
    expect(structured.kind).toBe("structured");
    expect(structured.result).toEqual({ projects: [{ name: "mygrace" }] });
    expect(structured.text).toBe('{"ignored":true}');

    const jsonText = parseCodeMemoryEnvelope(
      JSON.stringify({
        content: [{ type: "text", text: '{"nodes":8110,"edges":19111}' }],
        isError: false,
      })
    );
    expect(jsonText.kind).toBe("json-text");
    expect(jsonText.result).toEqual({ nodes: 8110, edges: 19111 });

    const plain = parseCodeMemoryEnvelope(
      JSON.stringify({
        content: [{ type: "text", text: "projects: 1  (cols: name root_path branch)\n  mygrace /repo main\n" }],
        isError: false,
      })
    );
    expect(plain.kind).toBe("text");
    expect(typeof plain.result).toBe("string");
    expect(plain.result).toContain("projects: 1");

    // JSON arrays/numbers in content text are valid JSON text.
    const jsonArray = parseCodeMemoryEnvelope(
      JSON.stringify({ content: [{ type: "text", text: "[1,2,3]" }], isError: false })
    );
    expect(jsonArray.kind).toBe("json-text");
    expect(jsonArray.result).toEqual([1, 2, 3]);

    // Multiple text blocks are joined with newlines; non-text blocks are ignored.
    const joined = parseCodeMemoryEnvelope(
      JSON.stringify({
        content: [
          { type: "text", text: "line one" },
          { type: "image", data: "ignored" },
          { type: "text", text: "line two" },
        ],
        isError: false,
      })
    );
    expect(joined.kind).toBe("text");
    expect(joined.result).toBe("line one\nline two");
  });

  test("maps isError envelopes to CBM_TOOL_ERROR (exit 1)", () => {
    const structuredError = thrownBy(() =>
      parseCodeMemoryEnvelope(
        JSON.stringify({
          content: [{ type: "text", text: '{"error":"ignored"}' }],
          structuredContent: { error: "project not found or not indexed", hint: "fake cbm hint" },
          isError: true,
        })
      )
    );
    expect(structuredError.code).toBe(CBM_ERROR_CODES.toolError);
    expect(structuredError.exitCode).toBe(EXIT.FINDINGS);
    expect(structuredError.message).toContain("project not found or not indexed");
    expect(structuredError.hint).toBe("fake cbm hint");

    const textError = thrownBy(() =>
      parseCodeMemoryEnvelope(
        JSON.stringify({
          content: [{ type: "text", text: JSON.stringify({ error: "bad arguments", hint: "text hint" }) }],
          isError: true,
        })
      )
    );
    expect(textError.code).toBe(CBM_ERROR_CODES.toolError);
    expect(textError.exitCode).toBe(EXIT.FINDINGS);
    expect(textError.message).toContain("bad arguments");
    expect(textError.hint).toBe("text hint");

    const plainError = thrownBy(() =>
      parseCodeMemoryEnvelope(
        JSON.stringify({ content: [{ type: "text", text: "plain failure detail" }], isError: true })
      )
    );
    expect(plainError.code).toBe(CBM_ERROR_CODES.toolError);
    expect(plainError.message).toContain("plain failure detail");

    const bareError = thrownBy(() =>
      parseCodeMemoryEnvelope(JSON.stringify({ isError: true }))
    );
    expect(bareError.code).toBe(CBM_ERROR_CODES.toolError);
    expect(bareError.message).toContain("without details");
    expect(bareError.hint).toContain("code-memory status");
  });

  test("rejects malformed, empty and oversized output with CBM_INVALID_OUTPUT (exit 1)", () => {
    const invalid = [
      "",
      "   \n",
      "not-json",
      "[]",
      "null",
      '"text"',
      "42",
      '{"foo":"bar"}',
      '{"content":"not-an-array"}',
      '{"content":[{"type":"image","data":"abc"}]}',
      '{"isError":"yes"}',
      '{"structuredContent":null}',
    ];
    for (const raw of invalid) {
      const error = thrownBy(() => parseCodeMemoryEnvelope(raw));
      expect(error.code).toBe(CBM_ERROR_CODES.invalidOutput);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
    }
    const oversize = thrownBy(() => parseCodeMemoryEnvelope("x".repeat(CBM_OUTPUT_MAX_BYTES + 1)));
    expect(oversize.code).toBe(CBM_ERROR_CODES.invalidOutput);
    expect(oversize.message).toContain("exceeded");
  });
});

// ─── killReason precedence (timeout/output-cap race) ───────────────────

describe("classifyCodeMemoryOutcome (killReason precedence)", () => {
  const baseOutcome = {
    stdout: "",
    stderr: "",
    exitCode: null,
    timedOut: false,
    outputTooLarge: false,
    killReason: null,
  } as const;
  const bin = "/opt/cbm/codebase-memory-mcp";

  test("when timeout and output-cap flags are both true, killReason decides the error", () => {
    const outputFirst = classifyCodeMemoryOutcome(
      { ...baseOutcome, timedOut: true, outputTooLarge: true, killReason: "output" },
      { bin, timeoutMs: 150 }
    );
    expect(outputFirst).not.toBeNull();
    expect(outputFirst?.code).toBe(CBM_ERROR_CODES.invalidOutput);
    expect(outputFirst?.exitCode).toBe(EXIT.FINDINGS);
    expect(outputFirst?.message).toContain(`${CBM_OUTPUT_MAX_BYTES}-byte limit`);
    expect(outputFirst?.message).not.toContain("150 ms");

    const timeoutFirst = classifyCodeMemoryOutcome(
      { ...baseOutcome, timedOut: true, outputTooLarge: true, killReason: "timeout" },
      { bin, timeoutMs: 150 }
    );
    expect(timeoutFirst).not.toBeNull();
    expect(timeoutFirst?.code).toBe(CBM_ERROR_CODES.timeout);
    expect(timeoutFirst?.exitCode).toBe(EXIT.FINDINGS);
    expect(timeoutFirst?.message).toContain("150 ms");
    expect(timeoutFirst?.message).not.toContain("exceeded");
  });

  test("a clean exit returns null; launch and nonzero failures keep their codes", () => {
    expect(
      classifyCodeMemoryOutcome(
        { ...baseOutcome, exitCode: 0, stdout: '{"isError":false,"content":[{"type":"text","text":"ok"}]}' },
        { bin, timeoutMs: 150 }
      )
    ).toBeNull();

    const launchError = Object.assign(new Error("spawn ENOENT"), {
      code: "ENOENT",
    }) as NodeJS.ErrnoException;
    const launch = classifyCodeMemoryOutcome(
      { ...baseOutcome, exitCode: 127, launchError },
      { bin, timeoutMs: 150 }
    );
    expect(launch?.code).toBe(CBM_ERROR_CODES.unavailable);
    expect(launch?.exitCode).toBe(EXIT.USAGE);
    expect(launch?.message).toContain(bin);

    const failed = classifyCodeMemoryOutcome(
      { ...baseOutcome, exitCode: 2, stderr: "fake crash" },
      { bin, timeoutMs: 150 }
    );
    expect(failed?.code).toBe(CBM_ERROR_CODES.toolError);
    expect(failed?.exitCode).toBe(EXIT.FINDINGS);
    expect(failed?.message).toContain("exit code 2");
    expect(failed?.message).toContain("fake crash");
  });
});

// ─── Advisory status ────────────────────────────────────────────────────

describe("codeMemoryStatus (advisory, exit 0)", () => {
  test("missing binary is advisory with an info finding and a manual-install hint", async () => {
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(null), envFor());
      expect(status.envelope.ok).toBe(true);
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.data.available).toBe(false);
      expect(status.data.supported).toBe(false);
      expect(status.data.enabled).toBe(true);
      expect(status.data.bin).toBeNull();
      expect(status.data.source).toBeNull();
      expect(status.data.version).toBeNull();
      expect(status.data.expectedRange).toBe(">=0.13 <0.14");
      expect(status.data.timeoutMs).toBe(30_000);
      expect(status.data.hint).toContain("manually install");
      expect(status.data.projects).toEqual([]);
      expect(status.data.notes.length).toBeGreaterThan(0);
      const unavailable = status.envelope.findings.find((item) => item.code === CBM_ERROR_CODES.unavailable);
      expect(unavailable).toBeDefined();
      expect(unavailable?.severity).toBe("info");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a required (enabled:true) missing binary reports a warning finding, still exit 0", async () => {
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(null, { enabled: true }), envFor());
      expect(status.envelope.ok).toBe(true);
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.envelope.findings.find((item) => item.code === CBM_ERROR_CODES.unavailable)?.severity).toBe(
        "warning"
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("disabled integrations stay advisory (config enabled:false and MYGRACE_INTEGRATIONS=off)", async () => {
    const root = makeDir();
    try {
      const byConfig = await codeMemoryStatus(root, configWith(null, { enabled: false }), envFor());
      expect(byConfig.envelope.exitCode).toBe(EXIT.OK);
      expect(byConfig.data.enabled).toBe(false);
      expect(byConfig.envelope.findings.find((item) => item.code === CBM_ERROR_CODES.unavailable)?.severity).toBe(
        "info"
      );

      const byKillSwitch = await codeMemoryStatus(root, configWith(null), envFor({ MYGRACE_INTEGRATIONS: "off" }));
      expect(byKillSwitch.envelope.exitCode).toBe(EXIT.OK);
      expect(byKillSwitch.data.enabled).toBe(false);
      expect(byKillSwitch.data.hint).toContain("MYGRACE_INTEGRATIONS");
      expect(byKillSwitch.envelope.findings.some((item) => item.code === CBM_ERROR_CODES.unavailable)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("supported binary reports indexed projects from read-only list_projects", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(fake), envFor());
      expect(status.envelope.ok).toBe(true);
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.envelope.findings).toEqual([]);
      expect(status.data.available).toBe(true);
      expect(status.data.supported).toBe(true);
      expect(status.data.version).toBe("0.13.0");
      expect(status.data.bin).toBe(fake.bin);
      expect(status.data.source).toBe("config");
      expect(status.data.projects).toEqual([{ name: "mygrace", rootPath: "/repo/mygrace", branch: "main" }]);
      const calls = fake.invocations();
      expect(calls.map((call) => call.argv)).toEqual([
        ["--version"],
        ["cli", "--quiet", "--json", "list_projects"],
      ]);
      expect(JSON.parse(calls[1].stdin)).toEqual({ format: "json" });
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("resolves the fake binary via env and PATH", async () => {
    const root = makeDir();
    const envFake = makeFakeCbm();
    const pathFake = makeFakeCbm();
    try {
      const fromEnv = await codeMemoryStatus(
        root,
        configWith(null),
        envFor({ MYGRACE_CODEBASE_MEMORY_BIN: envFake.bin })
      );
      expect(fromEnv.data.available).toBe(true);
      expect(fromEnv.data.source).toBe("env");
      expect(fromEnv.data.bin).toBe(envFake.bin);
      expect(fromEnv.data.projects[0]?.name).toBe("mygrace");

      const fromPath = await codeMemoryStatus(root, configWith(null), envFor({ PATH: pathFake.dir }));
      expect(fromPath.data.available).toBe(true);
      expect(fromPath.data.source).toBe("path");
      expect(fromPath.data.bin).toBe(pathFake.bin);
      expect(fromPath.data.projects[0]?.name).toBe("mygrace");
    } finally {
      envFake.cleanup();
      pathFake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("unsupported versions stay advisory with a warning and no tool call", async () => {
    const root = makeDir();
    for (const version of ["0.12.9", "0.14.0"]) {
      const fake = makeFakeCbm({ version });
      try {
        const status = await codeMemoryStatus(root, configWith(fake), envFor());
        expect(status.envelope.ok).toBe(true);
        expect(status.envelope.exitCode).toBe(EXIT.OK);
        expect(status.data.available).toBe(true);
        expect(status.data.supported).toBe(false);
        expect(status.data.version).toBe(version);
        const unsupported = status.envelope.findings.find(
          (item) => item.code === CBM_ERROR_CODES.unsupportedVersion
        );
        expect(unsupported?.severity).toBe("warning");
        expect(status.data.projects).toEqual([]);
        expect(fake.invocations().map((call) => call.argv)).toEqual([["--version"]]);
      } finally {
        fake.cleanup();
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  posixTest("parses the plain-table list_projects output from real CBM 0.13.0", async () => {
    const fake = makeFakeCbm({ mode: "table" });
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(fake), envFor());
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.data.projects).toEqual([{ name: "mygrace", rootPath: "/repo/mygrace", branch: "main" }]);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("a failing list_projects never fails status; the reason is a bounded note", async () => {
    const fake = makeFakeCbm({ mode: "is-error" });
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(fake), envFor());
      expect(status.envelope.ok).toBe(true);
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.envelope.findings).toEqual([]);
      expect(status.data.projects).toEqual([]);
      expect(status.data.notes.some((note) => note.includes("list_projects failed"))).toBe(true);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("unparseable list_projects text adds an explanatory note", async () => {
    const fake = makeFakeCbm({ mode: "plain-text" });
    const root = makeDir();
    try {
      const status = await codeMemoryStatus(root, configWith(fake), envFor());
      expect(status.envelope.exitCode).toBe(EXIT.OK);
      expect(status.data.projects).toEqual([]);
      expect(status.data.notes.some((note) => note.includes("could not be parsed"))).toBe(true);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Query execution ────────────────────────────────────────────────────

describe("queryCodeMemory (fake CBM)", () => {
  posixTest("runs an allowlisted tool through cli --quiet --json with stdin JSON and project injection", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      const { data, envelope } = await queryCodeMemory(
        "search_graph",
        { args: '{"query":"handleRequest","limit":3}', project: "mygrace" },
        { root, config: configWith(fake), env: envFor() }
      );
      expect(envelope.ok).toBe(true);
      expect(envelope.exitCode).toBe(EXIT.OK);
      expect(envelope.meta.command).toBe("code-memory");
      expect(data.available).toBe(true);
      expect(data.version).toBe("0.13.0");
      expect(data.expectedRange).toBe(">=0.13 <0.14");
      expect(data.tool).toBe("search_graph");
      expect(data.project).toBe("mygrace");
      expect(data.untrusted).toBe(true);
      expect(data.result).toEqual({
        tool: "search_graph",
        args: { query: "handleRequest", limit: 3, project: "mygrace" },
        matches: [{ name: "fake_symbol", file_path: "src/fake.ts", line: 1 }],
      });
      const calls = fake.invocations();
      expect(calls.map((call) => call.argv)).toEqual([
        ["--version"],
        ["cli", "--quiet", "--json", "search_graph"],
      ]);
      expect(JSON.parse(calls[1].stdin)).toEqual({ query: "handleRequest", limit: 3, project: "mygrace" });
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("accepts object args, preserves them on stdin and picks up env detection", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      const { data, envelope } = await queryCodeMemory(
        "get_architecture",
        { args: { project: "mygrace", format: "json" } },
        { root, config: configWith(null), env: envFor({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin }) }
      );
      expect(envelope.exitCode).toBe(EXIT.OK);
      expect(data.project).toBe("mygrace");
      expect(data.result).toEqual({
        tool: "get_architecture",
        args: { project: "mygrace", format: "json" },
        matches: [{ name: "fake_symbol", file_path: "src/fake.ts", line: 1 }],
      });
      expect(JSON.parse(fake.invocations()[1].stdin)).toEqual({ project: "mygrace", format: "json" });

      // args without a project: no project on stdin or in data.
      const noProject = await queryCodeMemory(
        "get_graph_schema",
        {},
        { root, config: configWith(fake), env: envFor() }
      );
      expect(noProject.data.project).toBeNull();
      expect(fake.invocations().at(-1)?.stdin).toBe("{}");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("parses JSON content text and plain text envelopes", async () => {
    const root = makeDir();
    const jsonFake = makeFakeCbm({ mode: "json-text" });
    const textFake = makeFakeCbm({ mode: "plain-text" });
    try {
      const jsonText = await queryCodeMemory(
        "search_code",
        { args: '{"pattern":"resolveIntegration"}' },
        { root, config: configWith(jsonFake), env: envFor() }
      );
      expect(jsonText.envelope.exitCode).toBe(EXIT.OK);
      expect(jsonText.data.result).toEqual({
        tool: "search_code",
        args: { pattern: "resolveIntegration" },
        value: "from-json-text",
      });

      const plain = await queryCodeMemory(
        "get_file_outline",
        { args: '{"file_path":"src/grace.ts"}' },
        { root, config: configWith(textFake), env: envFor() }
      );
      expect(plain.envelope.exitCode).toBe(EXIT.OK);
      expect(plain.data.result).toBe("plain text result for get_file_outline");
    } finally {
      jsonFake.cleanup();
      textFake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("missing binary maps to CBM_UNAVAILABLE (exit 2) with an actionable hint", async () => {
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", {}, { root, config: configWith(null), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.unavailable);
      expect(error.exitCode).toBe(EXIT.USAGE);
      expect(error.hint).toContain("manually install");
      expect(error.hint).toContain("MYGRACE_CODEBASE_MEMORY_BIN");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("disabled integration maps to CBM_UNAVAILABLE and never spawns", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      const byConfig = await thrownByAsync(() =>
        queryCodeMemory(
          "search_graph",
          {},
          { root, config: configWith(fake, { enabled: false }), env: envFor() }
        )
      );
      expect(byConfig.code).toBe(CBM_ERROR_CODES.unavailable);
      expect(byConfig.exitCode).toBe(EXIT.USAGE);
      expect(byConfig.message).toContain("disabled");

      const byKillSwitch = await thrownByAsync(() =>
        queryCodeMemory(
          "search_graph",
          {},
          { root, config: configWith(fake), env: envFor({ MYGRACE_INTEGRATIONS: "off" }) }
        )
      );
      expect(byKillSwitch.code).toBe(CBM_ERROR_CODES.unavailable);
      expect(byKillSwitch.exitCode).toBe(EXIT.USAGE);
      expect(existsSync(fake.log)).toBe(false);
      expect(fake.invocations()).toEqual([]);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("unsupported versions map to CBM_VERSION_UNSUPPORTED (exit 2) before any tool spawn", async () => {
    const root = makeDir();
    for (const version of ["0.12.9", "0.14.0"]) {
      const fake = makeFakeCbm({ version });
      try {
        const error = await thrownByAsync(() =>
          queryCodeMemory("search_graph", {}, { root, config: configWith(fake), env: envFor() })
        );
        expect(error.code).toBe(CBM_ERROR_CODES.unsupportedVersion);
        expect(error.exitCode).toBe(EXIT.USAGE);
        expect(error.message).toContain(version);
        expect(error.message).toContain(">=0.13 <0.14");
        expect(error.hint).toContain("0.13");
        expect(fake.invocations().map((call) => call.argv)).toEqual([["--version"]]);
      } finally {
        fake.cleanup();
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  posixTest("blocked and unknown tools are refused before detection/spawn (marker file stays absent)", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      const config = configWith(fake);
      for (const blocked of CBM_BLOCKED_TOOLS) {
        const error = await thrownByAsync(() =>
          queryCodeMemory(blocked, { args: '{"repo_path":"/repo"}' }, { root, config, env: envFor() })
        );
        expect(error.code).toBe(CBM_ERROR_CODES.toolNotAllowed);
        expect(error.exitCode).toBe(EXIT.USAGE);
      }
      for (const unknown of ["", "delete_repo", "index_repository; echo hi", "list_projects --all"]) {
        const error = await thrownByAsync(() =>
          queryCodeMemory(unknown, {}, { root, config, env: envFor() })
        );
        expect(error.code).toBe(CBM_ERROR_CODES.toolNotAllowed);
        expect(error.exitCode).toBe(EXIT.USAGE);
      }
      // Invalid args are also refused before detection/spawn.
      const badArgs = await thrownByAsync(() =>
        queryCodeMemory("search_graph", { args: "{bad}" }, { root, config, env: envFor() })
      );
      expect(badArgs.code).toBe(CBM_ERROR_CODES.invalidArgs);
      expect(badArgs.exitCode).toBe(EXIT.USAGE);
      expect(existsSync(fake.log)).toBe(false);
      expect(fake.invocations()).toEqual([]);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("CBM isError maps to CBM_TOOL_ERROR (exit 1) with bounded details and hint", async () => {
    const fake = makeFakeCbm({ mode: "is-error" });
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", { args: '{"query":"x"}' }, { root, config: configWith(fake), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.toolError);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
      expect(error.message).toContain("project not found or not indexed");
      expect(error.hint).toBe("fake cbm hint");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("nonzero exit maps to CBM_TOOL_ERROR (exit 1) with bounded stderr", async () => {
    const fake = makeFakeCbm({ mode: "nonzero" });
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", {}, { root, config: configWith(fake), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.toolError);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
      expect(error.message).toContain("exit code 2");
      expect(error.message).toContain("fake cbm crashed: disk I/O error");
      expect(error.hint).toContain("code-memory status");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("invalid/empty JSON output maps to CBM_INVALID_OUTPUT (exit 1)", async () => {
    const root = makeDir();
    for (const mode of ["nonjson", "empty"] as const) {
      const fake = makeFakeCbm({ mode });
      try {
        const error = await thrownByAsync(() =>
          queryCodeMemory("index_status", { args: '{"project":"mygrace"}' }, {
            root,
            config: configWith(fake),
            env: envFor(),
          })
        );
        expect(error.code).toBe(CBM_ERROR_CODES.invalidOutput);
        expect(error.exitCode).toBe(EXIT.FINDINGS);
      } finally {
        fake.cleanup();
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  posixTest("a slow CBM call is killed at the configured timeout (CBM_TIMEOUT, exit 1)", async () => {
    const fake = makeFakeCbm({ mode: "slow" });
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", {}, { root, config: configWith(fake, { timeoutMs: 150 }), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.timeout);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
      expect(error.message).toContain("150 ms");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("timeout stays bounded when a descendant keeps stdout/stderr open (CBM_TIMEOUT)", async () => {
    const fake = makeFakeCbm({ mode: "hang-descendant" });
    const root = makeDir();
    const startedAt = Date.now();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", {}, { root, config: configWith(fake, { timeoutMs: 150 }), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.timeout);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
      // Before the process-group kill + settle bound this waited ~5 s for the
      // descendant to close the inherited pipes.
      expect(Date.now() - startedAt).toBeLessThan(2_000);
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("output above 8 MiB is capped with CBM_INVALID_OUTPUT (exit 1)", async () => {
    const fake = makeFakeCbm({ mode: "oversize", outputBytes: CBM_OUTPUT_MAX_BYTES + 4096 });
    const root = makeDir();
    try {
      const error = await thrownByAsync(() =>
        queryCodeMemory("search_graph", {}, { root, config: configWith(fake, { timeoutMs: 20_000 }), env: envFor() })
      );
      expect(error.code).toBe(CBM_ERROR_CODES.invalidOutput);
      expect(error.exitCode).toBe(EXIT.FINDINGS);
      expect(error.message).toContain("exceeded");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  }, 20_000);

  posixTest("child env is scrubbed (no MYGRACE_*/secrets) while telemetry opt-outs are forced", async () => {
    const fake = makeFakeCbm();
    const root = makeDir();
    try {
      await queryCodeMemory("index_status", { args: '{"project":"mygrace"}' }, {
        root,
        config: configWith(fake),
        env: envFor({
          MYGRACE_INTEGRATIONS: "on",
          MYGRACE_CODEBASE_MEMORY_BIN: fake.bin,
          MYGRACE_SECRET_TOKEN: "top-secret",
          OPENAI_API_KEY: "sk-test",
          ANTHROPIC_API_KEY: "sk-ant-test",
          AWS_SECRET_ACCESS_KEY: "aws-secret",
        }),
      });
      const child = fake.childEnv();
      expect(child.MYGRACE_INTEGRATIONS).toBeUndefined();
      expect(child.MYGRACE_CODEBASE_MEMORY_BIN).toBeUndefined();
      expect(child.MYGRACE_SECRET_TOKEN).toBeUndefined();
      expect(child.OPENAI_API_KEY).toBeUndefined();
      expect(child.ANTHROPIC_API_KEY).toBeUndefined();
      expect(child.AWS_SECRET_ACCESS_KEY).toBeUndefined();
      expect(child.DISABLE_TELEMETRY).toBe("1");
      expect(child.DO_NOT_TRACK).toBe("1");
      expect(child.ARCHIFY_UPDATE_CHECK_DISABLED).toBe("1");
      expect(child.HOME).toBe(TEST_HOME);
      expect(child.PATH).toBe("");
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest("an executable path with spaces works argv-only (no shell) and stdin is not argv", async () => {
    const fake = makeFakeCbm({ dirPrefix: "mygrace cbm " });
    const root = makeDir();
    try {
      expect(fake.bin).toContain(" ");
      const { data } = await queryCodeMemory(
        "search_graph",
        { args: '{"query":"x y; touch /tmp/should-not-exist"}' },
        { root, config: configWith(fake), env: envFor() }
      );
      expect(data.result).toEqual({
        tool: "search_graph",
        args: { query: "x y; touch /tmp/should-not-exist" },
        matches: [{ name: "fake_symbol", file_path: "src/fake.ts", line: 1 }],
      });
      // The tool argv is exactly the fixed CLI shape: args never appear on argv.
      const calls = fake.invocations();
      expect(calls.map((call) => call.argv)).toEqual([
        ["--version"],
        ["cli", "--quiet", "--json", "search_graph"],
      ]);
      expect(calls[1].stdin).toBe('{"query":"x y; touch /tmp/should-not-exist"}');
    } finally {
      fake.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── CLI surfaces ───────────────────────────────────────────────────────

function cliEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: "",
    HOME: TEST_HOME,
    TMPDIR: TEST_HOME,
    MYGRACE_INTEGRATIONS: "on",
    ...overrides,
  };
  delete env.MYGRACE_CODEBASE_MEMORY_BIN;
  delete env.MYGRACE_CODEBASE_MEMORY;
  for (const [key, value] of Object.entries(overrides)) env[key] = value;
  return env;
}

function runCli(argv: string[], env: NodeJS.ProcessEnv): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [join(REPO, "src", "grace.ts"), ...argv], {
    cwd: REPO,
    env,
    encoding: "utf-8",
  });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

describe("code-memory CLI contract", () => {
  posixTest("status --format json is advisory and lists indexed projects", () => {
    const fake = makeFakeCbm();
    try {
      const run = runCli(
        ["code-memory", "status", "--path", REPO, "--format", "json"],
        cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin })
      );
      expect(run.status).toBe(0);
      const parsed = JSON.parse(run.stdout);
      expect(parsed.ok).toBe(true);
      expect(parsed.exitCode).toBe(0);
      expect(parsed.meta.command).toBe("code-memory");
      expect(parsed.data.available).toBe(true);
      expect(parsed.data.supported).toBe(true);
      expect(parsed.data.version).toBe("0.13.0");
      expect(parsed.data.source).toBe("env");
      expect(parsed.data.projects[0]).toEqual({ name: "mygrace", rootPath: "/repo/mygrace", branch: "main" });
      expect(parsed.findings).toEqual([]);
    } finally {
      fake.cleanup();
    }
  });

  posixTest("status text mode prints availability, projects and advisory note", () => {
    const fake = makeFakeCbm();
    try {
      const run = runCli(["code-memory", "status", "--path", REPO], cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin }));
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("MyGRACE codebase-memory-mcp");
      expect(run.stdout).toContain("State:        supported");
      expect(run.stdout).toContain("Version:      0.13.0 (expected >=0.13 <0.14)");
      expect(run.stdout).toContain("Indexed projects (1):");
      expect(run.stdout).toContain("mygrace [main]");
      expect(run.stdout).toContain("Status is advisory (exit 0)");
    } finally {
      fake.cleanup();
    }
  });

  test("status stays exit 0 when CBM is missing", () => {
    const run = runCli(["code-memory", "status", "--path", REPO, "--format", "json"], cliEnv());
    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.exitCode).toBe(0);
    expect(parsed.data.available).toBe(false);
    expect(parsed.findings.some((item: { code: string }) => item.code === CBM_ERROR_CODES.unavailable)).toBe(true);
  });

  posixTest("query runs an allowlisted tool and emits JSON/text envelopes", () => {
    const fake = makeFakeCbm();
    try {
      const env = cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin });
      const jsonRun = runCli(
        [
          "code-memory",
          "query",
          "search_graph",
          "--project",
          "mygrace",
          "--args",
          '{"query":"handleRequest"}',
          "--path",
          REPO,
          "--format",
          "json",
        ],
        env
      );
      expect(jsonRun.status).toBe(0);
      const parsed = JSON.parse(jsonRun.stdout);
      expect(parsed.ok).toBe(true);
      expect(parsed.exitCode).toBe(0);
      expect(parsed.meta.command).toBe("code-memory");
      expect(parsed.data.tool).toBe("search_graph");
      expect(parsed.data.project).toBe("mygrace");
      expect(parsed.data.result.args).toEqual({ query: "handleRequest", project: "mygrace" });

      const textRun = runCli(
        ["code-memory", "query", "get_architecture", "--args", '{"project":"mygrace","format":"json"}', "--path", REPO],
        env
      );
      expect(textRun.status).toBe(0);
      expect(textRun.stdout).toContain("codebase-memory-mcp get_architecture on project mygrace");
      expect(textRun.stdout).toContain("fake_symbol");
      expect(fake.invocations().some((call) => call.argv.join(" ") === "cli --quiet --json get_architecture")).toBe(true);
    } finally {
      fake.cleanup();
    }
  });

  posixTest("query refuses blocked tools with exit 2 before any spawn", () => {
    const fake = makeFakeCbm();
    try {
      const run = runCli(
        ["code-memory", "query", "index_repository", "--path", REPO, "--format", "json"],
        cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin })
      );
      expect(run.status).toBe(2);
      const parsed = JSON.parse(run.stdout);
      expect(parsed.ok).toBe(false);
      expect(parsed.exitCode).toBe(2);
      expect(parsed.error.code).toBe(CBM_ERROR_CODES.toolNotAllowed);
      expect(parsed.meta.command).toBe("code-memory");
      expect(existsSync(fake.log)).toBe(false);
      expect(fake.invocations()).toEqual([]);
    } finally {
      fake.cleanup();
    }
  });

  posixTest("query rejects malformed args with exit 2 and CBM_INVALID_ARGS", () => {
    const fake = makeFakeCbm();
    try {
      const env = cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin });
      const run = runCli(
        ["code-memory", "query", "search_graph", "--args", "{bad json", "--path", REPO, "--format", "json"],
        env
      );
      expect(run.status).toBe(2);
      const parsed = JSON.parse(run.stdout);
      expect(parsed.error.code).toBe(CBM_ERROR_CODES.invalidArgs);
      expect(existsSync(fake.log)).toBe(false);

      const textRun = runCli(
        ["code-memory", "query", "index_repository", "--path", REPO],
        env
      );
      expect(textRun.status).toBe(2);
      expect(textRun.stderr).toContain("CBM_TOOL_NOT_ALLOWED");
      expect(existsSync(fake.log)).toBe(false);
    } finally {
      fake.cleanup();
    }
  });

  test("query exits 2 with CBM_UNAVAILABLE when CBM is missing", () => {
    const run = runCli(
      ["code-memory", "query", "search_graph", "--path", REPO, "--format", "json"],
      cliEnv()
    );
    expect(run.status).toBe(2);
    const parsed = JSON.parse(run.stdout);
    expect(parsed.ok).toBe(false);
    expect(parsed.exitCode).toBe(2);
    expect(parsed.error.code).toBe(CBM_ERROR_CODES.unavailable);
    expect(parsed.meta.command).toBe("code-memory");
  });

  posixTest("query maps CBM tool errors and timeouts to exit 1", () => {
    const fake = makeFakeCbm({ mode: "is-error" });
    try {
      const run = runCli(
        ["code-memory", "query", "search_graph", "--args", '{"project":"mygrace"}', "--path", REPO, "--format", "json"],
        cliEnv({ MYGRACE_CODEBASE_MEMORY_BIN: fake.bin })
      );
      expect(run.status).toBe(1);
      const parsed = JSON.parse(run.stdout);
      expect(parsed.ok).toBe(false);
      expect(parsed.exitCode).toBe(1);
      expect(parsed.error.code).toBe(CBM_ERROR_CODES.toolError);
      expect(parsed.error.hint).toBe("fake cbm hint");
    } finally {
      fake.cleanup();
    }
  });

  test("help lists the code-memory subcommands", () => {
    const run = runCli(["code-memory", "--help"], cliEnv());
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("status");
    expect(run.stdout).toContain("query");
    const top = runCli(["--help"], cliEnv());
    expect(top.status).toBe(0);
    expect(top.stdout).toContain("code-memory");
  });
});
