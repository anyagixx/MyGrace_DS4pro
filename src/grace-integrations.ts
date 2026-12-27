/**
 * MyGRACE — Optional external integrations registry (ROADMAP ADR-9).
 *
 * MyGRACE core stays deterministic, offline and dependency-free. Some optional
 * capabilities come from external tools: Octocode (code-level symbol/dependency
 * graph, v1.4) and Archify (typed-IR diagram rendering, v1.5). This module is
 * the single place that detects such tools, checks their tested version range
 * and produces actionable hints. It never makes an integration required and it
 * never executes integration features itself (adapters do that behind explicit
 * flags).
 *
 * Detection order (ADR-9): integrations.<id>.enabled=false / MYGRACE_INTEGRATIONS=off →
 * kill switch; then bin: config → MYGRACE_OCTOCODE_BIN / MYGRACE_ARCHIFY_BIN → PATH.
 * Repository-relative config bins are refused as unverified repository input;
 * config bins must be absolute paths or bare PATH names, while operator env
 * overrides keep their existing resolution.
 * Archify then falls back to the pack installed by `mygrace setup install --archify`
 * at `$DSH_HOME/skills/archify/bin/archify.mjs` (version read from package.json).
 */

// START_MODULE_CONTRACT
//   PURPOSE: Detect, version-check and describe optional external tools (Octocode, Archify, Modern Web Guidance, TrendRadar, Agent-Reach, codebaseMemory) for the CLI, MCP and doctor surfaces.
//   SCOPE: read-only probes — PATH scan, operator-owned bin `<bin> --version`/`agent-reach version`, and Archify package.json reads; repository-relative config bins are refused as unverified; no project writes, no network, no execution of integration features.
//   DEPENDS: grace-config, grace-common, grace-errors, grace-test (output format/run outcome), node:child_process, node:fs, node:path
//   LINKS: ROADMAP.md (ADR-9), INTEGRATION-PLAN.md (Wave 5/6)
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   INTEGRATION_ENV          — env var names (bins, global kill switch)
//   INTEGRATION_FINDING_CODES — stable finding codes for unavailable/unsupported tools
//   IntegrationId            — "octocode" | "archify" | "modern-web-guidance" | "trendradar" | "agentReach" | "codebaseMemory"
//   IntegrationStatus        — detection result for one tool (available/supported/source/hint)
//   IntegrationsData         — payload of `mygrace integrations status`
//   parseVersionText()       — first semver in a --version output
//   parseVersionRange()      — comparators of a ">=0.29 <0.30" range
//   versionSatisfies()       — range membership check
//   findExecutableOnPath()   — PATH scan (POSIX exec bit, Windows extensions)
//   integrationChildEnv()    — scrubbed child environment for adapters (ADR-9)
//   resolveIntegration()     — per-tool detection + version validation
//   buildIntegrationsStatus()— status payload for a project root
//   integrationFindings()    — ADR-3 findings (info by default, warning when required)
//   integrationsCommand      — `mygrace integrations status [--path] [--format text|json]`
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v1.4.0 (Wave 5) — introduced: ADR-9 registry, Octocode/Archify detection, version
//   ranges, scrubbed child env and `mygrace integrations status` (advisory, exit 0).
//   v4.27.0 (Phase-7) — integrationChildEnv forces DISABLE_TELEMETRY=1 and DO_NOT_TRACK=1
//   after extras; Modern Web Guidance install hint pins modern-web-guidance@1.0.5.
//   v4.28.0 (Phase-8) — Archify tested range narrowed to >=3.4 <4; detects the
//   pack-installed $DSH_HOME/skills/archify/bin/archify.mjs, reads its package.json
//   version without spawning --version, and points hints at setup install --archify
//   plus docs/harness/archify-bridge.md.
//   v4.30.0 (Phase-10) — codebaseMemory: optional manually installed
//   codebase-memory-mcp 0.13.x detected via config → MYGRACE_CODEBASE_MEMORY_BIN
//   → PATH, probed with `--version`; advisory hints only, no pack fallback and
//   no auto-install/hooks/daemon.
//   Phase 12 (audit): repository-relative `integrations.*.bin` paths are no
//   longer resolved or probed automatically (unverified repository input);
//   absolute config paths, PATH names and operator env overrides keep working.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { tryFindProjectRoot } from "./grace-common";
import { tryLoadConfig } from "./grace-config";
import type { IntegrationSettings, MyGraceConfig, TrendRadarIntegrationSettings } from "./grace-config";
import { resolveRadarInstallDir } from "./grace-config";
import { EXIT, createEnvelope, finding } from "./grace-errors";
import type { Finding } from "./grace-errors";
import { parseOutputFormat, runCommandOutcome } from "./grace-test";

// START_BLOCK_TYPES
/** Environment knobs documented by ADR-9. */
export const INTEGRATION_ENV = {
  /** Global kill switch: "off"/"0"/"false" disables every adapter. */
  killSwitch: "MYGRACE_INTEGRATIONS",
  /** Explicit Octocode executable (overrides config and PATH). */
  octocodeBin: "MYGRACE_OCTOCODE_BIN",
  /** Explicit Archify CLI entry (node script or executable; overrides config and PATH). */
  archifyBin: "MYGRACE_ARCHIFY_BIN",
  /** Explicit Modern Web Guidance CLI entry (overrides config and PATH). */
  modernWebGuidanceBin: "MYGRACE_MODERN_WEB_GUIDANCE_BIN",
  /** TrendRadar kill switch ("off" disables only TrendRadar). */
  trendradarKillSwitch: "MYGRACE_TRENDRADAR",
  trendradarRoot: "MYGRACE_TRENDRADAR_ROOT",
  trendradarBin: "MYGRACE_TRENDRADAR_BIN",
  trendradarUrl: "MYGRACE_TRENDRADAR_URL",
  /** Explicit Agent-Reach executable (overrides config and PATH). */
  agentReachBin: "MYGRACE_AGENT_REACH_BIN",
  /** Agent-Reach kill switch ("off" disables only Agent-Reach). */
  agentReachKillSwitch: "MYGRACE_AGENT_REACH",
  /** Explicit codebase-memory-mcp executable (overrides config and PATH). */
  codebaseMemoryBin: "MYGRACE_CODEBASE_MEMORY_BIN",
} as const;

