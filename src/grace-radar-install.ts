#!/usr/bin/env bun
/**
 * MyGRACE — managed external TrendRadar installer (ADR-18, v4.20.0).
 *
 * TrendRadar remains a separately installed GPL-3.0 application: this module
 * never vendors its code. `mygrace radar install/update/uninstall` explicitly
 * fetches pinned compatible tags from the official repository into a managed
 * user directory, verifies the version files, runs `uv sync` there, preserves
 * user `config/` and `output/`, and keeps the previous install as a backup.
 * Normal `radar` queries and MCP `mygrace_radar` remain read-only and never
 * download or update anything.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Managed external TrendRadar installation: compatible-tag discovery, official tarball download, verified staging install, config/output preservation, atomic swap/backup, update check, uninstall.
//   SCOPE: Explicit CLI operations only (install/update/uninstall/check); network via official GitHub repo; no action on read-only queries; no code vendored into MyGRACE.
//   DEPENDS: grace-config, grace-integrations (version helpers, executable lookup), grace-errors, node:fs, node:path, node:child_process
//   LINKS: ROADMAP.md (ADR-18), docs/adr/ADR-18-trendradar-external-integration.md
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   RADAR_REPO/RADAR_TAGS_URL/RADAR_RAW_BASE/RADAR_ARCHIVE_BASE — official source endpoints
//   RADAR_STATE_FILE/RADAR_PRESERVED_DIRS/RADAR_MANAGED_ACTIONS — managed layout + explicit actions
//   RadarInstallState/RadarRelease/RadarUpdateCheck         — stable data shapes
//   readRadarInstallState()                                 — parse state.json defensively (null when not managed)
//   normalizeRadarTag()/selectRadarRelease()                — tag normalization + latest compatible tested tag
//   checkRadarUpdates()                                      — installed vs latest compatible (network; no writes)
//   installRadar()/updateRadar()/uninstallRadar()            — explicit managed lifecycle
//   defaultRunUv()/extractTarGz()                            — uv sync and safe tar extraction (injectable for tests)
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v4.20.0 (ADR-18) — managed install/update/uninstall with pinned compatible tags,
//   version-file verification, config/output preservation, atomic swap + backup,
//   update --check and status --check-updates; read-only queries stay offline.
//   Security audit — reject non-regular archive entries (symlinks/hardlinks/
//   devices/FIFOs) and verify extracted staging paths stay contained.
// END_CHANGE_SUMMARY

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { MyGraceConfig } from "./grace-config";
import { resolveRadarInstallDir } from "./grace-config";
import { EXIT, MyGraceError, UsageError } from "./grace-errors";
import { findExecutableOnPath, parseVersionText, versionSatisfies } from "./grace-integrations";

// START_BLOCK_CONTANTS
export const RADAR_REPO = "sansan0/TrendRadar";
export const RADAR_TAGS_URL = "https://api.github.com/repos/sansan0/TrendRadar/tags?per_page=100";
export const RADAR_RAW_BASE = "https://raw.githubusercontent.com/sansan0/TrendRadar";
export const RADAR_ARCHIVE_BASE = "https://codeload.github.com/sansan0/TrendRadar/tar.gz/refs/tags";
export const RADAR_STATE_FILE = "state.json";
export const RADAR_PRESERVED_DIRS = ["config", "output"] as const;
export const RADAR_PRESERVED_FILES = [".env"] as const;
export const RADAR_MANAGED_ACTIONS = ["install", "update", "uninstall"] as const;
export type RadarManagedAction = (typeof RADAR_MANAGED_ACTIONS)[number];
const NETWORK_TIMEOUT_MS = 120_000;
const ARCHIVE_TIMEOUT_MS = 600_000;
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;
const UV_TIMEOUT_MS = 600_000;
const STATE_SCHEMA_VERSION = 1;
// END_BLOCK_CONTANTS

// START_BLOCK_TYPES
export interface RadarInstallState {
  schemaVersion: number;
  tag: string;
  version: string;
  mcpVersion: string;
  commit: string | null;
  source: string;
  installedAt: string;
  installedBy: string;
}

export interface RadarRelease {
  tag: string;
  version: string;
  mcpVersion: string;
  commit: string | null;
}

export interface RadarUpdateCheck {
  installDir: string;
  installed: Pick<RadarInstallState, "tag" | "version" | "mcpVersion" | "installedAt"> | null;
  latest: RadarRelease | null;
  updateAvailable: boolean;
}

export interface RadarInstallResult {
  action: "install" | "update" | "uninstall";
  installDir: string;
  changed: boolean;
  tag: string | null;
  version: string | null;
  mcpVersion: string | null;
  previousVersion: string | null;
  backup: string | null;
  message: string;
  source: string;
}

export interface RadarUpdateResult extends RadarInstallResult {
  check: boolean;
  updateAvailable: boolean;
  latestTag: string;
  latestVersion: string;
  latestMcpVersion: string;
}

export interface FetchResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<FetchResponse>;

/** Injectable side effects so install logic is testable without network/uv/tar. */
export interface RadarInstallDeps {
  fetchImpl?: FetchLike;
  extractArchive?: (archivePath: string, destDir: string) => void;
  runUv?: (stagingDir: string) => void;
  now?: () => Date;
}

