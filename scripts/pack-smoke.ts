/**
 * MyGRACE — release gate: prove the *packaged* CLI works (ROADMAP G1).
 *
 * v1 shipped a tarball that could not start because `files` omitted five
 * statically imported modules; `prepublishOnly` validated the repository, not
 * the artifact. This script packs the package, extracts it into a throwaway
 * directory and then:
 *
 *   1. verifies every relative import of `src/grace.ts` exists in the tarball,
 *   2. runs the packaged CLI (`--version`, `--help`),
 *   3. runs `setup init` on an empty project and lints the generated scaffold,
 *   4. runs `setup install --dry-run` against a throwaway DSH_HOME,
 *   5. verifies the optional Archify companion pack asset ships intact
 *      (SHA-256, safe tar listing, pin and legal metadata).
 *   6. verifies the pinned external skill packs (dev-skills, devops-security)
 *      ship intact (SHA-256, PACKS_PIN.json, safe nested tar listings,
 *      licenses, key content and router skills).
 *
 * Exits 1 with an actionable message on the first failed assertion.
 *
 * Usage: bun run scripts/pack-smoke.ts [--keep]
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { findElements, parseXml } from "../src/grace-xml";

const ROOT = resolve(import.meta.dirname, "..");
const KEEP = process.argv.includes("--keep");
const ARCHIFY_ARCHIVE_RELATIVE = join("packages", "archify-pack", "assets", "archify-pack-3.4.0.tgz");
const ARCHIFY_ARCHIVE_SHA256 = "18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002";
const SKILL_PACKS_RELATIVE = join("packages", "skill-packs");
const SKILL_PACK_ROUTERS = ["dev-skills", "devops-security"] as const;
const SKILL_PACK_LEGAL_FILES = [
  "dev-skills-LICENSE",
  "dev-skills-THIRD_PARTY_NOTICES.md",
  "devops-security-LICENSE",
] as const;

interface SkillPackSmokeSpec {
  id: string;
  version: string;
  upstreamCommit: string;
  root: string;
  archive: string;
  sha256: string;
  bytes: number;
  skillCount: number;
  required: string[];
}

const SKILL_PACKS: readonly SkillPackSmokeSpec[] = [
  {
    id: "dev-skills",
    version: "0.25.0",
    upstreamCommit: "aaa962ce1f4c89859f6970b23edf5bbf9c57a015",
    root: "dev-skills",
    archive: "dev-skills-pack-0.25.0.tgz",
    sha256: "403a51e5cc5556ae2a5cf3a0beec4813ce383bc0091c1acb5fbeb30b769208ab",
    bytes: 2_597_958,
    skillCount: 10,
    required: [
      "dev-skills/LICENSE",
      "dev-skills/THIRD_PARTY_NOTICES.md",
      "dev-skills/skills/cross-review/SKILL.md",
      "dev-skills/skills/review-rules/SKILL.md",
      "dev-skills/skills/agent-prompt-rules/SKILL.md",
      "dev-skills/skills/repo-readiness/SKILL.md",
    ],
  },
  {
    id: "devops-security",
    version: "2.0.0",
    upstreamCommit: "0365f57a079b1332f95cf26e31dd2d5332a8399f",
    root: "devops-security",
    archive: "devops-security-pack-2.0.0.tgz",
    sha256: "514f0c274eb10b89fbc1ac058f804d8a441b655617085af4c9bced331dec8031",
    bytes: 659_374,
    skillCount: 163,
    required: [
      "devops-security/README.md",
      "devops-security/LICENSE",
      "devops-security/security/ai/mcp-server-security/SKILL.md",
      "devops-security/security/scanning/sbom-supply-chain/SKILL.md",
    ],
  },
];

interface SkillPackPinEntry {
  version: string;
  upstreamCommit: string;
  dir: string;
  archive: string;
  archiveSha256: string;
  archiveBytes: number;
}

interface SmokeContext {
  workDir: string;
  packageDir: string;
  tarball: string;
  packagedCli: string;
}

function log(message: string): void {
  process.stdout.write(`[pack-smoke] ${message}\n`);
}

function fail(message: string, hint?: string): never {
  process.stderr.write(`[pack-smoke] FAIL: ${message}\n`);
  if (hint !== undefined) process.stderr.write(`[pack-smoke] hint: ${hint}\n`);
  process.exit(1);
}

function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): string {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const details = error as { stdout?: string; stderr?: string; message?: string };
    fail(
      `command failed: ${command} ${args.join(" ")}`,
      `${(details.stderr ?? "").trim() || (details.stdout ?? "").trim() || details.message || "unknown error"}`
    );
  }
}

function prepare(): SmokeContext {
  const workDir = mkdtempSync(join(tmpdir(), "mygrace-pack-smoke-"));
  mkdirSync(join(workDir, "package"), { recursive: true });

  log(`packing into ${workDir}`);
  run("bun", ["pm", "pack", "--destination", workDir], ROOT);

  const tarballs = readdirSync(workDir).filter((file) => file.endsWith(".tgz"));
  if (tarballs.length !== 1) fail(`expected exactly one tarball, found ${tarballs.length}`);
  const tarball = join(workDir, tarballs[0] as string);

  mkdirSync(join(workDir, "extracted"), { recursive: true });
  run("tar", ["-xzf", tarball, "-C", join(workDir, "extracted")], workDir);

  const packageDir = join(workDir, "extracted", "package");
  if (!existsSync(join(packageDir, "package.json"))) fail("tarball has no package.json");

  return { workDir, packageDir, tarball, packagedCli: join(packageDir, "src", "grace.ts") };
}

/** 1. Static check: every `./x` import from the packaged entry point must ship. */
function checkEntryImportsShipped(ctx: SmokeContext): void {
  const entry = join(ctx.packageDir, "src", "grace.ts");
  if (!existsSync(entry)) fail("src/grace.ts is missing from the tarball", "add it to package.json files");
  const source = readFileSync(entry, "utf-8");
  const imports = [...source.matchAll(/from\s+"(\.\/[^"]+)"/gu)].map((match) => match[1] as string);
  if (imports.length === 0) fail("could not find local imports in src/grace.ts");

  for (const request of imports) {
    const target = join(ctx.packageDir, "src", `${request.slice(2)}.ts`);
    if (!existsSync(target)) {
      fail(
        `packaged CLI imports "./${request.slice(2)}" but it is not in the tarball`,
        "add the missing src/*.ts files (or the whole src directory) to package.json files"
      );
    }
  }
  log(`entry-point imports shipped: ${imports.length}/${imports.length}`);
}

