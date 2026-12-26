#!/usr/bin/env bun
/**
 * MyGRACE — optional read-only codebase-memory-mcp adapter (M-CODE-MEMORY, UC-021).
 *
 * codebase-memory-mcp (MIT, separately installed, pinned 0.13.x) is a local
 * code/IaC graph analyzer. MyGRACE never bundles it, never installs it, never
 * indexes repositories and never starts its hooks/daemon. This adapter exposes
 * exactly 13 read-only CBM tools through `mygrace code-memory query`, refuses
 * the four graph-writing tools (`index_repository`, `delete_project`,
 * `manage_adr`, `ingest_traces`) before any process is spawned, passes JSON
 * arguments via stdin (never argv, never a temp file) to an argv-only child
 * with a scrubbed environment, a timeout and a bounded (8 MiB) read of the raw
 * `--json` MCP envelope. CBM output is untrusted reference evidence, not proof
 * of completeness and not a replacement for MyGRACE docs/V-M/trust.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Optional read-only codebase-memory-mcp adapter: 13-tool allowlist, explicit write-tool refusal, JSON-object args validation, argv-only/argv+stdin spawn with scrubbed env/timeout/output cap, defensive MCP-envelope parsing and typed CBM_* degradation.
//   SCOPE: CLI `mygrace code-memory status|query` plus reusable buildCodeMemoryInvocation/parseCodeMemoryEnvelope/classifyCodeMemoryOutcome/queryCodeMemory/codeMemoryStatus helpers; no writes, no auto-index, no hooks/daemon, no network, no core-gate change.
//   DEPENDS: grace-config, grace-integrations, grace-common, grace-errors, grace-test, citty, node:child_process
//   LINKS: docs/modules/M-CODE-MEMORY.xml, docs/verification/V-M-CODE-MEMORY.xml
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   CBM_READ_ONLY_TOOLS       — exact 13 read-only CBM analysis tools (allowlist)
//   CBM_BLOCKED_TOOLS         — graph-writing CBM tools refused before spawn
//   CBM_ARGS_MAX_BYTES        — 64 KiB cap for JSON arguments
//   CBM_OUTPUT_MAX_BYTES      — 8 MiB cap for captured CBM output
//   CBM_ERROR_CODES           — stable CBM_* error/finding codes
//   buildCodeMemoryInvocation()— validate tool/args/project, build argv + stdin JSON
//   parseCodeMemoryEnvelope() — structuredContent → JSON content text → plain text
//   classifyCodeMemoryOutcome()— map child outcome (first killReason) to typed CBM_* error
//   queryCodeMemory()         — preconditions + argv-only spawn + typed result
//   codeMemoryStatus()        — advisory status + read-only list_projects
//   codeMemoryCommand         — `mygrace code-memory status|query` (21st command)
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v4.30.0 (Phase-10, UC-021) — introduced the optional read-only
//   codebase-memory-mcp adapter: 13-tool allowlist, blocked write tools,
//   JSON-object args/project injection, stdin JSON over argv-only spawn with a
//   scrubbed env, timeout and 8 MiB output cap, defensive MCP-envelope parsing,
//   typed CBM_* errors and advisory exit-0 status.
//   Phase-11 — extracted pure exported classifyCodeMemoryOutcome() so the
//   timeout/output-cap killReason precedence is deterministically testable;
//   behavior unchanged.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import type { MyGraceConfig } from "./grace-config";
import { tryLoadConfig } from "./grace-config";
import { tryFindProjectRoot } from "./grace-common";
import { integrationChildEnv, resolveIntegration } from "./grace-integrations";
import type { IntegrationSource, IntegrationStatus } from "./grace-integrations";
import { EXIT, MyGraceError, createEnvelope, finding } from "./grace-errors";
import type { Finding, ResultEnvelope } from "./grace-errors";
import { parseOutputFormat, runCommandOutcome } from "./grace-test";

// START_BLOCK_POLICY
/** Error and finding codes owned by the codebase-memory adapter. */
export const CBM_ERROR_CODES = {
  unavailable: "CBM_UNAVAILABLE",
  unsupportedVersion: "CBM_VERSION_UNSUPPORTED",
  toolNotAllowed: "CBM_TOOL_NOT_ALLOWED",
  invalidArgs: "CBM_INVALID_ARGS",
  toolError: "CBM_TOOL_ERROR",
  timeout: "CBM_TIMEOUT",
  invalidOutput: "CBM_INVALID_OUTPUT",
} as const;

/**
 * Exact allowlist of read-only codebase-memory-mcp 0.13.x analysis tools.
 * Anything else (including future tools) is refused before spawn.
 */
export const CBM_READ_ONLY_TOOLS = [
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
] as const;

