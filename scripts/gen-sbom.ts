#!/usr/bin/env bun
/**
 * MyGRACE release supply chain (M-SUPPLY) — deterministic CycloneDX 1.5 SBOM
 * generator for the production dependency closure plus GitHub Actions pin policy.
 *
 * The SBOM is generated from package.json (root component + direct production
 * dependencies) and bun.lock (resolved direct/transitive production closure).
 * devDependencies are never traversed. Each component carries name, version,
 * purl and a license when the installed node_modules manifest provides one.
 * Output is byte-deterministic: sorted components/edges, no timestamps, no
 * absolute paths, no volatile data. The SBOM is a release artifact and is not
 * written into the packed tarball.
 *
 * Usage:
 *   bun run scripts/gen-sbom.ts [--out <path>] [--root <dir>] [--check]
 *   bun run scripts/gen-sbom.ts --help
 *
 * Exit codes: 0 success / matching --check; 1 SBOM_INPUT_INVALID or SBOM_DRIFT;
 * 2 usage error.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";

// ─── public constants / types ───────────────────────────────────────────

export const SBOM_DEFAULT_OUT = "dist/mygrace-sbom.cdx.json";
export const SBOM_BOM_FORMAT = "CycloneDX";
export const SBOM_SPEC_VERSION = "1.5";

export class SbomInputError extends Error {
  readonly code = "SBOM_INPUT_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "SbomInputError";
  }
}

export interface CycloneDxLicenseChoice {
  license: { id?: string; name?: string };
}

export interface CycloneDxComponent {
  type: "application" | "library";
  "bom-ref": string;
  name: string;
  version: string;
  purl: string;
  licenses?: CycloneDxLicenseChoice[];
}

export interface CycloneDxDependency {
  ref: string;
  dependsOn: string[];
}

export interface CycloneDxSbom {
  bomFormat: typeof SBOM_BOM_FORMAT;
  specVersion: typeof SBOM_SPEC_VERSION;
  version: 1;
  metadata: { component: CycloneDxComponent };
  components: CycloneDxComponent[];
  dependencies: CycloneDxDependency[];
}

export type SbomCheckResult =
  | { ok: true; path: string }
  | { ok: false; code: "SBOM_DRIFT"; reason: "missing" | "different"; path: string; detail?: string };

export interface WorkflowPinFinding {
  code: "ACTION_NOT_PINNED" | "WORKFLOW_YAML_INVALID";
  file: string;
  line: number;
  uses: string;
  message: string;
}

// ─── small helpers ──────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissingFileError(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

/**
 * Package URL (purl) for an npm package. The scope's "@" is percent-encoded as
 * required by the purl spec (`pkg:npm/%40scope/name@version`).
 */
export function packageUrl(name: string, version: string): string {
  const segments = name.split("/").map((segment) => encodeURIComponent(segment));
  return `pkg:npm/${segments.join("/")}@${encodeURIComponent(version)}`;
}

function licenseFromManifest(manifest: Record<string, unknown>): string | null {
  const license = manifest.license;
  if (typeof license === "string" && license.trim() !== "") return license.trim();
  if (isRecord(license) && typeof license.type === "string" && license.type.trim() !== "") return license.type.trim();
  const legacy = manifest.licenses;
  if (Array.isArray(legacy)) {
    const parts: string[] = [];
    for (const item of legacy) {
      if (typeof item === "string" && item.trim() !== "") parts.push(item.trim());
      else if (isRecord(item) && typeof item.type === "string" && item.type.trim() !== "") parts.push(item.type.trim());
    }
    if (parts.length > 0) return parts.join(" OR ");
  }
  return null;
}

function licenseChoices(license: string): CycloneDxLicenseChoice[] {
  // Simple SPDX identifiers go into `id`; compound or free-form values go into `name`.
  if (/^[A-Za-z0-9.+-]+$/.test(license)) return [{ license: { id: license } }];
  return [{ license: { name: license } }];
}

// ─── package.json / bun.lock inputs ─────────────────────────────────────

interface RootManifest {
  name: string;
  version: string;
  license: string | null;
  dependencies: Record<string, string>;
}

