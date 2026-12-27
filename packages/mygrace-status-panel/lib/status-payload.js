/**
 * MyGRACE status-panel — data layer (host half of `mygrace-status-panel`).
 *
 * ROADMAP Wave 4.1: the sidebar card is LIVE. This module contains the pure,
 * testable logic behind the single host route `/api/mygrace.status`:
 *
 *   browser ──fetch("api/mygrace.status")──▶ host route (lib/index.js)
 *                                              │ buildStatusPayload(...)
 *                                              ▼
 *                                   spawn `mygrace status --format json`
 *
 * Design rules:
 *   - NEVER throw for expected failures: every failure becomes a
 *     `{ok:false, error}` payload the card can render ("not connected");
 *   - NEVER rely on PATH alone: the CLI comes from `MYGRACE_BIN`, else the
 *     launcher written by `mygrace setup install`
 *     (`$DSH_HOME/mygrace/bin/mygrace`), else a clear error;
 *   - project root resolution order: validated `?path=` (absolute directory;
 *     walks up to the nearest `docs/graph-index.xml`) → `MYGRACE_PROJECT_ROOT`
 *     (validated at that exact directory) → remembered MCP project → newest DSH
 *     session workspace → walk up from the harness cwd;
 *   - `mygrace status --format json` is the single data source (no duplicated
 *     XML parsing in the panel);
 *   - `trust` mirrors ADR-1's precedence for a read-only observer:
 *     `mygrace.config.json` `allowCommands:true` → via "config", else a current
 *     `.mygrace/trust.json` (semantic command-declaration hashes of
 *     docs/modules/*.xml + docs/verification/*.xml and raw-byte hash of the
 *     config match, exactly like `commandSourceHash()` in src/grace-test.ts)
 *     → via "trust", else `{authorized:false, via:null}`.
 *
 * Pure JS (no build step, node builtins only) so DSH can load it from a
 * profile-installed package. JSDoc carries the contract.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Build the live MyGRACE status payload served at /api/mygrace.status and consumed by the sidebar card.
//   SCOPE: Read-only project discovery, hashing and one `mygrace status --format json` subprocess; no network beyond that in the child.
//   DEPENDS: node:fs, node:path, node:os, node:crypto, node:child_process (nothing from DSH; loadable as an external profile plugin)
//   LINKS: ROADMAP.md (Wave 4.1), src/grace-status.ts (the data source), src/grace-test.ts (trust-record format)
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   PANEL_ROUTE_PATH            — "/api/mygrace.status" (host registration path)
//   PANEL_BROWSER_ROUTE         — "api/mygrace.status" (document-relative client fetch URL)
//   PANEL_TIMEOUT_MS            — 5 s subprocess deadline
//   resolveProjectRoot()        — ?path= (walk-up) → MYGRACE_PROJECT_ROOT → remembered project → latest DSH session workspace → cwd walk-up
//   resolveCliCommand()         — MYGRACE_BIN → $DSH_HOME launcher → actionable error (never PATH-only)
//   createCliRunner()           — async execFile runner with timeout/abort/ENOENT classification
//   parseStatusOutput()         — validate/normalize `mygrace status --format json`
//   readTrustState()            — ADR-1 observer trust: {authorized, via} | null
//   parseXmlDocument()          — minimal validating XML reader for semantic trust hashes
//   commandSourceHash()         — semantic declaration hash (raw bytes for config/malformed XML)
//   buildStatusPayload()        — the pure entry point used by the host route and the tests
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v1.3 (Wave 4.1): replaced the decorative static card data path with a real
//   host route backing data layer: project discovery, PATH-free CLI resolution,
//   timeout/abort classification, trust observation, payload normalization.
//   v1.3.2: project discovery follows the session — when the harness was launched
//   outside a project, the card reads the MCP server's remembered
//   `$HOME/.mygrace/active-project` root before falling back to cwd walking.
//   v1.3.3: when no explicit/remembered root exists yet (fresh harness start),
//   the newest DSH session workspace is used instead of the launch directory.
//   v4.22.0: workspace/worktree-aware query roots: ?path= accepts the active
//   session cwd, walks up to the nearest docs/graph-index.xml, and reports a
//   clear error for missing or non-MyGRACE directories (UC-012).
//   v4.32.1: readTrustState() mirrors the semantic trust format from
//   src/grace-test.ts (canonical <module-checks> + verification <test-files>
//   declaration hashes; config and malformed XML stay raw bytes), so real
//   `mygrace trust` records are recognized instead of appearing stale.
// END_CHANGE_SUMMARY

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** Exact host route the panel registers (absolute path below `/api`). */
export const PANEL_ROUTE_PATH = "/api/mygrace.status";
/**
 * Document-relative URL the browser bundle fetches.
 *
 * DSH serves the app with document-relative API routes (see
 * `.agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md`
 * in the DSH checkout and `dsh-client-ui-deliverables/lib/client.js`, which
 * strips the leading slash the same way), so `api/mygrace.status` resolves
 * against the current page URL.
 */
export const PANEL_BROWSER_ROUTE = PANEL_ROUTE_PATH.slice(1);
/** Subprocess deadline for one `mygrace status` call. */
export const PANEL_TIMEOUT_MS = 5_000;
/** Env var naming the MyGRACE CLI executable (launcher or compatible wrapper). */
export const PANEL_BIN_ENV = "MYGRACE_BIN";
/** Env var naming the project root when no `?path=` query is supplied. */
export const PANEL_PROJECT_ROOT_ENV = "MYGRACE_PROJECT_ROOT";

