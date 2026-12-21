/**
 * M-SUPPLY verification: deterministic production SBOM, CLI drift/input
 * handling, immutable GitHub Actions pins and release workflow wiring.
 * Uses temp fixture projects only; never writes the repository's dist/.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  SBOM_DEFAULT_OUT,
  SbomInputError,
  checkWorkflowPins,
  checkWorkflowText,
  generateSbom,
  isPinnedActionRef,
  packageUrl,
  serializeSbom,
  type CycloneDxSbom,
} from "../scripts/gen-sbom";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const SCRIPT_PATH = join(REPO_ROOT, "scripts", "gen-sbom.ts");
const CI_WORKFLOW = join(REPO_ROOT, ".github", "workflows", "ci.yml");
const RELEASE_WORKFLOW = join(REPO_ROOT, ".github", "workflows", "release.yml");
const ARCHIFY_PACK_DIR = join(REPO_ROOT, "packages", "archify-pack");
const ARCHIFY_ARCHIVE_RELATIVE = "packages/archify-pack/assets/archify-pack-3.4.0.tgz";
const ARCHIFY_ARCHIVE = join(REPO_ROOT, ...ARCHIFY_ARCHIVE_RELATIVE.split("/"));
const ARCHIFY_ARCHIVE_SHA256 = "18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002";
const ARCHIFY_PIN_PATH = join(ARCHIFY_PACK_DIR, "ARCHIFY_PIN.json");
const ARCHIFY_PACK_VERSION = "3.4.0";
const ARCHIFY_PACK_COMMIT = "50e924bcff4a9c89feb831b3ba94539e9cd84f72";
const SKILL_PACKS_DIR = join(REPO_ROOT, "packages", "skill-packs");
const SKILL_PACKS_PIN_PATH = join(SKILL_PACKS_DIR, "PACKS_PIN.json");
const SKILL_PACKS_LICENSES_DIR = join(SKILL_PACKS_DIR, "licenses");
const DEV_SKILLS_ARCHIVE_RELATIVE = "packages/skill-packs/assets/dev-skills-pack-0.25.0.tgz";
const DEV_SKILLS_ARCHIVE = join(REPO_ROOT, ...DEV_SKILLS_ARCHIVE_RELATIVE.split("/"));
const DEV_SKILLS_ARCHIVE_SHA256 = "403a51e5cc5556ae2a5cf3a0beec4813ce383bc0091c1acb5fbeb30b769208ab";
const DEV_SKILLS_ARCHIVE_BYTES = 2_597_958;
const DEV_SKILLS_VERSION = "0.25.0";
const DEV_SKILLS_COMMIT = "aaa962ce1f4c89859f6970b23edf5bbf9c57a015";
const DEVOPS_SECURITY_ARCHIVE_RELATIVE = "packages/skill-packs/assets/devops-security-pack-2.0.0.tgz";
const DEVOPS_SECURITY_ARCHIVE = join(REPO_ROOT, ...DEVOPS_SECURITY_ARCHIVE_RELATIVE.split("/"));
const DEVOPS_SECURITY_ARCHIVE_SHA256 = "514f0c274eb10b89fbc1ac058f804d8a441b655617085af4c9bced331dec8031";
const DEVOPS_SECURITY_ARCHIVE_BYTES = 659_374;
const DEVOPS_SECURITY_VERSION = "2.0.0";
const DEVOPS_SECURITY_COMMIT = "0365f57a079b1332f95cf26e31dd2d5332a8399f";

interface PackageManifest {
  name: string;
  version: string;
  license?: string;
  files?: string[];
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface SkillPackPin {
  version: string;
  upstreamCommit: string;
  dir: string;
  archive: string;
  archiveSha256: string;
  archiveBytes: number;
}

const PACKAGE_JSON = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf-8")) as PackageManifest;

const temporaryDirs: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  temporaryDirs.push(directory);
  return directory;
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Run tar without a shell and return stdout, failing loudly on errors. */
function runTar(args: string[]): string {
  const result = spawnSync("tar", args, { encoding: "utf-8", timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error !== undefined) throw new Error(`tar failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`tar exited ${String(result.status)}: ${(result.stderr ?? "").trim()}`);
  return result.stdout ?? "";
}

function listArchiveEntries(archive: string): string[] {
  return runTar(["-tzf", archive])
    .split(/\r?\n/u)
    .map((entry) => entry.trim().replace(/^\.\//u, ""))
    .filter((entry) => entry !== "");
}

function archiveFileText(archive: string, entry: string): string {
  return runTar(["-xOzf", archive, entry]);
}

function listArchiveTypes(archive: string): string[] {
  return runTar(["-tvzf", archive])
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== "")
    .map((line) => line.trimStart()[0]);
}

function unsafeArchiveEntries(entries: string[]): string[] {
  return entries.filter(
    (entry) =>
      entry.startsWith("/") ||
      /^[A-Za-z]:/u.test(entry) ||
      entry.includes("\\") ||
      entry.split("/").includes(".."),
  );
}

function workflowJobBlock(workflow: string, jobId: string): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `  ${jobId}:`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}[A-Za-z0-9_-]+:\s*$/u.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

function workflowStepBlock(workflow: string, stepName: string): string {
  const marker = `      - name: ${stepName}`;
  const start = workflow.indexOf(marker);
  if (start === -1) return "";
  const next = workflow.indexOf("\n      - ", start + marker.length);
  return workflow.slice(start, next === -1 ? undefined : next);
}

function writeInstalledManifest(
  root: string,
  segments: string[],
  manifest: Record<string, unknown>,
): void {
  writeJson(join(root, "node_modules", ...segments, "package.json"), manifest);
}

/**
 * Fixture project exercising the production closure:
 * root -> alpha, beta (devtool is dev-only and must be excluded);
 * alpha -> nested shared@2.0.0 + gamma;
 * beta -> top-level shared@1.0.0 + peer gamma (resolved via beta/gamma, a
 * duplicate lock key for the same gamma@1.0.0 component);
 * gamma -> missing optional/peer dependencies (ignored when not in the lock).
 */
function createFixture(): string {
  const root = tempDir("mygrace-sbom-fixture-");
  writeJson(join(root, "package.json"), {
    name: "fixture-app",
    version: "1.2.3",
    license: "MIT",
    dependencies: { alpha: "^1.0.0", beta: "^1.0.0" },
    devDependencies: { devtool: "^9.0.0" },
  });
  writeJson(join(root, "bun.lock"), {
    lockfileVersion: 1,
    configVersion: 1,
    workspaces: {
      "": {
        name: "fixture-app",
        dependencies: { alpha: "^1.0.0", beta: "^1.0.0" },
        devDependencies: { devtool: "^9.0.0" },
      },
    },
    packages: {
      alpha: ["alpha@1.0.0", "", { dependencies: { shared: "^2.0.0", gamma: "^1.0.0" } }, "sha512-alpha"],
      "alpha/shared": ["shared@2.0.0", "", {}, "sha512-shared2"],
      beta: [
        "beta@1.0.0",
        "",
        { dependencies: { shared: "^1.0.0" }, peerDependencies: { gamma: "^1.0.0" } },
        "sha512-beta",
      ],
      "beta/gamma": ["gamma@1.0.0", "", {}, "sha512-gamma"],
      gamma: [
        "gamma@1.0.0",
        "",
        { optionalDependencies: { "missing-optional": "^1.0.0" }, peerDependencies: { "missing-peer": "^1.0.0" } },
        "sha512-gamma",
      ],
      shared: ["shared@1.0.0", "", {}, "sha512-shared1"],
      devtool: ["devtool@9.0.0", "", { dependencies: { shared: "^1.0.0" } }, "sha512-devtool"],
    },
  });
  writeInstalledManifest(root, ["alpha"], { name: "alpha", version: "1.0.0", license: "MIT" });
  writeInstalledManifest(root, ["beta"], { name: "beta", version: "1.0.0", license: "Apache-2.0" });
  writeInstalledManifest(root, ["gamma"], { name: "gamma", version: "1.0.0", license: { type: "ISC" } });
  writeInstalledManifest(root, ["shared"], { name: "shared", version: "1.0.0", license: "BSD-3-Clause" });
  writeInstalledManifest(root, ["alpha", "node_modules", "shared"], {
    name: "shared",
    version: "2.0.0",
    license: "MIT",
  });
  writeInstalledManifest(root, ["devtool"], { name: "devtool", version: "9.0.0", license: "MIT" });
  return root;
}

function createMinimalProject(): string {
  const root = tempDir("mygrace-sbom-minimal-");
  writeJson(join(root, "package.json"), {
    name: "minimal-app",
    version: "1.0.0",
    dependencies: { lib: "^1.0.0" },
  });
  writeJson(join(root, "bun.lock"), {
    lockfileVersion: 1,
    configVersion: 1,
    packages: { lib: ["lib@1.0.0", "", {}, "sha512-lib"] },
  });
  return root;
}

function expectInputInvalid(root: string): SbomInputError {
  try {
    generateSbom(root);
  } catch (error) {
    expect(error).toBeInstanceOf(SbomInputError);
    const inputError = error as SbomInputError;
    expect(inputError.code).toBe("SBOM_INPUT_INVALID");
    expect(inputError.message.length).toBeGreaterThan(0);
    return inputError;
  }
  throw new Error("expected generateSbom to reject the invalid input");
}

interface CliResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runSbomCli(cwd: string, args: string[]): CliResult {
  const result = spawnSync(process.execPath, ["run", SCRIPT_PATH, ...args], {
    cwd,
    encoding: "utf-8",
    env: { ...process.env },
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

// ─── fixture SBOM behavior ──────────────────────────────────────────────

describe("generateSbom fixture closure", () => {
  test("emits deterministic CycloneDX 1.5 with production-only components, licenses and graph", () => {
    const root = createFixture();
    const sbom = generateSbom(root);
    const expectedText = serializeSbom(sbom);
    expect(serializeSbom(generateSbom(root))).toBe(expectedText);

    expect(sbom.bomFormat).toBe("CycloneDX");
    expect(sbom.specVersion).toBe("1.5");
    expect(sbom.version).toBe(1);
    expect(sbom.metadata.component).toEqual({
      type: "application",
      "bom-ref": "pkg:npm/fixture-app@1.2.3",
      name: "fixture-app",
      version: "1.2.3",
      purl: "pkg:npm/fixture-app@1.2.3",
      licenses: [{ license: { id: "MIT" } }],
    });

    // Sorted by name then version; dev-only devtool is absent; duplicate lock
    // keys (gamma and beta/gamma) collapse to one component.
    expect(sbom.components.map((component) => `${component.name}@${component.version}`)).toEqual([
      "alpha@1.0.0",
      "beta@1.0.0",
      "gamma@1.0.0",
      "shared@1.0.0",
      "shared@2.0.0",
    ]);
    expect(sbom.components.filter((component) => component.name === "gamma")).toHaveLength(1);
    expect(sbom.components.some((component) => component.name === "devtool")).toBe(false);

    const byRef = new Map(sbom.components.map((component) => [component["bom-ref"], component]));
    expect(byRef.get("pkg:npm/alpha@1.0.0")?.licenses).toEqual([{ license: { id: "MIT" } }]);
    expect(byRef.get("pkg:npm/beta@1.0.0")?.licenses).toEqual([{ license: { id: "Apache-2.0" } }]);
    expect(byRef.get("pkg:npm/gamma@1.0.0")?.licenses).toEqual([{ license: { id: "ISC" } }]);
    expect(byRef.get("pkg:npm/shared@1.0.0")?.licenses).toEqual([{ license: { id: "BSD-3-Clause" } }]);
    // shared@2.0.0's license comes from node_modules/alpha/node_modules/shared.
    expect(byRef.get("pkg:npm/shared@2.0.0")).toEqual({
      type: "library",
      "bom-ref": "pkg:npm/shared@2.0.0",
      name: "shared",
      version: "2.0.0",
      purl: "pkg:npm/shared@2.0.0",
      licenses: [{ license: { id: "MIT" } }],
    });

    const dependencies = new Map(sbom.dependencies.map((dependency) => [dependency.ref, dependency.dependsOn]));
    expect(dependencies.get("pkg:npm/fixture-app@1.2.3")).toEqual(["pkg:npm/alpha@1.0.0", "pkg:npm/beta@1.0.0"]);
    expect(dependencies.get("pkg:npm/alpha@1.0.0")).toEqual(["pkg:npm/gamma@1.0.0", "pkg:npm/shared@2.0.0"]);
    expect(dependencies.get("pkg:npm/beta@1.0.0")).toEqual(["pkg:npm/gamma@1.0.0", "pkg:npm/shared@1.0.0"]);
    expect(dependencies.get("pkg:npm/gamma@1.0.0")).toEqual([]);
    expect(dependencies.get("pkg:npm/shared@1.0.0")).toEqual([]);
    expect(dependencies.get("pkg:npm/shared@2.0.0")).toEqual([]);

    const refs = new Set(["pkg:npm/fixture-app@1.2.3", ...sbom.components.map((component) => component["bom-ref"])]);
    expect(sbom.dependencies).toHaveLength(refs.size);
    expect(new Set(sbom.dependencies.map((dependency) => dependency.ref)).size).toBe(sbom.dependencies.length);
    for (const dependency of sbom.dependencies) {
      expect(refs.has(dependency.ref)).toBe(true);
      expect(new Set(dependency.dependsOn).size).toBe(dependency.dependsOn.length);
      expect([...dependency.dependsOn].sort()).toEqual(dependency.dependsOn);
      expect(dependency.dependsOn).not.toContain(dependency.ref);
      for (const target of dependency.dependsOn) expect(refs.has(target)).toBe(true);
    }
  });

  test("omits licenses when installed metadata is unavailable", () => {
    const root = tempDir("mygrace-sbom-nometa-");
    writeJson(join(root, "package.json"), {
      name: "no-meta-app",
      version: "0.1.0",
      dependencies: { "no-meta": "^1.0.0" },
    });
    writeJson(join(root, "bun.lock"), {
      lockfileVersion: 1,
      configVersion: 1,
      packages: { "no-meta": ["no-meta@1.0.0", "", {}, "sha512-nometa"] },
    });
    const sbom = generateSbom(root);
    expect(sbom.components).toEqual([
      {
        type: "library",
        "bom-ref": "pkg:npm/no-meta@1.0.0",
        name: "no-meta",
        version: "1.0.0",
        purl: "pkg:npm/no-meta@1.0.0",
      },
    ]);
    expect(sbom.components[0]?.licenses).toBeUndefined();
  });

  test("encodes scoped package purls", () => {
    expect(packageUrl("@scope/pkg", "1.2.3")).toBe("pkg:npm/%40scope/pkg@1.2.3");
    expect(packageUrl("plain", "1.2.3")).toBe("pkg:npm/plain@1.2.3");
  });
});

// ─── CLI behavior and invalid input ─────────────────────────────────────

describe("gen-sbom CLI", () => {
  test("writes --out and default dist path deterministically; --check detects drift", () => {
    const root = createFixture();
    const expected = serializeSbom(generateSbom(root));
    const relativeOut = "custom/nested/sbom.json";
    const outPath = join(root, relativeOut);

    const written = runSbomCli(root, ["--out", relativeOut]);
    expect(written.status).toBe(0);
    expect(written.stdout).toContain("PASS SBOM written");
    expect(readFileSync(outPath, "utf-8")).toBe(expected);

    const matching = runSbomCli(root, ["--out", relativeOut, "--check"]);
    expect(matching.status).toBe(0);
    expect(matching.stdout).toContain("PASS SBOM matches");
    expect(readFileSync(outPath, "utf-8")).toBe(expected);

    // Default output is dist/mygrace-sbom.cdx.json relative to the project root.
    const defaultRun = runSbomCli(root, []);
    expect(defaultRun.status).toBe(0);
    expect(readFileSync(join(root, SBOM_DEFAULT_OUT), "utf-8")).toBe(expected);

    // --root selects the fixture while cwd stays the repository root; --out is
    // resolved relative to that project root.
    const rootRelative = runSbomCli(REPO_ROOT, ["--root", root, "--out", "via-root/sbom.json"]);
    expect(rootRelative.status).toBe(0);
    expect(readFileSync(join(root, "via-root", "sbom.json"), "utf-8")).toBe(expected);

    // Drift: modified target is reported and never overwritten by --check.
    const driftedText = `${expected}\n`;
    writeFileSync(outPath, driftedText, "utf-8");
    const drifted = runSbomCli(root, ["--out", relativeOut, "--check"]);
    expect(drifted.status).toBe(1);
    expect(drifted.stderr).toContain("SBOM_DRIFT");
    expect(readFileSync(outPath, "utf-8")).toBe(driftedText);

    // Missing target: drift, and --check does not create the file.
    const missing = runSbomCli(root, ["--out", "missing/sbom.json", "--check"]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("SBOM_DRIFT");
    expect(existsSync(join(root, "missing", "sbom.json"))).toBe(false);
  });

  test("reports usage errors with exit 2 and supports --help", () => {
    const root = createFixture();
    const unknown = runSbomCli(root, ["--not-a-flag"]);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("FAIL USAGE");

    const missingValue = runSbomCli(root, ["--out"]);
    expect(missingValue.status).toBe(2);
    expect(missingValue.stderr).toContain("FAIL USAGE");

    const missingRootValue = runSbomCli(root, ["--root"]);
    expect(missingRootValue.status).toBe(2);

    const help = runSbomCli(root, ["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--out");
    expect(help.stdout).toContain("--check");
    expect(help.stdout).toContain(SBOM_DEFAULT_OUT);
  });

  test("malformed input exits 1 with SBOM_INPUT_INVALID and no partial write", () => {
    // Malformed package.json: existing output is untouched and no new file appears.
    const badPackageRoot = tempDir("mygrace-sbom-badpkg-");
    writeFileSync(join(badPackageRoot, "package.json"), "{ not valid json", "utf-8");
    writeFileSync(join(badPackageRoot, "existing.json"), "SENTINEL\n", "utf-8");
    const existing = runSbomCli(badPackageRoot, ["--out", "existing.json"]);
    expect(existing.status).toBe(1);
    expect(existing.stderr).toContain("SBOM_INPUT_INVALID");
    expect(readFileSync(join(badPackageRoot, "existing.json"), "utf-8")).toBe("SENTINEL\n");
    const fresh = runSbomCli(badPackageRoot, ["--out", "fresh.json"]);
    expect(fresh.status).toBe(1);
    expect(fresh.stderr).toContain("SBOM_INPUT_INVALID");
    expect(existsSync(join(badPackageRoot, "fresh.json"))).toBe(false);

    // Malformed bun.lock: same contract.
    const badLockRoot = createMinimalProject();
    writeFileSync(join(badLockRoot, "bun.lock"), "{ broken", "utf-8");
    const lockFailure = runSbomCli(badLockRoot, ["--out", "out.json"]);
    expect(lockFailure.status).toBe(1);
    expect(lockFailure.stderr).toContain("SBOM_INPUT_INVALID");
    expect(existsSync(join(badLockRoot, "out.json"))).toBe(false);

    // --check on malformed input also fails as input invalid (not drift).
    const checkFailure = runSbomCli(badLockRoot, ["--check", "--out", "out.json"]);
    expect(checkFailure.status).toBe(1);
    expect(checkFailure.stderr).toContain("SBOM_INPUT_INVALID");
  });

  test("rejects missing or malformed package.json and bun.lock inputs", () => {
    const empty = tempDir("mygrace-sbom-empty-");
    expect(expectInputInvalid(empty).message).toContain("package.json");

    const brokenJson = createMinimalProject();
    writeFileSync(join(brokenJson, "package.json"), "{", "utf-8");
    expect(expectInputInvalid(brokenJson).message).toContain("package.json");

    const missingVersion = createMinimalProject();
    writeJson(join(missingVersion, "package.json"), { name: "no-version" });
    expect(expectInputInvalid(missingVersion).message).toContain("version");

    const missingLock = createMinimalProject();
    rmSync(join(missingLock, "bun.lock"));
    expect(expectInputInvalid(missingLock).message).toContain("bun.lock");

    const brokenLock = createMinimalProject();
    writeFileSync(join(brokenLock, "bun.lock"), "{ broken", "utf-8");
    expect(expectInputInvalid(brokenLock).message).toContain("bun.lock");

    const noPackages = createMinimalProject();
    writeJson(join(noPackages, "bun.lock"), { lockfileVersion: 1 });
    expect(expectInputInvalid(noPackages).message).toContain("packages");

    const unresolvedRoot = createMinimalProject();
    writeJson(join(unresolvedRoot, "package.json"), {
      name: "minimal-app",
      version: "1.0.0",
      dependencies: { lib: "^1.0.0", absent: "^1.0.0" },
    });
    expect(expectInputInvalid(unresolvedRoot).message).toContain("absent");

    const unresolvedTransitive = createMinimalProject();
    writeJson(join(unresolvedTransitive, "bun.lock"), {
      lockfileVersion: 1,
      packages: { lib: ["lib@1.0.0", "", { dependencies: { ghost: "^1.0.0" } }, "sha512-lib"] },
    });
    expect(expectInputInvalid(unresolvedTransitive).message).toContain("ghost");

    const malformedEntry = createMinimalProject();
    writeJson(join(malformedEntry, "bun.lock"), {
      lockfileVersion: 1,
      packages: { lib: ["not-a-resolution", "", {}, "sha512-lib"] },
    });
    expect(expectInputInvalid(malformedEntry).message).toContain("resolution");
  });
});

// ─── repository SBOM ────────────────────────────────────────────────────

describe("repository SBOM", () => {
  test("is deterministic, CycloneDX 1.5, with root metadata and no volatile data", () => {
    const first = generateSbom(REPO_ROOT);
    const text = serializeSbom(first);
    expect(serializeSbom(generateSbom(REPO_ROOT))).toBe(text);
    expect(text.endsWith("\n")).toBe(true);

    const parsed = JSON.parse(text) as CycloneDxSbom;
    expect(parsed.bomFormat).toBe("CycloneDX");
    expect(parsed.specVersion).toBe("1.5");
    expect(parsed.version).toBe(1);
    expect(parsed.metadata.component.name).toBe(PACKAGE_JSON.name);
    expect(parsed.metadata.component.version).toBe(PACKAGE_JSON.version);
    expect(parsed.metadata.component.purl).toBe(packageUrl(PACKAGE_JSON.name, PACKAGE_JSON.version));
    expect(parsed.metadata.component.licenses).toEqual([{ license: { id: "MIT" } }]);

    // No volatile timestamps or absolute filesystem paths in the artifact.
    expect(text).not.toContain("timestamp");
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    expect(text).not.toContain(REPO_ROOT);
    expect(text).not.toContain(join(REPO_ROOT, "node_modules"));
  });

  test("covers the production closure, excludes devDependencies and records versions/purls/licenses", () => {
    const sbom = generateSbom(REPO_ROOT);
    const names = new Set(sbom.components.map((component) => component.name));
    const production = PACKAGE_JSON.dependencies ?? {};
    const development = PACKAGE_JSON.devDependencies ?? {};

    for (const name of Object.keys(production)) expect(names.has(name)).toBe(true);
    for (const name of Object.keys(development)) expect(names.has(name)).toBe(false);
    for (const devOnly of ["typescript", "playwright", "playwright-core", "gpt-tokenizer", "bun-types", "undici-types"]) {
      expect(names.has(devOnly)).toBe(false);
    }
    // Direct/transitive production packages.
    for (const name of ["express", "zod", "ajv", "hono", "@hono/node-server", "content-type", "body-parser"]) {
      expect(names.has(name)).toBe(true);
    }

    const citty = sbom.components.find((component) => component.name === "citty");
    const cittyManifest = readJson<{ version: string; license: string }>(
      join(REPO_ROOT, "node_modules", "citty", "package.json"),
    );
    expect(citty?.version).toBe(cittyManifest.version);
    expect(citty?.purl).toBe(`pkg:npm/citty@${cittyManifest.version}`);
    expect(citty?.licenses).toEqual([{ license: { id: cittyManifest.license } }]);

    const sdk = sbom.components.find((component) => component.name === "@modelcontextprotocol/sdk");
    const sdkManifest = readJson<{ version: string; license: string }>(
      join(REPO_ROOT, "node_modules", "@modelcontextprotocol", "sdk", "package.json"),
    );
    expect(sdk?.version).toBe(sdkManifest.version);
    expect(sdk?.purl).toBe(`pkg:npm/%40modelcontextprotocol/sdk@${sdkManifest.version}`);
    expect(sdk?.licenses).toEqual([{ license: { id: sdkManifest.license } }]);

    // Multiple versions of the same package are distinct components; the nested
    // (newer) content-type version resolves to its own installed manifest.
    const contentTypes = sbom.components.filter((component) => component.name === "content-type");
    expect(contentTypes.length).toBeGreaterThanOrEqual(2);
    const nestedManifest = readJson<{ version: string; license: string }>(
      join(REPO_ROOT, "node_modules", "body-parser", "node_modules", "content-type", "package.json"),
    );
    const topLevelManifest = readJson<{ version: string; license: string }>(
      join(REPO_ROOT, "node_modules", "content-type", "package.json"),
    );
    expect(nestedManifest.version).not.toBe(topLevelManifest.version);
    const nested = contentTypes.find((component) => component.version === nestedManifest.version);
    const topLevel = contentTypes.find((component) => component.version === topLevelManifest.version);
    expect(nested?.purl).toBe(`pkg:npm/content-type@${nestedManifest.version}`);
    expect(nested?.licenses).toEqual([{ license: { id: nestedManifest.license } }]);
    expect(topLevel?.purl).toBe(`pkg:npm/content-type@${topLevelManifest.version}`);
    expect(topLevel?.licenses).toEqual([{ license: { id: topLevelManifest.license } }]);

    // Components are sorted by name then version and carry complete identities.
    const sorted = [...sbom.components]
      .sort((left, right) => {
        if (left.name !== right.name) return left.name < right.name ? -1 : 1;
        if (left.version !== right.version) return left.version < right.version ? -1 : 1;
        return 0;
      })
      .map((component) => component["bom-ref"]);
    expect(sbom.components.map((component) => component["bom-ref"])).toEqual(sorted);
    for (const component of sbom.components) {
      expect(component.type).toBe("library");
      expect(component.name.length).toBeGreaterThan(0);
      expect(component.version.length).toBeGreaterThan(0);
      expect(component["bom-ref"]).toBe(component.purl);
      expect(component.purl).toBe(packageUrl(component.name, component.version));
      if (component.licenses !== undefined) {
        expect(component.licenses.length).toBeGreaterThan(0);
        const license = component.licenses[0]?.license;
        expect(typeof license?.id === "string" || typeof license?.name === "string").toBe(true);
      }
    }
  });

  test("dependency graph covers the closure with resolved nested versions and no duplicates", () => {
    const sbom = generateSbom(REPO_ROOT);
    const rootRef = sbom.metadata.component["bom-ref"] as string;
    const componentRefs = new Set(sbom.components.map((component) => component["bom-ref"]));
    const allRefs = new Set([rootRef, ...componentRefs]);
    const dependencies = new Map(sbom.dependencies.map((dependency) => [dependency.ref, dependency.dependsOn]));

    expect(sbom.dependencies).toHaveLength(allRefs.size);
    expect(dependencies.size).toBe(sbom.dependencies.length);
    for (const component of sbom.components) expect(dependencies.has(component["bom-ref"])).toBe(true);
    for (const dependency of sbom.dependencies) {
      expect(allRefs.has(dependency.ref)).toBe(true);
      expect(new Set(dependency.dependsOn).size).toBe(dependency.dependsOn.length);
      expect([...dependency.dependsOn].sort()).toEqual(dependency.dependsOn);
      expect(dependency.dependsOn).not.toContain(dependency.ref);
      for (const target of dependency.dependsOn) expect(allRefs.has(target)).toBe(true);
    }

    const directRefs = Object.keys(PACKAGE_JSON.dependencies ?? {})
      .flatMap((name) => sbom.components.filter((component) => component.name === name).map((component) => component["bom-ref"]))
      .sort();
    expect(dependencies.get(rootRef)).toEqual(directRefs);

    const nestedContentType = readJson<{ version: string }>(
      join(REPO_ROOT, "node_modules", "body-parser", "node_modules", "content-type", "package.json"),
    );
    const topContentType = readJson<{ version: string }>(
      join(REPO_ROOT, "node_modules", "content-type", "package.json"),
    );
    const bodyParser = sbom.components.find((component) => component.name === "body-parser");
    const express = sbom.components.find((component) => component.name === "express");
    expect(bodyParser).toBeDefined();
    expect(express).toBeDefined();
    const bodyParserDeps = dependencies.get(bodyParser?.["bom-ref"] as string) ?? [];
    const expressDeps = dependencies.get(express?.["bom-ref"] as string) ?? [];
    expect(bodyParserDeps).toContain(`pkg:npm/content-type@${nestedContentType.version}`);
    expect(bodyParserDeps).not.toContain(`pkg:npm/content-type@${topContentType.version}`);
    expect(expressDeps).toContain(`pkg:npm/content-type@${topContentType.version}`);
  });
});

// ─── workflow pin policy ────────────────────────────────────────────────

describe("GitHub Actions pin policy", () => {
  const checkoutSha = "11d5960a326750d5838078e36cf38b85af677262";
  const setupBunSha = "0c5077e51419868618aeaa5fe8019c62421857d6";
  const setupNodeSha = "49933ea5288caeca8642d1e84afbd3f7d6820020";
  const setupPythonSha = "a26af69be951a213d495a4c3e4e4022e16d87065";
  const attestSha = "e8998f949152b193b063cb0ec769d69d929409be";
  const uploadArtifactSha = "ea165f8d65b6e75b540449e92b4886f43607fa02";

  test("allows 40-hex SHA pins and local ./ actions, rejects floating refs", () => {
    const sha = "a".repeat(40);
    expect(isPinnedActionRef(`actions/checkout@${sha}`)).toBe(true);
    expect(isPinnedActionRef(`owner/repo/.github/workflows/reusable.yml@${sha}`)).toBe(true);
    expect(isPinnedActionRef("./.github/actions/local")).toBe(true);
    expect(isPinnedActionRef("actions/checkout@v4")).toBe(false);
    expect(isPinnedActionRef("actions/checkout@11d5960")).toBe(false);
    expect(isPinnedActionRef("docker://alpine:3.18")).toBe(false);
    expect(isPinnedActionRef("")).toBe(false);
  });

  test("checkWorkflowText flags only floating uses: entries", () => {
    const sha = "b".repeat(40);
    const workflow = [
      "name: pin fixture",
      "on: [push]",
      "jobs:",
      "  build:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: actions/checkout@${sha} # v4.4.0`,
      "      - uses: ./local-action",
      "      - uses: actions/setup-node@v4",
      "      - name: text in a run block is not a uses entry",
      "        run: |",
      '          echo "uses: actions/checkout@v4"',
      "      # - uses: actions/checkout@v4",
      "      - uses: owner/repo/.github/workflows/reusable.yml@v2",
      `      - uses: owner/repo/.github/workflows/reusable.yml@${"c".repeat(40)}`,
    ].join("\n");
    const findings = checkWorkflowText(workflow, ".github/workflows/fixture.yml");
    expect(findings.map((finding) => finding.code)).toEqual(["ACTION_NOT_PINNED", "ACTION_NOT_PINNED"]);
    expect(findings.map((finding) => finding.uses)).toEqual([
      "actions/setup-node@v4",
      "owner/repo/.github/workflows/reusable.yml@v2",
    ]);
    expect(findings.every((finding) => finding.file === ".github/workflows/fixture.yml")).toBe(true);
    expect(findings[0]?.line).toBe(9);
    expect(findings[1]?.line).toBe(14);
    expect(findings[0]?.message).toContain("40-hex commit SHA");
  });

  test("committed workflows satisfy the pin policy and pin all six actions", () => {
    expect(checkWorkflowPins(REPO_ROOT)).toEqual([]);
    const ci = readFileSync(CI_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    const release = readFileSync(RELEASE_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    for (const workflow of [ci, release]) {
      expect(checkWorkflowText(workflow, "workflow")).toEqual([]);
      expect(workflow).not.toMatch(/uses:\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@v\d/);
    }
    const combined = `${ci}\n${release}`;
    for (const sha of [checkoutSha, setupBunSha, setupNodeSha, setupPythonSha, attestSha, uploadArtifactSha]) {
      expect(combined).toContain(sha);
    }
    expect(ci).toContain(`actions/checkout@${checkoutSha} # v4.4.0`);
    expect(ci).toContain(`oven-sh/setup-bun@${setupBunSha} # v2.2.0`);
    expect(ci).toContain(`actions/setup-node@${setupNodeSha} # v4.4.0`);
    expect(ci).toContain(`actions/setup-python@${setupPythonSha} # v5.6.0`);
    expect(release).toContain(`actions/attest-build-provenance@${attestSha} # v2.4.0`);
    expect(release).toContain(`actions/upload-artifact@${uploadArtifactSha} # v4.6.2`);
  });

  test("reports invalid workflow YAML instead of silently passing", () => {
    const findings = checkWorkflowText("jobs:\n  build:\n    steps: [\n", "broken.yml");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe("WORKFLOW_YAML_INVALID");
  });
});