export interface RadarInstallOptions {
  root: string;
  config: MyGraceConfig;
  env?: NodeJS.ProcessEnv;
  version?: string;
  force?: boolean;
  deps?: RadarInstallDeps;
}

export interface RadarUpdateOptions extends RadarInstallOptions {
  check?: boolean;
}

interface TagInfo {
  tag: string;
  commit: string | null;
}
// END_BLOCK_TYPES

// START_BLOCK_HELPERS
function fail(code: string, message: string, options: { exitCode?: number; hint?: string } = {}): never {
  throw new MyGraceError(code, message, {
    exitCode: (options.exitCode ?? EXIT.FINDINGS) as 1 | 2 | 3,
    ...(options.hint === undefined ? {} : { hint: options.hint }),
  });
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function safeInstallDir(options: RadarInstallOptions): string {
  const env = options.env ?? process.env;
  const dir = resolve(resolveRadarInstallDir(options.config, options.root, env));
  if (dir === resolve(dirname(dir))) {
    fail("RADAR_INSTALL_DIR_UNSAFE", `Refusing to use the filesystem root as the TrendRadar install directory: ${dir}`, {
      exitCode: EXIT.USAGE,
      hint: "Set integrations.trendradar.installDir (or MYGRACE_TRENDRADAR_INSTALL_DIR) to a dedicated folder.",
    });
  }
  if (dir === resolve(options.root)) {
    fail("RADAR_INSTALL_DIR_UNSAFE", `Refusing to install TrendRadar into the project root: ${dir}`, {
      exitCode: EXIT.USAGE,
      hint: "Choose a dedicated folder such as ~/.mygrace/integrations/trendradar.",
    });
  }
  return dir;
}

function validateState(value: unknown): RadarInstallState | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== STATE_SCHEMA_VERSION) return null;
  for (const key of ["tag", "version", "mcpVersion", "source", "installedAt", "installedBy"] as const) {
    if (typeof record[key] !== "string" || (record[key] as string).trim() === "") return null;
  }
  if (record.commit !== null && record.commit !== undefined && typeof record.commit !== "string") return null;
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    tag: record.tag as string,
    version: record.version as string,
    mcpVersion: record.mcpVersion as string,
    commit: typeof record.commit === "string" ? record.commit : null,
    source: record.source as string,
    installedAt: record.installedAt as string,
    installedBy: record.installedBy as string,
  };
}

/** Read state.json from a managed install; null when the directory is not managed. */
export function readRadarInstallState(installDir: string): RadarInstallState | null {
  const statePath = join(installDir, RADAR_STATE_FILE);
  if (!existsSync(statePath)) return null;
  try {
    return validateState(JSON.parse(readFileSync(statePath, "utf-8")) as unknown);
  } catch {
    return null;
  }
}

function assertManagedDir(installDir: string): RadarInstallState | null {
  if (!existsSync(installDir)) return null;
  if (!isDirectory(installDir)) {
    fail("RADAR_INSTALL_UNMANAGED", `TrendRadar install path is not a directory: ${installDir}`, {
      exitCode: EXIT.USAGE,
      hint: "Set integrations.trendradar.installDir to a dedicated folder.",
    });
  }
  const state = readRadarInstallState(installDir);
  if (state === null) {
    fail("RADAR_INSTALL_UNMANAGED", `Refusing to touch a non-managed directory: ${installDir}`, {
      exitCode: EXIT.USAGE,
      hint: "Pick an empty/new folder via integrations.trendradar.installDir or MYGRACE_TRENDRADAR_INSTALL_DIR; MyGRACE only replaces installs it manages (state.json present).",
    });
  }
  return state;
}