const STATE_DIR = ".mygrace";
const TRUST_FILENAME = "trust.json";
const CONFIG_FILENAME = "mygrace.config.json";
const TRUST_RECORD_VERSION = 1;

/** @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** @returns {number} a finite non-negative number, or the fallback */
function count(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** @returns {string} */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** @param {string} dir */
function projectMarker(dir) {
  return join(dir, "docs", "graph-index.xml");
}

/** @param {string} pathValue */
function isDirectory(pathValue) {
  try {
    return statSync(pathValue).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Walk up from `startDir` to the nearest directory containing
 * `docs/graph-index.xml` (the same rule as `mygrace status --path`).
 * @param {string} startDir
 * @returns {string|null} the project root, or null when no ancestor has the marker
 */
function findRootAtOrAbove(startDir) {
  let dir = resolve(startDir);
  for (;;) {
    if (existsSync(projectMarker(dir))) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) return null;
    dir = parent;
  }
}

// ─── Project discovery ──────────────────────────────────────────────────

/**
 * @typedef {{ok:true, root:string, source:"query"|"env"|"cwd"}|{ok:false, error:string}} ProjectResolution
 */

/**
 * Resolve the MyGRACE project root the card should report on.
 *
 * Order (first valid wins): validated `?path=` query → validated
 * `MYGRACE_PROJECT_ROOT` env var → remembered MCP project → newest DSH
 * session workspace → walk up from `cwd` to a `docs/graph-index.xml`.
 *
 * A `?path=` value is the active DSH session workspace/worktree root. It must
 * be an absolute directory; if it has no `docs/graph-index.xml` itself, the
 * nearest enclosing project wins (a workspace opened in a project
 * subdirectory still reports that project). A supplied-but-invalid path is
 * reported instead of silently ignored, so a stale session or bookmark is
 * visible to the user.
 *
 * @param {{queryPath?: string|null, env?: Record<string,string|undefined>, cwd?: string}} options
 * @returns {ProjectResolution}
 */

/** State file the MCP server writes when it resolves an explicit project root. */
export const ACTIVE_PROJECT_FILE_ENV = "MYGRACE_ACTIVE_PROJECT_FILE";

/**
 * Path of the remembered-project state file.
 * `MYGRACE_ACTIVE_PROJECT_FILE` overrides; otherwise `$HOME/.mygrace/active-project`.
 * Returns undefined when no HOME is available (tests pass an explicit env).
 * @param {NodeJS.ProcessEnv} env
 * @returns {string|undefined}
 */
function rememberedProjectFile(env) {
  const override = typeof env?.[ACTIVE_PROJECT_FILE_ENV] === "string" ? env[ACTIVE_PROJECT_FILE_ENV].trim() : "";
  if (override !== "") return resolve(override);
  const home = typeof env?.HOME === "string" && env.HOME.trim() !== "" ? env.HOME.trim() : "";
  return home === "" ? undefined : join(home, ".mygrace", "active-project");
}

/**
 * The remembered project root, or undefined when absent/stale/not a MyGRACE project.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string|undefined}
 */
function readRememberedProject(env) {
  const file = rememberedProjectFile(env);
  if (file === undefined) return undefined;
  try {
    const value = readFileSync(file, "utf-8").trim();
    if (value === "") return undefined;
    const root = resolve(value);
    return existsSync(projectMarker(root)) ? root : undefined;
  } catch {
    return undefined;
  }
}


/**
 * DSH home for session discovery (`DSH_HOME`, else `$HOME/.dsh`); undefined
 * when neither is available (tests pass an explicit env).
 * @param {NodeJS.ProcessEnv} env
 * @returns {string|undefined}
 */
function dshHome(env) {
  const override = typeof env?.DSH_HOME === "string" ? env.DSH_HOME.trim() : "";
  if (override !== "") return resolve(override);
  const home = typeof env?.HOME === "string" && env.HOME.trim() !== "" ? env.HOME.trim() : "";
  return home === "" ? undefined : join(home, ".dsh");
}

/**
 * Workspace of the most recently active DSH session, or undefined.
 *
 * A fresh harness start has no remembered project yet; the session cache
 * (`$DSH_HOME/storages/session_projcache/sessions/*.json`) records each
 * session's `identity.cwd`, so the card can follow the project the user is
 * actually looking at instead of the harness launch directory.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string|undefined}
 */
function readLatestSessionProject(env) {
  const home = dshHome(env);
  if (home === undefined) return undefined;
  const dir = join(home, "storages", "session_projcache", "sessions");
  /** @type {{file:string, mtimeMs:number}[]} */
  const candidates = [];
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      const file = join(dir, name);
      candidates.push({ file, mtimeMs: statSync(file).mtimeMs });
    }
  } catch {
    return undefined;
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const candidate of candidates.slice(0, 25)) {
    try {
      const record = JSON.parse(readFileSync(candidate.file, "utf-8"));
      const cwd = record?.record?.identity?.cwd;
      if (typeof cwd !== "string" || !isAbsolute(cwd)) continue;
      const root = resolve(cwd);
      if (existsSync(projectMarker(root))) return root;
    } catch {
      // Malformed/locked session record: try the next newest one.
    }
  }
  return undefined;
}