function readRootManifest(rootDir: string): RootManifest {
  let raw: string;
  try {
    raw = readFileSync(join(rootDir, "package.json"), "utf-8");
  } catch {
    throw new SbomInputError("package.json is missing or unreadable");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new SbomInputError(`package.json is not valid JSON (${errorMessage(error)})`);
  }
  if (!isRecord(parsed)) throw new SbomInputError("package.json must contain a JSON object");
  if (typeof parsed.name !== "string" || parsed.name.trim() === "") {
    throw new SbomInputError("package.json is missing a non-empty name");
  }
  if (typeof parsed.version !== "string" || parsed.version.trim() === "") {
    throw new SbomInputError("package.json is missing a non-empty version");
  }
  const dependencies: Record<string, string> = {};
  if (parsed.dependencies !== undefined) {
    if (!isRecord(parsed.dependencies)) throw new SbomInputError("package.json dependencies must be an object");
    for (const [name, range] of Object.entries(parsed.dependencies)) {
      if (typeof range !== "string") {
        throw new SbomInputError(`package.json dependency "${name}" must have a string version range`);
      }
      if (name.trim() === "") throw new SbomInputError("package.json contains an empty dependency name");
      dependencies[name] = range;
    }
  }
  return { name: parsed.name.trim(), version: parsed.version.trim(), license: licenseFromManifest(parsed), dependencies };
}

interface LockEntry {
  key: string;
  name: string;
  version: string;
  dependencies: string[];
  optionalDependencies: string[];
  peerDependencies: string[];
}

function parseResolution(resolution: string, key: string): { name: string; version: string } {
  // bun.lock resolutions are `name@version`; strip any peer suffix such as `(react@18.0.0)`.
  const withoutPeers = (resolution.split("(")[0] ?? "").trim();
  const separator = withoutPeers.lastIndexOf("@");
  if (separator <= 0) {
    throw new SbomInputError(`bun.lock package "${key}" has a malformed resolution "${resolution}"`);
  }
  const name = withoutPeers.slice(0, separator);
  const version = withoutPeers.slice(separator + 1);
  if (name === "" || version === "") {
    throw new SbomInputError(`bun.lock package "${key}" has a malformed resolution "${resolution}"`);
  }
  return { name, version };
}

function readLockfile(rootDir: string): Map<string, LockEntry> {
  let raw: string;
  try {
    raw = readFileSync(join(rootDir, "bun.lock"), "utf-8");
  } catch {
    throw new SbomInputError("bun.lock is missing or unreadable");
  }
  let parsed: unknown;
  try {
    parsed = Bun.JSONC.parse(raw);
  } catch (error) {
    throw new SbomInputError(`bun.lock is not valid JSONC (${errorMessage(error)})`);
  }
  if (!isRecord(parsed) || !isRecord(parsed.packages)) {
    throw new SbomInputError("bun.lock must contain a packages object");
  }
  const entries = new Map<string, LockEntry>();
  for (const key of Object.keys(parsed.packages).sort(compareStrings)) {
    const rawEntry = parsed.packages[key];
    if (!Array.isArray(rawEntry) || rawEntry.length === 0 || typeof rawEntry[0] !== "string") {
      throw new SbomInputError(`bun.lock package "${key}" is malformed`);
    }
    const resolution = parseResolution(rawEntry[0], key);
    if (key !== resolution.name && !key.endsWith(`/${resolution.name}`)) {
      throw new SbomInputError(`bun.lock package key "${key}" does not match resolution "${rawEntry[0]}"`);
    }
    const rawMeta = rawEntry.length > 2 ? rawEntry[2] : undefined;
    if (rawMeta !== undefined && rawMeta !== null && !isRecord(rawMeta)) {
      throw new SbomInputError(`bun.lock package "${key}" has malformed metadata`);
    }
    const meta = isRecord(rawMeta) ? rawMeta : {};
    const dependencyNames = (field: string): string[] => {
      const value = meta[field];
      if (value === undefined) return [];
      if (!isRecord(value)) throw new SbomInputError(`bun.lock package "${key}" ${field} must be an object`);
      return Object.keys(value).sort(compareStrings);
    };
    entries.set(key, {
      key,
      name: resolution.name,
      version: resolution.version,
      dependencies: dependencyNames("dependencies"),
      optionalDependencies: dependencyNames("optionalDependencies"),
      peerDependencies: dependencyNames("peerDependencies"),
    });
  }
  return entries;
}