function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  timer.unref?.();
  return controller.signal;
}

function defaultFetch(url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }): Promise<Response> {
  return fetch(url, init);
}

function networkFail(label: string, detail: string, status?: number): never {
  fail("RADAR_INSTALL_NETWORK", `${label} failed${status === undefined ? "" : ` (HTTP ${status})`}: ${detail}`, {
    hint: "Check network access to api.github.com / raw.githubusercontent.com / codeload.github.com and retry; no local changes were made.",
  });
}

async function fetchBytes(
  url: string,
  fetchImpl: FetchLike,
  label: string,
  maxBytes: number,
  timeoutMs: number
): Promise<Uint8Array> {
  let response: FetchResponse;
  try {
    response = await fetchImpl(url, {
      headers: { "User-Agent": "mygrace-radar-installer", Accept: "*/*" },
      signal: timeoutSignal(timeoutMs),
    });
  } catch (error) {
    networkFail(label, error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) networkFail(label, response.statusText ?? "request failed", response.status);
  try {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      fail("RADAR_INSTALL_ARCHIVE", `${label} exceeded ${maxBytes} bytes; refusing to download.`, {
        hint: "The upstream archive is unexpectedly large; verify the repository and retry.",
      });
    }
    return new Uint8Array(buffer);
  } catch (error) {
    if (error instanceof MyGraceError) throw error;
    networkFail(label, error instanceof Error ? error.message : String(error));
  }
}

async function fetchText(url: string, fetchImpl: FetchLike, label: string): Promise<string> {
  const bytes = await fetchBytes(url, fetchImpl, label, MAX_METADATA_BYTES, NETWORK_TIMEOUT_MS);
  return new TextDecoder().decode(bytes).trim();
}

function versionTuple(version: string): readonly [number, number, number] | null {
  return parseVersionText(version);
}

function compareVersions(left: string, right: string): number {
  const a = versionTuple(left);
  const b = versionTuple(right);
  if (a === null || b === null) return left.localeCompare(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return (a[index] ?? 0) < (b[index] ?? 0) ? -1 : 1;
  }
  return 0;
}

/** Normalize `6.12.0`/`v6.12.0` to a tag-like string; rejects unsafe or non-semver input. */
export function normalizeRadarTag(input: string): string {
  const raw = input.trim().replace(/^refs\/tags\//u, "");
  const tag = /^v\d+\.\d+\.\d+$/u.test(raw) ? raw : `v${raw}`;
  if (!/^v\d+\.\d+\.\d+$/u.test(tag)) {
    throw new UsageError(`TrendRadar version/tag must look like 6.12.0 or v6.12.0 (got "${input}").`);
  }
  return tag;
}

async function fetchTags(deps: RadarInstallDeps): Promise<TagInfo[]> {
  const fetchImpl = deps.fetchImpl ?? defaultFetch;
  const text = await fetchText(RADAR_TAGS_URL, fetchImpl, "GitHub tags lookup");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    fail("RADAR_INSTALL_NETWORK", "GitHub tags response was not valid JSON.", {
      hint: "Retry later or check network/proxy access to api.github.com.",
    });
  }
  if (!Array.isArray(parsed)) {
    fail("RADAR_INSTALL_NETWORK", "GitHub tags response was not a list.", {
      hint: "Retry later or check network/proxy access to api.github.com.",
    });
  }
  const tags = new Map<string, TagInfo>();
  for (const item of parsed) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name : "";
    if (!/^v\d+\.\d+\.\d+$/u.test(name)) continue;
    const commitObj = record.commit;
    const commit = commitObj !== null && typeof commitObj === "object" && !Array.isArray(commitObj)
      ? (commitObj as Record<string, unknown>).sha
      : null;
    tags.set(name, { tag: name, commit: typeof commit === "string" ? commit : null });
  }
  return [...tags.values()].sort((a, b) => compareVersions(b.tag.slice(1), a.tag.slice(1)));
}