export function resolveProjectRoot(options) {
  const queryPath = typeof options.queryPath === "string" ? options.queryPath.trim() : "";
  if (queryPath !== "") {
    if (queryPath.includes("\0")) {
      return { ok: false, error: "The ?path= parameter must not contain a NUL byte." };
    }
    if (!isAbsolute(queryPath)) {
      return { ok: false, error: `The ?path= parameter must be an absolute path (received "${queryPath}").` };
    }
    const requested = resolve(queryPath);
    if (!existsSync(requested)) {
      return { ok: false, error: `No MyGRACE project at or above "${requested}" (path does not exist).` };
    }
    if (!isDirectory(requested)) {
      return { ok: false, error: `The ?path= parameter must point to a directory (received "${requested}").` };
    }
    const root = findRootAtOrAbove(requested);
    if (root === null) {
      return { ok: false, error: `No MyGRACE project at or above "${requested}" (docs/graph-index.xml not found).` };
    }
    return { ok: true, root, source: "query" };
  }

  const envRoot = typeof options.env?.[PANEL_PROJECT_ROOT_ENV] === "string" ? String(options.env[PANEL_PROJECT_ROOT_ENV]).trim() : "";
  if (envRoot !== "") {
    if (!isAbsolute(envRoot)) {
      return { ok: false, error: `${PANEL_PROJECT_ROOT_ENV} must be an absolute path (received "${envRoot}").` };
    }
    const root = resolve(envRoot);
    if (!existsSync(projectMarker(root))) {
      return { ok: false, error: `No MyGRACE project at ${PANEL_PROJECT_ROOT_ENV}="${root}" (docs/graph-index.xml not found).` };
    }
    return { ok: true, root, source: "env" };
  }

  // The harness may be launched from any directory: follow the last project the
  // MCP server resolved (the session workspace) before walking up from cwd.
  const remembered = readRememberedProject(options.env ?? process.env);
  if (remembered !== undefined) return { ok: true, root: remembered, source: "remembered" };

  // Fresh harness start: follow the workspace of the newest DSH session.
  const sessionRoot = readLatestSessionProject(options.env ?? process.env);
  if (sessionRoot !== undefined) return { ok: true, root: sessionRoot, source: "session" };

  const root = findRootAtOrAbove(options.cwd ?? process.cwd());
  if (root !== null) return { ok: true, root, source: "cwd" };
  return {
    ok: false,
    error:
      "No MyGRACE project found: pass ?path=<absolute project root>, set MYGRACE_PROJECT_ROOT, open a session that used a MyGRACE MCP tool, or start the harness inside a project with docs/graph-index.xml.",
  };
}

// ─── CLI resolution ─────────────────────────────────────────────────────

/**
 * @typedef {{ok:true, command:string, source:"env"|"launcher"}|{ok:false, error:string}} CliResolution
 */

/**
 * Resolve the MyGRACE executable WITHOUT relying on PATH:
 *   1. explicit `MYGRACE_BIN` (absolute path must exist; a bare command name is
 *      honoured as an explicit user choice);
 *   2. the launcher written by `mygrace setup install`
 *      (`$DSH_HOME/mygrace/bin/mygrace[-cmd]`);
 *   3. an actionable error (never a silent PATH fallback).
 *
 * @param {{env?: Record<string,string|undefined>, dshHome?: string, exists?: (path:string)=>boolean}} options
 * @returns {CliResolution}
 */
export function resolveCliCommand(options = {}) {
  const env = options.env ?? process.env;
  const exists = options.exists ?? existsSync;
  const override = typeof env[PANEL_BIN_ENV] === "string" ? String(env[PANEL_BIN_ENV]).trim() : "";
  if (override !== "") {
    if (isAbsolute(override) && !exists(override)) {
      return { ok: false, error: `${PANEL_BIN_ENV} points to a missing executable: "${override}".` };
    }
    return { ok: true, command: override, source: "env" };
  }
  const home = resolve(
    (typeof options.dshHome === "string" && options.dshHome.trim() !== "" ? options.dshHome : env.DSH_HOME)?.trim?.() ||
      join(homedir(), ".dsh")
  );
  const launcher = join(home, "mygrace", "bin", process.platform === "win32" ? "mygrace.cmd" : "mygrace");
  if (exists(launcher)) return { ok: true, command: launcher, source: "launcher" };
  return {
    ok: false,
    error:
      `MyGRACE CLI not found: set ${PANEL_BIN_ENV} to the CLI launcher, or run \`mygrace setup install\` ` +
      `(expected launcher at "${launcher}").`,
  };
}

// ─── CLI runner ─────────────────────────────────────────────────────────

/**
 * @typedef {(
 *   | {ok:true, stdout:string, stderr:string, exitCode:number}
 *   | {ok:false, kind:"timeout"|"aborted"|"not-found"|"spawn", error:string}
 * )} CliRunResult
 */

/**
 * Async runner for the status subprocess.
 *
 * `execFile` is used (argv-only, no shell) with a hard timeout, an optional
 * AbortSignal and an output cap. A non-zero EXIT is not a transport failure:
 * `mygrace status --format json` exits 1 when the project has findings but
 * still prints a valid envelope, so the runner returns it for normalization.
 *
 * @param {{timeoutMs?: number}} [options]
 * @returns {(command:string, args:string[], runOptions?: {signal?: AbortSignal, cwd?: string}) => Promise<CliRunResult>}
 */