/** Stable finding codes emitted by the integration layer. */
export const INTEGRATION_FINDING_CODES = {
  unavailable: "INTEGRATION_UNAVAILABLE",
  unsupportedVersion: "INTEGRATION_UNSUPPORTED_VERSION",
  invalidOutput: "INTEGRATION_INVALID_OUTPUT",
  timeout: "INTEGRATION_TIMEOUT",
} as const;

export type IntegrationId = "octocode" | "archify" | "modern-web-guidance" | "trendradar" | "agentReach" | "codebaseMemory";
export type ProbedIntegrationId = Exclude<IntegrationId, "trendradar">;

export type IntegrationSource = "config" | "env" | "path";

/** How an integration executable was resolved: direct binary or the npx cache runner. */
export type IntegrationRunner = "bin" | "npx";

/** Detection result for one optional tool. */
export interface IntegrationStatus {
  id: IntegrationId;
  /** Effective enabled state after the kill switch and `integrations.<id>.enabled`. */
  enabled: boolean;
  /** `integrations.<id>.enabled === true` — missing/unsupported becomes a warning, not info. */
  required: boolean;
  available: boolean;
  /** Version falls inside the tested range (false also when the version is unknown). */
  supported: boolean;
  bin: string | null;
  source: IntegrationSource | null;
  runner: IntegrationRunner;
  version: string | null;
  expectedRange: string;
  timeoutMs: number;
  /** How the tool was verified: `--version` probe or file existence only. */
  checked: "version" | "exists";
  hint: string | null;
  error: string | null;
  /** TrendRadar-only fields (ADR-18). */
  transport?: "stdio" | "http";
  root?: string | null;
  installDir?: string | null;
  managed?: boolean;
  url?: string | null;
  mcpVersion?: string | null;
  mcpExpectedRange?: string;
}

/** Payload of `mygrace integrations status`. */
export interface IntegrationsData {
  killSwitch: boolean;
  root: string;
  octocode: IntegrationStatus;
  archify: IntegrationStatus;
  modernWebGuidance: IntegrationStatus;
  trendradar: IntegrationStatus;
  agentReach: IntegrationStatus;
  codebaseMemory: IntegrationStatus;
}
// END_BLOCK_TYPES

// START_BLOCK_VERSIONS
export type VersionTuple = readonly [number, number, number];

/** First `x.y.z` in a version banner (`octocode 0.29.2`, `3.3.0`), or null. */
export function parseVersionText(text: string): VersionTuple | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  if (match === null) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export interface VersionComparator {
  op: ">=" | "<=" | ">" | "<" | "=";
  version: VersionTuple;
}

/** Parse a space-separated comparator list such as ">=0.29 <0.30". */
export function parseVersionRange(range: string): VersionComparator[] {
  const comparators: VersionComparator[] = [];
  const regex = /(>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(range)) !== null) {
    comparators.push({
      op: (match[1] as VersionComparator["op"] | undefined) ?? "=",
      version: [Number(match[2]), Number(match[3] ?? 0), Number(match[4] ?? 0)],
    });
  }
  return comparators;
}