// ─── release / CI wiring and package scripts ────────────────────────────

describe("release supply-chain wiring", () => {
  test("release workflow packs, generates and checksums the SBOM, attests and attaches it", () => {
    const release = readFileSync(RELEASE_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    const packIndex = release.indexOf("bun pm pack --destination dist");
    const sbomIndex = release.indexOf("bun run scripts/gen-sbom.ts --out dist/mygrace-sbom.cdx.json");
    const sbomCheckIndex = release.indexOf("bun run scripts/gen-sbom.ts --check --out dist/mygrace-sbom.cdx.json");
    const checksumIndex = release.indexOf("sha256sum *.tgz mygrace-sbom.cdx.json > SHA256SUMS");
    const attestIndex = release.indexOf("uses: actions/attest-build-provenance@");
    const uploadIndex = release.indexOf("uses: actions/upload-artifact@");
    // Restrict the GitHub Release lookups to the release step so the header
    // comment mentioning `gh release create` cannot shadow the actual command.
    const releaseStepIndex = release.indexOf("- name: Create GitHub Release (tag push)");
    expect(releaseStepIndex).toBeGreaterThan(uploadIndex);
    const uploadReleaseIndex = release.indexOf("gh release upload");
    const createReleaseIndex = release.indexOf("gh release create", releaseStepIndex);

    expect(packIndex).toBeGreaterThan(-1);
    expect(sbomIndex).toBeGreaterThan(packIndex);
    expect(sbomCheckIndex).toBeGreaterThan(sbomIndex);
    expect(checksumIndex).toBeGreaterThan(sbomCheckIndex);
    expect(attestIndex).toBeGreaterThan(checksumIndex);
    expect(uploadIndex).toBeGreaterThan(attestIndex);
    expect(uploadReleaseIndex).toBeGreaterThan(releaseStepIndex);
    expect(createReleaseIndex).toBeGreaterThan(uploadReleaseIndex);

    // Build provenance covers both the tarball and the SBOM.
    const attestBlock = release.slice(attestIndex, uploadIndex);
    expect(attestBlock).toContain("subject-path: |");
    expect(attestBlock).toContain("dist/*.tgz");
    expect(attestBlock).toContain("dist/mygrace-sbom.cdx.json");

    // Workflow artifact upload contains tarball, SBOM and checksums.
    const uploadBlock = release.slice(uploadIndex, uploadReleaseIndex);
    expect(uploadBlock).toContain("dist/*.tgz");
    expect(uploadBlock).toContain("dist/mygrace-sbom.cdx.json");
    expect(uploadBlock).toContain("dist/SHA256SUMS");

    // Both GitHub Release paths attach tarball, SBOM and checksums.
    const uploadLine = release.slice(uploadReleaseIndex).split("\n")[0] ?? "";
    const createLine = release.slice(createReleaseIndex).split("\n")[0] ?? "";
    for (const line of [uploadLine, createLine]) {
      expect(line).toContain("dist/*.tgz");
      expect(line).toContain("dist/mygrace-sbom.cdx.json");
      expect(line).toContain("dist/SHA256SUMS");
    }
    expect(uploadLine).toContain("--clobber");
    expect(createLine).toContain("--verify-tag");

    // Existing tarball/release gate behavior stays intact.
    expect(release).toContain("bun run release:check");
    expect(release).toContain("bun run publish:dry");
    expect(release).toContain("Tag matches package.json version");
  });

  test("package scripts expose sbom/sbom:check and CI runs them", () => {
    expect(PACKAGE_JSON.scripts?.sbom).toBe("bun run scripts/gen-sbom.ts");
    expect(PACKAGE_JSON.scripts?.["sbom:check"]).toBe("bun run scripts/gen-sbom.ts --check");
    expect(PACKAGE_JSON.version).toMatch(/^\d+\.\d+\.\d+/);

    const ci = readFileSync(CI_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    expect(ci).toContain("bun run sbom");
    expect(ci).toContain("bun run sbom:check");
    expect(ci).toContain("SBOM generation and drift check");
  });
});

// ─── bundled Archify companion pack ─────────────────────────────────────

describe("bundled Archify companion pack", () => {
  test("archive exists, exceeds 5 MB and matches the pinned SHA-256", () => {
    expect(existsSync(ARCHIFY_ARCHIVE)).toBe(true);
    expect(statSync(ARCHIFY_ARCHIVE).size).toBeGreaterThan(5 * 1024 * 1024);
    expect(sha256File(ARCHIFY_ARCHIVE)).toBe(ARCHIFY_ARCHIVE_SHA256);
  });

  test("pin metadata and legal files match upstream Archify 3.4.0", () => {
    const pin = readJson<Record<string, unknown>>(ARCHIFY_PIN_PATH);
    expect(pin).toMatchObject({
      schemaVersion: 1,
      pack: "archify",
      version: ARCHIFY_PACK_VERSION,
      upstreamTag: "v3.4.0",
      upstreamCommit: ARCHIFY_PACK_COMMIT,
      upstreamZipSha256: "559015d0ad1e863ad381d6fe42c0b7362a966a5d3ac41b161681603213dfa799",
      skills: ["archify", "archify-pr"],
    });
    // The pin inside the archive must match the colocated copy byte-for-byte
    // after JSON parsing (the archive is the installation source of truth).
    expect(JSON.parse(archiveFileText(ARCHIFY_ARCHIVE, "ARCHIFY_PIN.json"))).toEqual(pin);

    for (const legal of ["LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      const path = join(ARCHIFY_PACK_DIR, legal);
      expect(existsSync(path)).toBe(true);
      expect(statSync(path).size).toBeGreaterThan(0);
    }
    expect(readFileSync(join(ARCHIFY_PACK_DIR, "LICENSE"), "utf-8")).toContain("Apache License");
    expect(readFileSync(join(ARCHIFY_PACK_DIR, "LICENSE-MIT"), "utf-8")).toContain("MIT License");
  });

  test("tar listing is safe and ships both skills, package metadata and legal notices", () => {
    const entries = listArchiveEntries(ARCHIFY_ARCHIVE);
    const present = new Set(entries);
    for (const required of [
      "archify/SKILL.md",
      "archify-pr/SKILL.md",
      "archify/package.json",
      "archify/bin/archify.mjs",
      "ARCHIFY_PIN.json",
      "LICENSE",
      "LICENSE-MIT",
      "NOTICE",
      "THIRD_PARTY_NOTICES.md",
    ]) {
      expect(present.has(required)).toBe(true);
    }

    // No absolute paths, drive letters, backslashes, traversal segments or
    // unexpected top-level entries.
    expect(
      entries.filter(
        (entry) =>
          entry.startsWith("/") ||
          /^[A-Za-z]:/u.test(entry) ||
          entry.includes("\\") ||
          entry.split("/").includes("..")
      )
    ).toEqual([]);
    const allowedTopLevel = new Set([
      "archify",
      "archify-pr",
      "ARCHIFY_PIN.json",
      "LICENSE",
      "LICENSE-MIT",
      "NOTICE",
      "THIRD_PARTY_NOTICES.md",
    ]);
    expect(entries.filter((entry) => !allowedTopLevel.has(entry.split("/")[0] as string))).toEqual([]);

    // Only regular files and directories: no symlinks, hardlinks or devices.
    const types = runTar(["-tvzf", ARCHIFY_ARCHIVE])
      .split(/\r?\n/u)
      .filter((line) => line.trim() !== "")
      .map((line) => line.trimStart()[0]);
    expect(types.every((type) => type === "-" || type === "d")).toBe(true);
    expect(types.filter((type) => type === "-")).toHaveLength(623);

    const archifyManifest = JSON.parse(archiveFileText(ARCHIFY_ARCHIVE, "archify/package.json")) as {
      name?: string;
      version?: string;
    };
    expect(archifyManifest.name).toBe("archify");
    expect(archifyManifest.version).toBe(ARCHIFY_PACK_VERSION);
  });
});

// ─── Archify workflow wiring ────────────────────────────────────────────

describe("Archify pack supply-chain wiring", () => {
  const checkoutSha = "11d5960a326750d5838078e36cf38b85af677262";
  const setupBunSha = "0c5077e51419868618aeaa5fe8019c62421857d6";
  const setupNodeSha = "49933ea5288caeca8642d1e84afbd3f7d6820020";
  const smokeStepName = "Archify real-binary smoke (bundled pack)";

  test("CI archify-smoke job is pinned, verifies and extracts the bundled pack, then runs the real smoke", () => {
    expect(checkWorkflowPins(REPO_ROOT)).toEqual([]);
    const ci = readFileSync(CI_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    for (const jobId of [
      "typecheck",
      "test",
      "os-matrix",
      "language-matrix",
      "lint-demo",
      "truth-checks",
      "node-bundle",
      "release",
      "archify-smoke",
    ]) {
      expect(ci).toContain(`\n  ${jobId}:\n`);
    }

    const job = workflowJobBlock(ci, "archify-smoke");
    expect(job).not.toBe("");
    expect(job).toContain(`actions/checkout@${checkoutSha} # v4.4.0`);
    expect(job).toContain(`oven-sh/setup-bun@${setupBunSha} # v2.2.0`);
    expect(job).toContain(`actions/setup-node@${setupNodeSha} # v4.4.0`);
    expect(job).toContain("bun install --frozen-lockfile");
    expect(job).toContain(ARCHIFY_ARCHIVE_RELATIVE);
    expect(job).toContain(ARCHIFY_ARCHIVE_SHA256);
    expect(job).toContain("sha256sum --check");
    expect(job).toContain("tar -xzf");
    expect(job).toContain("${RUNNER_TEMP}/archify-pack");
    expect(job).toContain('MYGRACE_ARCHIFY_BIN="$RUNNER_TEMP/archify-pack/archify/bin/archify.mjs"');
    expect(job).toContain("bun run test:integrations:archify");
    expect(job).not.toContain("npm install");
    expect(job).not.toContain("bun add");
    expect(checkWorkflowText(ci, "ci.yml")).toEqual([]);
  });

  test("release workflow runs the real Archify smoke before packing, SBOM, attestation and upload", () => {
    const release = readFileSync(RELEASE_WORKFLOW, "utf-8").replace(/\r\n/g, "\n");
    const step = workflowStepBlock(release, smokeStepName);
    expect(step).not.toBe("");
    expect(step).toContain(ARCHIFY_ARCHIVE_RELATIVE);
    expect(step).toContain(ARCHIFY_ARCHIVE_SHA256);
    expect(step).toContain("sha256sum --check");
    expect(step).toContain("tar -xzf");
    expect(step).toContain("${RUNNER_TEMP}/archify-pack");
    expect(step).toContain('MYGRACE_ARCHIFY_BIN="${RUNNER_TEMP}/archify-pack/archify/bin/archify.mjs"');
    expect(step).toContain("bun run test:integrations:archify");
    // No tag-push condition: manual workflow_dispatch dry-runs run the smoke too.
    expect(step).not.toContain("if: github.event_name == 'push'");
    expect(step).not.toContain("npm install");
    expect(step).not.toContain("bun add");

    const smokeIndex = release.indexOf(smokeStepName);
    const packIndex = release.indexOf("bun pm pack --destination dist");
    const sbomIndex = release.indexOf("bun run scripts/gen-sbom.ts --out dist/mygrace-sbom.cdx.json");
    const attestIndex = release.indexOf("uses: actions/attest-build-provenance@");
    const uploadIndex = release.indexOf("uses: actions/upload-artifact@");
    expect(smokeIndex).toBeGreaterThan(-1);
    expect(packIndex).toBeGreaterThan(smokeIndex);
    expect(sbomIndex).toBeGreaterThan(packIndex);
    expect(attestIndex).toBeGreaterThan(sbomIndex);
    expect(uploadIndex).toBeGreaterThan(attestIndex);

    expect(release).toContain(`actions/checkout@${checkoutSha} # v4.4.0`);
    expect(release).toContain(`oven-sh/setup-bun@${setupBunSha} # v2.2.0`);
    expect(release).toContain(`actions/setup-node@${setupNodeSha} # v4.4.0`);
    expect(checkWorkflowText(release, "release.yml")).toEqual([]);
  });
});

// ─── bundled external skill packs ───────────────────────────────────────

describe("bundled external skill packs", () => {
  test("archives exist, match PACKS_PIN.json sizes and pinned SHA-256", () => {
    const pin = readJson<Record<string, SkillPackPin>>(SKILL_PACKS_PIN_PATH);
    expect(Object.keys(pin).sort()).toEqual(["dev-skills", "devops-security"]);
    expect(pin["dev-skills"]).toEqual({
      version: DEV_SKILLS_VERSION,
      upstreamCommit: DEV_SKILLS_COMMIT,
      dir: "dev-skills",
      archive: "dev-skills-pack-0.25.0.tgz",
      archiveSha256: DEV_SKILLS_ARCHIVE_SHA256,
      archiveBytes: DEV_SKILLS_ARCHIVE_BYTES,
    });
    expect(pin["devops-security"]).toEqual({
      version: DEVOPS_SECURITY_VERSION,
      upstreamCommit: DEVOPS_SECURITY_COMMIT,
      dir: "devops-security",
      archive: "devops-security-pack-2.0.0.tgz",
      archiveSha256: DEVOPS_SECURITY_ARCHIVE_SHA256,
      archiveBytes: DEVOPS_SECURITY_ARCHIVE_BYTES,
    });

    for (const [archive, expectedBytes, expectedSha] of [
      [DEV_SKILLS_ARCHIVE, DEV_SKILLS_ARCHIVE_BYTES, DEV_SKILLS_ARCHIVE_SHA256],
      [DEVOPS_SECURITY_ARCHIVE, DEVOPS_SECURITY_ARCHIVE_BYTES, DEVOPS_SECURITY_ARCHIVE_SHA256],
    ] as const) {
      expect(existsSync(archive)).toBe(true);
      expect(statSync(archive).size).toBe(expectedBytes);
      expect(sha256File(archive)).toBe(expectedSha);
    }
  });

  test("licenses and third-party notices are copied from the MIT archives", () => {
    const pin = readJson<Record<string, SkillPackPin>>(SKILL_PACKS_PIN_PATH);
    expect(pin["dev-skills"]?.dir).toBe("dev-skills");
    expect(pin["devops-security"]?.dir).toBe("devops-security");

    for (const license of [
      {
        path: join(SKILL_PACKS_LICENSES_DIR, "dev-skills-LICENSE"),
        archive: DEV_SKILLS_ARCHIVE,
        entry: "dev-skills/LICENSE",
        copyright: "Copyright (c) 2026 Xie Shijie",
      },
      {
        path: join(SKILL_PACKS_LICENSES_DIR, "devops-security-LICENSE"),
        archive: DEVOPS_SECURITY_ARCHIVE,
        entry: "devops-security/LICENSE",
        copyright: "Copyright (c) 2026 Toby Miller",
      },
    ]) {
      expect(existsSync(license.path)).toBe(true);
      expect(statSync(license.path).size).toBeGreaterThan(0);
      const text = readFileSync(license.path, "utf-8");
      expect(text).toContain("MIT License");
      expect(text).toContain(license.copyright);
      // The colocated license is byte-identical to the archive copy.
      expect(text.replace(/\r\n/g, "\n")).toBe(archiveFileText(license.archive, license.entry).replace(/\r\n/g, "\n"));
    }

    const noticesPath = join(SKILL_PACKS_LICENSES_DIR, "dev-skills-THIRD_PARTY_NOTICES.md");
    expect(existsSync(noticesPath)).toBe(true);
    expect(statSync(noticesPath).size).toBeGreaterThan(0);
    const notices = readFileSync(noticesPath, "utf-8");
    expect(notices).toContain("# Third-party notices");
    expect(notices).toContain("mattpocock/skills");
    expect(notices.replace(/\r\n/g, "\n")).toBe(archiveFileText(DEV_SKILLS_ARCHIVE, "dev-skills/THIRD_PARTY_NOTICES.md").replace(/\r\n/g, "\n"));
  });

  test("tar listings are safe and ship the pinned skills and legal files", () => {
    const devSkillsEntries = listArchiveEntries(DEV_SKILLS_ARCHIVE);
    expect(devSkillsEntries.every((entry) => entry.startsWith("dev-skills/"))).toBe(true);
    expect(unsafeArchiveEntries(devSkillsEntries)).toEqual([]);
    const devSkillsPresent = new Set(devSkillsEntries);
    for (const required of [
      "dev-skills/LICENSE",
      "dev-skills/THIRD_PARTY_NOTICES.md",
      "dev-skills/skills/cross-review/SKILL.md",
      "dev-skills/skills/review-rules/SKILL.md",
      "dev-skills/skills/agent-prompt-rules/SKILL.md",
      "dev-skills/skills/repo-readiness/SKILL.md",
    ]) {
      expect(devSkillsPresent.has(required)).toBe(true);
    }
    expect(devSkillsEntries.filter((entry) => entry.endsWith("/SKILL.md"))).toHaveLength(10);

    const devopsEntries = listArchiveEntries(DEVOPS_SECURITY_ARCHIVE);
    expect(devopsEntries.every((entry) => entry.startsWith("devops-security/"))).toBe(true);
    expect(unsafeArchiveEntries(devopsEntries)).toEqual([]);
    const devopsPresent = new Set(devopsEntries);
    for (const required of [
      "devops-security/README.md",
      "devops-security/LICENSE",
      "devops-security/security/ai/mcp-server-security/SKILL.md",
      "devops-security/security/scanning/sbom-supply-chain/SKILL.md",
    ]) {
      expect(devopsPresent.has(required)).toBe(true);
    }
    expect(devopsEntries.filter((entry) => entry.endsWith("/SKILL.md"))).toHaveLength(163);

    // Only regular files and directories: no symlinks, hardlinks or devices.
    for (const [archive, expectedFiles] of [
      [DEV_SKILLS_ARCHIVE, 200],
      [DEVOPS_SECURITY_ARCHIVE, 230],
    ] as const) {
      const types = listArchiveTypes(archive);
      expect(types.every((type) => type === "-" || type === "d")).toBe(true);
      expect(types.filter((type) => type === "-")).toHaveLength(expectedFiles);
    }
  });

  test("package files ship packs and routers; .gitignore keeps archives; routers reference pack paths", () => {
    for (const required of ["packages/skill-packs", "skills/dev-skills", "skills/devops-security"]) {
      expect(PACKAGE_JSON.files).toContain(required);
    }

    const gitignore = readFileSync(join(REPO_ROOT, ".gitignore"), "utf-8");
    expect(gitignore).toContain("!packages/skill-packs/assets/*.tgz");
    expect(gitignore.indexOf("*.tgz")).toBeLessThan(gitignore.indexOf("!packages/skill-packs/assets/*.tgz"));

    const routers = [
      {
        path: join(REPO_ROOT, "skills", "dev-skills", "SKILL.md"),
        name: "dev-skills",
        packPath: "dev-skills-pack",
        references: ["skills/<name>/SKILL.md", "LICENSE", "THIRD_PARTY_NOTICES.md"],
      },
      {
        path: join(REPO_ROOT, "skills", "devops-security", "SKILL.md"),
        name: "devops-security",
        packPath: "devops-security-pack",
        references: ["README.md", "<pack>/<category>/<topic>/SKILL.md", "LICENSE"],
      },
    ];
    for (const router of routers) {
      expect(existsSync(router.path)).toBe(true);
      const content = readFileSync(router.path, "utf-8").replace(/\r\n/g, "\n");
      expect(content.startsWith("---\n")).toBe(true);
      expect(content).toMatch(new RegExp(`^name: ${router.name}$`, "mu"));
      expect(content).toMatch(/^description: .+$/mu);
      expect(content).toContain(router.packPath);
      expect(content).toContain("mygrace setup install");
      for (const reference of router.references) expect(content).toContain(reference);
    }
  });
});