export function createCliRunner(options = {}) {
  const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : PANEL_TIMEOUT_MS;
  return function runCli(command, args, runOptions = {}) {
    return new Promise((resolvePromise) => {
      let settled = false;
      /** @param {CliRunResult} result */
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolvePromise(result);
      };
      try {
        execFile(
          command,
          args,
          {
            encoding: "utf-8",
            timeout: timeoutMs,
            killSignal: "SIGTERM",
            maxBuffer: 16 * 1024 * 1024,
            cwd: runOptions.cwd,
            signal: runOptions.signal,
            shell: process.platform === "win32" && /\.cmd$/i.test(command),
          },
          (error, stdout, stderr) => {
            const out = typeof stdout === "string" ? stdout : "";
            const err = typeof stderr === "string" ? stderr : "";
            if (error !== null) {
              const details = /** @type {NodeJS.ErrnoException & {killed?:boolean, signal?:string}} */ (error);
              if (details.name === "AbortError" || details.code === "ABORT_ERR" || runOptions.signal?.aborted === true) {
                finish({ ok: false, kind: "aborted", error: "The status request was aborted." });
                return;
              }
              if (details.killed === true || details.code === "ETIMEDOUT") {
                finish({ ok: false, kind: "timeout", error: `mygrace status timed out after ${timeoutMs} ms.` });
                return;
              }
              if (details.code === "ENOENT" || details.code === "EACCES" || details.code === "ENOTDIR" || details.code === "EISDIR") {
                finish({ ok: false, kind: "not-found", error: `MyGRACE CLI "${command}" was not found or is not executable.` });
                return;
              }
              if (typeof details.code === "number") {
                // The process ran and exited non-zero; stdout may still hold the JSON envelope.
                finish({ ok: true, stdout: out, stderr: err, exitCode: details.code });
                return;
              }
              finish({ ok: false, kind: "spawn", error: `Cannot run "${command}": ${details.message}` });
              return;
            }
            finish({ ok: true, stdout: out, stderr: err, exitCode: 0 });
          }
        );
      } catch (error) {
        finish({ ok: false, kind: "spawn", error: `Cannot run "${command}": ${errorMessage(error)}` });
      }
    });
  };
}

// ─── Status output normalization ────────────────────────────────────────

/**
 * @typedef {{total:number, byStatus:Record<string,number>}} StatusCounts
 * @typedef {{total:number, byPriority:Record<string,number>, byStatus:Record<string,number>}} VerificationCounts
 * @typedef {{errors:number, warnings:number}} LintCounts
 */

/** @returns {Record<string, number>} */
function normalizedCountMap(value) {
  if (!isRecord(value)) return {};
  /** @type {Record<string, number>} */
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) result[key] = entry;
  }
  return result;
}

/** @returns {StatusCounts|null} */
function normalizeStatusCounts(value) {
  if (!isRecord(value) || typeof value.total !== "number" || !Number.isFinite(value.total)) return null;
  return { total: count(value.total), byStatus: normalizedCountMap(value.byStatus) };
}

/**
 * Parse and validate `mygrace status --format json` (ADR-8 envelope).
 *
 * @param {string} stdout
 * @returns {{ok:true, data:{project:string|null, modules:StatusCounts, phases:StatusCounts, verifications:VerificationCounts, lint:LintCounts}}|{ok:false, error:string}}
 */
export function parseStatusOutput(stdout) {
  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch (error) {
    const preview = typeof stdout === "string" ? stdout.slice(0, 120).replace(/\s+/gu, " ") : "";
    return { ok: false, error: `mygrace status returned invalid JSON (${errorMessage(error)}). Output began: ${JSON.stringify(preview)}` };
  }
  if (!isRecord(envelope)) return { ok: false, error: "mygrace status returned JSON that is not an object." };
  const data = envelope.data;
  if (!isRecord(data)) return { ok: false, error: "mygrace status JSON has no data object (unexpected envelope shape)." };

  const modules = normalizeStatusCounts(data.modules);
  if (modules === null) return { ok: false, error: "mygrace status JSON has an unexpected shape: modules.total is missing or not a number." };
  const phases = normalizeStatusCounts(data.phases);
  if (phases === null) return { ok: false, error: "mygrace status JSON has an unexpected shape: phases.total is missing or not a number." };
  const verificationsRaw = data.verifications;
  if (!isRecord(verificationsRaw) || typeof verificationsRaw.total !== "number" || !Number.isFinite(verificationsRaw.total)) {
    return { ok: false, error: "mygrace status JSON has an unexpected shape: verifications.total is missing or not a number." };
  }
  const lintRaw = isRecord(data.lint) ? data.lint : {};
  const project = typeof data.project === "string" && data.project.trim() !== "" ? data.project : null;

  return {
    ok: true,
    data: {
      project,
      modules,
      phases,
      verifications: {
        total: count(verificationsRaw.total),
        byPriority: normalizedCountMap(verificationsRaw.byPriority),
        byStatus: normalizedCountMap(verificationsRaw.byStatus),
      },
      lint: { errors: count(lintRaw.errors), warnings: count(lintRaw.warnings) },
    },
  };
}

// ─── Trust observation (ADR-1, read-only) ───────────────────────────────

/** Recursively collect `.xml` files under `dir` (missing dirs yield []). */
function collectXmlFiles(dir) {
  /** @type {string[]} */
  const files = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      files.push(...collectXmlFiles(fullPath));
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".xml")) files.push(fullPath);
  }
  return files;
}

