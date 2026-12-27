/**
 * MyGRACE — offline, pinned Archify 3.4.0 companion pack manager (Phase 8).
 *
 * Installs the bundled upstream `archify` + `archify-pr` skills into
 * `$DSH_HOME/skills/`, plus legal metadata and an update-check-disabled wrapper
 * under `$DSH_HOME/archify-pack/`. Extraction is safe (listing validated,
 * SHA-256 pinned, atomic temp+rename), existing unmanaged or differently
 * versioned targets are refused, and uninstall removes only MyGRACE-managed
 * directories. No network access is performed by this module.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Manage the offline pinned Archify 3.4.0 companion pack (archify + archify-pr skills) with archive hash/listing validation, license preservation, markers, update-check-disabled wrapper, dry-run/idempotent install, refusal of unmanaged/wrong-version targets and managed-only uninstall.
//   SCOPE: Writes only $DSH_HOME/skills/archify, $DSH_HOME/skills/archify-pr and $DSH_HOME/archify-pack (plus temporary staging under $DSH_HOME during install); reads the bundled package asset; no network, no update checks.
//   DEPENDS: node:fs, node:path, node:crypto, node:child_process (system tar); no other MyGRACE modules
//   LINKS: docs/modules/M-ARCHIFY-PACK.xml, docs/verification/V-M-ARCHIFY-PACK.xml, packages/archify-pack/ARCHIFY_PIN.json
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   ARCHIFY_PACK_VERSION/ARCHIFY_PACK_COMMIT/ARCHIFY_PACK_ARCHIVE_SHA256/ARCHIFY_PACK_ARCHIVE_NAME — pinned pack identity
//   ArchifyPackAction/ArchifyPackProblem        — action/problem shapes shared with grace-install
//   archifyPackArchivePath()                    — bundled archive path relative to the installed package
//   installArchifyPack()                        — validate archive + install/repair managed skills and metadata (dry-run safe)
//   uninstallArchifyPack()                      — remove only matching managed skills/metadata (dry-run safe)
//   archifyPackStatus()                         — presence/management/version snapshot
//   classifySkillDir()/classifyMetadata()       — managed-state classification from markers/pin
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   Phase 8: added offline pinned Archify 3.4.0 pack lifecycle — SHA-256/tar-listing
//   validation, staged atomic install with per-skill markers, legal metadata and
//   `bin/mygrace-archify.mjs` wrapper (update checks disabled), idempotent reinstall,
//   unmanaged/wrong-version refusal and managed-only uninstall; status helper.
//   Security audit — reject non-regular tar entries (symlinks/hardlinks/devices/
//   FIFOs) via verbose listing and verify extracted staging tree containment.
// END_CHANGE_SUMMARY

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

// START_BLOCK_CONSTANTS
export const ARCHIFY_PACK_VERSION = "3.4.0";
export const ARCHIFY_PACK_COMMIT = "50e924bcff4a9c89feb831b3ba94539e9cd84f72";
export const ARCHIFY_PACK_ARCHIVE_SHA256 = "18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002";
export const ARCHIFY_PACK_ARCHIVE_NAME = "archify-pack-3.4.0.tgz";

const ARCHIFY_UPSTREAM_ZIP_SHA256 = "559015d0ad1e863ad381d6fe42c0b7362a966a5d3ac41b161681603213dfa799";
const ARCHIFY_PACK_DIR = "archify-pack";
const ARCHIFY_MARKER_NAME = ".mygrace-archify-pack.json";
const ARCHIFY_SKILLS = ["archify", "archify-pr"] as const;
const ARCHIFY_METADATA_FILES = [
  "ARCHIFY_PIN.json",
  "LICENSE",
  "LICENSE-MIT",
  "NOTICE",
  "THIRD_PARTY_NOTICES.md",
] as const;
const ARCHIFY_REQUIRED_FILES = [
  ...ARCHIFY_METADATA_FILES,
  "archify/SKILL.md",
  "archify/package.json",
  "archify-pr/SKILL.md",
] as const;
const ARCHIFY_TAR_TIMEOUT_MS = 120_000;

const ARCHIFY_WRAPPER_SOURCE = `#!/usr/bin/env node
// MyGRACE-managed wrapper for the pinned Archify skill CLI.
// Runs the installed skill CLI with Archify update checks disabled.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../skills/archify/bin/archify.mjs", import.meta.url));
const env = {
  ...process.env,
  ARCHIFY_UPDATE_CHECK_DISABLED: "1",
  ARCHIFY_UPDATE_NOTICE_DISABLED: "1",
};
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit", env });
if (result.error) {
  process.stderr.write(\`mygrace-archify: \${result.error.message}\\n\`);
  process.exit(1);
}
if (result.signal) {
  process.kill(process.pid, result.signal);
} else {
  process.exit(result.status ?? 1);
}
`;
// END_BLOCK_CONSTANTS

// START_BLOCK_TYPES
export interface ArchifyPackAction {
  status: "info" | "planned" | "done" | "warning";
  message: string;
}

export interface ArchifyPackProblem {
  code: string;
  message: string;
  hint?: string;
}

type ManagedState = "missing" | "unmanaged" | "version" | "current";

interface ArchifyPackTargets {
  archifySkill: string;
  archifyPrSkill: string;
  metadata: string;
}

interface ArchifyPackStates {
  archifySkill: ManagedState;
  archifyPrSkill: ManagedState;
  metadata: ManagedState;
}
// END_BLOCK_TYPES

// START_BLOCK_VALIDATION
/** Resolve the bundled pack archive path relative to the installed package. */
export function archifyPackArchivePath(): string {
  return join(dirname(import.meta.dirname), "packages", "archify-pack", "assets", ARCHIFY_PACK_ARCHIVE_NAME);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pushProblem(problems: ArchifyPackProblem[], code: string, message: string, hint?: string): void {
  const entry: ArchifyPackProblem = { code, message };
  if (hint !== undefined) entry.hint = hint;
  problems.push(entry);
}

function isExistingDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function readJsonObject(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf-8")) as unknown;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function markerContent(): string {
  const marker = {
    schemaVersion: 1,
    pack: "archify",
    version: ARCHIFY_PACK_VERSION,
    upstreamCommit: ARCHIFY_PACK_COMMIT,
    archiveSha256: ARCHIFY_PACK_ARCHIVE_SHA256,
    managedBy: "mygrace",
  };
  return `${JSON.stringify(marker, null, 2)}\n`;
}

/** Classify a skill directory by its MyGRACE marker file. */
function classifySkillDir(dir: string): ManagedState {
  if (!existsSync(dir)) return "missing";
  if (!isExistingDir(dir)) return "unmanaged";
  return classifyMarker(dir);
}

function classifyMarker(dir: string): ManagedState {
  const data = readJsonObject(join(dir, ARCHIFY_MARKER_NAME));
  if (data === null) return "unmanaged";
  if (data["schemaVersion"] !== 1 || data["pack"] !== "archify" || data["managedBy"] !== "mygrace") {
    return "unmanaged";
  }
  if (
    data["version"] === ARCHIFY_PACK_VERSION &&
    data["upstreamCommit"] === ARCHIFY_PACK_COMMIT &&
    data["archiveSha256"] === ARCHIFY_PACK_ARCHIVE_SHA256
  ) {
    return "current";
  }
  return "version";
}

function pinMatches(pin: Record<string, unknown> | null): boolean {
  return (
    pin !== null &&
    pin["version"] === ARCHIFY_PACK_VERSION &&
    pin["upstreamCommit"] === ARCHIFY_PACK_COMMIT &&
    pin["upstreamZipSha256"] === ARCHIFY_UPSTREAM_ZIP_SHA256
  );
}

function isPinShaped(pin: Record<string, unknown>): boolean {
  return (
    typeof pin["version"] === "string" ||
    typeof pin["upstreamCommit"] === "string" ||
    typeof pin["upstreamZipSha256"] === "string"
  );
}

/** Classify the metadata directory by its ARCHIFY_PIN.json (or marker fallback). */
function classifyMetadata(dir: string): ManagedState {
  if (!existsSync(dir)) return "missing";
  if (!isExistingDir(dir)) return "unmanaged";
  const pin = readJsonObject(join(dir, "ARCHIFY_PIN.json"));
  if (pin !== null && isPinShaped(pin)) return pinMatches(pin) ? "current" : "version";
  if (existsSync(join(dir, ARCHIFY_MARKER_NAME))) return classifyMarker(dir);
  return "unmanaged";
}

function archifyPackTargets(home: string): ArchifyPackTargets {
  return {
    archifySkill: join(home, "skills", "archify"),
    archifyPrSkill: join(home, "skills", "archify-pr"),
    metadata: join(home, ARCHIFY_PACK_DIR),
  };
}

function archifyPackStates(targets: ArchifyPackTargets): ArchifyPackStates {
  return {
    archifySkill: classifySkillDir(targets.archifySkill),
    archifyPrSkill: classifySkillDir(targets.archifyPrSkill),
    metadata: classifyMetadata(targets.metadata),
  };
}

/** Report coded refusals for existing unmanaged or differently versioned targets. */
function reportExistingTargetProblems(
  targets: ArchifyPackTargets,
  states: ArchifyPackStates,
  problems: ArchifyPackProblem[]
): boolean {
  let refused = false;
  const entries: Array<{ state: ManagedState; dir: string; describe: string }> = [
    { state: states.archifySkill, dir: targets.archifySkill, describe: "archify skill" },
    { state: states.archifyPrSkill, dir: targets.archifyPrSkill, describe: "archify-pr skill" },
    { state: states.metadata, dir: targets.metadata, describe: "pack metadata" },
  ];
  for (const entry of entries) {
    if (entry.state === "unmanaged") {
      refused = true;
      pushProblem(
        problems,
        "ARCHIFY_PACK_UNMANAGED",
        `Existing "${entry.dir}" is not a MyGRACE-managed Archify ${entry.describe}; refusing to overwrite it.`,
        "Remove or move that directory, or choose a different DSH home; no files were changed."
      );
    } else if (entry.state === "version") {
      refused = true;
      pushProblem(
        problems,
        "ARCHIFY_PACK_VERSION",
        `Existing Archify ${entry.describe} at "${entry.dir}" is not the pinned ${ARCHIFY_PACK_VERSION} snapshot; refusing to overwrite it.`,
        `Run \`mygrace setup install --uninstall --archify\` or remove the folder, then install the pinned ${ARCHIFY_PACK_VERSION} pack; nothing was overwritten.`
      );
    }
  }
  return refused;
}

function parseTarListing(stdout: string): string[] {
  const entries: string[] = [];
  for (const raw of stdout.split(/\r?\n/u)) {
    const entry = raw.replace(/\r$/u, "");
    if (entry !== "") entries.push(entry);
  }
  return entries;
}

/** Reject non-regular/non-directory entries from a verbose `tar -tvzf` listing. */
function validateVerboseArchiveEntries(stdout: string): string | null {
  for (const raw of stdout.split(/\r?\n/u)) {
    const line = raw.replace(/\r$/u, "");
    if (line.trim() === "") continue;
    const type = line[0] ?? "";
    if (type !== "-" && type !== "d") {
      return `Refusing to extract Archify archive entry with unsupported type "${type === "" ? "?" : type}" (symlinks, hardlinks, devices and FIFOs are not allowed): ${line.slice(0, 200)}`;
    }
  }
  return null;
}

function unsafeArchiveEntryReason(entry: string): string | null {
  if (entry.startsWith("/") || entry.startsWith("\\") || /^[A-Za-z]:/u.test(entry)) return "absolute path";
  const segments = entry.split(/[\\/]/u);
  if (segments.includes("..")) return "path traversal";
  if (entry === "archify" || entry === "archify/" || entry === "archify-pr" || entry === "archify-pr/") return null;
  if ((ARCHIFY_METADATA_FILES as readonly string[]).includes(entry)) return null;
  if (entry.startsWith("archify/") || entry.startsWith("archify-pr/")) {
    if (segments.slice(1, -1).includes("")) return "empty path segment";
    return null;
  }
  return "unexpected top-level entry";
}

/** Return a problem message when archive entries are unsafe or miss required skills, else null. */
function validateArchiveEntries(entries: readonly string[]): string | null {
  for (const entry of entries) {
    const reason = unsafeArchiveEntryReason(entry);
    if (reason !== null) {
      return `Refusing to extract unsafe or unexpected Archify archive entry "${entry}" (${reason}).`;
    }
  }
  for (const required of ["archify/SKILL.md", "archify-pr/SKILL.md"]) {
    if (!entries.includes(required)) {
      return `Archify archive is missing required entry "${required}".`;
    }
  }
  return null;
}

function isContainedPath(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Return a problem message when the extracted staging tree contains links, special files or escapes. */
function unsafeStagedTreeReason(staging: string): string | null {
  const root = resolve(staging);
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch (error) {
    return `Cannot inspect extracted Archify staging directory: ${errorMessage(error)}`;
  }
  const pending = [realRoot];
  while (pending.length > 0) {
    const dir = pending.pop() as string;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch (error) {
      return `Cannot inspect extracted Archify archive: ${errorMessage(error)}`;
    }
    for (const name of names) {
      const entry = join(dir, name);
      let info: Stats;
      try {
        info = lstatSync(entry);
      } catch (error) {
        return `Cannot inspect extracted Archify archive entry "${name}": ${errorMessage(error)}`;
      }
      const displayPath = relative(root, entry);
      if (info.isSymbolicLink()) {
        return `Refusing to install extracted symlink "${displayPath}" from the Archify archive.`;
      }
      if (!info.isDirectory() && !info.isFile()) {
        return `Refusing to install extracted special file "${displayPath}" from the Archify archive.`;
      }
      if (info.isFile() && info.nlink > 1) {
        return `Refusing to install hard-linked file "${displayPath}" from the Archify archive.`;
      }
      let realEntry: string;
      try {
        realEntry = realpathSync(entry);
      } catch (error) {
        return `Cannot resolve extracted Archify path "${displayPath}": ${errorMessage(error)}`;
      }
      if (!isContainedPath(realRoot, realEntry)) {
        return `Refusing to install extracted Archify path "${displayPath}" because it resolves outside the staging directory.`;
      }
      if (info.isDirectory()) pending.push(realEntry);
    }
  }
  return null;
}

/**
 * Verify archive integrity: safe tar listing, required entries and pinned
 * SHA-256. A structurally unsafe/incomplete tar is reported as
 * ARCHIFY_PACK_INVALID_ARCHIVE even when its bytes are also unpinned (so
 * crafted archives get the actionable code); an unreadable/modified pinned
 * archive with no structural listing problem gets ARCHIFY_PACK_HASH_MISMATCH.
 */
function verifyArchive(archive: string, problems: ArchifyPackProblem[]): boolean {
  let digest: string;
  try {
    digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
  } catch (error) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      `Cannot read Archify pack archive "${archive}": ${errorMessage(error)}`,
      "Check file permissions and reinstall mygrace-cli; nothing was installed."
    );
    return false;
  }

  const listing = spawnSync("tar", ["-tzf", archive], {
    encoding: "utf-8",
    timeout: ARCHIFY_TAR_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  const listingSucceeded = listing.error === undefined && listing.status === 0;
  const nameListingProblem = listingSucceeded
    ? validateArchiveEntries(parseTarListing(listing.stdout ?? ""))
    : null;
  const typeListing = listingSucceeded
    ? spawnSync("tar", ["-tvzf", archive], {
        encoding: "utf-8",
        timeout: ARCHIFY_TAR_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      })
    : null;
  const typeListingSucceeded =
    typeListing !== null && typeListing.error === undefined && typeListing.status === 0;
  const typeProblem = typeListingSucceeded && typeListing !== null
    ? validateVerboseArchiveEntries(typeListing.stdout ?? "")
    : null;
  const entriesProblem = nameListingProblem ?? typeProblem;

  if (digest !== ARCHIFY_PACK_ARCHIVE_SHA256) {
    if (entriesProblem !== null) {
      pushProblem(
        problems,
        "ARCHIFY_PACK_INVALID_ARCHIVE",
        entriesProblem,
        "Only archify/, archify-pr/, ARCHIFY_PIN.json, LICENSE, LICENSE-MIT, NOTICE and THIRD_PARTY_NOTICES.md are allowed, including archify/SKILL.md and archify-pr/SKILL.md; nothing was installed."
      );
      return false;
    }
    pushProblem(
      problems,
      "ARCHIFY_PACK_HASH_MISMATCH",
      `Archify pack archive "${archive}" has SHA-256 ${digest}, expected ${ARCHIFY_PACK_ARCHIVE_SHA256}.`,
      "The bundled pack must not be modified; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }

  if (listing.error !== undefined) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_EXTRACT_FAILED",
      `Cannot run tar to inspect the Archify archive: ${listing.error.message}`,
      "Ensure `tar` is available on PATH; no Archify files were installed."
    );
    return false;
  }
  if (listing.status !== 0) {
    const detail = (listing.stderr ?? "").trim() || "tar failed";
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      `Cannot list Archify archive "${archive}": ${detail}.`,
      "The archive may be corrupt; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }
  if (typeListing !== null && typeListing.error !== undefined) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_EXTRACT_FAILED",
      `Cannot run tar to inspect Archify archive entry types: ${typeListing.error.message}`,
      "Ensure `tar` is available on PATH; no Archify files were installed."
    );
    return false;
  }
  if (typeListing !== null && typeListing.status !== 0) {
    const detail = (typeListing.stderr ?? "").trim() || "tar failed";
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      `Cannot list Archify archive entry types "${archive}": ${detail}.`,
      "The archive may be corrupt; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }
  if (entriesProblem !== null) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      entriesProblem,
      "Only archify/, archify-pr/, ARCHIFY_PIN.json, LICENSE, LICENSE-MIT, NOTICE and THIRD_PARTY_NOTICES.md are allowed, including archify/SKILL.md and archify-pr/SKILL.md; nothing was installed."
    );
    return false;
  }
  return true;
}