async function fetchReleaseFiles(tag: string, deps: RadarInstallDeps): Promise<{ version: string; mcpVersion: string }> {
  const fetchImpl = deps.fetchImpl ?? defaultFetch;
  const base = `${RADAR_RAW_BASE}/${encodeURIComponent(tag)}`;
  const versionText = await fetchText(`${base}/version`, fetchImpl, `TrendRadar ${tag} version`);
  const mcpText = await fetchText(`${base}/version_mcp`, fetchImpl, `TrendRadar ${tag} version_mcp`);
  const version = parseVersionText(versionText);
  const mcpVersion = parseVersionText(mcpText);
  if (version === null || mcpVersion === null) {
    fail("RADAR_INSTALL_ARCHIVE", `TrendRadar ${tag} has unreadable version files (version="${versionText}", version_mcp="${mcpText}").`, {
      hint: "Pick a tested tag from the official sansan0/TrendRadar repository or update MyGRACE after reviewing the upstream release.",
    });
  }
  return { version: version.join("."), mcpVersion: mcpVersion.join(".") };
}

/**
 * Choose the newest tag whose `version`/`version_mcp` files satisfy the
 * configured tested ranges. Explicit `version` must name an existing tag and
 * also satisfy the tested ranges (newer untested versions are never installed
 * silently).
 */
export async function selectRadarRelease(
  config: MyGraceConfig,
  options: { version?: string; deps?: RadarInstallDeps } = {}
): Promise<RadarRelease> {
  const deps = options.deps ?? {};
  const settings = config.integrations.trendradar;
  // Validate an explicit version before any network access: invalid input is
  // a usage error regardless of connectivity/rate limits (macOS CI exposed this).
  const requested = options.version === undefined ? null : normalizeRadarTag(options.version);
  const tags = await fetchTags(deps);
  if (tags.length === 0) {
    fail("RADAR_INSTALL_NETWORK", "No semver tags were found for TrendRadar.", {
      hint: "Check the upstream repository, or install a specific version with `mygrace radar install --version <tag>`.",
    });
  }
  const candidates = requested === null ? tags : tags.filter((item) => item.tag === requested);
  if (candidates.length === 0) {
    fail("RADAR_VERSION_NOT_FOUND", `TrendRadar tag ${requested ?? "(requested)"} was not found.`, {
      exitCode: EXIT.USAGE,
      hint: `Available tags: ${tags.map((item) => item.tag).join(", ")}.`,
    });
  }
  for (const candidate of candidates) {
    const files = await fetchReleaseFiles(candidate.tag, deps);
    const appSupported = versionSatisfies(versionTuple(files.version), settings.versionRange);
    const mcpSupported = versionSatisfies(versionTuple(files.mcpVersion), settings.mcpVersionRange);
    if (appSupported && mcpSupported) {
      return { tag: candidate.tag, version: files.version, mcpVersion: files.mcpVersion, commit: candidate.commit };
    }
    if (requested !== null) {
      fail(
        "RADAR_VERSION_UNSUPPORTED",
        `TrendRadar ${candidate.tag} is ${files.version} / MCP ${files.mcpVersion}, outside the tested ranges ${settings.versionRange} / ${settings.mcpVersionRange}.`,
        {
          exitCode: EXIT.USAGE,
          hint: "Only tested versions are installed automatically. Update MyGRACE's tested ranges after reviewing and testing the new TrendRadar release, or adjust integrations.trendradar ranges deliberately.",
        }
      );
    }
  }
  fail(
    "RADAR_NO_COMPATIBLE_VERSION",
    `No TrendRadar tag satisfies the tested ranges ${settings.versionRange} / ${settings.mcpVersionRange}.`,
    {
      hint: "Review and test a newer TrendRadar release, then update the configured version ranges in MyGRACE; no files were changed.",
    }
  );
}

function findUvExecutable(env: NodeJS.ProcessEnv): string | null {
  const configured = env.MYGRACE_TRENDRADAR_UV?.trim();
  return configured !== undefined && configured !== ""
    ? (existsSync(configured) ? configured : findExecutableOnPath(configured, env))
    : findExecutableOnPath("uv", env);
}

function requireUv(env: NodeJS.ProcessEnv): string {
  const uv = findUvExecutable(env);
  if (uv === null) {
    fail("RADAR_INSTALL_UV", "`uv` was not found; TrendRadar Python dependencies cannot be installed.", {
      exitCode: EXIT.USAGE,
      hint: "Install uv (https://docs.astral.sh/uv/) and retry `mygrace radar install`; or set MYGRACE_TRENDRADAR_UV to its executable path.",
    });
  }
  return uv;
}

