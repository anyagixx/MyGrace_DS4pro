/**
 * MyGRACE — optional pinned third-party skill/knowledge packs (Phase 9).
 *
 * Installs `dev-skills` (0.25.0) and `devops-security` (2.0.0) from bundled,
 * SHA-256-pinned archives as full offline pack directories under
 * `$DSH_HOME/<packDirName>` plus exactly one router skill under
 * `$DSH_HOME/skills/<routerSkillName>/SKILL.md`. Extraction is validated
 * (archive hash, safe tar listing, required content, staged key files) and
 * atomic; existing unmanaged or differently versioned targets are refused;
 * uninstall removes only MyGRACE-managed targets. No network access is
 * performed and upstream content is never executed by this module.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Manage optional pinned third-party skill packs (dev-skills 0.25.0, devops-security 2.0.0) with archive SHA-256/listing validation, full offline extraction, MYGRACE_PACK_PIN.json markers, one router skill with rewritten pack path, dry-run/idempotent install, refusal of unmanaged/wrong-version targets, managed-only uninstall and status.
//   SCOPE: Writes only $DSH_HOME/<packDirName> and $DSH_HOME/skills/<routerSkillName> (plus temporary staging under $DSH_HOME during install); reads bundled packages/skill-packs assets and skills/<router>/SKILL.md; no network, no core skills/MCP/trust changes, no upstream script execution.
//   DEPENDS: node:fs, node:path, node:crypto, node:child_process (system tar); no other MyGRACE modules
//   LINKS: docs/modules/M-SKILL-PACK.xml, docs/verification/V-M-SKILL-PACK.xml, packages/skill-packs/PACKS_PIN.json
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   SKILL_PACKS/SKILL_PACK_IDS                     — pinned pack specs and display order
//   SkillPackAction/SkillPackProblem               — action/problem shapes shared with grace-install
//   skillPackArchivePath()                         — bundled archive path under packages/skill-packs/assets
//   installSkillPack()                             — validate archive/pin/tar, extract, install pack + router (dry-run safe, idempotent)
//   uninstallSkillPack()                           — remove only matching managed pack and recognizable managed router (dry-run safe)
//   skillPackStatus()                              — installed/managed/version snapshot
//   classifyPack()/classifyRouter()                — managed-state classification from pin/markers/router content
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   Phase 9: added pinned skill-pack lifecycle — SHA-256 + safe tar listing +
//   required-content checks, atomic staged extraction with MYGRACE_PACK_PIN.json,
//   router skill path rewriting, idempotent/dry-run install, unmanaged and
//   wrong-version refusal, managed-only uninstall and status helper.
// END_CHANGE_SUMMARY

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// START_BLOCK_TYPES
export type SkillPackId = "dev-skills" | "devops-security";

export interface SkillPackSpec {
  id: SkillPackId;
  displayName: string;
  version: string;
  upstreamCommit: string;
  archiveName: string;
  archiveSha256: string;
  archiveBytes: number;
  rootDir: string;
  packDirName: string;
  routerSkillName: string;
}

export interface SkillPackAction {
  status: "info" | "planned" | "done" | "warning";
  message: string;
}

export interface SkillPackProblem {
  code: string;
  message: string;
  hint?: string;
}

type ManagedState = "missing" | "unmanaged" | "version" | "current";

interface SkillPackTargets {
  packDir: string;
  routerDir: string;
  routerFile: string;
}
// END_BLOCK_TYPES

// START_BLOCK_CONSTANTS
export const SKILL_PACKS: Record<SkillPackId, SkillPackSpec> = {
  "dev-skills": {
    id: "dev-skills",
    displayName: "dev-skills",
    version: "0.25.0",
    upstreamCommit: "aaa962ce1f4c89859f6970b23edf5bbf9c57a015",
    archiveName: "dev-skills-pack-0.25.0.tgz",
    archiveSha256: "403a51e5cc5556ae2a5cf3a0beec4813ce383bc0091c1acb5fbeb30b769208ab",
    archiveBytes: 2597958,
    rootDir: "dev-skills",
    packDirName: "dev-skills-pack",
    routerSkillName: "dev-skills",
  },
  "devops-security": {
    id: "devops-security",
    displayName: "devops-security",
    version: "2.0.0",
    upstreamCommit: "0365f57a079b1332f95cf26e31dd2d5332a8399f",
    archiveName: "devops-security-pack-2.0.0.tgz",
    archiveSha256: "514f0c274eb10b89fbc1ac058f804d8a441b655617085af4c9bced331dec8031",
    archiveBytes: 659374,
    rootDir: "devops-security",
    packDirName: "devops-security-pack",
    routerSkillName: "devops-security",
  },
};

export const SKILL_PACK_IDS: readonly SkillPackId[] = ["dev-skills", "devops-security"];

const MYGRACE_PACK_PIN_FILE = "MYGRACE_PACK_PIN.json";
const SKILL_PACK_TAR_TIMEOUT_MS = 120_000;
const SKILL_PACK_TAR_MAX_BUFFER = 16 * 1024 * 1024;

const SKILL_PACK_REQUIRED_ENTRIES: Record<SkillPackId, readonly string[]> = {
  "dev-skills": [
    "skills/cross-review/SKILL.md",
    "skills/review-rules/SKILL.md",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
  ],
  "devops-security": [
    "README.md",
    "LICENSE",
    "security/ai/mcp-server-security/SKILL.md",
    "security/scanning/sbom-supply-chain/SKILL.md",
  ],
};
// END_BLOCK_CONSTANTS

// START_BLOCK_VALIDATION
/** Resolve a bundled pack archive path relative to the installed package. */
export function skillPackArchivePath(id: SkillPackId): string {
  return join(dirname(import.meta.dirname), "packages", "skill-packs", "assets", SKILL_PACKS[id].archiveName);
}