// ─── production closure + license metadata ──────────────────────────────

function resolveDependencyKey(entries: Map<string, LockEntry>, fromKey: string | null, dependency: string): string | null {
  const candidates = fromKey === null ? [dependency] : [`${fromKey}/${dependency}`, dependency];
  for (const candidate of candidates) {
    if (entries.has(candidate)) return candidate;
  }
  return null;
}

/** Filesystem path segments (relative to the project root) for a lock key's installed package. */
function installedPackageDir(lockKey: string, name: string, entries: Map<string, LockEntry>): string[] | null {
  if (lockKey === name) return ["node_modules", ...name.split("/")];
  if (!lockKey.endsWith(`/${name}`)) return null;
  const parentKey = lockKey.slice(0, -(name.length + 1));
  const parent = entries.get(parentKey);
  if (parent === undefined) return null;
  const parentDir = installedPackageDir(parentKey, parent.name, entries);
  if (parentDir === null) return null;
  return [...parentDir, "node_modules", ...name.split("/")];
}

function readInstalledLicense(
  rootDir: string,
  lockKey: string,
  name: string,
  version: string,
  entries: Map<string, LockEntry>,
): string | null {
  const candidates: string[] = [];
  const nestedDir = installedPackageDir(lockKey, name, entries);
  if (nestedDir !== null) candidates.push(join(rootDir, ...nestedDir, "package.json"));
  const topLevel = join(rootDir, "node_modules", ...name.split("/"), "package.json");
  if (!candidates.includes(topLevel)) candidates.push(topLevel);

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed: unknown = JSON.parse(readFileSync(candidate, "utf-8"));
      if (!isRecord(parsed)) continue;
      if (parsed.name !== name || parsed.version !== version) continue;
      const license = licenseFromManifest(parsed);
      if (license !== null) return license;
    } catch {
      // Installed metadata is optional: a missing/invalid manifest just omits the license.
    }
  }
  return null;
}

/**
 * Build a deterministic CycloneDX 1.5 SBOM for the production dependency closure.
 * Reads `package.json`, `bun.lock` and (when available) installed node_modules
 * package manifests below `rootDir`. Throws SbomInputError on invalid/missing input.
 */