/** Validate the extracted staging tree against the pinned pin/package metadata and required files. */
function validateStagedPack(staging: string, problems: ArchifyPackProblem[]): boolean {
  const pin = readJsonObject(join(staging, "ARCHIFY_PIN.json"));
  if (!pinMatches(pin)) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      "Extracted Archify archive does not contain a matching ARCHIFY_PIN.json.",
      `Expected version ${ARCHIFY_PACK_VERSION}, commit ${ARCHIFY_PACK_COMMIT} and the pinned upstreamZipSha256; nothing was installed.`
    );
    return false;
  }
  const pkg = readJsonObject(join(staging, "archify", "package.json"));
  if (pkg === null || pkg["name"] !== "archify" || pkg["version"] !== ARCHIFY_PACK_VERSION) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      `Extracted Archify archive has an unexpected archify/package.json (expected name "archify" version ${ARCHIFY_PACK_VERSION}).`,
      "The archive does not match the pinned upstream snapshot; nothing was installed."
    );
    return false;
  }
  const missing = ARCHIFY_REQUIRED_FILES.filter((file) => !existsSync(join(staging, file)));
  if (missing.length > 0) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INVALID_ARCHIVE",
      `Extracted Archify archive is missing required files: ${missing.join(", ")}.`,
      "The archive is incomplete; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }
  return true;
}
// END_BLOCK_VALIDATION