function compareVersions(left: VersionTuple, right: VersionTuple): number {
  for (let index = 0; index < 3; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

/** True when `version` satisfies every comparator of `range` (unknown version → false). */
export function versionSatisfies(version: VersionTuple | null, range: string): boolean {
  if (version === null) return false;
  const comparators = parseVersionRange(range);
  if (comparators.length === 0) return true;
  return comparators.every((comparator) => {
    const order = compareVersions(version, comparator.version);
    switch (comparator.op) {
      case ">=":
        return order >= 0;
      case "<=":
        return order <= 0;
      case ">":
        return order > 0;
      case "<":
        return order < 0;
      case "=":
        return order === 0;
    }
  });
}
// END_BLOCK_VERSIONS

// START_BLOCK_DETECTION
/** PATH separator split that also works on Windows. */
function pathDirs(pathValue: string): string[] {
  return pathValue.split(delimiter).filter((dir) => dir !== "");
}

/**
 * Find an executable by name on PATH.
 *
 * POSIX requires a file with any exec bit (same rule as `setup install`); Windows
 * additionally probes `.exe`, `.cmd` and `.bat`, because PATH entries are
 * directories and PATHEXT resolution is the shell's job.
 */
export function findExecutableOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const names = process.platform === "win32" ? [name, `${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name];
  for (const dir of pathDirs(env.PATH ?? "")) {
    for (const candidateName of names) {
      const candidate = join(dir, candidateName);
      try {
        const stats = statSync(candidate);
        if (!stats.isFile()) continue;
        if (process.platform === "win32" || (stats.mode & 0o111) !== 0) return candidate;
      } catch {
        // Not in this directory.
      }
    }
  }
  return null;
}

/**
 * Environment variables an external integration may need to work normally.
 *
 * Deliberately a fixed allowlist: no `MYGRACE_*` variables, API keys, cookies,
 * session tokens or other provider secrets are forwarded. Proxy and locale
 * variables are included because Agent-Reach shells out to platform tools that
 * honour them; `HOME` is required for `~/.agent-reach` sessions.
 */
const CHILD_ENV_PASSTHROUGH = [
  "PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "USERPROFILE",
  "SystemRoot",
  "WINDIR",
  "PATHEXT",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "LANGUAGE",
  "TZ",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "NODE_EXTRA_CA_CERTS",
] as const;

/**
 * Scrubbed environment for integration child processes (ADR-9): only PATH,
 * HOME/TMPDIR, proxy/locale/TLS settings and explicitly requested variables;
 * no secrets, no `MYGRACE_*` knobs, no provider keys. Telemetry opt-out
 * variables are forced after extras.
 */
export function integrationChildEnv(
  extra: Record<string, string> = {},
  sourceEnv: NodeJS.ProcessEnv = process.env
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of CHILD_ENV_PASSTHROUGH) {
    const value = sourceEnv[key];
    if (typeof value === "string" && value !== "") env[key] = value;
  }
  // Keep the historical shape: these three keys are always present.
  env.PATH = sourceEnv.PATH ?? env.PATH ?? "";
  env.HOME = sourceEnv.HOME ?? env.HOME ?? "";
  env.TMPDIR = sourceEnv.TMPDIR ?? env.TMPDIR ?? "";
  // Never phone home from a renderer/analyzer started by MyGRACE.
  env.RUST_LOG = "error";
  Object.assign(env, extra);
  // Archify's update check must stay disabled even if a caller passes an extra.
  env.ARCHIFY_UPDATE_CHECK_DISABLED = "1";
  // Modern Web Guidance honours these upstream telemetry opt-out variables.
  // Force them after extras so callers cannot re-enable telemetry via `extra`.
  env.DISABLE_TELEMETRY = "1";
  env.DO_NOT_TRACK = "1";
  return env;
}

/** Positional version probe: `<bin> <args>` with a timeout. */
function probeVersionArgs(
  bin: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv = process.env
): { version: VersionTuple | null; error: string | null } {
  const result = spawnSync(bin, args, {
    encoding: "utf-8",
    timeout: timeoutMs,
    shell: false,
    env: integrationChildEnv({}, env),
    windowsHide: true,
  });
  if (result.error !== undefined) {
    const reason = result.error.message.includes("ETIMEDOUT") ? "timed out" : result.error.message;
    return { version: null, error: `Could not run "${bin} --version": ${reason}` };
  }
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const version = parseVersionText(output);
  if (version === null) {
    return { version: null, error: `Could not parse a version from "${bin} ${args.join(" ")}"` };
  }
  return { version, error: null };
}

function probeVersion(
  bin: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv = process.env
): { version: VersionTuple | null; error: string | null } {
  return probeVersionArgs(bin, ["--version"], timeoutMs, env);
}

function isDisabledValue(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "off" || normalized === "0" || normalized === "false" || normalized === "disabled";
}

function isKillSwitchOn(env: NodeJS.ProcessEnv): boolean {
  return isDisabledValue(env[INTEGRATION_ENV.killSwitch]);
}

/**
 * Resolve an operator-supplied bin (env override). Relative paths are
 * explicitly chosen by the operator, so they resolve against the project root
 * (historical behavior); bare names are looked up on PATH.
 */
function operatorBinPath(candidate: string, root: string, env: NodeJS.ProcessEnv): string | null {
  if (isAbsolute(candidate)) return existsSync(candidate) ? resolve(candidate) : null;
  if (candidate.includes("/") || candidate.includes("\\")) {
    const absolute = resolve(root, candidate);
    return existsSync(absolute) ? absolute : null;
  }
  return findExecutableOnPath(candidate, env);
}

/**
 * Resolve a repository-configured `integrations.<id>.bin`.
 *
 * Config is repository-controlled input: a relative path points into the
 * checkout and must never be probed or executed automatically
 * (F-e362c40ddf). Only operator-owned absolute paths and bare PATH names are
 * accepted; a relative config path is reported as unverified instead.
 */
function configuredBinPath(candidate: string, env: NodeJS.ProcessEnv): { bin: string | null; unverified: boolean } {
  if (isAbsolute(candidate)) return { bin: existsSync(candidate) ? resolve(candidate) : null, unverified: false };
  if (candidate.includes("/") || candidate.includes("\\")) return { bin: null, unverified: true };
  return { bin: findExecutableOnPath(candidate, env), unverified: false };
}

function octocodeHint(settings: IntegrationSettings, error: string | null): string {
  const range = settings.versionRange;
  if (error !== null && error.includes("--version")) {
    return `Octocode was found but its version could not be read; MyGRACE needs ${range}.`;
  }
  return (
    `Install Octocode ${range} from https://github.com/Muvon/octocode/releases ` +
    `(single binary; graph mode needs no index or models), put it on PATH, ` +
    `or set ${INTEGRATION_ENV.octocodeBin}.`
  );
}

function archifyHint(settings: IntegrationSettings): string {
  return (
    `Optional: install Archify ${settings.versionRange} with \`mygrace setup install --archify\` ` +
    `(offline pinned pack; see docs/harness/archify-bridge.md), put its bin/archify.mjs on PATH, ` +
    `or set ${INTEGRATION_ENV.archifyBin}. Diagrams are optional — JSON/Mermaid output works without it.`
  );
}

function archifyUnsupportedHint(settings: IntegrationSettings, version: string): string {
  return (
    `Detected Archify ${version} but the tested range is ${settings.versionRange}; ` +
    `run \`mygrace setup install --archify\` or install a supported 3.4.x release ` +
    `(see docs/harness/archify-bridge.md).`
  );
}

/** Resolve `$DSH_HOME` (default `$HOME/.dsh`); null when neither is available. */
function dshHomeDir(env: NodeJS.ProcessEnv): string | null {
  const explicit = env.DSH_HOME?.trim();
  if (explicit !== undefined && explicit !== "") return explicit;
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || "";
  return home === "" ? null : join(home, ".dsh");
}

/**
 * Archify pack fallback: `$DSH_HOME/skills/archify/bin/archify.mjs`, installed
 * only by an explicit `mygrace setup install --archify`. Checked after config/env/PATH.
 */
function archifyPackBin(env: NodeJS.ProcessEnv): string | null {
  const dshHome = dshHomeDir(env);
  if (dshHome === null) return null;
  const candidate = resolve(dshHome, "skills", "archify", "bin", "archify.mjs");
  return existsSync(candidate) ? candidate : null;
}

/**
 * Read the Archify version from the skill package.json instead of spawning an
 * unsupported `--version` probe. Checks one level above `bin/archify.mjs` (skill
 * layout) and the script's own directory (generic `.mjs` near package.json).
 */
function readArchifyPackageVersion(bin: string): VersionTuple | null {
  const candidates = [
    resolve(dirname(bin), "..", "package.json"),
    resolve(dirname(bin), "package.json"),
  ];
  const seen = new Set<string>();
  for (const file of candidates) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf-8")) as { name?: unknown; version?: unknown };
      if (parsed === null || typeof parsed !== "object" || parsed.name !== "archify" || typeof parsed.version !== "string") {
        continue;
      }
      const version = parseVersionText(parsed.version);
      if (version !== null) return version;
    } catch {
      // Invalid/unreadable package.json: keep the legacy existence-only behavior.
    }
  }
  return null;
}