export function generateSbom(rootDir: string): CycloneDxSbom {
  const manifest = readRootManifest(rootDir);
  const entries = readLockfile(rootDir);
  const rootRef = packageUrl(manifest.name, manifest.version);
  const edges = new Map<string, Set<string>>();
  const rootDependencies = new Set<string>();
  const queue: string[] = [];
  const discovered = new Set<string>();

  const enqueue = (key: string): void => {
    if (discovered.has(key)) return;
    discovered.add(key);
    queue.push(key);
  };
  const refForKey = (key: string): string => {
    const entry = entries.get(key);
    if (entry === undefined) throw new SbomInputError(`bun.lock package "${key}" is missing`);
    return packageUrl(entry.name, entry.version);
  };

  for (const dependency of Object.keys(manifest.dependencies).sort(compareStrings)) {
    const key = resolveDependencyKey(entries, null, dependency);
    if (key === null) {
      throw new SbomInputError(`bun.lock does not resolve production dependency "${dependency}" declared in package.json`);
    }
    rootDependencies.add(refForKey(key));
    enqueue(key);
  }
  edges.set(rootRef, rootDependencies);

  while (queue.length > 0) {
    const key = queue.shift() as string;
    const entry = entries.get(key) as LockEntry;
    const ref = packageUrl(entry.name, entry.version);
    let dependsOn = edges.get(ref);
    if (dependsOn === undefined) {
      dependsOn = new Set<string>();
      edges.set(ref, dependsOn);
    }
    const addDependencies = (names: string[], field: string, required: boolean): void => {
      for (const dependency of names) {
        const dependencyKey = resolveDependencyKey(entries, key, dependency);
        if (dependencyKey === null) {
          if (required) {
            throw new SbomInputError(
              `bun.lock does not resolve ${field} "${dependency}" of "${entry.name}@${entry.version}"`,
            );
          }
          // Optional and peer dependencies that are not installed/locked are not part of the closure.
          continue;
        }
        dependsOn.add(refForKey(dependencyKey));
        enqueue(dependencyKey);
      }
    };
    addDependencies(entry.dependencies, "dependency", true);
    addDependencies(entry.optionalDependencies, "optional dependency", false);
    addDependencies(entry.peerDependencies, "peer dependency", false);
  }

  const componentByRef = new Map<string, CycloneDxComponent>();
  for (const key of [...discovered].sort(compareStrings)) {
    const entry = entries.get(key) as LockEntry;
    const ref = packageUrl(entry.name, entry.version);
    if (componentByRef.has(ref)) continue;
    const component: CycloneDxComponent = {
      type: "library",
      "bom-ref": ref,
      name: entry.name,
      version: entry.version,
      purl: ref,
    };
    const license = readInstalledLicense(rootDir, key, entry.name, entry.version, entries);
    if (license !== null) component.licenses = licenseChoices(license);
    componentByRef.set(ref, component);
  }
  const components = [...componentByRef.values()].sort(
    (left, right) => compareStrings(left.name, right.name) || compareStrings(left.version, right.version),
  );

  const dependencies: CycloneDxDependency[] = [];
  for (const component of components) {
    const ref = component["bom-ref"];
    dependencies.push({ ref, dependsOn: [...(edges.get(ref) ?? [])].sort(compareStrings) });
  }
  dependencies.push({ ref: rootRef, dependsOn: [...rootDependencies].sort(compareStrings) });
  dependencies.sort((left, right) => compareStrings(left.ref, right.ref));

  const rootComponent: CycloneDxComponent = {
    type: "application",
    "bom-ref": rootRef,
    name: manifest.name,
    version: manifest.version,
    purl: rootRef,
  };
  if (manifest.license !== null) rootComponent.licenses = licenseChoices(manifest.license);

  return {
    bomFormat: SBOM_BOM_FORMAT,
    specVersion: SBOM_SPEC_VERSION,
    version: 1,
    metadata: { component: rootComponent },
    components,
    dependencies,
  };
}

/** Stable serialization: 2-space JSON with a trailing newline (no timestamps/paths). */
export function serializeSbom(sbom: CycloneDxSbom): string {
  return `${JSON.stringify(sbom, null, 2)}\n`;
}

/**
 * Regenerate the expected SBOM in memory and compare it with outPath without
 * writing. Missing targets and differing bytes both report SBOM_DRIFT.
 */
export function checkSbom(rootDir: string, outPath: string): SbomCheckResult {
  const expected = serializeSbom(generateSbom(rootDir));
  let actual: string;
  try {
    actual = readFileSync(outPath, "utf-8");
  } catch (error) {
    if (isMissingFileError(error)) return { ok: false, code: "SBOM_DRIFT", reason: "missing", path: outPath };
    return { ok: false, code: "SBOM_DRIFT", reason: "different", path: outPath, detail: errorMessage(error) };
  }
  if (actual !== expected) return { ok: false, code: "SBOM_DRIFT", reason: "different", path: outPath };
  return { ok: true, path: outPath };
}

// ─── GitHub Actions pin policy ──────────────────────────────────────────

const LOCAL_ACTION_PATTERN = /^\.\//;
// owner/repo[/path]@<40-hex commit sha>; reusable workflows may add a path segment.
const PINNED_ACTION_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.\-/]+)?@[0-9a-fA-F]{40}$/;

/** True when a workflow `uses:` value is a local `./` action or pinned to a full commit SHA. */
export function isPinnedActionRef(uses: string): boolean {
  const value = uses.trim();
  if (LOCAL_ACTION_PATTERN.test(value)) return true;
  return PINNED_ACTION_PATTERN.test(value);
}