/** 2. The packaged CLI must start and report the packaged version. */
function checkCliStarts(ctx: SmokeContext): void {
  const version = JSON.parse(readFileSync(join(ctx.packageDir, "package.json"), "utf-8")).version as string;
  const output = run("bun", ["run", ctx.packagedCli, "--version"], ctx.packageDir).trim();
  if (!output.includes(version)) fail(`packaged CLI --version printed "${output}", expected "${version}"`);
  log(`packaged CLI starts: version ${version}`);

  const help = run("bun", ["run", ctx.packagedCli, "--help"], ctx.packageDir);
  if (!help.includes("COMMANDS")) fail("packaged CLI --help did not print the command list");
  log("packaged CLI --help works");
}

/** 3. End-to-end: setup init must produce a lint-clean scaffold from packaged templates. */
function checkInitDsh(ctx: SmokeContext): void {
  const projectDir = join(ctx.workDir, "scaffold");
  mkdirSync(projectDir, { recursive: true });
  run("bun", ["run", ctx.packagedCli, "setup", "init", "--path", projectDir, "--name", "PackSmoke"], ctx.packageDir);

  const indexPath = join(projectDir, "docs", "graph-index.xml");
  if (!existsSync(indexPath)) fail("setup init did not create docs/graph-index.xml");
  try {
    const document = parseXml(readFileSync(indexPath, "utf-8"), indexPath);
    if (!findElements(document, (element) => element.tag === "GraphIndex").length) {
      fail("generated graph-index.xml has no GraphIndex root");
    }
  } catch (error) {
    fail(`generated docs XML is invalid: ${String(error)}`);
  }

  const lintOutput = run("bun", ["run", ctx.packagedCli, "lint", "--path", projectDir], ctx.packageDir);
  if (!lintOutput.includes("0") || lintOutput.includes("Errors: 1")) {
    fail(`fresh scaffold does not lint clean:\n${lintOutput}`);
  }
  log("setup init scaffold lints clean");
}