// START_BLOCK_INSTALL
function uniqueTempPath(target: string): string {
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  const base = `.${basename(target)}.mygrace-tmp-${process.pid}-${Date.now()}`;
  let candidate = join(parent, base);
  let counter = 0;
  while (existsSync(candidate)) {
    counter += 1;
    candidate = join(parent, `${base}-${counter}`);
  }
  return candidate;
}

/**
 * Install (or safely repair missing parts of) the pinned Archify 3.4.0 pack.
 * Never overwrites unmanaged or differently versioned targets; `dryRun` only
 * reads and pushes planned actions.
 */
export function installArchifyPack(
  home: string,
  dryRun: boolean,
  actions: ArchifyPackAction[],
  problems: ArchifyPackProblem[],
  archivePath?: string
): void {
  const root = resolve(home);
  const archive = archivePath === undefined ? archifyPackArchivePath() : resolve(archivePath);
  const targets = archifyPackTargets(root);
  const { archifySkill, archifyPrSkill, metadata } = targets;

  if (!existsSync(archive)) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_ARCHIVE_MISSING",
      `Archify pack archive not found at "${archive}".`,
      "The release tarball must ship packages/archify-pack/assets; reinstall mygrace-cli or omit --archify."
    );
    return;
  }
  if (!verifyArchive(archive, problems)) return;

  const states = archifyPackStates(targets);
  if (reportExistingTargetProblems(targets, states, problems)) return;

  const need = {
    archifySkill: states.archifySkill === "missing",
    archifyPrSkill: states.archifyPrSkill === "missing",
    metadata: states.metadata === "missing",
  };

  if (!need.archifySkill && !need.archifyPrSkill && !need.metadata) {
    actions.push({ status: "info", message: `archify pack ${ARCHIFY_PACK_VERSION} already installed at ${metadata}` });
    return;
  }

  if (states.archifySkill === "current") {
    actions.push({ status: "info", message: `archify skill ${ARCHIFY_PACK_VERSION} already installed at ${archifySkill}` });
  }
  if (states.archifyPrSkill === "current") {
    actions.push({ status: "info", message: `archify-pr skill ${ARCHIFY_PACK_VERSION} already installed at ${archifyPrSkill}` });
  }
  if (states.metadata === "current") {
    actions.push({ status: "info", message: `archify pack metadata ${ARCHIFY_PACK_VERSION} already installed at ${metadata}` });
  }

  if (dryRun) {
    if (need.archifySkill) {
      actions.push({ status: "planned", message: `would install archify skill ${ARCHIFY_PACK_VERSION} → ${archifySkill}` });
    }
    if (need.archifyPrSkill) {
      actions.push({ status: "planned", message: `would install archify-pr skill ${ARCHIFY_PACK_VERSION} → ${archifyPrSkill}` });
    }
    if (need.metadata) {
      actions.push({ status: "planned", message: `would install archify pack metadata and wrapper ${ARCHIFY_PACK_VERSION} → ${metadata}` });
    }
    return;
  }

  const tempDirs: string[] = [];
  try {
    mkdirSync(root, { recursive: true });
    const staging = mkdtempSync(join(root, ".archify-pack-staging-"));
    tempDirs.push(staging);

    const extracted = spawnSync("tar", ["-xzf", archive, "-C", staging], {
      encoding: "utf-8",
      timeout: ARCHIFY_TAR_TIMEOUT_MS,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (extracted.error !== undefined || extracted.status !== 0) {
      const detail = extracted.error?.message ?? ((extracted.stderr ?? "").trim() || "tar failed");
      pushProblem(
        problems,
        "ARCHIFY_PACK_EXTRACT_FAILED",
        `Cannot extract Archify archive: ${detail}`,
        "Ensure `tar` is available and the mygrace-cli package is complete; no Archify files were installed."
      );
      return;
    }
    const unsafeTree = unsafeStagedTreeReason(staging);
    if (unsafeTree !== null) {
      pushProblem(
        problems,
        "ARCHIFY_PACK_INVALID_ARCHIVE",
        unsafeTree,
        "Only regular files and directories inside the pinned Archify pack are allowed; nothing was installed."
      );
      return;
    }
    if (!validateStagedPack(staging, problems)) return;

    const prepared: Array<{ temp: string; target: string; label: string }> = [];
    try {
      if (need.archifySkill) {
        const temp = uniqueTempPath(archifySkill);
        tempDirs.push(temp);
        cpSync(join(staging, "archify"), temp, { recursive: true });
        writeFileSync(join(temp, ARCHIFY_MARKER_NAME), markerContent(), "utf-8");
        prepared.push({ temp, target: archifySkill, label: `archify ${ARCHIFY_PACK_VERSION} skill` });
      }
      if (need.archifyPrSkill) {
        const temp = uniqueTempPath(archifyPrSkill);
        tempDirs.push(temp);
        cpSync(join(staging, "archify-pr"), temp, { recursive: true });
        writeFileSync(join(temp, ARCHIFY_MARKER_NAME), markerContent(), "utf-8");
        prepared.push({ temp, target: archifyPrSkill, label: `archify-pr ${ARCHIFY_PACK_VERSION} skill` });
      }
      if (need.metadata) {
        const temp = uniqueTempPath(metadata);
        tempDirs.push(temp);
        mkdirSync(join(temp, "bin"), { recursive: true });
        for (const file of ARCHIFY_METADATA_FILES) {
          copyFileSync(join(staging, file), join(temp, file));
        }
        writeFileSync(join(temp, "bin", "mygrace-archify.mjs"), ARCHIFY_WRAPPER_SOURCE, {
          encoding: "utf-8",
          mode: 0o755,
        });
        writeFileSync(join(temp, ARCHIFY_MARKER_NAME), markerContent(), "utf-8");
        prepared.push({ temp, target: metadata, label: `archify pack ${ARCHIFY_PACK_VERSION} metadata and wrapper` });
      }
    } catch (error) {
      pushProblem(
        problems,
        "ARCHIFY_PACK_EXTRACT_FAILED",
        `Cannot stage Archify pack files: ${errorMessage(error)}`,
        "Check permissions and available disk space; no Archify files were installed."
      );
      return;
    }

    const installed: string[] = [];
    try {
      for (const item of prepared) {
        renameSync(item.temp, item.target);
        installed.push(item.target);
      }
    } catch (error) {
      for (const target of installed) {
        try {
          rmSync(target, { recursive: true, force: true });
        } catch {
          // Best effort rollback of targets created by this call.
        }
      }
      pushProblem(
        problems,
        "ARCHIFY_PACK_INSTALL_FAILED",
        `Cannot install Archify pack: ${errorMessage(error)}`,
        "Check permissions for $DSH_HOME and available disk space; newly created targets were rolled back."
      );
      return;
    }

    for (const item of prepared) {
      actions.push({ status: "done", message: `installed ${item.label} → ${item.target}` });
    }
  } catch (error) {
    pushProblem(
      problems,
      "ARCHIFY_PACK_INSTALL_FAILED",
      `Cannot install Archify pack: ${errorMessage(error)}`,
      "Check permissions for $DSH_HOME and available disk space; no existing files were overwritten."
    );
  } finally {
    for (const dir of tempDirs) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Best effort cleanup of staging/temp directories.
      }
    }
  }
}
// END_BLOCK_INSTALL