/** Mutating/graph-writing CBM tools that MyGRACE never spawns. */
export const CBM_BLOCKED_TOOLS = [
  "index_repository",
  "delete_project",
  "manage_adr",
  "ingest_traces",
] as const;

export type CodeMemoryTool = (typeof CBM_READ_ONLY_TOOLS)[number];
export type BlockedCodeMemoryTool = (typeof CBM_BLOCKED_TOOLS)[number];

/** Maximum size of the JSON argument object written to CBM stdin. */
export const CBM_ARGS_MAX_BYTES = 64 * 1024;
/** Maximum captured CBM stdout (bytes) before the child is stopped. */
export const CBM_OUTPUT_MAX_BYTES = 8 * 1024 * 1024;

/** Bounded stderr detail (bytes) kept for error messages. */
const CBM_STDERR_MAX_BYTES = 16 * 1024;
/** Bounded message/detail length (characters). */
const CBM_DETAIL_MAX_CHARS = 400;

const READ_ONLY = new Set<string>(CBM_READ_ONLY_TOOLS);
const BLOCKED = new Set<string>(CBM_BLOCKED_TOOLS);
// END_BLOCK_POLICY

// START_BLOCK_METADATA
function defaultToolErrorHint(): string {
  return (
    "Check that the CBM project exists and is indexed (`mygrace code-memory status` lists indexed projects) " +
    "and that the tool arguments are valid. MyGRACE never indexes repositories or runs write tools."
  );
}

function invalidArgs(message: string): MyGraceError {
  return new MyGraceError(CBM_ERROR_CODES.invalidArgs, message, {
    exitCode: EXIT.USAGE,
    hint: `Pass --args as a JSON object (max ${CBM_ARGS_MAX_BYTES} bytes) or omit it for {}.`,
  });
}

function invalidOutput(message: string): MyGraceError {
  return new MyGraceError(CBM_ERROR_CODES.invalidOutput, message, {
    exitCode: EXIT.FINDINGS,
    hint: "Run codebase-memory-mcp directly to check the installation; MyGRACE expects the pinned 0.13.x --json output.",
  });
}

function toolNotAllowed(tool: string): MyGraceError {
  if (BLOCKED.has(tool)) {
    return new MyGraceError(
      CBM_ERROR_CODES.toolNotAllowed,
      `CBM tool "${tool}" mutates the code graph and is never run by MyGRACE.`,
      {
        exitCode: EXIT.USAGE,
        hint: "MyGRACE only runs the 13 read-only CBM tools; run indexing, delete_project, manage_adr or ingest_traces yourself outside MyGRACE.",
      }
    );
  }
  const label = tool.trim() === "" ? "(missing)" : `"${tool}"`;
  return new MyGraceError(
    CBM_ERROR_CODES.toolNotAllowed,
    `CBM tool ${label} is not in the read-only allowlist.`,
    {
      exitCode: EXIT.USAGE,
      hint: `Allowed read-only tools: ${CBM_READ_ONLY_TOOLS.join(", ")}.`,
    }
  );
}