/** Project-relative POSIX path (stable across platforms). */
function projectRelative(root, absolutePath) {
  return relative(root, absolutePath).split(sep).join("/");
}

/**
 * Every file whose content can declare/parameterise an executed command, like
 * `commandSourceFiles()` in `src/grace-test.ts`: docs/modules/**\/*.xml,
 * docs/verification/**\/*.xml and `mygrace.config.json`.
 */
function commandSourceFiles(root) {
  const files = [
    ...collectXmlFiles(join(root, "docs", "modules")),
    ...collectXmlFiles(join(root, "docs", "verification")),
  ].map((file) => projectRelative(root, file));
  if (existsSync(join(root, CONFIG_FILENAME))) files.push(CONFIG_FILENAME);
  return [...new Set(files)].sort();
}

function safeRelativePath(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  if (isAbsolute(value)) return null;
  const segments = value.split(/[\\/]+/u);
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  return segments.join("/");
}

/**
 * True for verification sources (`docs/verification/`), the only XML sources
 * whose `<test-files>` entries become executed argv components.
 * @param {string} relativePath
 * @returns {boolean}
 */
function isVerificationSource(relativePath) {
  return relativePath.split("\\").join("/").startsWith("docs/verification/");
}

// ── Pure-JS semantic declaration hashing (mirrors src/grace-test.ts) ────
//
// `src/grace-test.ts` does NOT hash the bytes of XML command sources. It hashes
// the *executable declaration*: normalized `<module-checks>` commands plus the
// verification `<test-files>` entries with their planned flag, serialized as
// canonical JSON and prefixed with `declaration\n`. Notes, scenarios and
// attributes outside that declaration keep trust; XML that cannot be parsed
// (and `mygrace.config.json`, which can change the fallback `testRunner`) hashes
// raw bytes.
//
// The panel ships as a dependency-free profile package, so instead of importing
// the TypeScript `fast-xml-parser` layer it carries the small validating reader
// below. It must agree with `fast-xml-parser` for everything that affects the
// declaration:
//   - elements + attributes (boolean attributes become "true"), comments and
//     PIs are skipped, CDATA text is kept verbatim;
//   - only the five predefined XML entities are decoded, in a single pass
//     (numeric/unknown entities stay literal, as fast-xml-parser does here);
//   - CRLF/CR normalize to LF; whitespace-only text nodes are dropped;
//   - malformed XML, DOCTYPE, or a document without a root element return null
//     so the caller falls back to hashing raw bytes (conservative, and
//     identical to `sourceDeclaration()` returning null in src/grace-test.ts).