/** 4. Installer dry-run against a throwaway home (never touches the real ~/.dsh). */
function checkInstallDryRun(ctx: SmokeContext): void {
  const fakeHome = join(ctx.workDir, "home");
  mkdirSync(join(fakeHome, ".dsh", "profiles", "web"), { recursive: true });
  writeFileSync(join(fakeHome, ".dsh", "profiles", "web", "cordis.patch.yml"), "[]\n");

  const output = run("bun", ["run", ctx.packagedCli, "setup", "install", "--dry-run"], ctx.packageDir, {
    HOME: fakeHome,
    DSH_HOME: join(fakeHome, ".dsh"),
  });
  if (!output.includes("would")) fail(`setup install --dry-run printed no planned actions:\n${output}`);
  if (existsSync(join(fakeHome, ".dsh", "skills"))) fail("setup install --dry-run wrote files despite --dry-run");
  log("setup install --dry-run plans actions without writing");
}

/** 5. The optional Archify companion pack asset must ship intact in the tarball. */
function checkArchifyPackShipped(ctx: SmokeContext): void {
  const packDir = join(ctx.packageDir, "packages", "archify-pack");
  const archivePath = join(ctx.packageDir, ARCHIFY_ARCHIVE_RELATIVE);
  if (!existsSync(archivePath)) {
    fail(
      "Archify pack archive is missing from the tarball",
      "add packages/archify-pack to package.json files",
    );
  }

  const digest = createHash("sha256").update(readFileSync(archivePath)).digest("hex");
  if (digest !== ARCHIFY_ARCHIVE_SHA256) {
    fail(`packaged Archify pack archive SHA-256 is ${digest}, expected ${ARCHIFY_ARCHIVE_SHA256}`);
  }

  const listing = run("tar", ["-tzf", archivePath], ctx.workDir);
  const entries = new Set(
    listing
      .split(/\r?\n/u)
      .map((entry) => entry.trim().replace(/^\.\//u, ""))
      .filter((entry) => entry !== ""),
  );
  for (const required of [
    "ARCHIFY_PIN.json",
    "LICENSE",
    "LICENSE-MIT",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    "archify/SKILL.md",
    "archify-pr/SKILL.md",
    "archify/bin/archify.mjs",
    "archify/package.json",
  ]) {
    if (!entries.has(required)) fail(`packaged Archify pack archive is missing "${required}"`);
  }
  for (const entry of entries) {
    if (entry.startsWith("/") || entry.includes("\\") || entry.split("/").includes("..")) {
      fail(`packaged Archify pack archive has unsafe entry "${entry}"`);
    }
  }

  for (const metadata of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
    if (!existsSync(join(packDir, metadata))) {
      fail(
        `packaged Archify pack metadata file "${metadata}" is missing`,
        "add packages/archify-pack to package.json files",
      );
    }
  }
  log("Archify pack asset shipped intact (SHA-256 + safe tar listing + pin/licenses)");
}

/** 6. The pinned external skill packs, pin metadata, licenses and routers must ship intact. */
function checkSkillPacksShipped(ctx: SmokeContext): void {
  const packsDir = join(ctx.packageDir, SKILL_PACKS_RELATIVE);
  const pinPath = join(packsDir, "PACKS_PIN.json");
  if (!existsSync(pinPath)) {
    fail("skill packs PACKS_PIN.json is missing from the tarball", "add packages/skill-packs to package.json files");
  }
  let pin: Record<string, SkillPackPinEntry>;
  try {
    pin = JSON.parse(readFileSync(pinPath, "utf-8")) as Record<string, SkillPackPinEntry>;
  } catch (error) {
    fail(`packaged skill packs PACKS_PIN.json is invalid JSON: ${String(error)}`);
  }

  for (const legal of SKILL_PACK_LEGAL_FILES) {
    if (!existsSync(join(packsDir, "licenses", legal))) {
      fail(
        `packaged skill pack legal file "licenses/${legal}" is missing`,
        "add packages/skill-packs to package.json files",
      );
    }
  }
  for (const router of SKILL_PACK_ROUTERS) {
    if (!existsSync(join(ctx.packageDir, "skills", router, "SKILL.md"))) {
      fail(
        `packaged router skill "skills/${router}/SKILL.md" is missing`,
        `add skills/${router} to package.json files`,
      );
    }
  }

  for (const spec of SKILL_PACKS) {
    const archivePath = join(packsDir, "assets", spec.archive);
    if (!existsSync(archivePath)) {
      fail(
        `skill pack archive ${spec.archive} is missing from the tarball`,
        "add packages/skill-packs to package.json files",
      );
    }
    const bytes = statSync(archivePath).size;
    if (bytes !== spec.bytes) {
      fail(`packaged skill pack archive ${spec.archive} is ${bytes} bytes, expected ${spec.bytes}`);
    }
    const digest = createHash("sha256").update(readFileSync(archivePath)).digest("hex");
    if (digest !== spec.sha256) {
      fail(`packaged skill pack archive ${spec.archive} SHA-256 is ${digest}, expected ${spec.sha256}`);
    }

    const pinEntry = pin[spec.id];
    if (
      pinEntry === undefined ||
      pinEntry.version !== spec.version ||
      pinEntry.upstreamCommit !== spec.upstreamCommit ||
      pinEntry.dir !== spec.root ||
      pinEntry.archive !== spec.archive ||
      pinEntry.archiveSha256 !== spec.sha256 ||
      pinEntry.archiveBytes !== spec.bytes
    ) {
      fail(`packaged PACKS_PIN.json entry "${spec.id}" does not match the pinned archive`);
    }

    const entries = new Set(
      run("tar", ["-tzf", archivePath], ctx.workDir)
        .split(/\r?\n/u)
        .map((entry) => entry.trim().replace(/^\.\//u, ""))
        .filter((entry) => entry !== ""),
    );
    for (const entry of entries) {
      if (
        !entry.startsWith(`${spec.root}/`) ||
        entry.startsWith("/") ||
        /^[A-Za-z]:/u.test(entry) ||
        entry.includes("\\") ||
        entry.split("/").includes("..")
      ) {
        fail(`packaged skill pack archive ${spec.id} has unsafe entry "${entry}"`);
      }
    }
    for (const required of spec.required) {
      if (!entries.has(required)) fail(`packaged skill pack archive ${spec.id} is missing "${required}"`);
    }
    const skillCount = [...entries].filter((entry) => entry.endsWith("/SKILL.md")).length;
    if (skillCount !== spec.skillCount) {
      fail(`packaged skill pack archive ${spec.id} has ${skillCount} SKILL.md files, expected ${spec.skillCount}`);
    }
    const types = run("tar", ["-tvzf", archivePath], ctx.workDir)
      .split(/\r?\n/u)
      .filter((line) => line.trim() !== "")
      .map((line) => line.trimStart()[0]);
    if (!types.every((type) => type === "-" || type === "d")) {
      fail(`packaged skill pack archive ${spec.id} contains non-file/directory entries`);
    }
  }
  log("skill packs shipped intact (SHA-256 + PACKS_PIN.json + safe tar listings + licenses + routers)");
}

function main(): void {
  const started = Date.now();
  const ctx = prepare();
  try {
    checkEntryImportsShipped(ctx);
    checkCliStarts(ctx);
    checkInitDsh(ctx);
    checkInstallDryRun(ctx);
    checkArchifyPackShipped(ctx);
    checkSkillPacksShipped(ctx);
    log(`OK (${Date.now() - started} ms) — tarball ${relative(ROOT, ctx.tarball) || ctx.tarball}`);
  } finally {
    if (KEEP) {
      log(`artifacts kept in ${ctx.workDir}`);
    } else {
      rmSync(ctx.workDir, { recursive: true, force: true });
    }
  }
}

main();