function lineNumberAt(content: string, offset: number): number {
  const limit = Math.min(Math.max(offset, 0), content.length);
  let line = 1;
  for (let index = 0; index < limit; index += 1) {
    if (content.charCodeAt(index) === 10) line += 1;
  }
  return line;
}

function nodeOffset(node: unknown): number {
  if (isRecord(node)) {
    const range = node.range;
    if (Array.isArray(range) && typeof range[0] === "number") return range[0];
  }
  return 0;
}

function yamlInvalidFinding(file: string, message: string): WorkflowPinFinding {
  return {
    code: "WORKFLOW_YAML_INVALID",
    file,
    line: 1,
    uses: "",
    message: `workflow is not valid YAML: ${message}`,
  };
}

/**
 * Check every `uses:` entry in a single workflow's YAML text. Floating tags
 * (for example `actions/checkout@v4`) produce ACTION_NOT_PINNED findings;
 * local `./` actions and 40-hex SHA pins (with or without a `# vN` comment)
 * are allowed. Comments and block-scalar text are ignored by YAML parsing.
 */
export function checkWorkflowText(content: string, file = "<workflow>"): WorkflowPinFinding[] {
  let doc: ReturnType<typeof parseDocument>;
  try {
    doc = parseDocument(content);
  } catch (error) {
    return [yamlInvalidFinding(file, errorMessage(error))];
  }
  if (doc.errors.length > 0) {
    return [yamlInvalidFinding(file, doc.errors[0]?.message ?? "parse error")];
  }

  const findings: WorkflowPinFinding[] = [];
  const visit = (node: unknown): void => {
    if (isMap(node)) {
      for (const pair of node.items) {
        if (isScalar(pair.key) && pair.key.value === "uses") {
          const valueNode = pair.value;
          const uses = isScalar(valueNode) && valueNode.value !== null && valueNode.value !== undefined
            ? String(valueNode.value)
            : "";
          if (!isPinnedActionRef(uses)) {
            findings.push({
              code: "ACTION_NOT_PINNED",
              file,
              line: lineNumberAt(content, nodeOffset(valueNode) || nodeOffset(pair.key)),
              uses,
              message: `uses: "${uses}" is not pinned to a 40-hex commit SHA (owner/repo@<sha> # vX.Y.Z, or ./local-action)`,
            });
          }
        }
        visit(pair.value);
      }
    } else if (isSeq(node)) {
      for (const item of node.items) visit(item);
    }
  };
  visit(doc.contents);
  return findings.sort((left, right) => left.line - right.line);
}

/**
 * Check all `.github/workflows/*.yml|yaml` files below a project root for
 * unpinned `uses:` references. Returns findings (empty = policy satisfied).
 * Throws when the workflows directory does not exist so a wrong root cannot
 * silently pass the policy check.
 */
export function checkWorkflowPins(rootDir: string, workflowDir = ".github/workflows"): WorkflowPinFinding[] {
  const directory = resolve(rootDir, workflowDir);
  if (!existsSync(directory)) throw new Error(`workflows directory not found: ${workflowDir}`);
  const names = readdirSync(directory)
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort(compareStrings);
  const findings: WorkflowPinFinding[] = [];
  for (const name of names) {
    const content = readFileSync(join(directory, name), "utf-8");
    findings.push(...checkWorkflowText(content, `${workflowDir}/${name}`));
  }
  return findings;
}

/** Alias matching the M-SUPPLY contract annotation name. */
export const workflowPinCheck = checkWorkflowPins;

// ─── CLI ────────────────────────────────────────────────────────────────

export const SBOM_USAGE = `Usage: bun run scripts/gen-sbom.ts [options]

Generate a deterministic CycloneDX 1.5 SBOM for the production dependency
closure (package.json + bun.lock; devDependencies excluded).

Options:
  --out <path>   Output path, relative to the project root (default: ${SBOM_DEFAULT_OUT})
  --check        Compare with the target file without writing; exit 1 on SBOM_DRIFT
  --root <dir>   Project root containing package.json and bun.lock (default: cwd)
  --help, -h     Show this help

Exit codes: 0 success; 1 SBOM_INPUT_INVALID or SBOM_DRIFT; 2 usage error.
`;