function defaultRunUv(stagingDir: string, env: NodeJS.ProcessEnv): void {
  const uv = requireUv(env);
  const result = spawnSync(uv, ["sync"], {
    cwd: stagingDir,
    encoding: "utf-8",
    timeout: UV_TIMEOUT_MS,
    shell: false,
    env: { ...process.env, ...env },
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    const timedOut = result.error.message.includes("ETIMEDOUT") || result.error.message.toLowerCase().includes("timed out");
    fail("RADAR_INSTALL_UV", timedOut ? `uv sync exceeded ${UV_TIMEOUT_MS} ms.` : `uv sync failed to start: ${result.error.message}`, {
      hint: "Check uv installation/network access and retry; the previous TrendRadar install (if any) was left untouched.",
    });
  }
  if (result.status !== 0) {
    const tail = `${result.stderr ?? ""}\n${result.stdout ?? ""}`.trim().split(/\r?\n/u).slice(-4).join(" | ");
    fail("RADAR_INSTALL_UV", `uv sync exited ${String(result.status)}${tail === "" ? "" : `: ${tail.slice(0, 500)}`}`, {
      hint: "Check uv/PyPI network access and the TrendRadar pyproject; the previous install (if any) was left untouched.",
    });
  }
}

function isContainedPath(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Refuse symlinks, hard-linked files and special files in an extracted tree,
 * and verify every entry resolves inside `stagingDir` before anything reads or
 * writes through the staging paths.
 */
function assertStagingTreeSafe(stagingDir: string): void {
  const root = resolve(stagingDir);
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch (error) {
    fail("RADAR_INSTALL_ARCHIVE", `Cannot verify extracted TrendRadar staging directory: ${error instanceof Error ? error.message : String(error)}`, {
      hint: "Ensure `tar` is available and retry; no existing install was modified.",
    });
  }
  const pending = [realRoot];
  while (pending.length > 0) {
    const dir = pending.pop() as string;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch (error) {
      fail("RADAR_INSTALL_ARCHIVE", `Cannot inspect extracted TrendRadar archive: ${error instanceof Error ? error.message : String(error)}`, {
        hint: "The downloaded archive could not be verified; no files were installed.",
      });
    }
    for (const name of names) {
      const entry = join(dir, name);
      let info: Stats;
      try {
        info = lstatSync(entry);
      } catch (error) {
        fail("RADAR_INSTALL_ARCHIVE", `Cannot inspect extracted TrendRadar archive entry "${name}": ${error instanceof Error ? error.message : String(error)}`, {
          hint: "The downloaded archive could not be verified; no files were installed.",
        });
      }
      const displayPath = relative(root, entry);
      if (info.isSymbolicLink()) {
        fail("RADAR_INSTALL_ARCHIVE", `Refusing to install extracted symlink "${displayPath}" from the TrendRadar archive.`, {
          hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
        });
      }
      if (!info.isDirectory() && !info.isFile()) {
        fail("RADAR_INSTALL_ARCHIVE", `Refusing to install extracted special file "${displayPath}" from the TrendRadar archive.`, {
          hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
        });
      }
      if (info.isFile() && info.nlink > 1) {
        fail("RADAR_INSTALL_ARCHIVE", `Refusing to install hard-linked file "${displayPath}" from the TrendRadar archive.`, {
          hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
        });
      }
      let realEntry: string;
      try {
        realEntry = realpathSync(entry);
      } catch (error) {
        fail("RADAR_INSTALL_ARCHIVE", `Cannot resolve extracted TrendRadar path "${displayPath}": ${error instanceof Error ? error.message : String(error)}`, {
          hint: "The downloaded archive could not be verified; no files were installed.",
        });
      }
      if (!isContainedPath(realRoot, realEntry)) {
        fail("RADAR_INSTALL_ARCHIVE", `Refusing to install extracted path "${displayPath}" because it resolves outside the staging directory.`, {
          hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
        });
      }
      if (info.isDirectory()) pending.push(realEntry);
    }
  }
}

/** Validate tar entries and extract with strip-components=1 (no shell). */
export function extractTarGz(archivePath: string, destDir: string): void {
  const listed = spawnSync("tar", ["-tzf", archivePath], {
    encoding: "utf-8",
    timeout: ARCHIVE_TIMEOUT_MS,
    shell: false,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (listed.error !== undefined || listed.status !== 0) {
    fail("RADAR_INSTALL_ARCHIVE", `Cannot inspect TrendRadar archive: ${listed.error?.message ?? listed.stderr?.trim() ?? "tar failed"}`, {
      hint: "Ensure `tar` is available and retry; no existing install was modified.",
    });
  }
  for (const line of (listed.stdout ?? "").split(/\r?\n/u)) {
    const entry = line.trim();
    if (entry === "") continue;
    const segments = entry.split(/[\\/]/u);
    if (
      entry.startsWith("/") ||
      entry.startsWith("\\") ||
      /^[A-Za-z]:/u.test(entry) ||
      segments.some((segment) => segment === "..")
    ) {
      fail("RADAR_INSTALL_ARCHIVE", `Refusing to extract unsafe archive entry "${entry}".`, {
        hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
      });
    }
  }
  const verbose = spawnSync("tar", ["-tvzf", archivePath], {
    encoding: "utf-8",
    timeout: ARCHIVE_TIMEOUT_MS,
    shell: false,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (verbose.error !== undefined || verbose.status !== 0) {
    fail("RADAR_INSTALL_ARCHIVE", `Cannot inspect TrendRadar archive entry types: ${verbose.error?.message ?? verbose.stderr?.trim() ?? "tar failed"}`, {
      hint: "Ensure `tar` is available and retry; no existing install was modified.",
    });
  }
  for (const line of (verbose.stdout ?? "").split(/\r?\n/u)) {
    const record = line.replace(/\r$/u, "");
    if (record.trim() === "") continue;
    const type = record[0] ?? "";
    if (type !== "-" && type !== "d") {
      fail("RADAR_INSTALL_ARCHIVE", `Refusing to extract non-regular TrendRadar archive entry "${record.slice(0, 200)}" (symlinks, hardlinks, devices and FIFOs are not allowed).`, {
        hint: "The downloaded archive is not a normal TrendRadar tag tarball; no files were installed.",
      });
    }
  }
  mkdirSync(destDir, { recursive: true });
  const extracted = spawnSync("tar", ["-xzf", archivePath, "-C", destDir, "--strip-components=1"], {
    encoding: "utf-8",
    timeout: ARCHIVE_TIMEOUT_MS,
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (extracted.error !== undefined || extracted.status !== 0) {
    fail("RADAR_INSTALL_ARCHIVE", `Cannot extract TrendRadar archive: ${extracted.error?.message ?? extracted.stderr?.trim() ?? "tar failed"}`, {
      hint: "Ensure `tar` is available and retry; no existing install was modified.",
    });
  }
  assertStagingTreeSafe(destDir);
}

function copyPreserved(installDir: string, stagingDir: string): void {
  for (const name of RADAR_PRESERVED_DIRS) {
    const source = join(installDir, name);
    if (existsSync(source)) cpSync(source, join(stagingDir, name), { recursive: true, force: true });
  }
  for (const name of RADAR_PRESERVED_FILES) {
    const source = join(installDir, name);
    if (existsSync(source)) cpSync(source, join(stagingDir, name), { force: true });
  }
}

function assertStagedVersion(stagingDir: string, release: RadarRelease): void {
  const versionFile = join(stagingDir, "version");
  const mcpFile = join(stagingDir, "version_mcp");
  if (!existsSync(versionFile) || !existsSync(mcpFile) || !isDirectory(join(stagingDir, "mcp_server"))) {
    fail("RADAR_INSTALL_ARCHIVE", `Downloaded TrendRadar ${release.tag} does not look like a complete release (version/version_mcp/mcp_server missing).`, {
      hint: "Verify the upstream tag; no existing install was modified.",
    });
  }
  const version = parseVersionText(readFileSync(versionFile, "utf-8"));
  const mcpVersion = parseVersionText(readFileSync(mcpFile, "utf-8"));
  if (version === null || mcpVersion === null || version.join(".") !== release.version || mcpVersion.join(".") !== release.mcpVersion) {
    fail("RADAR_INSTALL_ARCHIVE", `Downloaded TrendRadar ${release.tag} version files do not match ${release.version}/${release.mcpVersion}.`, {
      hint: "The archive may not match the tag; retry or choose another tested tag.",
    });
  }
}

async function performInstall(
  options: RadarInstallOptions,
  action: "install" | "update",
  release: RadarRelease,
  previous: RadarInstallState | null
): Promise<RadarInstallResult> {
  const env = options.env ?? process.env;
  const installDir = safeInstallDir(options);
  const deps = options.deps ?? {};
  const fetchImpl = deps.fetchImpl ?? defaultFetch;
  if (deps.runUv === undefined) {
    // Fail before downloading when the dependency tool is obviously absent.
    requireUv(env);
  }
  const parent = dirname(installDir);
  mkdirSync(parent, { recursive: true });
  const stamp = `${String((deps.now ?? (() => new Date()))().getTime())}-${String(process.pid)}`;
  const stagingDir = join(parent, `.trendradar-staging-${stamp}`);
  const archivePath = join(parent, `.trendradar-${release.tag.replace(/[^A-Za-z0-9._-]/gu, "_")}-${stamp}.tgz`);
  let backup: string | null = null;
  try {
    const bytes = await fetchBytes(
      `${RADAR_ARCHIVE_BASE}/${encodeURIComponent(release.tag)}`,
      fetchImpl,
      `TrendRadar ${release.tag} archive`,
      MAX_ARCHIVE_BYTES,
      ARCHIVE_TIMEOUT_MS
    );
    writeFileSync(archivePath, bytes);
    const extract = deps.extractArchive ?? extractTarGz;
    extract(archivePath, stagingDir);
    assertStagingTreeSafe(stagingDir);
    assertStagedVersion(stagingDir, release);
    if (previous !== null) copyPreserved(installDir, stagingDir);
    const runUv = deps.runUv ?? ((dir: string) => defaultRunUv(dir, env));
    runUv(stagingDir);
    const installedAt = (deps.now ?? (() => new Date()))().toISOString();
    const state: RadarInstallState = {
      schemaVersion: STATE_SCHEMA_VERSION,
      tag: release.tag,
      version: release.version,
      mcpVersion: release.mcpVersion,
      commit: release.commit,
      source: `https://github.com/${RADAR_REPO}`,
      installedAt,
      installedBy: `mygrace radar ${action}`,
    };
    writeFileSync(join(stagingDir, RADAR_STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
    if (existsSync(installDir)) {
      backup = join(parent, `.trendradar-backup-${previous?.tag ?? "old"}-${stamp}`);
      renameSync(installDir, backup);
    }
    try {
      renameSync(stagingDir, installDir);
    } catch (error) {
      if (backup !== null && existsSync(backup) && !existsSync(installDir)) {
        try {
          renameSync(backup, installDir);
        } catch {
          // best effort restore
        }
      }
      throw error;
    }
    return {
      action,
      installDir,
      changed: true,
      tag: release.tag,
      version: release.version,
      mcpVersion: release.mcpVersion,
      previousVersion: previous?.version ?? null,
      backup,
      message: action === "install"
        ? `Installed TrendRadar ${release.version} (MCP ${release.mcpVersion}) into ${installDir}`
        : `Updated TrendRadar ${previous?.version ?? "?"} → ${release.version} (MCP ${release.mcpVersion}) in ${installDir}`,
      source: `https://github.com/${RADAR_REPO}`,
    };
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true });
    if (backup !== null && existsSync(backup) && !existsSync(installDir)) {
      try {
        renameSync(backup, installDir);
      } catch {
        // best effort restore
      }
    }
    if (error instanceof MyGraceError) throw error;
    fail("RADAR_INSTALL_FAILED", `TrendRadar ${action} failed: ${error instanceof Error ? error.message : String(error)}`, {
      hint: "The previous install (if any) was left in place. Check network/uv/tar and retry.",
    });
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(archivePath, { force: true });
  }
}

export async function installRadar(options: RadarInstallOptions): Promise<RadarInstallResult> {
  const installDir = safeInstallDir(options);
  const existing = assertManagedDir(installDir);
  if (existing !== null && options.force !== true) {
    fail("RADAR_ALREADY_INSTALLED", `TrendRadar ${existing.version} is already installed at ${installDir}.`, {
      exitCode: EXIT.USAGE,
      hint: "Run `mygrace radar update` to move to the latest tested version, or `mygrace radar install --force` to reinstall.",
    });
  }
  const release = await selectRadarRelease(options.config, { version: options.version, deps: options.deps });
  return performInstall(options, "install", release, existing);
}

export async function updateRadar(options: RadarUpdateOptions): Promise<RadarUpdateResult> {
  const installDir = safeInstallDir(options);
  const existing = assertManagedDir(installDir);
  if (existing === null) {
    fail("RADAR_NOT_INSTALLED", `TrendRadar is not installed at ${installDir}.`, {
      exitCode: EXIT.USAGE,
      hint: "Run `mygrace radar install` first.",
    });
  }
  const release = await selectRadarRelease(options.config, { version: options.version, deps: options.deps });
  const updateAvailable = existing.tag !== release.tag || existing.version !== release.version || existing.mcpVersion !== release.mcpVersion;
  if (options.check === true) {
    return {
      action: "update",
      check: true,
      installDir,
      changed: false,
      tag: existing.tag,
      version: existing.version,
      mcpVersion: existing.mcpVersion,
      previousVersion: existing.version,
      backup: null,
      message: updateAvailable
        ? `Update available: ${existing.version} → ${release.version} (${release.tag})`
        : `TrendRadar ${existing.version} is up to date (latest tested ${release.tag}).`,
      source: `https://github.com/${RADAR_REPO}`,
      updateAvailable,
      latestTag: release.tag,
      latestVersion: release.version,
      latestMcpVersion: release.mcpVersion,
    };
  }
  if (!updateAvailable) {
    return {
      action: "update",
      check: false,
      installDir,
      changed: false,
      tag: existing.tag,
      version: existing.version,
      mcpVersion: existing.mcpVersion,
      previousVersion: existing.version,
      backup: null,
      message: `TrendRadar ${existing.version} is already up to date (latest tested ${release.tag}).`,
      source: `https://github.com/${RADAR_REPO}`,
      updateAvailable: false,
      latestTag: release.tag,
      latestVersion: release.version,
      latestMcpVersion: release.mcpVersion,
    };
  }
  const result = await performInstall(options, "update", release, existing);
  return {
    ...result,
    check: false,
    updateAvailable: true,
    latestTag: release.tag,
    latestVersion: release.version,
    latestMcpVersion: release.mcpVersion,
  };
}

export function uninstallRadar(options: { root: string; config: MyGraceConfig; env?: NodeJS.ProcessEnv }): RadarInstallResult {
  const installDir = safeInstallDir({ ...options });
  if (!existsSync(installDir)) {
    return {
      action: "uninstall",
      installDir,
      changed: false,
      tag: null,
      version: null,
      mcpVersion: null,
      previousVersion: null,
      backup: null,
      message: `No managed TrendRadar install found at ${installDir}.`,
      source: `https://github.com/${RADAR_REPO}`,
    };
  }
  const existing = assertManagedDir(installDir);
  if (existing === null) {
    fail("RADAR_NOT_INSTALLED", `TrendRadar is not installed at ${installDir}.`, {
      exitCode: EXIT.USAGE,
      hint: "Nothing to uninstall.",
    });
  }
  rmSync(installDir, { recursive: true, force: true });
  return {
    action: "uninstall",
    installDir,
    changed: true,
    tag: null,
    version: null,
    mcpVersion: null,
    previousVersion: existing.version,
    backup: null,
    message: `Removed managed TrendRadar ${existing.version} from ${installDir}.`,
    source: `https://github.com/${RADAR_REPO}`,
  };
}

/** Read-only update check used by `update --check` and `status --check-updates`. */
export async function checkRadarUpdates(
  options: { root: string; config: MyGraceConfig; env?: NodeJS.ProcessEnv; deps?: RadarInstallDeps; version?: string }
): Promise<RadarUpdateCheck> {
  const installDir = safeInstallDir({ ...options });
  const dirExists = existsSync(installDir);
  const state = dirExists ? readRadarInstallState(installDir) : null;
  if (dirExists && state === null) {
    fail("RADAR_INSTALL_UNMANAGED", `TrendRadar install directory is not managed: ${installDir}`, {
      exitCode: EXIT.USAGE,
      hint: "Set integrations.trendradar.installDir to a dedicated managed folder.",
    });
  }
  const release = await selectRadarRelease(options.config, { version: options.version, deps: options.deps });
  return {
    installDir,
    installed: state === null ? null : { tag: state.tag, version: state.version, mcpVersion: state.mcpVersion, installedAt: state.installedAt },
    latest: release,
    updateAvailable: state === null || state.tag !== release.tag || state.version !== release.version || state.mcpVersion !== release.mcpVersion,
  };
}

/** Best-effort helper for `status --check-updates` (never throws; returns error text). */
export async function checkRadarUpdatesSafe(options: {
  root: string;
  config: MyGraceConfig;
  env?: NodeJS.ProcessEnv;
  deps?: RadarInstallDeps;
}): Promise<RadarUpdateCheck & { error?: string }> {
  try {
    return await checkRadarUpdates(options);
  } catch (error) {
    let installDir = "";
    try {
      installDir = safeInstallDir({ ...options });
    } catch {
      // keep empty path if even the directory cannot be resolved
    }
    return {
      installDir,
      installed: null,
      latest: null,
      updateAvailable: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
// END_BLOCK_HELPERS