/**
 * Locate a cached npx package without spawning `npx` (fast, offline, Windows-safe).
 * npm stores npx installs under `<cache>/_npx/<hash>/node_modules/<name>/package.json`.
 */
export function findNpxCachedPackage(
  name: string,
  env: NodeJS.ProcessEnv = process.env
): { version: string; packageJson: string; dir: string } | null {
  const home = env.HOME ?? env.USERPROFILE ?? "";
  const candidates = [
    env.npm_config_cache ?? "",
    home === "" ? "" : join(home, ".npm"),
    process.platform === "win32" && env.LOCALAPPDATA !== undefined ? join(env.LOCALAPPDATA, "npm-cache") : "",
  ].filter((value) => value !== "");
  for (const cacheDir of candidates) {
    const npxDir = join(cacheDir, "_npx");
    let entries: string[];
    try {
      entries = readdirSync(npxDir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const packageJson = join(npxDir, entry, "node_modules", name, "package.json");
      if (!existsSync(packageJson)) continue;
      try {
        const parsed = JSON.parse(readFileSync(packageJson, "utf-8")) as { name?: unknown; version?: unknown };
        if (parsed.name === name && typeof parsed.version === "string") return { version: parsed.version, packageJson, dir: join(npxDir, entry, "node_modules", name) };
      } catch {
        // ignore unreadable cache entries
      }
    }
  }
  return null;
}

function modernWebGuidanceHint(settings: IntegrationSettings, error: string | null): string {
  if (error !== null && error.includes("--version")) {
    return `Modern Web Guidance was found but its version could not be read; MyGRACE expects ${settings.versionRange}.`;
  }
  return (
    `Optional: install Modern Web Guidance ${settings.versionRange} ` +
    `(https://github.com/GoogleChrome/modern-web-guidance) with ` +
    `\`npx modern-web-guidance@1.0.5 install\` or put its CLI on PATH; ` +
    `set ${INTEGRATION_ENV.modernWebGuidanceBin} for a custom entry point.`
  );
}

function agentReachHint(settings: IntegrationSettings, error: string | null): string {
  if (error !== null && error.includes("version")) {
    return `Agent-Reach was found but its version could not be read; MyGRACE expects ${settings.versionRange}. Run \`agent-reach version\` to verify the installation.`;
  }
  return (
    `Optional live integration (MIT, external): install Agent-Reach ${settings.versionRange} ` +
    `(https://github.com/Panniantong/Agent-Reach, uv/GitHub release), put it on PATH, or set ` +
    `${INTEGRATION_ENV.agentReachBin}. Setup, login, update and uninstall stay outside MyGRACE.`
  );
}

function codebaseMemoryHint(settings: IntegrationSettings, error: string | null): string {
  if (error !== null && error.includes("--version")) {
    return `codebase-memory-mcp was found but its version could not be read; MyGRACE expects ${settings.versionRange} (manual pinned install of v0.13.0; see docs/harness/codebase-memory-bridge.md).`;
  }
  return (
    `Optional: manually install pinned codebase-memory-mcp v0.13.0 ` +
    `(verify checksums; https://github.com/DeusData/codebase-memory-mcp), put it on PATH, or set ` +
    `${INTEGRATION_ENV.codebaseMemoryBin}. MyGRACE never auto-installs the binary and adds no hooks or daemon; ` +
    `see docs/harness/codebase-memory-bridge.md.`
  );
}

function codebaseMemoryUnsupportedHint(settings: IntegrationSettings, version: string): string {
  return (
    `Detected codebase-memory-mcp ${version} but the tested range is ${settings.versionRange}; ` +
    `install/verify a supported pinned v0.13.0 build (see docs/harness/codebase-memory-bridge.md).`
  );
}

function settingsFor(id: ProbedIntegrationId, config: MyGraceConfig): IntegrationSettings {
  if (id === "octocode") return config.integrations.octocode;
  if (id === "archify") return config.integrations.archify;
  if (id === "agentReach") return config.integrations.agentReach;
  if (id === "codebaseMemory") return config.integrations.codebaseMemory;
  return config.integrations.modernWebGuidance;
}

function envBinFor(id: ProbedIntegrationId, env: NodeJS.ProcessEnv): string | undefined {
  if (id === "octocode") return env[INTEGRATION_ENV.octocodeBin];
  if (id === "archify") return env[INTEGRATION_ENV.archifyBin];
  if (id === "agentReach") return env[INTEGRATION_ENV.agentReachBin];
  if (id === "codebaseMemory") return env[INTEGRATION_ENV.codebaseMemoryBin];
  return env[INTEGRATION_ENV.modernWebGuidanceBin];
}

function envBinNameFor(id: ProbedIntegrationId): string {
  if (id === "octocode") return INTEGRATION_ENV.octocodeBin;
  if (id === "archify") return INTEGRATION_ENV.archifyBin;
  if (id === "agentReach") return INTEGRATION_ENV.agentReachBin;
  if (id === "codebaseMemory") return INTEGRATION_ENV.codebaseMemoryBin;
  return INTEGRATION_ENV.modernWebGuidanceBin;
}

function unverifiedConfigBinHint(id: ProbedIntegrationId, candidate: string): string {
  return (
    `integrations.${id}.bin "${candidate}" is a repository-relative path; automatic probes do not execute ` +
    `repository-controlled binaries (unverified). Use an absolute path, a PATH executable, or set ${envBinNameFor(id)}.`
  );
}

function hintFor(id: ProbedIntegrationId, settings: IntegrationSettings, error: string | null): string {
  if (id === "octocode") return octocodeHint(settings, error);
  if (id === "archify") return archifyHint(settings);
  if (id === "agentReach") return agentReachHint(settings, error);
  if (id === "codebaseMemory") return codebaseMemoryHint(settings, error);
  return modernWebGuidanceHint(settings, error);
}

/** Executable name on PATH when it differs from the config key. */
function executableNameFor(id: ProbedIntegrationId): string {
  if (id === "agentReach") return "agent-reach";
  if (id === "codebaseMemory") return "codebase-memory-mcp";
  return id;
}

/**
 * Parse the JSON printed by `agent-reach version`
 * (`{schema_version, ok, action:"version", result:{version,...}, error}`).
 * A plain `x.y.z` banner is accepted as a fallback for test wrappers/future builds.
 */
function parseAgentReachVersionOutput(text: string): VersionTuple | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      const result = record.result;
      if (
        record.ok === true &&
        result !== null &&
        typeof result === "object" &&
        !Array.isArray(result)
      ) {
        const version = (result as Record<string, unknown>).version;
        return typeof version === "string" ? parseVersionText(version) : null;
      }
      return null;
    }
  } catch {
    // Not JSON: fall back to a banner such as "agent-reach 1.6.2".
  }
  return parseVersionText(trimmed);
}