function boundedDetail(text: string, maxChars: number = CBM_DETAIL_MAX_CHARS): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxChars - 1))}…`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}
// END_BLOCK_METADATA

// START_BLOCK_ARGUMENTS
export interface CodeMemoryRequest {
  tool: CodeMemoryTool;
  /** Validated JSON object forwarded to CBM stdin (including an injected project). */
  args: Record<string, unknown>;
  /** Effective CBM project name (`args.project` or injected `--project`), or null. */
  project: string | null;
  /** Exact JSON text written to CBM stdin. */
  stdin: string;
}

export interface CodeMemoryInvocation extends CodeMemoryRequest {
  /** Full argv including the executable: [bin, "cli", "--quiet", "--json", tool]. */
  argv: string[];
}

function parseArgsObject(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") throw invalidArgs("--args must be a JSON object.");
    if (Buffer.byteLength(trimmed, "utf8") > CBM_ARGS_MAX_BYTES) {
      throw invalidArgs(`--args is too large (max ${CBM_ARGS_MAX_BYTES} bytes).`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw invalidArgs("--args must be valid JSON.");
    }
    if (!isPlainRecord(parsed)) throw invalidArgs("--args must be a JSON object.");
    return parsed;
  }
  if (isPlainRecord(raw)) return raw;
  throw invalidArgs("--args must be a JSON object.");
}

function parseProjectFlag(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw invalidArgs("--project must be a string.");
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw invalidArgs("--project must not contain control characters.");
  }
  return trimmed;
}

function validateProjectValue(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw invalidArgs('The "project" argument must be a non-empty string.');
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw invalidArgs('The "project" argument must not contain control characters.');
  }
  return value;
}

/**
 * Validate the tool allowlist and JSON-object args, then inject --project only
 * when args has no `project` key. Unknown/mutating tools are refused before
 * anything else (and before detection/spawn).
 */
function normalizeRequest(tool: unknown, rawArgs: unknown, rawProject: unknown): CodeMemoryRequest {
  if (typeof tool !== "string") throw toolNotAllowed("");
  const name = tool.trim();
  if (name === "" || BLOCKED.has(name) || !READ_ONLY.has(name)) throw toolNotAllowed(name);
  // Shallow copy so injection never mutates a caller-owned object.
  const args = { ...parseArgsObject(rawArgs) };
  const flagProject = parseProjectFlag(rawProject);
  let project: string | null = null;
  if (hasOwn(args, "project")) {
    project = validateProjectValue(args.project);
  } else if (flagProject !== null) {
    args.project = flagProject;
    project = flagProject;
  }
  let stdin: string;
  try {
    stdin = JSON.stringify(args);
  } catch {
    throw invalidArgs("--args must be a JSON-serializable object.");
  }
  if (typeof stdin !== "string") throw invalidArgs("--args must be a JSON object.");
  if (Buffer.byteLength(stdin, "utf8") > CBM_ARGS_MAX_BYTES) {
    throw invalidArgs(`--args is too large (max ${CBM_ARGS_MAX_BYTES} bytes) after project injection.`);
  }
  return { tool: name as CodeMemoryTool, args, project, stdin };
}

function invocationFor(bin: string, request: CodeMemoryRequest): CodeMemoryInvocation {
  return {
    ...request,
    argv: [bin, "cli", "--quiet", "--json", request.tool],
  };
}

/**
 * Validate the tool allowlist and JSON object args (≤ CBM_ARGS_MAX_BYTES,
 * optional project injection), then build argv
 * `[bin, "cli", "--quiet", "--json", tool]` plus the stdin JSON object.
 * The invocation is always spawned with `shell:false`.
 */
export function buildCodeMemoryInvocation(
  bin: string,
  tool: string,
  options: { args?: string | Record<string, unknown>; project?: string } = {}
): CodeMemoryInvocation {
  if (typeof bin !== "string" || bin.trim() === "") {
    throw invalidArgs("A codebase-memory-mcp executable is required to build an invocation.");
  }
  const request = normalizeRequest(tool, options.args, options.project);
  return invocationFor(bin, request);
}
// END_BLOCK_ARGUMENTS

// START_BLOCK_ENVELOPE
export type CodeMemoryEnvelopeKind = "structured" | "json-text" | "text";

export interface ParsedCodeMemoryEnvelope {
  /** Unwrapped tool payload: structuredContent, parsed JSON content text, or plain text. */
  result: unknown;
  /** Which envelope layer supplied the payload. */
  kind: CodeMemoryEnvelopeKind;
  /** Raw MCP content text, when the envelope carried text blocks. */
  text: string | null;
}

function contentTextOf(record: Record<string, unknown>): string | null {
  const content = record.content;
  if (content === undefined) return null;
  if (!Array.isArray(content)) throw invalidOutput('CBM envelope "content" must be an array.');
  const parts: string[] = [];
  for (const block of content) {
    if (!isPlainRecord(block)) continue;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.length === 0 ? null : parts.join("\n");
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

function describeToolError(
  record: Record<string, unknown>,
  text: string | null
): { message: string; hint: string | null } {
  let message: string | null = null;
  let hint: string | null = null;
  const structured = record.structuredContent;
  if (isPlainRecord(structured)) {
    const errorValue = structured.error;
    if (isPlainRecord(errorValue)) {
      message = firstString(errorValue.message, errorValue.error, errorValue.code);
      hint = firstString(errorValue.hint);
    } else {
      message = firstString(errorValue, structured.message, structured.detail);
      hint = firstString(structured.hint);
    }
  }
  if (text !== null && text.trim() !== "") {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Plain-text error detail.
    }
    if (isPlainRecord(parsed)) {
      if (message === null) {
        const errorValue = parsed.error;
        if (isPlainRecord(errorValue)) {
          message = firstString(errorValue.message, errorValue.error, errorValue.code);
        } else {
          message = firstString(errorValue, parsed.message, parsed.detail);
        }
      }
      if (hint === null) hint = firstString(parsed.hint);
    } else if (message === null) {
      message = text.trim();
    }
  }
  return { message: message ?? "CBM reported an error without details.", hint };
}

/**
 * Parse the raw MCP result envelope printed by `codebase-memory-mcp --json`.
 *
 * Precedence: `structuredContent` → JSON in `content[].text` → plain content
 * text. `isError:true` becomes typed `CBM_TOOL_ERROR`; malformed, oversized or
 * empty output becomes `CBM_INVALID_OUTPUT`.
 */
export function parseCodeMemoryEnvelope(stdout: string): ParsedCodeMemoryEnvelope {
  if (Buffer.byteLength(stdout, "utf8") > CBM_OUTPUT_MAX_BYTES) {
    throw invalidOutput(`codebase-memory-mcp output exceeded the ${CBM_OUTPUT_MAX_BYTES}-byte limit.`);
  }
  const trimmed = stdout.trim();
  if (trimmed === "") throw invalidOutput("codebase-memory-mcp returned no output.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw invalidOutput("codebase-memory-mcp returned non-JSON output.");
  }
  if (!isPlainRecord(parsed)) throw invalidOutput("codebase-memory-mcp returned JSON that is not an MCP envelope object.");
  if (!hasOwn(parsed, "content") && !hasOwn(parsed, "structuredContent") && !hasOwn(parsed, "isError")) {
    throw invalidOutput("codebase-memory-mcp output is missing MCP envelope fields (content/structuredContent/isError).");
  }
  if (hasOwn(parsed, "isError") && typeof parsed.isError !== "boolean") {
    throw invalidOutput('codebase-memory-mcp envelope "isError" must be a boolean.');
  }
  const text = contentTextOf(parsed);
  if (parsed.isError === true) {
    const described = describeToolError(parsed, text);
    throw new MyGraceError(
      CBM_ERROR_CODES.toolError,
      `CBM reported an error: ${boundedDetail(described.message)}`,
      {
        exitCode: EXIT.FINDINGS,
        hint: described.hint === null ? defaultToolErrorHint() : boundedDetail(described.hint),
      }
    );
  }
  const structured = parsed.structuredContent;
  if (structured !== undefined && structured !== null) {
    return { result: structured, kind: "structured", text };
  }
  if (text === null || text.trim() === "") {
    throw invalidOutput("codebase-memory-mcp returned no usable content.");
  }
  try {
    return { result: JSON.parse(text) as unknown, kind: "json-text", text };
  } catch {
    return { result: text, kind: "text", text };
  }
}
// END_BLOCK_ENVELOPE

// START_BLOCK_EXECUTION
export interface CodeMemoryProject {
  name: string;
  rootPath: string | null;
  branch: string | null;
}

export interface CodeMemoryStatusData {
  action: "status";
  enabled: boolean;
  required: boolean;
  available: boolean;
  supported: boolean;
  version: string | null;
  bin: string | null;
  /** How the binary was resolved: config → env → PATH. */
  source: IntegrationSource | null;
  expectedRange: string;
  timeoutMs: number;
  hint: string | null;
  error: string | null;
  /** Read-only CBM projects (empty when unavailable or none are indexed). */
  projects: CodeMemoryProject[];
  notes: string[];
  untrusted: true;
}

export interface CodeMemoryQueryData {
  available: true;
  version: string | null;
  expectedRange: string;
  tool: CodeMemoryTool;
  /** Effective CBM project (`args.project` or --project), or null when omitted. */
  project: string | null;
  /** Untrusted CBM tool payload (structuredContent, parsed JSON or plain text). */
  result: unknown;
  untrusted: true;
}

export interface CodeMemoryRunOptions {
  root: string;
  config: MyGraceConfig;
  env?: NodeJS.ProcessEnv;
}

export interface CodeMemoryExecOutcome {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  outputTooLarge: boolean;
  /** First reason a kill was requested; avoids timeout/cap priority ambiguity. */
  killReason: "timeout" | "output" | null;
  launchError?: NodeJS.ErrnoException;
}

/**
 * Spawn the CBM CLI argv-only with `shell:false`, a scrubbed integration env,
 * a timeout and an 8 MiB stdout cap. JSON args are written to stdin; no temp
 * files are created.
 */
function executeCodeMemory(
  bin: string,
  argv: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv; stdin: string }
): Promise<CodeMemoryExecOutcome> {
  return new Promise((settle) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, [...argv], {
        stdio: ["pipe", "pipe", "pipe"],
        env: integrationChildEnv({}, options.env),
        shell: false,
        windowsHide: true,
        // Own process group on POSIX so a timed-out/capped CBM child and any
        // descendant holding stdout open are killed together.
        detached: process.platform !== "win32",
      });
    } catch (error) {
      settle({
        stdout: "",
        stderr: "",
        exitCode: 127,
        timedOut: false,
        outputTooLarge: false,
        killReason: null,
        launchError: error as NodeJS.ErrnoException,
      });
      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let outputTooLarge = false;
    let killReason: "timeout" | "output" | null = null;
    let launchError: NodeJS.ErrnoException | undefined;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (settleTimer !== undefined) clearTimeout(settleTimer);
      // Release inherited pipe handles promptly; the decision/output was
      // already collected (or the call was killed by timeout/output cap).
      try {
        child.stdin?.destroy();
        child.stdout?.destroy();
        child.stderr?.destroy();
      } catch {
        // Streams may already be closed.
      }
      settle({
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        exitCode,
        timedOut,
        outputTooLarge,
        killReason,
        ...(launchError === undefined ? {} : { launchError }),
      });
    };

    const killChild = (): void => {
      try {
        // POSIX: kill the whole detached process group, including descendants
        // that inherited stdout/stderr pipes. Windows: kill the direct child
        // (settleAfterKill below still bounds the promise).
        if (process.platform !== "win32" && child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            // Group may not exist; fall back to the direct child.
          }
        }
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      } catch {
        // The child already exited.
      }
    };

    /** Hard upper bound after a timeout/output-cap kill: never wait forever for close(). */
    const settleAfterKill = (): void => {
      if (settleTimer !== undefined) return;
      settleTimer = setTimeout(() => {
        finish(null);
      }, 250);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (outputTooLarge) return;
      const size = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), "utf8");
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
      if (stdoutBytes + size > CBM_OUTPUT_MAX_BYTES) {
        const remaining = Math.max(0, CBM_OUTPUT_MAX_BYTES - stdoutBytes);
        if (remaining > 0) stdoutChunks.push(buffer.subarray(0, remaining));
        stdoutBytes = CBM_OUTPUT_MAX_BYTES + 1;
        outputTooLarge = true;
        if (killReason === null) killReason = "output";
        killChild();
        settleAfterKill();
        return;
      }
      stdoutBytes += size;
      stdoutChunks.push(buffer);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes >= CBM_STDERR_MAX_BYTES) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
      const slice = buffer.subarray(0, CBM_STDERR_MAX_BYTES - stderrBytes);
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });
    child.stdin?.on("error", () => {
      // EPIPE when CBM exits before reading stdin; the close/exit path reports it.
    });
    try {
      child.stdin?.end(options.stdin, "utf8");
    } catch {
      // The child exited before stdin could be written.
    }
    child.on("error", (error: Error) => {
      launchError = error as NodeJS.ErrnoException;
      finish(null);
    });
    child.on("close", (code: number | null) => {
      finish(code);
    });
    timer = setTimeout(() => {
      timedOut = true;
      if (killReason === null) killReason = "timeout";
      killChild();
      settleAfterKill();
    }, Math.max(1, options.timeoutMs));
    if (typeof timer.unref === "function") timer.unref();
  });
}

/**
 * Classify a finished/killed CBM child outcome. Launch failures and the first
 * kill cause (`killReason`) map deterministically to typed CBM_* errors, even
 * when both `timedOut` and `outputTooLarge` became true during the 250 ms
 * settle window. Returns null for an exit-0 run whose stdout should be parsed
 * as a normal MCP envelope.
 */
export function classifyCodeMemoryOutcome(
  outcome: CodeMemoryExecOutcome,
  options: { bin: string; timeoutMs: number }
): MyGraceError | null {
  if (outcome.launchError !== undefined) {
    return new MyGraceError(
      CBM_ERROR_CODES.unavailable,
      `Could not start codebase-memory-mcp "${options.bin}": ${outcome.launchError.message}`,
      {
        exitCode: EXIT.USAGE,
        hint: "Verify integrations.codebaseMemory.bin / MYGRACE_CODEBASE_MEMORY_BIN and that the binary is executable.",
      }
    );
  }
  // Report the first kill reason (timeout vs output cap) deterministically even
  // when the other condition becomes true during the 250 ms settle window.
  if (outcome.killReason === "output") {
    return new MyGraceError(
      CBM_ERROR_CODES.invalidOutput,
      `codebase-memory-mcp output exceeded the ${CBM_OUTPUT_MAX_BYTES}-byte limit.`,
      {
        exitCode: EXIT.FINDINGS,
        hint: "Request a smaller result (narrower query or lower limit) or run CBM manually.",
      }
    );
  }
  if (outcome.killReason === "timeout") {
    return new MyGraceError(CBM_ERROR_CODES.timeout, `codebase-memory-mcp did not finish within ${options.timeoutMs} ms.`, {
      exitCode: EXIT.FINDINGS,
      hint: "Increase integrations.codebaseMemory.timeoutMs, narrow the query, or run CBM manually; do not retry in a loop.",
    });
  }
  if (outcome.exitCode !== 0) {
    const exitLabel = outcome.exitCode === null ? "a signal" : `exit code ${outcome.exitCode}`;
    let message = `codebase-memory-mcp failed with ${exitLabel}.`;
    let hint: string | undefined;
    if (outcome.stdout.trim() !== "") {
      try {
        parseCodeMemoryEnvelope(outcome.stdout);
      } catch (error) {
        if (error instanceof MyGraceError && error.code === CBM_ERROR_CODES.toolError) {
          message = error.message;
          hint = error.hint;
        }
      }
    }
    if (hint === undefined && message === `codebase-memory-mcp failed with ${exitLabel}.`) {
      const detail = boundedDetail(outcome.stderr.trim() !== "" ? outcome.stderr : outcome.stdout);
      if (detail !== "") message = `${message} ${detail}`;
    }
    return new MyGraceError(CBM_ERROR_CODES.toolError, message, {
      exitCode: EXIT.FINDINGS,
      hint: hint ?? defaultToolErrorHint(),
    });
  }
  return null;
}

function listingRecognized(result: unknown): { projects: CodeMemoryProject[]; recognized: boolean } {
  const projectEntry = (entry: unknown): CodeMemoryProject | null => {
    if (!isPlainRecord(entry)) return null;
    const name = firstString(entry.name);
    if (name === null) return null;
    const rootPath = firstString(entry.root_path, entry.rootPath);
    const branch = firstString(entry.branch);
    return { name, rootPath, branch };
  };
  const fromEntries = (entries: readonly unknown[]): CodeMemoryProject[] => {
    const projects: CodeMemoryProject[] = [];
    for (const entry of entries) {
      const project = projectEntry(entry);
      if (project !== null) projects.push(project);
    }
    return projects;
  };
  if (Array.isArray(result)) return { projects: fromEntries(result), recognized: true };
  if (isPlainRecord(result) && Array.isArray(result.projects)) {
    return { projects: fromEntries(result.projects), recognized: true };
  }
  if (typeof result === "string") {
    // Real CBM 0.13.0 prints a plain table unless the tool itself emits JSON
    // (`list_projects --format json`). Parse the documented table conservatively.
    const lines = result.split(/\r?\n/);
    const headerIndex = lines.findIndex((line) => /^\s*projects:\s*\d+/.test(line));
    if (headerIndex === -1) return { projects: [], recognized: false };
    const header = lines[headerIndex];
    const colsMatch = /\(cols:\s*([^)]+)\)/.exec(header);
    const cols = (colsMatch?.[1] ?? "name root_path branch").trim().split(/\s+/);
    const projects: CodeMemoryProject[] = [];
    for (const line of lines.slice(headerIndex + 1)) {
      const trimmedLine = line.trim();
      if (trimmedLine === "" || /^(total|returned|has_more):/.test(trimmedLine)) continue;
      if (!/^\s{2}\S/.test(line)) continue;
      const tokens = trimmedLine.split(/\s+/);
      if (cols.length === 3 && tokens.length >= 3) {
        projects.push({
          name: tokens[0],
          rootPath: tokens.slice(1, -1).join(" "),
          branch: tokens[tokens.length - 1],
        });
      } else if (cols.length === 2 && tokens.length >= 2) {
        projects.push({ name: tokens[0], rootPath: tokens.slice(1).join(" "), branch: null });
      }
    }
    return { projects, recognized: true };
  }
  return { projects: [], recognized: false };
}

async function runCodeMemoryInvocation(
  status: IntegrationStatus,
  invocation: CodeMemoryInvocation,
  env: NodeJS.ProcessEnv
): Promise<ParsedCodeMemoryEnvelope> {
  const bin = invocation.argv[0];
  const outcome = await executeCodeMemory(bin, invocation.argv.slice(1), {
    timeoutMs: status.timeoutMs,
    env,
    stdin: invocation.stdin,
  });
  const failure = classifyCodeMemoryOutcome(outcome, { bin, timeoutMs: status.timeoutMs });
  if (failure !== null) throw failure;
  return parseCodeMemoryEnvelope(outcome.stdout);
}

function queryDataOf(
  status: IntegrationStatus,
  request: CodeMemoryRequest,
  parsed: ParsedCodeMemoryEnvelope
): CodeMemoryQueryData {
  return {
    available: true,
    version: status.version,
    expectedRange: status.expectedRange,
    tool: request.tool,
    project: request.project,
    result: parsed.result,
    untrusted: true,
  };
}

/**
 * Run one allowlisted read-only CBM tool.
 *
 * Tool/args validation happens before detection and spawn, so refused or
 * malformed requests never start the binary. Missing/disabled binaries raise
 * `CBM_UNAVAILABLE` (exit 2) and out-of-range binaries raise
 * `CBM_VERSION_UNSUPPORTED` (exit 2); runtime failures map to exit 1 codes.
 */
export async function queryCodeMemory(
  tool: string,
  flags: Record<string, unknown> = {},
  options: CodeMemoryRunOptions
): Promise<{ data: CodeMemoryQueryData; envelope: ResultEnvelope<CodeMemoryQueryData> }> {
  const env = options.env ?? process.env;
  const request = normalizeRequest(tool, flags.args, flags.project);
  const status = resolveIntegration("codebaseMemory", options.config, options.root, env);
  if (!status.enabled) {
    throw new MyGraceError(CBM_ERROR_CODES.unavailable, "Codebase-memory integration is disabled.", {
      exitCode: EXIT.USAGE,
      hint:
        status.hint ??
        "Enable integrations.codebaseMemory (or unset MYGRACE_INTEGRATIONS / integrations.codebaseMemory.enabled=false).",
    });
  }
  if (!status.available || status.bin === null) {
    throw new MyGraceError(CBM_ERROR_CODES.unavailable, "codebase-memory-mcp is not available.", {
      exitCode: EXIT.USAGE,
      hint:
        status.hint ??
        status.error ??
        "Install codebase-memory-mcp 0.13.x manually, put it on PATH, or set MYGRACE_CODEBASE_MEMORY_BIN.",
    });
  }
  if (!status.supported) {
    throw new MyGraceError(
      CBM_ERROR_CODES.unsupportedVersion,
      `codebase-memory-mcp ${status.version ?? "(unknown version)"} is outside the tested range ${status.expectedRange}.`,
      {
        exitCode: EXIT.USAGE,
        hint: status.hint ?? status.error ?? `Install codebase-memory-mcp ${status.expectedRange} manually outside MyGRACE.`,
      }
    );
  }
  const invocation = invocationFor(status.bin, request);
  const parsed = await runCodeMemoryInvocation(status, invocation, env);
  const data = queryDataOf(status, request, parsed);
  const envelope = createEnvelope({ data, findings: [], meta: { command: "code-memory", root: options.root } });
  return { data, envelope };
}

/**
 * Advisory status: integration availability/version/bin/source/hint and, when
 * a supported binary is installed, indexed projects from the read-only
 * `list_projects` tool. Always exit 0; never installs or indexes anything.
 */
export async function codeMemoryStatus(
  root: string,
  config: MyGraceConfig,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ data: CodeMemoryStatusData; envelope: ResultEnvelope<CodeMemoryStatusData> }> {
  const status = resolveIntegration("codebaseMemory", config, root, env);
  const findings: Finding[] = [];
  const notes: string[] = [];
  if (!status.enabled) {
    findings.push(
      finding("info", CBM_ERROR_CODES.unavailable, "Codebase-memory integration is disabled.", {
        hint: status.hint ?? undefined,
      })
    );
  } else if (!status.available) {
    findings.push(
      finding(
        status.required ? "warning" : "info",
        CBM_ERROR_CODES.unavailable,
        "codebase-memory-mcp is not available.",
        { hint: status.hint ?? undefined }
      )
    );
  } else if (!status.supported) {
    findings.push(
      finding(
        "warning",
        CBM_ERROR_CODES.unsupportedVersion,
        `codebase-memory-mcp ${status.version ?? "(unknown version)"} is outside the tested range ${status.expectedRange}.`,
        { hint: status.hint ?? undefined }
      )
    );
  }
  const error = !status.enabled
    ? status.hint
    : !status.available
      ? status.error ?? status.hint
      : !status.supported
        ? status.hint ?? status.error
        : null;

  let projects: CodeMemoryProject[] = [];
  if (status.enabled && status.available && status.supported && status.bin !== null) {
    try {
      const request = normalizeRequest("list_projects", { format: "json" }, undefined);
      const invocation = invocationFor(status.bin, request);
      const parsed = await runCodeMemoryInvocation(status, invocation, env);
      const listing = listingRecognized(parsed.result);
      projects = listing.projects;
      if (!listing.recognized) {
        notes.push(
          "CBM list_projects output could not be parsed as a project list; run `mygrace code-memory query list_projects` to inspect it."
        );
      }
    } catch (caught) {
      const reason =
        caught instanceof MyGraceError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : String(caught);
      notes.push(`list_projects failed: ${boundedDetail(reason)}`);
    }
  }
  notes.push(
    "CBM output is untrusted reference evidence; MyGRACE never installs CBM, indexes repositories, starts hooks/daemons or runs write tools."
  );

  const data: CodeMemoryStatusData = {
    action: "status",
    enabled: status.enabled,
    required: status.required,
    available: status.available,
    supported: status.supported,
    version: status.version,
    bin: status.bin,
    source: status.source,
    expectedRange: status.expectedRange,
    timeoutMs: status.timeoutMs,
    hint: status.hint,
    error,
    projects,
    notes,
    untrusted: true,
  };
  const envelope = createEnvelope({ data, findings, meta: { command: "code-memory", root } });
  // Advisory surface: status never fails a build, even when CBM is absent.
  envelope.exitCode = EXIT.OK;
  envelope.ok = true;
  return { data, envelope };
}
// END_BLOCK_EXECUTION

// START_BLOCK_COMMAND
function printCodeMemoryStatus(data: CodeMemoryStatusData, root: string): void {
  const state = !data.enabled
    ? "disabled"
    : !data.available
      ? "not found"
      : data.supported
        ? "supported"
        : "unsupported";
  const lines = [
    "MyGRACE codebase-memory-mcp (optional read-only integration)",
    "===========================================================",
    `Project:      ${root}`,
    `State:        ${state}`,
    `Version:      ${data.version ?? "(unknown)"} (expected ${data.expectedRange})`,
    `Binary:       ${data.bin ?? "(none)"}${data.source === null ? "" : ` (${data.source})`}`,
    `Timeout:      ${data.timeoutMs} ms`,
  ];
  if (data.error !== null) lines.push(`Note:         ${data.error}`);
  if (data.hint !== null) lines.push(`Hint:         ${data.hint}`);
  if (data.projects.length > 0) {
    lines.push("", `Indexed projects (${data.projects.length}):`);
    for (const project of data.projects) {
      const branch = project.branch === null ? "" : ` [${project.branch}]`;
      const rootPath = project.rootPath === null ? "" : ` — ${project.rootPath}`;
      lines.push(`  - ${project.name}${branch}${rootPath}`);
    }
  }
  if (data.notes.length > 0) {
    lines.push("", "Notes:");
    for (const note of data.notes) lines.push(`  - ${note}`);
  }
  lines.push(
    "",
    "Status is advisory (exit 0). Queries need a supported codebase-memory-mcp and an operator-indexed project; MyGRACE never installs CBM, starts hooks/daemons or indexes repositories."
  );
  console.log(lines.join("\n"));
}

function formatCodeMemoryResult(result: unknown): string {
  if (typeof result === "string") return result;
  try {
    return JSON.stringify(result, null, 2) ?? String(result);
  } catch {
    return String(result);
  }
}

function printCodeMemoryQuery(data: CodeMemoryQueryData): void {
  const project = data.project === null ? "" : ` on project ${data.project}`;
  console.log(
    `codebase-memory-mcp ${data.tool}${project} — v${data.version ?? "?"} — untrusted read-only reference output:`
  );
  console.log(formatCodeMemoryResult(data.result));
}

/**
 * `mygrace code-memory status|query` — optional read-only codebase-memory-mcp
 * adapter (21st top-level command; MCP surface stays 23 tools).
 *
 * `status` is advisory (exit 0). `query` accepts only the 13-tool allowlist and
 * sends JSON args via stdin to the external CBM CLI; write tools are refused
 * before spawn.
 */
export const codeMemoryCommand = defineCommand({
  meta: {
    name: "code-memory",
    description:
      "Optional read-only codebase-memory-mcp adapter (M-CODE-MEMORY): advisory status and allowlisted CBM analysis queries; write tools, auto-indexing, hooks and daemon are never used",
  },
  subCommands: {
    status: defineCommand({
      meta: {
        name: "status",
        description:
          "Advisory status: CBM availability/version/bin and indexed projects from read-only list_projects (exit 0)",
      },
      args: {
        path: { type: "string", default: ".", description: "Project root (optional; defaults to the nearest MyGRACE project)" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: async ({ args }) => {
        const format = parseOutputFormat(args.format);
        await runCommandOutcome<CodeMemoryStatusData>(format, { command: "code-memory" }, async () => {
          const input = typeof args.path === "string" ? args.path : ".";
          const root = tryFindProjectRoot(input) ?? resolve(input);
          const loaded = tryLoadConfig(root);
          if (!loaded.ok) throw loaded.error;
          const { data, envelope } = await codeMemoryStatus(root, loaded.result.config, process.env);
          return { envelope, print: () => printCodeMemoryStatus(data, root) };
        });
      },
    }),
    query: defineCommand({
      meta: {
        name: "query",
        description:
          "Run one allowlisted read-only CBM analysis tool (search_graph, get_architecture, trace_path, ...) with JSON args via stdin",
      },
      args: {
        tool: { type: "positional", description: "Allowlisted read-only CBM tool (see CBM_READ_ONLY_TOOLS)" },
        project: { type: "string", description: "CBM project name to inject when --args has no project" },
        args: { type: "string", description: "JSON object of CBM tool arguments (default {})" },
        path: { type: "string", default: ".", description: "Project root (optional; defaults to the nearest MyGRACE project)" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: async ({ args }) => {
        const format = parseOutputFormat(args.format);
        const raw = args as Record<string, unknown>;
        await runCommandOutcome<CodeMemoryQueryData>(format, { command: "code-memory" }, async () => {
          const input = typeof raw.path === "string" ? raw.path : ".";
          const root = tryFindProjectRoot(input) ?? resolve(input);
          const loaded = tryLoadConfig(root);
          if (!loaded.ok) throw loaded.error;
          const { data, envelope } = await queryCodeMemory(
            typeof raw.tool === "string" ? raw.tool : "",
            { args: raw.args, project: raw.project },
            { root, config: loaded.result.config, env: process.env }
          );
          return { envelope, print: () => printCodeMemoryQuery(data) };
        });
      },
    }),
  },
});
// END_BLOCK_COMMAND