function skillPackRouterSourcePath(spec: SkillPackSpec): string {
  return join(dirname(import.meta.dirname), "skills", spec.routerSkillName, "SKILL.md");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pushProblem(problems: SkillPackProblem[], code: string, message: string, hint?: string): void {
  const entry: SkillPackProblem = { code, message };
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

function isExistingFile(path: string): boolean {
  try {
    return statSync(path).isFile();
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

function pinContent(spec: SkillPackSpec): string {
  const pin = {
    schemaVersion: 1,
    pack: spec.id,
    version: spec.version,
    upstreamCommit: spec.upstreamCommit,
    archiveSha256: spec.archiveSha256,
    managedBy: "mygrace",
  };
  return `${JSON.stringify(pin, null, 2)}\n`;
}

function skillPackTargets(spec: SkillPackSpec, root: string): SkillPackTargets {
  const routerDir = join(root, "skills", spec.routerSkillName);
  return {
    packDir: join(root, spec.packDirName),
    routerDir,
    routerFile: join(routerDir, "SKILL.md"),
  };
}

function renderRouterSkill(template: string, spec: SkillPackSpec, root: string): string {
  return template.split(`~/.dsh/${spec.packDirName}`).join(join(root, spec.packDirName));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** Router skills are recognized by a frontmatter `name:` plus the pack directory name. */
function isManagedRouterContent(spec: SkillPackSpec, content: string): boolean {
  const namePattern = new RegExp(`(?:^|\\n)name:\\s*${escapeRegExp(spec.routerSkillName)}\\s*(?:\\r?\\n|$)`, "u");
  return namePattern.test(content) && content.includes(spec.packDirName);
}

function classifyPack(spec: SkillPackSpec, root: string): ManagedState {
  const packDir = join(root, spec.packDirName);
  if (!existsSync(packDir)) return "missing";
  if (!isExistingDir(packDir)) return "unmanaged";
  const pin = readJsonObject(join(packDir, MYGRACE_PACK_PIN_FILE));
  if (pin === null) return "unmanaged";
  if (pin["schemaVersion"] !== 1 || pin["pack"] !== spec.id || pin["managedBy"] !== "mygrace") {
    return "unmanaged";
  }
  if (
    pin["version"] === spec.version &&
    pin["upstreamCommit"] === spec.upstreamCommit &&
    pin["archiveSha256"] === spec.archiveSha256
  ) {
    return "current";
  }
  return "version";
}

function classifyRouter(spec: SkillPackSpec, root: string, expectedContent: string | null): ManagedState {
  const targets = skillPackTargets(spec, root);
  if (!existsSync(targets.routerDir)) return "missing";
  if (!isExistingDir(targets.routerDir)) return "unmanaged";
  if (!isExistingFile(targets.routerFile)) return "unmanaged";
  let content: string;
  try {
    content = readFileSync(targets.routerFile, "utf-8");
  } catch {
    return "unmanaged";
  }
  if (!isManagedRouterContent(spec, content)) return "unmanaged";
  if (expectedContent !== null && content === expectedContent) return "current";
  return "version";
}

function readPackVersion(spec: SkillPackSpec, packDir: string): string | null {
  const pin = readJsonObject(join(packDir, MYGRACE_PACK_PIN_FILE));
  if (pin === null || pin["pack"] !== spec.id || typeof pin["version"] !== "string") return null;
  return pin["version"];
}

function parseTarListing(stdout: string): string[] {
  const entries: string[] = [];
  for (const raw of stdout.split(/\r?\n/u)) {
    const entry = raw.replace(/\r$/u, "");
    if (entry !== "") entries.push(entry);
  }
  return entries;
}

function unsafeArchiveEntryReason(entry: string, rootDir: string): string | null {
  if (entry.includes("\0")) return "NUL byte in path";
  if (entry.startsWith("/") || entry.startsWith("\\") || /^[A-Za-z]:/u.test(entry)) return "absolute path";
  if (entry.includes("\\")) return "backslash in path";
  const trimmed = entry.endsWith("/") ? entry.slice(0, -1) : entry;
  if (trimmed === "") return "empty path";
  if (trimmed === rootDir) return null;
  const segments = trimmed.split("/");
  if (segments.includes("..")) return "path traversal";
  if (segments.includes(".")) return "relative path segment";
  if (segments[0] !== rootDir) return "unexpected top-level entry";
  if (segments.slice(1).some((segment) => segment === "")) return "empty path segment";
  return null;
}

/** Return a problem message when archive entries are unsafe or miss required content, else null. */
function validateArchiveEntries(spec: SkillPackSpec, entries: readonly string[]): string | null {
  if (entries.length === 0) return `${spec.id} pack archive listing is empty.`;
  let skillCount = 0;
  for (const entry of entries) {
    const reason = unsafeArchiveEntryReason(entry, spec.rootDir);
    if (reason !== null) {
      return `Refusing to extract unsafe or unexpected ${spec.id} archive entry "${entry}" (${reason}).`;
    }
    if (entry.startsWith(`${spec.rootDir}/`) && entry.endsWith("/SKILL.md")) skillCount += 1;
  }
  if (skillCount === 0) {
    return `${spec.id} pack archive contains no SKILL.md entries under "${spec.rootDir}/".`;
  }
  for (const required of SKILL_PACK_REQUIRED_ENTRIES[spec.id]) {
    const entry = `${spec.rootDir}/${required}`;
    if (!entries.includes(entry)) {
      return `${spec.id} pack archive is missing required entry "${entry}".`;
    }
  }
  return null;
}

/**
 * Verify archive integrity: safe tar listing, required content and pinned
 * SHA-256. A structurally unsafe/incomplete tar is reported as
 * SKILL_PACK_INVALID_ARCHIVE even when its bytes are also unpinned; a
 * modified pinned archive with no structural listing problem reports
 * SKILL_PACK_HASH_MISMATCH.
 */
function verifyArchive(spec: SkillPackSpec, archive: string, problems: SkillPackProblem[]): boolean {
  let digest: string;
  try {
    digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
  } catch (error) {
    pushProblem(
      problems,
      "SKILL_PACK_INVALID_ARCHIVE",
      `Cannot read ${spec.id} pack archive "${archive}": ${errorMessage(error)}.`,
      "Check file permissions and reinstall mygrace-cli; nothing was installed."
    );
    return false;
  }

  const listing = spawnSync("tar", ["-tzf", archive], {
    encoding: "utf-8",
    timeout: SKILL_PACK_TAR_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: SKILL_PACK_TAR_MAX_BUFFER,
  });
  const listingSucceeded = listing.error === undefined && listing.status === 0;
  const entriesProblem = listingSucceeded
    ? validateArchiveEntries(spec, parseTarListing(listing.stdout ?? ""))
    : null;

  if (digest !== spec.archiveSha256) {
    if (entriesProblem !== null) {
      pushProblem(
        problems,
        "SKILL_PACK_INVALID_ARCHIVE",
        entriesProblem,
        `Only ${spec.rootDir}/ entries with the expected required content are allowed; nothing was installed.`
      );
      return false;
    }
    pushProblem(
      problems,
      "SKILL_PACK_HASH_MISMATCH",
      `${spec.id} pack archive "${archive}" has SHA-256 ${digest}, expected ${spec.archiveSha256}.`,
      "The bundled pack must not be modified; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }

  if (listing.error !== undefined) {
    pushProblem(
      problems,
      "SKILL_PACK_EXTRACT_FAILED",
      `Cannot run tar to inspect the ${spec.id} archive: ${listing.error.message}`,
      "Ensure `tar` is available on PATH; no pack files were installed."
    );
    return false;
  }
  if (listing.status !== 0) {
    const detail = (listing.stderr ?? "").trim() || "tar failed";
    pushProblem(
      problems,
      "SKILL_PACK_INVALID_ARCHIVE",
      `Cannot list ${spec.id} archive "${archive}": ${detail}.`,
      "The archive may be corrupt; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
    );
    return false;
  }
  if (entriesProblem !== null) {
    pushProblem(
      problems,
      "SKILL_PACK_INVALID_ARCHIVE",
      entriesProblem,
      `Only ${spec.rootDir}/ entries with the expected required content are allowed; nothing was installed.`
    );
    return false;
  }
  return true;
}

function validateStagedPack(spec: SkillPackSpec, staging: string, problems: SkillPackProblem[]): boolean {
  for (const relative of SKILL_PACK_REQUIRED_ENTRIES[spec.id]) {
    const file = join(staging, ...relative.split("/"));
    let present = false;
    try {
      present = statSync(file).isFile();
    } catch {
      present = false;
    }
    if (!present) {
      pushProblem(
        problems,
        "SKILL_PACK_INVALID_ARCHIVE",
        `Extracted ${spec.id} pack is missing required file "${relative}".`,
        "The archive is incomplete; reinstall mygrace-cli or pass the pinned archive; nothing was installed."
      );
      return false;
    }
  }
  return true;
}

function readRouterTemplate(spec: SkillPackSpec, override?: string): string | null {
  const source = override === undefined ? skillPackRouterSourcePath(spec) : resolve(override);
  try {
    if (!statSync(source).isFile()) return null;
    return readFileSync(source, "utf-8");
  } catch {
    return null;
  }
}

function reportTargetRefusals(
  spec: SkillPackSpec,
  targets: SkillPackTargets,
  packState: ManagedState,
  routerState: ManagedState,
  problems: SkillPackProblem[]
): boolean {
  let refused = false;
  const entries: Array<{ state: ManagedState; dir: string; label: string }> = [
    { state: packState, dir: targets.packDir, label: `${spec.id} pack directory` },
    { state: routerState, dir: targets.routerDir, label: `${spec.id} router skill` },
  ];
  for (const entry of entries) {
    if (entry.state === "unmanaged") {
      refused = true;
      pushProblem(
        problems,
        "SKILL_PACK_UNMANAGED",
        `Existing ${entry.label} at "${entry.dir}" is not a MyGRACE-managed ${spec.id} target; refusing to overwrite it.`,
        "Remove or move that path, or choose a different DSH home; no files were changed."
      );
    } else if (entry.state === "version") {
      refused = true;
      pushProblem(
        problems,
        "SKILL_PACK_VERSION",
        `Existing ${entry.label} at "${entry.dir}" is not the pinned ${spec.id} ${spec.version} snapshot; refusing to overwrite it.`,
        `Run \`mygrace setup install --uninstall --${spec.id}\` or remove the folder, then install the pinned ${spec.version} pack; nothing was overwritten.`
      );
    }
  }
  return refused;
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
 * Install (or safely repair missing parts of) a pinned skill pack: full
 * upstream contents under `$DSH_HOME/<packDirName>` with MYGRACE_PACK_PIN.json
 * plus one rewritten router skill under `$DSH_HOME/skills/<routerSkillName>`.
 * Never overwrites unmanaged or differently versioned targets; `dryRun` only
 * reads and pushes planned actions. `archivePath` (optional) overrides the
 * bundled archive; `routerSourcePath` (optional) is a test seam overriding the
 * bundled router SKILL.md.
 */
export function installSkillPack(
  id: SkillPackId,
  home: string,
  dryRun: boolean,
  actions: SkillPackAction[],
  problems: SkillPackProblem[],
  archivePath?: string,
  routerSourcePath?: string
): void {
  const spec = SKILL_PACKS[id];
  const root = resolve(home);
  const targets = skillPackTargets(spec, root);
  const archive = archivePath === undefined ? skillPackArchivePath(id) : resolve(archivePath);

  if (!existsSync(archive)) {
    pushProblem(
      problems,
      "SKILL_PACK_ARCHIVE_MISSING",
      `${spec.id} pack archive not found at "${archive}".`,
      "The release tarball must ship packages/skill-packs/assets; reinstall mygrace-cli or omit the option."
    );
    return;
  }

  const routerSource = routerSourcePath === undefined ? skillPackRouterSourcePath(spec) : resolve(routerSourcePath);
  if (!isExistingFile(routerSource)) {
    pushProblem(
      problems,
      "SKILL_PACK_ROUTER_MISSING",
      `Bundled ${spec.id} router skill source not found at "${routerSource}".`,
      "The mygrace-cli package is incomplete; reinstall it or omit the option; nothing was changed."
    );
    return;
  }
  let routerTemplate: string;
  try {
    routerTemplate = readFileSync(routerSource, "utf-8");
  } catch (error) {
    pushProblem(
      problems,
      "SKILL_PACK_ROUTER_MISSING",
      `Cannot read bundled ${spec.id} router skill source at "${routerSource}": ${errorMessage(error)}.`,
      "Check file permissions and reinstall mygrace-cli; nothing was changed."
    );
    return;
  }

  if (!verifyArchive(spec, archive, problems)) return;

  const packState = classifyPack(spec, root);
  const routerContent = renderRouterSkill(routerTemplate, spec, root);
  const routerState = classifyRouter(spec, root, routerContent);
  if (reportTargetRefusals(spec, targets, packState, routerState, problems)) return;

  const needPack = packState === "missing";
  const needRouter = routerState === "missing";

  if (!needPack && !needRouter) {
    actions.push({
      status: "info",
      message: `${spec.id} skill pack ${spec.version} already installed at ${targets.packDir}`,
    });
    return;
  }

  if (!needPack) {
    actions.push({
      status: "info",
      message: `${spec.id} pack ${spec.version} already installed at ${targets.packDir}`,
    });
  }
  if (!needRouter) {
    actions.push({
      status: "info",
      message: `${spec.id} router skill already installed at ${targets.routerDir}`,
    });
  }

  if (dryRun) {
    if (needPack) {
      actions.push({
        status: "planned",
        message: `would install ${spec.id} ${spec.version} pack → ${targets.packDir}`,
      });
    }
    if (needRouter) {
      actions.push({
        status: "planned",
        message: `would install ${spec.id} router skill → ${targets.routerDir}`,
      });
    }
    return;
  }

  const tempDirs: string[] = [];
  let createdSkillsDir = false;
  try {
    let packTemp: string | null = null;
    if (needPack) {
      try {
        mkdirSync(root, { recursive: true });
        const staging = mkdtempSync(join(root, ".skill-pack-staging-"));
        tempDirs.push(staging);
        const extractedDir = join(staging, "extract");
        mkdirSync(extractedDir, { recursive: true });
        const extracted = spawnSync("tar", ["-xzf", archive, "-C", extractedDir, "--strip-components=1"], {
          encoding: "utf-8",
          timeout: SKILL_PACK_TAR_TIMEOUT_MS,
          windowsHide: true,
          maxBuffer: SKILL_PACK_TAR_MAX_BUFFER,
        });
        if (extracted.error !== undefined || extracted.status !== 0) {
          const detail = extracted.error?.message ?? ((extracted.stderr ?? "").trim() || "tar failed");
          pushProblem(
            problems,
            "SKILL_PACK_EXTRACT_FAILED",
            `Cannot extract ${spec.id} pack archive: ${detail}`,
            "Ensure `tar` is available and the mygrace-cli package is complete; no pack files were installed."
          );
          return;
        }
        if (!validateStagedPack(spec, extractedDir, problems)) return;
        packTemp = uniqueTempPath(targets.packDir);
        tempDirs.push(packTemp);
        cpSync(extractedDir, packTemp, { recursive: true });
        writeFileSync(join(packTemp, MYGRACE_PACK_PIN_FILE), pinContent(spec), "utf-8");
      } catch (error) {
        pushProblem(
          problems,
          "SKILL_PACK_EXTRACT_FAILED",
          `Cannot stage ${spec.id} pack files: ${errorMessage(error)}`,
          "Check permissions for $DSH_HOME and available disk space; no pack files were installed."
        );
        return;
      }
    }

    let routerTemp: string | null = null;
    if (needRouter) {
      try {
        mkdirSync(root, { recursive: true });
        const skillsDir = dirname(targets.routerDir);
        if (!existsSync(skillsDir)) {
          mkdirSync(skillsDir, { recursive: true });
          createdSkillsDir = true;
        }
        routerTemp = uniqueTempPath(targets.routerDir);
        tempDirs.push(routerTemp);
        mkdirSync(routerTemp, { recursive: true });
        writeFileSync(join(routerTemp, "SKILL.md"), routerContent, "utf-8");
      } catch (error) {
        pushProblem(
          problems,
          "SKILL_PACK_INSTALL_FAILED",
          `Cannot stage ${spec.id} router skill: ${errorMessage(error)}`,
          "Check permissions for $DSH_HOME and available disk space; no pack files were installed."
        );
        return;
      }
    }

    const installed: string[] = [];
    try {
      if (packTemp !== null) {
        renameSync(packTemp, targets.packDir);
        installed.push(targets.packDir);
      }
      if (routerTemp !== null) {
        renameSync(routerTemp, targets.routerDir);
        installed.push(targets.routerDir);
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
        "SKILL_PACK_INSTALL_FAILED",
        `Cannot install ${spec.id} skill pack: ${errorMessage(error)}`,
        "Check permissions for $DSH_HOME and available disk space; newly created targets were rolled back."
      );
      return;
    }

    if (packTemp !== null) {
      actions.push({
        status: "done",
        message: `installed ${spec.id} ${spec.version} pack → ${targets.packDir}`,
      });
    }
    if (routerTemp !== null) {
      actions.push({
        status: "done",
        message: `installed ${spec.id} router skill → ${targets.routerDir}`,
      });
    }
  } catch (error) {
    pushProblem(
      problems,
      "SKILL_PACK_INSTALL_FAILED",
      `Cannot install ${spec.id} skill pack: ${errorMessage(error)}`,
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
    if (createdSkillsDir) {
      try {
        rmdirSync(join(root, "skills"));
      } catch {
        // Keep the skills dir when it is non-empty (router installed or sibling skills exist).
      }
    }
  }
}
// END_BLOCK_INSTALL

// START_BLOCK_UNINSTALL
/** Remove only the matching managed pack directory and recognizable managed router skill. */
export function uninstallSkillPack(
  id: SkillPackId,
  home: string,
  dryRun: boolean,
  actions: SkillPackAction[],
  problems: SkillPackProblem[]
): void {
  const spec = SKILL_PACKS[id];
  const root = resolve(home);
  const targets = skillPackTargets(spec, root);
  const routerTemplate = readRouterTemplate(spec);
  const expectedRouter = routerTemplate === null ? null : renderRouterSkill(routerTemplate, spec, root);
  const packState = classifyPack(spec, root);
  const routerState = classifyRouter(spec, root, expectedRouter);

  let anyPresent = false;
  let removable = 0;

  if (packState !== "missing") {
    anyPresent = true;
    if (packState === "unmanaged") {
      actions.push({
        status: "info",
        message: `left unmanaged ${targets.packDir} in place (no matching MyGRACE pack pin)`,
      });
    } else if (packState === "version") {
      actions.push({
        status: "info",
        message: `left ${targets.packDir} in place (managed pack version differs from pinned ${spec.version})`,
      });
    } else {
      removable += 1;
      if (dryRun) {
        actions.push({ status: "planned", message: `would remove ${targets.packDir}` });
      } else {
        try {
          rmSync(targets.packDir, { recursive: true, force: true });
          actions.push({ status: "done", message: `removed ${targets.packDir}` });
        } catch (error) {
          pushProblem(
            problems,
            "SKILL_PACK_REMOVE_FAILED",
            `Cannot remove ${spec.id} pack at "${targets.packDir}": ${errorMessage(error)}`,
            "Close programs using the files and check permissions, then re-run the uninstall."
          );
        }
      }
    }
  }

  if (routerState !== "missing") {
    anyPresent = true;
    if (routerState === "unmanaged") {
      actions.push({
        status: "info",
        message: `left unmanaged ${targets.routerDir} in place (no recognizable MyGRACE ${spec.id} router marker)`,
      });
    } else {
      removable += 1;
      if (dryRun) {
        actions.push({ status: "planned", message: `would remove ${targets.routerDir}` });
      } else {
        try {
          rmSync(targets.routerDir, { recursive: true, force: true });
          actions.push({ status: "done", message: `removed ${targets.routerDir}` });
        } catch (error) {
          pushProblem(
            problems,
            "SKILL_PACK_REMOVE_FAILED",
            `Cannot remove ${spec.id} router skill at "${targets.routerDir}": ${errorMessage(error)}`,
            "Close programs using the files and check permissions, then re-run the uninstall."
          );
        }
      }
    }
  }

  if (!anyPresent) {
    actions.push({ status: "info", message: `${spec.id} skill pack not installed — nothing to remove` });
  } else if (removable === 0) {
    actions.push({ status: "info", message: `no managed ${spec.id} pack files to remove — nothing to remove` });
  }
}
// END_BLOCK_UNINSTALL

// START_BLOCK_STATUS
/** Report whether a managed pinned pack and its router skill are present in `$DSH_HOME`. */
export function skillPackStatus(
  id: SkillPackId,
  home: string
): { installed: boolean; managed: boolean; version: string | null } {
  try {
    const spec = SKILL_PACKS[id];
    if (spec === undefined) return { installed: false, managed: false, version: null };
    const root = resolve(home);
    const targets = skillPackTargets(spec, root);
    const routerTemplate = readRouterTemplate(spec);
    const expectedRouter = routerTemplate === null ? null : renderRouterSkill(routerTemplate, spec, root);
    const packState = classifyPack(spec, root);
    const routerState = classifyRouter(spec, root, expectedRouter);
    const installed = isExistingDir(targets.packDir) && isExistingFile(targets.routerFile);
    const managed = packState === "current" && routerState === "current";
    const version = readPackVersion(spec, targets.packDir);
    return { installed, managed, version };
  } catch {
    return { installed: false, managed: false, version: null };
  }
}
// END_BLOCK_STATUS