/**
 * Agent-Reach's version probe is `agent-reach version` (it has no `--version`
 * flag); it is local and must not perform account or network actions.
 */
function probeAgentReachVersion(
  bin: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv
): { version: VersionTuple | null; error: string | null } {
  const result = spawnSync(bin, ["version"], {
    encoding: "utf-8",
    timeout: timeoutMs,
    shell: false,
    env: integrationChildEnv({}, env),
    windowsHide: true,
  });
  if (result.error !== undefined) {
    const reason = result.error.message.includes("ETIMEDOUT") ? "timed out" : result.error.message;
    return { version: null, error: `Could not run "${bin} version": ${reason}` };
  }
  const version = parseAgentReachVersionOutput(result.stdout ?? "");
  if (version === null) {
    return { version: null, error: `Could not parse a version from "${bin} version"` };
  }
  return { version, error: null };
}

/**
 * Resolve one integration: enabled state, executable, version and supported range.
 *
 * Never throws for a missing/broken tool: the caller turns the result into
 * info/warning findings and keeps the core command working.
 */
export function resolveIntegration(
  id: ProbedIntegrationId,
  config: MyGraceConfig,
  root: string,
  env: NodeJS.ProcessEnv = process.env
): IntegrationStatus {
  const settings: IntegrationSettings = settingsFor(id, config);
  const required = settings.enabled === true;
  const killSwitch = isKillSwitchOn(env);
  const agentReachOff = id === "agentReach" && isDisabledValue(env[INTEGRATION_ENV.agentReachKillSwitch]);
  const enabled = killSwitch || agentReachOff ? false : settings.enabled !== false;
  const base: IntegrationStatus = {
    id,
    enabled,
    required,
    available: false,
    supported: false,
    bin: null,
    source: null,
    runner: "bin",
    version: null,
    expectedRange: settings.versionRange,
    timeoutMs: settings.timeoutMs,
    checked: "version",
    hint: null,
    error: null,
  };
  if (!enabled) {
    return {
      ...base,
      hint: killSwitch
        ? `Integrations are disabled by ${INTEGRATION_ENV.killSwitch}=off.`
        : agentReachOff
          ? `Agent-Reach is disabled by ${INTEGRATION_ENV.agentReachKillSwitch}=off.`
        : `Disabled by integrations.${id}.enabled=false.`,
    };
  }

  let bin: string | null = null;
  let source: IntegrationSource | null = null;
  let unverifiedConfigBin: string | null = null;
  if (settings.bin !== null && settings.bin !== "") {
    const configured = configuredBinPath(settings.bin, env);
    if (configured.unverified) {
      unverifiedConfigBin = settings.bin;
    } else {
      bin = configured.bin;
      source = "config";
    }
  }
  if (bin === null) {
    const envBin = envBinFor(id, env);
    if (typeof envBin === "string" && envBin.trim() !== "") {
      bin = operatorBinPath(envBin.trim(), root, env);
      source = "env";
    }
  }
  if (bin === null) {
    bin = findExecutableOnPath(executableNameFor(id), env);
    source = bin === null ? null : "path";
  }
  if (bin === null && id === "archify") {
    const packBin = archifyPackBin(env);
    if (packBin !== null) {
      bin = packBin;
      source = "path";
    }
  }
  if (bin === null && id === "modern-web-guidance") {
    const cached = findNpxCachedPackage("modern-web-guidance", env);
    if (cached !== null) {
      const version = parseVersionText(cached.version);
      const supported = version !== null && versionSatisfies(version, settings.versionRange);
      return {
        ...base,
        available: true,
        supported,
        bin: null,
        source: "path",
        runner: "npx",
        version: cached.version,
        hint: supported
          ? null
          : `Cached npx Modern Web Guidance ${cached.version} is outside ${settings.versionRange}; update the npx cache or pin a supported version.`,
      };
    }
  }

  if (bin === null) {
    return {
      ...base,
      hint:
        unverifiedConfigBin === null
          ? hintFor(id, settings, null)
          : unverifiedConfigBinHint(id, unverifiedConfigBin),
    };
  }

  if (id !== "archify") {
    const probe = id === "agentReach" ? probeAgentReachVersion(bin, settings.timeoutMs, env) : probeVersion(bin, settings.timeoutMs, env);
    const supported = probe.version !== null && versionSatisfies(probe.version, settings.versionRange);
    return {
      ...base,
      available: true,
      supported,
      bin,
      source,
      version: probe.version === null ? null : probe.version.join("."),
      error: probe.error,
      hint: supported
        ? null
        : probe.version === null
          ? hintFor(id, settings, probe.error)
          : id === "codebaseMemory"
            ? codebaseMemoryUnsupportedHint(settings, probe.version.join("."))
            : `Detected ${id} ${probe.version.join(".")} but the tested range is ${settings.versionRange}; pin a supported version.`,
    };
  }

  // Archify: read the version from the skill package.json when present (never
  // spawn `--version`, which upstream Archify does not support). Wrappers or
  // scripts without a readable package.json keep the legacy existence-only
  // contract (`checked: "exists"`, treated as available/supported).
  const packageVersion = readArchifyPackageVersion(bin);
  if (packageVersion === null) {
    return {
      ...base,
      checked: "exists",
      available: true,
      supported: true,
      bin,
      source,
    };
  }
  const version = packageVersion.join(".");
  const supported = versionSatisfies(packageVersion, settings.versionRange);
  return {
    ...base,
    checked: "version",
    available: true,
    supported,
    bin,
    source,
    version,
    hint: supported ? null : archifyUnsupportedHint(settings, version),
  };
}
// END_BLOCK_DETECTION