export interface CliIo {
  cwd?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

function displayPath(rootDir: string, targetPath: string): string {
  const relativePath = relative(rootDir, targetPath);
  if (relativePath !== "" && !relativePath.startsWith("..") && !isAbsolute(relativePath)) {
    return relativePath.split(sep).join("/");
  }
  return targetPath;
}

function writeFileAtomically(targetPath: string, content: string): void {
  const directory = dirname(targetPath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = join(directory, `.${basename(targetPath)}.${process.pid}.tmp`);
  try {
    writeFileSync(temporaryPath, content, "utf-8");
    renameSync(temporaryPath, targetPath);
  } catch (error) {
    try {
      rmSync(temporaryPath, { force: true });
    } catch {
      // best-effort cleanup; the original error is reported
    }
    throw error;
  }
}

function usageError(stderr: (text: string) => void, message: string): number {
  stderr(`FAIL USAGE: ${message}\n${SBOM_USAGE}`);
  return 2;
}

/** CLI entry point; exported so tests can exercise argument handling in-process. */
export function runCli(argv: readonly string[], io: CliIo = {}): number {
  const cwd = io.cwd ?? process.cwd();
  const stdout = io.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr = io.stderr ?? ((text: string) => process.stderr.write(text));

  let outArgument: string | undefined;
  let rootArgument: string | undefined;
  let check = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] as string;
    if (argument === "--help" || argument === "-h") {
      stdout(SBOM_USAGE);
      return 0;
    }
    if (argument === "--check") {
      check = true;
      continue;
    }
    if (argument === "--out" || argument === "--root") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) return usageError(stderr, `${argument} requires a path`);
      if (argument === "--out") outArgument = value;
      else rootArgument = value;
      index += 1;
      continue;
    }
    if (argument.startsWith("--out=")) {
      outArgument = argument.slice("--out=".length);
      if (outArgument === "") return usageError(stderr, "--out requires a path");
      continue;
    }
    if (argument.startsWith("--root=")) {
      rootArgument = argument.slice("--root=".length);
      if (rootArgument === "") return usageError(stderr, "--root requires a path");
      continue;
    }
    return usageError(stderr, `unknown argument "${argument}"`);
  }

  const rootDir = resolve(cwd, rootArgument ?? ".");
  const outPath = outArgument === undefined ? join(rootDir, SBOM_DEFAULT_OUT) : resolve(rootDir, outArgument);

  if (check) {
    try {
      const result = checkSbom(rootDir, outPath);
      if (result.ok) {
        stdout(`PASS SBOM matches: ${displayPath(rootDir, outPath)}\n`);
        return 0;
      }
      const reason = result.reason === "missing" ? "is missing" : "differs from the generated SBOM";
      const detail = result.detail === undefined ? "" : ` (${result.detail})`;
      stderr(`FAIL SBOM_DRIFT: ${displayPath(rootDir, outPath)} ${reason}${detail}\n`);
      return 1;
    } catch (error) {
      if (error instanceof SbomInputError) {
        stderr(`FAIL SBOM_INPUT_INVALID: ${error.message}\n`);
        return 1;
      }
      stderr(`FAIL SBOM_DRIFT: ${errorMessage(error)}\n`);
      return 1;
    }
  }

  try {
    const sbom = generateSbom(rootDir);
    writeFileAtomically(outPath, serializeSbom(sbom));
    stdout(`PASS SBOM written: ${displayPath(rootDir, outPath)} (${sbom.components.length} components)\n`);
    return 0;
  } catch (error) {
    if (error instanceof SbomInputError) {
      stderr(`FAIL SBOM_INPUT_INVALID: ${error.message}\n`);
      return 1;
    }
    stderr(`FAIL SBOM_WRITE_FAILED: ${errorMessage(error)}\n`);
    return 1;
  }
}

if (import.meta.main) {
  process.exit(runCli(process.argv.slice(2)));
}