// START_BLOCK_UNINSTALL
/** Remove only the managed pinned Archify skills and metadata; leave unmanaged targets in place. */
export function uninstallArchifyPack(
  home: string,
  dryRun: boolean,
  actions: ArchifyPackAction[],
  problems: ArchifyPackProblem[]
): void {
  const root = resolve(home);
  const targets = archifyPackTargets(root);
  const entries: Array<{ state: ManagedState; dir: string; describe: string }> = [
    { state: classifySkillDir(targets.archifySkill), dir: targets.archifySkill, describe: "skill" },
    { state: classifySkillDir(targets.archifyPrSkill), dir: targets.archifyPrSkill, describe: "skill" },
    { state: classifyMetadata(targets.metadata), dir: targets.metadata, describe: "metadata" },
  ];

  let anyPresent = false;
  let removable = 0;

  for (const entry of entries) {
    if (entry.state === "missing") continue;
    anyPresent = true;
    if (entry.state === "unmanaged") {
      actions.push({
        status: "info",
        message: `left unmanaged ${entry.dir} in place (no matching MyGRACE Archify marker)`,
      });
      continue;
    }
    if (entry.state === "version") {
      actions.push({
        status: "info",
        message: `left ${entry.dir} in place (managed Archify pack version differs from ${ARCHIFY_PACK_VERSION})`,
      });
      continue;
    }
    removable += 1;
    if (dryRun) {
      actions.push({ status: "planned", message: `would remove ${entry.dir}` });
      continue;
    }
    try {
      rmSync(entry.dir, { recursive: true, force: true });
      actions.push({ status: "done", message: `removed ${entry.dir}` });
    } catch (error) {
      pushProblem(
        problems,
        "ARCHIFY_PACK_REMOVE_FAILED",
        `Cannot remove Archify ${entry.describe} at "${entry.dir}": ${errorMessage(error)}`,
        "Close programs using the files and check permissions, then re-run the uninstall."
      );
    }
  }

  if (!anyPresent) {
    actions.push({ status: "info", message: "archify pack not installed — nothing to remove" });
  } else if (removable === 0) {
    actions.push({ status: "info", message: "no managed archify pack files to remove — nothing to remove" });
  }
}
// END_BLOCK_UNINSTALL