function trendRadarKillSwitch(env: NodeJS.ProcessEnv): boolean {
  const value = env[INTEGRATION_ENV.trendradarKillSwitch]?.trim().toLowerCase();
  return value === "off" || value === "0" || value === "false" || value === "disabled";
}

function isLoopbackUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1" || parsed.hostname === "[::1]");
  } catch {
    return false;
  }
}

function trendradarVersionFile(root: string, file: "version" | "version_mcp"): { text: string | null; version: VersionTuple | null } {
  try {
    const text = readFileSync(join(root, file), "utf-8").trim();
    return { text, version: parseVersionText(text) };
  } catch {
    return { text: null, version: null };
  }
}

/**
 * Detect the external TrendRadar MCP server (ADR-18): config/env/root/bin/url,
 * version files, and tested ranges. Read-only; never spawns a process or opens
 * a socket. Actual MCP probing happens in `mygrace radar status`.
 */
export function resolveTrendRadarIntegration(
  config: MyGraceConfig,
  root: string,
  env: NodeJS.ProcessEnv = process.env
): IntegrationStatus {
  const settings: TrendRadarIntegrationSettings = config.integrations.trendradar;
  const killSwitch = isKillSwitchOn(env);
  const trendradarOff = trendRadarKillSwitch(env);
  const enabled = !killSwitch && !trendradarOff && settings.enabled !== false;
  const required = settings.enabled === true;
  const base: IntegrationStatus = {
    id: "trendradar",
    enabled,
    required,
    available: false,
    supported: false,
    bin: null,
    source: null,
    runner: "bin",
    version: null,
    mcpVersion: null,
    expectedRange: settings.versionRange,
    mcpExpectedRange: settings.mcpVersionRange,
    timeoutMs: settings.timeoutMs,
    checked: "exists",
    hint: null,
    error: null,
    transport: settings.transport,
    root: null,
    installDir: resolveRadarInstallDir(config, root, env),
    managed: false,
    url: settings.url,
  };
  if (!enabled) {
    return {
      ...base,
      hint: killSwitch
        ? `Integrations are disabled by ${INTEGRATION_ENV.killSwitch}=off.`
        : trendradarOff
          ? `TrendRadar is disabled by ${INTEGRATION_ENV.trendradarKillSwitch}=off.`
          : "Disabled by integrations.trendradar.enabled=false.",
    };
  }
  const installHint =
    `Optional external integration (GPL-3.0, not bundled): run \`mygrace radar install\` to install TrendRadar ` +
    `${settings.versionRange} / MCP ${settings.mcpVersionRange} into the managed folder (${base.installDir}), ` +
    `or install it separately (https://github.com/sansan0/TrendRadar) and set integrations.trendradar.root.`;
  const envRoot = env[INTEGRATION_ENV.trendradarRoot]?.trim();
  const rootValue = envRoot !== undefined && envRoot !== "" ? envRoot : settings.root;
  let resolvedRoot: string | null = null;
  let managedRoot = false;
  if (rootValue !== null && rootValue !== "") {
    resolvedRoot = resolve(root, rootValue);
    let isDir = false;
    try {
      isDir = statSync(resolvedRoot).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) {
      return { ...base, error: `TrendRadar root not found: ${resolvedRoot}`, hint: installHint };
    }
  } else if (base.installDir !== null && base.installDir !== undefined && existsSync(base.installDir)) {
    try {
      if (statSync(base.installDir).isDirectory()) {
        resolvedRoot = base.installDir;
        managedRoot = true;
      }
    } catch {
      // ignore unreadable managed dir; status will report it unavailable
    }
  }
  const transport = settings.transport;
  const baseWithRoot: IntegrationStatus = { ...base, root: resolvedRoot, managed: managedRoot };
  const envUrl = env[INTEGRATION_ENV.trendradarUrl]?.trim();
  const urlValue = envUrl !== undefined && envUrl !== "" ? envUrl : settings.url;
  if (transport === "http") {
    if (!isLoopbackUrl(urlValue)) {
      return {
        ...baseWithRoot,
        url: urlValue,
        error: `TrendRadar HTTP URL must be a loopback http(s) URL (127.0.0.1, localhost or ::1): ${urlValue}`,
        hint: "Use the default http://127.0.0.1:3333/mcp or run transport=stdio.",
      };
    }
    const status: IntegrationStatus = {
      ...baseWithRoot,
      available: true,
      url: urlValue,
      checked: "exists",
    };
    if (resolvedRoot === null) {
      return {
        ...status,
        supported: false,
        error: "TrendRadar version cannot be verified without a TrendRadar checkout",
        hint: "Run `mygrace radar install` or set integrations.trendradar.root to a TrendRadar checkout so MyGRACE can verify version/version_mcp; queries require a tested version.",
      };
    }
    const app = trendradarVersionFile(resolvedRoot, "version");
    const mcp = trendradarVersionFile(resolvedRoot, "version_mcp");
    const supported = versionSatisfies(app.version, settings.versionRange) && versionSatisfies(mcp.version, settings.mcpVersionRange);
    return {
      ...status,
      version: app.version === null ? null : app.version.join("."),
      mcpVersion: mcp.version === null ? null : mcp.version.join("."),
      supported,
      checked: "version",
      error: supported ? null : "TrendRadar version is missing or outside the tested range",
      hint: supported ? null : `Expected TrendRadar ${settings.versionRange} and MCP ${settings.mcpVersionRange} (read from version/version_mcp).`,
    };
  }

  // stdio: root is required; launcher = config bin -> env bin -> <root>/.venv python -> uv on PATH.
  if (resolvedRoot === null) {
    return {
      ...baseWithRoot,
      error: "TrendRadar root is not configured",
      hint: `${installHint} Set MYGRACE_TRENDRADAR_ROOT or integrations.trendradar.root.`,
    };
  }
  let bin: string | null = null;
  let source: IntegrationSource | null = null;
  let unverifiedConfigBin: string | null = null;
  const configuredBin = settings.bin;
  if (configuredBin !== null && configuredBin !== "") {
    const configured = configuredBinPath(configuredBin, env);
    if (configured.unverified) {
      unverifiedConfigBin = configuredBin;
    } else {
      bin = configured.bin;
      source = "config";
    }
  }
  if (bin === null) {
    const envBin = env[INTEGRATION_ENV.trendradarBin]?.trim();
    if (envBin !== undefined && envBin !== "") {
      bin = operatorBinPath(envBin, root, env);
      source = "env";
    }
  }
  if (bin === null) {
    for (const candidate of ["/.venv/bin/python", "/.venv/Scripts/python.exe"]) {
      const absolute = join(resolvedRoot, candidate);
      if (existsSync(absolute)) {
        bin = absolute;
        source = "path";
        break;
      }
    }
  }
  if (bin === null) {
    const uv = findExecutableOnPath("uv", env);
    if (uv !== null) {
      bin = uv;
      source = "path";
    }
  }
  const app = trendradarVersionFile(resolvedRoot, "version");
  const mcp = trendradarVersionFile(resolvedRoot, "version_mcp");
  const supported = versionSatisfies(app.version, settings.versionRange) && versionSatisfies(mcp.version, settings.mcpVersionRange);
  if (bin === null) {
    const unverifiedHint =
      unverifiedConfigBin === null
        ? null
        : `integrations.trendradar.bin "${unverifiedConfigBin}" is a repository-relative path and is not executed ` +
          `(unverified). Use an absolute path, a PATH executable, or set ${INTEGRATION_ENV.trendradarBin}.`;
    return {
      ...baseWithRoot,
      version: app.version === null ? null : app.version.join("."),
      mcpVersion: mcp.version === null ? null : mcp.version.join("."),
      supported,
      checked: "version",
      error: unverifiedHint ?? "No TrendRadar launcher found (config bin, .venv python, or uv)",
      hint:
        unverifiedHint ??
        `${installHint} Run \`uv sync\` in the checkout, install uv, or set integrations.trendradar.bin.`,
    };
  }
  return {
    ...baseWithRoot,
    available: true,
    supported,
    bin,
    source,
    version: app.version === null ? null : app.version.join("."),
    mcpVersion: mcp.version === null ? null : mcp.version.join("."),
    checked: "version",
    error: supported ? null : "TrendRadar version is missing or outside the tested range",
    hint: supported ? null : `Expected TrendRadar ${settings.versionRange} and MCP ${settings.mcpVersionRange} (read from version/version_mcp).`,
  };
}