const XML_PREDEFINED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);
const XML_NAME_START = /^[A-Za-z_:\p{L}]/u;
const XML_ENTITY_NAME = /^(?:#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z_:][A-Za-z0-9_.:-]*)$/u;

/**
 * Parse well-formed XML into the element shape used for declaration hashing.
 *
 * @param {string} content
 * @returns {{elements: Array<{tag:string, attrs:Record<string,string>, children:Array<any>}>}|null}
 *   null when the document is malformed, declares a DOCTYPE, or has no root
 */
function parseXmlDocument(content) {
  const source = (content.startsWith("\uFEFF") ? content.slice(1) : content).replace(/\r\n?/gu, "\n");
  let index = 0;

  function fail() {
    throw new SyntaxError("malformed XML");
  }

  function isWhitespace(char) {
    return char === " " || char === "\t" || char === "\n" || char === "\r";
  }

  function skipWhitespace() {
    let skipped = false;
    while (index < source.length && isWhitespace(source[index])) {
      index += 1;
      skipped = true;
    }
    return skipped;
  }

  /**
   * Decode the five predefined XML entities once.
   *
   * Strict mode (text nodes) rejects any `&` that is not a complete entity
   * reference, matching XMLValidator. Attribute values are lenient like
   * fast-xml-parser, which keeps malformed/unknown references literal.
   */
  function decodeEntities(raw, strict) {
    let output = "";
    let cursor = 0;
    for (;;) {
      const amp = raw.indexOf("&", cursor);
      if (amp === -1) return output + raw.slice(cursor);
      output += raw.slice(cursor, amp);
      const semi = raw.indexOf(";", amp + 1);
      const name = semi === -1 ? null : raw.slice(amp + 1, semi);
      if (name !== null && XML_ENTITY_NAME.test(name)) {
        const decoded = XML_PREDEFINED_ENTITIES.get(name);
        output += decoded === undefined ? raw.slice(amp, semi + 1) : decoded;
        cursor = semi + 1;
        continue;
      }
      if (strict) fail();
      output += "&";
      cursor = amp + 1;
    }
  }

  /** Tag/attribute name up to whitespace, `/`, `>` or `=`. */
  function readName() {
    const start = index;
    while (index < source.length) {
      const char = source[index];
      if (isWhitespace(char) || char === "/" || char === ">" || char === "=") break;
      if (char === "<" || char === "&" || char === '"' || char === "'") fail();
      index += 1;
    }
    const name = source.slice(start, index);
    if (name === "" || !XML_NAME_START.test(name)) fail();
    return name;
  }

  function skipComment() {
    const end = source.indexOf("-->", index + 4);
    if (end === -1) fail();
    index = end + 3;
  }

  function skipProcessingInstruction() {
    const end = source.indexOf("?>", index + 2);
    if (end === -1) fail();
    index = end + 2;
  }

  function readCdata() {
    const end = source.indexOf("]]>", index + 9);
    if (end === -1) fail();
    const raw = source.slice(index + 9, end);
    index = end + 3;
    return raw;
  }

  /**
   * @returns {{element:{tag:string, attrs:Record<string,string>, children:Array<any>}, selfClosing:boolean}}
   */
  function parseElement() {
    index += 1; // "<"
    const tag = readName();
    /** @type {Record<string,string>} */
    const attrs = {};
    const seen = new Set();
    for (;;) {
      const hadWhitespace = skipWhitespace();
      if (index >= source.length) fail();
      if (source.startsWith("/>", index)) {
        index += 2;
        return { element: { tag, attrs, children: [] }, selfClosing: true };
      }
      if (source[index] === ">") {
        index += 1;
        break;
      }
      if (!hadWhitespace) fail();
      const attrName = readName();
      if (seen.has(attrName)) fail();
      seen.add(attrName);
      skipWhitespace();
      let value = "true"; // allowBooleanAttributes: String(true) === "true"
      if (source[index] === "=") {
        index += 1;
        skipWhitespace();
        const quote = source[index];
        if (quote !== '"' && quote !== "'") fail();
        index += 1;
        const end = source.indexOf(quote, index);
        if (end === -1) fail();
        const rawValue = source.slice(index, end);
        index = end + 1;
        value = decodeEntities(rawValue, false);
      }
      attrs[attrName] = value;
    }

    /** @type {Array<any>} */
    const children = [];
    let buffer = "";
    const flushText = () => {
      if (buffer === "") return;
      const decoded = decodeEntities(buffer, true);
      buffer = "";
      if (decoded.trim() !== "") children.push(decoded);
    };

    for (;;) {
      if (index >= source.length) fail();
      if (source.startsWith("</", index)) {
        flushText();
        index += 2;
        const closing = readName();
        skipWhitespace();
        if (source[index] !== ">") fail();
        index += 1;
        if (closing !== tag) fail();
        return { element: { tag, attrs, children }, selfClosing: false };
      }
      if (source.startsWith("<!--", index)) {
        flushText();
        skipComment();
        continue;
      }
      if (source.startsWith("<![CDATA[", index)) {
        flushText();
        const raw = readCdata();
        if (raw.trim() !== "") children.push(raw);
        continue;
      }
      if (source.startsWith("<?", index)) {
        flushText();
        skipProcessingInstruction();
        continue;
      }
      if (source.startsWith("<!", index)) fail();
      if (source[index] === "<") {
        flushText();
        if (!XML_NAME_START.test(source[index + 1] ?? "")) fail();
        children.push(parseElement().element);
        continue;
      }
      const next = source.indexOf("<", index);
      if (next === -1) {
        buffer += source.slice(index);
        index = source.length;
        continue;
      }
      buffer += source.slice(index, next);
      index = next;
    }
  }

  try {
    /** @type {Array<{tag:string, attrs:Record<string,string>, children:Array<any>}>} */
    const topLevel = [];
    // XMLValidator's reachedRoot flag: set when a non-self-closing root closes.
    // It matters only for malformed multi-root files (see the checks below).
    let reachedRoot = false;
    for (;;) {
      if (index >= source.length) break;
      if (source[index] !== "<") {
        const next = source.indexOf("<", index);
        const end = next === -1 ? source.length : next;
        const rawText = source.slice(index, end);
        index = end;
        if (topLevel.length === 0) {
          // XMLValidator rejects non-whitespace text before the root element.
          if (rawText.trim() !== "") fail();
        } else if (reachedRoot) {
          // After a closed root XMLValidator rejects non-whitespace text
          // ("Extra text at the end"); entity references are allowed.
          if (rawText.replace(/&(?:#[0-9]+|#x[0-9A-Fa-f]+|\w{1,20});/gu, "").trim() !== "") fail();
        } else {
          // Trailing text after a self-closing root is ignored, but validated
          // like chardata (bare `&` etc. make the document malformed).
          decodeEntities(rawText, true);
        }
        continue;
      }
      if (source.startsWith("<!--", index)) {
        skipComment();
        continue;
      }
      if (source.startsWith("<?", index)) {
        skipProcessingInstruction();
        continue;
      }
      if (!XML_NAME_START.test(source[index + 1] ?? "")) fail();
      const parsed = parseElement();
      // XMLValidator: a non-self-closing root after a closed root is
      // "Multiple possible root nodes found" (self-closing roots slip through).
      if (reachedRoot && !parsed.selfClosing) fail();
      if (!parsed.selfClosing) reachedRoot = true;
      topLevel.push(parsed.element);
    }
    const root = topLevel[0];
    if (root === undefined) fail();
    /** @type {Array<{tag:string, attrs:Record<string,string>, children:Array<any>}>} */
    const elements = [];
    const collect = (element) => {
      elements.push(element);
      for (const child of element.children) if (typeof child !== "string") collect(child);
    };
    collect(root);
    return { elements };
  } catch {
    return null;
  }
}

/** Direct text content of an element, trimmed (mirrors `textOf` in src/grace-xml.ts). */
function textOfXmlElement(element) {
  let text = "";
  for (const child of element.children) if (typeof child === "string") text += child;
  return text.trim();
}

/** Direct child elements (mirrors `childElements(element)`). */
function childXmlElements(element) {
  return element.children.filter((child) => typeof child !== "string");
}

/** Elements with the given tag anywhere in document order (mirrors `elementsWithTag`). */
function xmlElementsWithTag(document, tag) {
  return document.elements.filter((element) => element.tag === tag);
}

/**
 * `<module-checks><check-N>` commands in numeric order, non-empty only
 * (mirrors `checkCommandsOfDocument()` in src/grace-test.ts).
 * @param {{elements: Array<any>}} document
 * @returns {string[]}
 */
function checkCommandsOfXmlDocument(document) {
  const block = xmlElementsWithTag(document, "module-checks")[0];
  if (block === undefined) return [];
  return childXmlElements(block)
    .map((child, position) => ({
      child,
      position,
      order: /^check-\d+$/u.test(child.tag) ? Number(child.tag.slice("check-".length)) : -1,
    }))
    .filter((entry) => entry.order !== -1)
    .sort((left, right) => left.order - right.order || left.position - right.position)
    .map((entry) => textOfXmlElement(entry.child))
    .filter((command) => command !== "");
}

/**
 * `<test-files><file>` entries with planned status (mirrors
 * `testFileEntriesOfDocument()` in src/grace-test.ts).
 * @param {{elements: Array<any>}} document
 * @returns {Array<{path:string, planned:boolean}>}
 */
function testFileEntriesOfXmlDocument(document) {
  const blocks = xmlElementsWithTag(document, "test-files");
  const nodes =
    blocks.length > 0
      ? blocks.flatMap((block) => childXmlElements(block).filter((child) => child.tag === "file"))
      : xmlElementsWithTag(document, "file");
  /** @type {Array<{path:string, planned:boolean}>} */
  const entries = [];
  for (const node of nodes) {
    const value = textOfXmlElement(node).trim();
    if (value === "") continue;
    const plannedAttr = String(node.attrs.planned ?? node.attrs.PLANNED ?? "").trim().toLowerCase();
    const statusAttr = String(node.attrs.status ?? node.attrs.STATUS ?? "").trim().toLowerCase();
    const planned = plannedAttr === "true" || plannedAttr === "yes" || plannedAttr === "1" || statusAttr === "planned";
    entries.push({ path: value, planned });
  }
  return entries;
}

/**
 * Canonical JSON for one XML command source (mirrors `canonicalDeclaration()`
 * in src/grace-test.ts; property order is part of the hash).
 * @param {string[]} commands
 * @param {Array<{path:string, planned:boolean}>} testFiles
 * @returns {string}
 */
function canonicalXmlDeclaration(commands, testFiles) {
  return JSON.stringify({
    moduleChecks: commands.map((command) => command.trim()),
    testFiles: testFiles.map((entry) => ({ path: entry.path, planned: entry.planned })),
  });
}

/**
 * Hash one command-source file exactly like `commandSourceHash()` in
 * src/grace-test.ts:
 *   - `mygrace.config.json`: raw bytes (it can change the fallback testRunner);
 *   - parseable XML: sha256 of `declaration\n<canonical JSON>\n`;
 *   - malformed/unparseable XML: raw bytes (conservative fallback).
 *
 * @param {string} root
 * @param {string} relativePath project-relative POSIX path
 * @returns {string} lowercase sha256 hex digest
 */
function commandSourceHash(root, relativePath) {
  const absolutePath = join(root, relativePath);
  if (relativePath === CONFIG_FILENAME) return sha256(readFileSync(absolutePath));
  const content = readFileSync(absolutePath, "utf-8");
  const document = parseXmlDocument(content);
  if (document !== null) {
    const commands = checkCommandsOfXmlDocument(document);
    const testFiles = isVerificationSource(relativePath) ? testFileEntriesOfXmlDocument(document) : [];
    return sha256(`declaration\n${canonicalXmlDeclaration(commands, testFiles)}\n`);
  }
  return sha256(readFileSync(absolutePath));
}

/**
 * Observe ADR-1 authorization without executing anything.
 *
 * Mirrors `checkTrust()` in src/grace-test.ts: `mygrace.config.json`
 * `allowCommands:true` wins; otherwise the trust record must cover every
 * current command source with a matching hash. XML sources are compared by
 * their semantic declaration hash (see commandSourceHash); the config file and
 * malformed XML by raw bytes.
 *
 * @param {string} root
 * @returns {{authorized:boolean, via:"config"|"trust"|null}}
 */
export function readTrustState(root) {
  const untrusted = { authorized: false, via: /** @type {null} */ (null) };
  try {
    if (existsSync(join(root, CONFIG_FILENAME))) {
      try {
        const config = JSON.parse(readFileSync(join(root, CONFIG_FILENAME), "utf-8"));
        if (isRecord(config) && config.allowCommands === true) return { authorized: true, via: "config" };
      } catch {
        // A malformed config cannot grant authorization; fall through to the trust record.
      }
    }

    const trustPath = join(root, STATE_DIR, TRUST_FILENAME);
    if (!existsSync(trustPath)) return untrusted;
    /** @type {unknown} */
    let record;
    try {
      record = JSON.parse(readFileSync(trustPath, "utf-8"));
    } catch {
      return untrusted;
    }
    if (!isRecord(record) || record.version !== TRUST_RECORD_VERSION) return untrusted;
    if (typeof record.generatedAt !== "string" || Number.isNaN(Date.parse(record.generatedAt))) return untrusted;
    if (!isRecord(record.files)) return untrusted;

    /** @type {Record<string, string>} */
    const recorded = {};
    for (const [rawPath, hash] of Object.entries(record.files)) {
      const relativePath = safeRelativePath(rawPath);
      if (relativePath === null || typeof hash !== "string" || !/^[0-9a-f]{64}$/iu.test(hash)) return untrusted;
      recorded[relativePath] = hash.toLowerCase();
    }

    /** @type {Record<string, string>} */
    const current = {};
    for (const relativePath of commandSourceFiles(root)) {
      const absolutePath = join(root, relativePath);
      if (statSync(absolutePath).isFile()) current[relativePath] = commandSourceHash(root, relativePath);
    }
    const missing = Object.keys(current).filter((file) => recorded[file] === undefined);
    const stale = Object.keys(current).filter((file) => recorded[file] !== undefined && recorded[file] !== current[file]);
    if (missing.length > 0 || stale.length > 0) return untrusted;
    return { authorized: true, via: "trust" };
  } catch {
    return untrusted;
  }
}

// ─── Payload builder (the pure entry point) ─────────────────────────────

/**
 * @typedef {Object} PanelStatusPayload
 * @property {boolean} ok
 * @property {string|null} project
 * @property {{total:number, byStatus:Record<string,number>}} [modules]
 * @property {{total:number, byStatus:Record<string,number>}} [phases]
 * @property {{total:number, byPriority:Record<string,number>, byStatus:Record<string,number>}} [verifications]
 * @property {{errors:number, warnings:number}} [lint]
 * @property {{authorized:boolean, via:"config"|"trust"|null}|null} trust
 * @property {string} generatedAt ISO-8601 timestamp of this payload
 * @property {number} [durationMs]
 * @property {string} [error] human-readable failure; present only when ok=false
 */

/** @param {CliRunResult} result @param {string} command */
function describeRunFailure(result, command) {
  if (result.ok) return "";
  if (result.kind === "timeout") return result.error;
  if (result.kind === "aborted") return result.error;
  if (result.kind === "not-found") return result.error;
  return result.error || `Cannot run "${command}".`;
}

function firstLine(text) {
  return (typeof text === "string" ? text : "").split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}

/**
 * Build the panel payload the host route returns.
 *
 * Never rejects and never throws: every failure is `{ok:false, error}`. The
 * only side effect is one `mygrace status --format json` subprocess (unless a
 * test injects `runCli`).
 *
 * @param {{
 *   root?: string|null,
 *   queryPath?: string|null,
 *   env?: Record<string,string|undefined>,
 *   cwd?: string,
 *   dshHome?: string,
 *   runCli?: ReturnType<typeof createCliRunner>,
 *   signal?: AbortSignal,
 *   now?: () => Date,
 *   timeoutMs?: number,
 * }} options
 * @returns {Promise<PanelStatusPayload>}
 */
export async function buildStatusPayload(options = {}) {
  const now = typeof options.now === "function" ? options.now : () => new Date();
  const generatedAt = now().toISOString();
  const startedAt = Date.now();
  const env = options.env ?? process.env;
  const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : PANEL_TIMEOUT_MS;

  /** @type {(error:string, project?: string|null) => PanelStatusPayload} */
  const failure = (error, project = null) => ({ ok: false, project, trust: null, generatedAt, durationMs: Date.now() - startedAt, error });

  try {
    /** @type {string|null} */
    let root = typeof options.root === "string" && options.root.trim() !== "" ? resolve(options.root.trim()) : null;
    if (root !== null) {
      if (!existsSync(projectMarker(root))) {
        return failure(`No MyGRACE project at "${root}" (docs/graph-index.xml not found).`);
      }
    } else {
      const resolution = resolveProjectRoot({ queryPath: options.queryPath, env, cwd: options.cwd });
      if (!resolution.ok) return failure(resolution.error);
      root = resolution.root;
    }

    const cli = resolveCliCommand({ env, dshHome: options.dshHome });
    if (!cli.ok) return failure(cli.error, root);

    const runCli = typeof options.runCli === "function" ? options.runCli : createCliRunner({ timeoutMs });
    const args = ["status", "--path", root, "--format", "json"];
    /** @type {CliRunResult} */
    let result;
    try {
      result = await runCli(cli.command, args, { signal: options.signal, cwd: root });
    } catch (error) {
      return failure(`Cannot run the MyGRACE CLI: ${errorMessage(error)}`, root);
    }
    if (options.signal?.aborted === true) return failure("The status request was aborted.", root);
    if (!isRecord(result) || typeof result.ok !== "boolean") {
      return failure("The MyGRACE CLI runner returned no usable result.", root);
    }
    if (!result.ok) return failure(describeRunFailure(result, cli.command), root);

    const parsed = parseStatusOutput(typeof result.stdout === "string" ? result.stdout : "");
    if (!parsed.ok) {
      const stderr = firstLine(result.stderr);
      return failure(stderr === "" ? parsed.error : `${parsed.error} (stderr: ${stderr})`, root);
    }

    return {
      ok: true,
      project: parsed.data.project ?? root,
      modules: parsed.data.modules,
      phases: parsed.data.phases,
      verifications: parsed.data.verifications,
      lint: parsed.data.lint,
      trust: readTrustState(root),
      generatedAt,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    // Last-resort containment: the sidebar must never take the GUI down.
    return failure(`Unexpected panel error: ${errorMessage(error)}`);
  }
}