// START_BLOCK_STATUS
function readMarkerVersion(dir: string): string | null {
  const data = readJsonObject(join(dir, ARCHIFY_MARKER_NAME));
  if (data === null || data["pack"] !== "archify" || typeof data["version"] !== "string") return null;
  return data["version"];
}

/** Report whether the pinned managed Archify pack is present in `$DSH_HOME`. */
export function archifyPackStatus(home: string): {
  installed: boolean;
  managed: boolean;
  version: string | null;
  skills: string[];
} {
  try {
    const root = resolve(home);
    const targets = archifyPackTargets(root);
    const states = archifyPackStates(targets);
    const skills: string[] = [];
    for (const name of ARCHIFY_SKILLS) {
      if (isExistingDir(join(root, "skills", name))) skills.push(name);
    }
    const installed = skills.length === ARCHIFY_SKILLS.length;
    const managed =
      states.archifySkill === "current" && states.archifyPrSkill === "current" && states.metadata === "current";
    let version =
      readMarkerVersion(targets.archifySkill) ??
      readMarkerVersion(targets.archifyPrSkill) ??
      readMarkerVersion(targets.metadata);
    if (version === null) {
      const pin = readJsonObject(join(targets.metadata, "ARCHIFY_PIN.json"));
      if (pin !== null && typeof pin["version"] === "string") version = pin["version"];
    }
    return { installed, managed, version, skills };
  } catch {
    return { installed: false, managed: false, version: null, skills: [] };
  }
}
// END_BLOCK_STATUS