// START_BLOCK_STATUS
/** Build the status payload used by the CLI, MCP and doctor surfaces. */
export function buildIntegrationsStatus(
  root: string,
  config: MyGraceConfig,
  env: NodeJS.ProcessEnv = process.env
): IntegrationsData {
  return {
    killSwitch: isKillSwitchOn(env),
    root,
    octocode: resolveIntegration("octocode", config, root, env),
    archify: resolveIntegration("archify", config, root, env),
    modernWebGuidance: resolveIntegration("modern-web-guidance", config, root, env),
    trendradar: resolveTrendRadarIntegration(config, root, env),
    agentReach: resolveIntegration("agentReach", config, root, env),
    codebaseMemory: resolveIntegration("codebaseMemory", config, root, env),
  };
}

/** ADR-3 findings for the status payload (info by default, warning when required). */
export function integrationFindings(data: IntegrationsData): Finding[] {
  const findings: Finding[] = [];
  for (const entry of [data.octocode, data.archify, data.modernWebGuidance, data.trendradar, data.agentReach, data.codebaseMemory] as const) {
    if (!entry.enabled) continue;
    if (!entry.available) {
      findings.push(
        finding(entry.required ? "warning" : "info", INTEGRATION_FINDING_CODES.unavailable, `${entry.id} is not available.`, {
          hint: entry.hint ?? undefined,
        })
      );
      continue;
    }
    if (!entry.supported) {
      findings.push(
        finding(
          "warning",
          INTEGRATION_FINDING_CODES.unsupportedVersion,
          `${entry.id} ${entry.version ?? "(unknown version)"} is outside the tested range ${entry.expectedRange}.`,
          { hint: entry.hint ?? undefined }
        )
      );
    }
  }
  return findings;
}

function describeEntry(entry: IntegrationStatus): string {
  if (!entry.enabled) return `disabled${entry.hint === null ? "" : ` (${entry.hint})`}`;
  if (entry.id === "trendradar") {
    if (!entry.available) return `not configured — ${entry.hint ?? "no hint"}`;
    const app = entry.version ?? "(version unknown)";
    const mcp = entry.mcpVersion ?? "(mcp unknown)";
    const mode = entry.transport === "http" ? `HTTP ${entry.url ?? ""}` : `stdio ${entry.bin ?? ""}`;
    return `${app} / MCP ${mcp} (${mode}) — ${entry.supported ? "supported" : `UNSUPPORTED (expected ${entry.expectedRange} / ${entry.mcpExpectedRange ?? "?"})`}${entry.error === null ? "" : ` — ${entry.error}`}`;
  }
  if (!entry.available) return `not found — ${entry.hint ?? "no hint"}`;
  const version = entry.version ?? "(version unknown)";
  const source = entry.runner === "npx" ? "npx cache" : entry.source === null ? "unknown" : entry.source;
  const supported = entry.supported ? "supported" : `UNSUPPORTED (expected ${entry.expectedRange})`;
  return `${version} (${source}) — ${supported}`;
}

/** `mygrace integrations status [--path] [--format text|json]` — advisory, exit 0. */
export const integrationsCommand = defineCommand({
  meta: {
    name: "integrations",
    description:
      "Detect optional external tools (Octocode, Archify, Modern Web Guidance, TrendRadar, Agent-Reach, Codebase Memory), check tested version ranges and print actionable hints (text or json; never fails the core gates)",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root (optional; defaults to the nearest MyGRACE project)" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    await runCommandOutcome<IntegrationsData>(format, { command: "integrations" }, () => {
      const input = typeof args.path === "string" ? args.path : ".";
      const root = tryFindProjectRoot(input) ?? resolve(input);
      const loaded = tryLoadConfig(root);
      if (!loaded.ok) throw loaded.error;
      const data = buildIntegrationsStatus(root, loaded.result.config);
      const findings = integrationFindings(data);
      const envelope = createEnvelope({
        data,
        findings,
        meta: { command: "integrations", root },
      });
      // Advisory surface: findings are reported, but status never fails a build.
      envelope.exitCode = EXIT.OK;
      const lines = [
        "MyGRACE integrations",
        "====================",
        `Project:     ${root}`,
        `Kill switch: ${data.killSwitch ? "ON (all integrations disabled)" : "off"}`,
        "",
        `octocode  ${describeEntry(data.octocode)}`,
        `archify   ${describeEntry(data.archify)}`,
        `modern-web-guidance  ${describeEntry(data.modernWebGuidance)}`,
        `trendradar  ${describeEntry(data.trendradar)}`,
        `agentReach  ${describeEntry(data.agentReach)}`,
        `codebaseMemory  ${describeEntry(data.codebaseMemory)}`,
      ];
      if (findings.length > 0) {
        lines.push("");
        for (const item of findings) {
          lines.push(`${item.severity === "error" ? "✗" : item.severity === "warning" ? "⚠" : "ⓘ"} [${item.code}] ${item.message}`);
          if (item.hint !== undefined) lines.push(`    → ${item.hint}`);
        }
      }
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
    });
  },
});
// END_BLOCK_STATUS
