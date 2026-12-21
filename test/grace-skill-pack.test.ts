import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  SKILL_PACKS,
  SKILL_PACK_IDS,
  installSkillPack,
  skillPackArchivePath,
  skillPackStatus,
  uninstallSkillPack,
  type SkillPackAction,
  type SkillPackId,
  type SkillPackProblem,
} from "../src/grace-skill-pack";

setDefaultTimeout(30_000);

const created: string[] = [];

function tempDir(prefix = "mygrace-skill-pack-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runInstall(
  id: SkillPackId,
  home: string,
  dryRun = false,
  archivePath?: string,
  routerSourcePath?: string
): { actions: SkillPackAction[]; problems: SkillPackProblem[] } {
  const actions: SkillPackAction[] = [];
  const problems: SkillPackProblem[] = [];
  installSkillPack(id, home, dryRun, actions, problems, archivePath, routerSourcePath);
  return { actions, problems };
}

function runUninstall(
  id: SkillPackId,
  home: string,
  dryRun = false
): { actions: SkillPackAction[]; problems: SkillPackProblem[] } {
  const actions: SkillPackAction[] = [];
  const problems: SkillPackProblem[] = [];
  uninstallSkillPack(id, home, dryRun, actions, problems);
  return { actions, problems };
}

function countNamed(dir: string, name: string): number {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) count += countNamed(full, name);
    else if (entry.isFile() && entry.name === name) count += 1;
  }
  return count;
}

function createTar(archivePath: string, cwd: string, entries: string[]): void {
  const result = spawnSync("tar", ["-czf", archivePath, ...entries], {
    cwd,
    encoding: "utf-8",
    windowsHide: true,
  });
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`tar fixture creation failed: ${result.error?.message ?? result.stderr}`);
  }
}

function stagingEntries(home: string): string[] {
  return readdirSync(home).filter(
    (name) => name.startsWith(".skill-pack-staging-") || name.includes(".mygrace-tmp-")
  );
}

const hasTar = spawnSync("tar", ["--version"], { windowsHide: true }).error === undefined;

describe.skipIf(!hasTar)("M-SKILL-PACK:", () => {
  test("pins both pack specs, archive paths, sizes and SHA-256 values", () => {
    expect(SKILL_PACK_IDS).toEqual(["dev-skills", "devops-security"]);
    expect(SKILL_PACKS["dev-skills"]).toEqual({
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
    });
    expect(SKILL_PACKS["devops-security"]).toEqual({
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
    });

    const pins = JSON.parse(
      readFileSync(join(import.meta.dirname, "..", "packages", "skill-packs", "PACKS_PIN.json"), "utf-8")
    ) as Record<string, Record<string, unknown>>;
    for (const id of SKILL_PACK_IDS) {
      const spec = SKILL_PACKS[id];
      const archive = skillPackArchivePath(id);
      expect(archive.endsWith(join("packages", "skill-packs", "assets", spec.archiveName))).toBe(true);
      expect(existsSync(archive)).toBe(true);
      expect(statSync(archive).size).toBe(spec.archiveBytes);
      const digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
      expect(digest).toBe(spec.archiveSha256);
      expect(pins[id]?.["version"]).toBe(spec.version);
      expect(pins[id]?.["upstreamCommit"]).toBe(spec.upstreamCommit);
      expect(pins[id]?.["archive"]).toBe(spec.archiveName);
      expect(pins[id]?.["archiveSha256"]).toBe(spec.archiveSha256);
      expect(pins[id]?.["archiveBytes"]).toBe(spec.archiveBytes);
      expect(pins[id]?.["dir"]).toBe(spec.rootDir);
    }
  });

  test("installs dev-skills 0.25.0: full pack, pin marker, rewritten router, status and actions", () => {
    const home = tempDir();
    const spec = SKILL_PACKS["dev-skills"];
    const { actions, problems } = runInstall("dev-skills", home);
    expect(problems).toEqual([]);

    const packDir = join(home, "dev-skills-pack");
    const routerDir = join(home, "skills", "dev-skills");
    const routerFile = join(routerDir, "SKILL.md");

    expect(existsSync(join(packDir, "skills", "cross-review", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "skills", "review-rules", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "LICENSE"))).toBe(true);
    expect(existsSync(join(packDir, "THIRD_PARTY_NOTICES.md"))).toBe(true);
    expect(countNamed(packDir, "SKILL.md")).toBe(10);

    const pin = JSON.parse(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8")) as Record<string, unknown>;
    expect(pin).toEqual({
      schemaVersion: 1,
      pack: "dev-skills",
      version: "0.25.0",
      upstreamCommit: spec.upstreamCommit,
      archiveSha256: spec.archiveSha256,
      managedBy: "mygrace",
    });

    const source = readFileSync(
      join(import.meta.dirname, "..", "skills", "dev-skills", "SKILL.md"),
      "utf-8"
    );
    const router = readFileSync(routerFile, "utf-8");
    expect(router).toBe(source.replaceAll("~/.dsh/dev-skills-pack", packDir));
    expect(router).toContain(packDir);
    expect(router).not.toContain("~/.dsh/dev-skills-pack");
    expect(router).toContain("name: dev-skills");

    expect(skillPackStatus("dev-skills", home)).toEqual({
      installed: true,
      managed: true,
      version: "0.25.0",
    });

    const done = actions.filter((action) => action.status === "done");
    expect(done.length).toBe(2);
    expect(done.some((action) => action.message.includes("dev-skills") && action.message.includes(packDir))).toBe(true);
    expect(done.some((action) => action.message.includes("router") && action.message.includes(routerDir))).toBe(true);
    expect(stagingEntries(home)).toEqual([]);
    expect(readdirSync(join(home, "skills"))).toEqual(["dev-skills"]);
    expect(readdirSync(home).sort()).toEqual(["dev-skills-pack", "skills"]);
  });

  test("installs devops-security 2.0.0: full pack with 163 skills, README/LICENSE, rewritten router and status", () => {
    const home = tempDir();
    const spec = SKILL_PACKS["devops-security"];
    const { actions, problems } = runInstall("devops-security", home);
    expect(problems).toEqual([]);

    const packDir = join(home, "devops-security-pack");
    const routerFile = join(home, "skills", "devops-security", "SKILL.md");

    expect(existsSync(join(packDir, "README.md"))).toBe(true);
    expect(existsSync(join(packDir, "LICENSE"))).toBe(true);
    expect(existsSync(join(packDir, "security", "ai", "mcp-server-security", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "security", "scanning", "sbom-supply-chain", "SKILL.md"))).toBe(true);
    expect(countNamed(packDir, "SKILL.md")).toBe(163);

    const pin = JSON.parse(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8")) as Record<string, unknown>;
    expect(pin).toEqual({
      schemaVersion: 1,
      pack: "devops-security",
      version: "2.0.0",
      upstreamCommit: spec.upstreamCommit,
      archiveSha256: spec.archiveSha256,
      managedBy: "mygrace",
    });

    const source = readFileSync(
      join(import.meta.dirname, "..", "skills", "devops-security", "SKILL.md"),
      "utf-8"
    );
    const router = readFileSync(routerFile, "utf-8");
    expect(router).toBe(source.replaceAll("~/.dsh/devops-security-pack", packDir));
    expect(router).not.toContain("~/.dsh/devops-security-pack");
    expect(router).toContain("name: devops-security");

    expect(skillPackStatus("devops-security", home)).toEqual({
      installed: true,
      managed: true,
      version: "2.0.0",
    });
    expect(actions.filter((action) => action.status === "done").length).toBe(2);
    expect(stagingEntries(home)).toEqual([]);
  });

  test("installs both packs side by side and keeps core skill dirs untouched through install/uninstall", () => {
    const home = tempDir();
    const coreDir = join(home, "skills", "mygrace");
    mkdirSync(coreDir, { recursive: true });
    writeFileSync(join(coreDir, "SKILL.md"), "core skill\n");

    expect(runInstall("dev-skills", home).problems).toEqual([]);
    expect(runInstall("devops-security", home).problems).toEqual([]);

    expect(skillPackStatus("dev-skills", home)).toEqual({ installed: true, managed: true, version: "0.25.0" });
    expect(skillPackStatus("devops-security", home)).toEqual({
      installed: true,
      managed: true,
      version: "2.0.0",
    });
    expect(readdirSync(join(home, "skills")).sort()).toEqual(["dev-skills", "devops-security", "mygrace"]);
    expect(readFileSync(join(coreDir, "SKILL.md"), "utf-8")).toBe("core skill\n");
    expect(existsSync(join(home, "dev-skills-pack", "LICENSE"))).toBe(true);
    expect(existsSync(join(home, "devops-security-pack", "README.md"))).toBe(true);

    const removed = runUninstall("devops-security", home);
    expect(removed.problems).toEqual([]);
    expect(removed.actions.filter((action) => action.status === "done").length).toBe(2);
    expect(existsSync(join(home, "devops-security-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "devops-security"))).toBe(false);
    expect(skillPackStatus("devops-security", home)).toEqual({ installed: false, managed: false, version: null });
    expect(skillPackStatus("dev-skills", home)).toEqual({ installed: true, managed: true, version: "0.25.0" });
    expect(existsSync(join(home, "skills", "dev-skills", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "dev-skills-pack", "MYGRACE_PACK_PIN.json"))).toBe(true);
    expect(readFileSync(join(coreDir, "SKILL.md"), "utf-8")).toBe("core skill\n");
  });

  test("reinstall is idempotent: reports already installed and changes no files", () => {
    const home = tempDir();
    expect(runInstall("devops-security", home).problems).toEqual([]);
    const watched = [
      join(home, "devops-security-pack", "MYGRACE_PACK_PIN.json"),
      join(home, "devops-security-pack", "README.md"),
      join(home, "skills", "devops-security", "SKILL.md"),
    ];
    const before = watched.map((file) => ({
      content: readFileSync(file, "utf-8"),
      mtimeMs: statSync(file).mtimeMs,
    }));

    const second = runInstall("devops-security", home);
    expect(second.problems).toEqual([]);
    const info = second.actions.filter((action) => action.status === "info");
    expect(info.some((action) => /already/i.test(action.message) && action.message.includes("devops-security"))).toBe(
      true
    );
    expect(second.actions.some((action) => action.status === "done" || action.status === "planned")).toBe(false);
    watched.forEach((file, index) => {
      expect(readFileSync(file, "utf-8")).toBe(before[index].content);
      expect(statSync(file).mtimeMs).toBe(before[index].mtimeMs);
    });
    expect(stagingEntries(home)).toEqual([]);
  });

  test("dry-run plans installs for both packs and writes nothing", () => {
    for (const id of SKILL_PACK_IDS) {
      const parent = tempDir();
      const home = join(parent, "home");
      const { actions, problems } = runInstall(id, home, true);
      expect(problems).toEqual([]);
      expect(existsSync(home)).toBe(false);
      expect(readdirSync(parent)).toEqual([]);
      const planned = actions.filter((action) => action.status === "planned");
      expect(planned.length).toBe(2);
      expect(planned.some((action) => action.message.includes(SKILL_PACKS[id].packDirName))).toBe(true);
      expect(actions.some((action) => action.status === "done")).toBe(false);
    }
  });

  test("refuses unmanaged pack and router targets, preserves them and writes nothing", () => {
    const packHome = tempDir();
    const packDir = join(packHome, "dev-skills-pack");
    mkdirSync(packDir, { recursive: true });
    writeFileSync(join(packDir, "keep.txt"), "user pack\n");
    const packResult = runInstall("dev-skills", packHome);
    expect(packResult.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(true);
    expect(packResult.problems.some((entry) => entry.code === "SKILL_PACK_VERSION")).toBe(false);
    expect(readFileSync(join(packDir, "keep.txt"), "utf-8")).toBe("user pack\n");
    expect(existsSync(join(packDir, "MYGRACE_PACK_PIN.json"))).toBe(false);
    expect(existsSync(join(packHome, "skills", "dev-skills"))).toBe(false);
    expect(stagingEntries(packHome)).toEqual([]);

    const packDry = runInstall("dev-skills", packHome, true);
    expect(packDry.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(true);
    expect(existsSync(join(packHome, "skills", "dev-skills"))).toBe(false);

    const routerHome = tempDir();
    const routerDir = join(routerHome, "skills", "dev-skills");
    mkdirSync(routerDir, { recursive: true });
    writeFileSync(join(routerDir, "SKILL.md"), "---\nname: dev-skills\n---\nuser router without pack marker\n");
    writeFileSync(join(routerDir, "keep.txt"), "router keep\n");
    const routerResult = runInstall("dev-skills", routerHome);
    expect(routerResult.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(true);
    expect(routerResult.problems.some((entry) => entry.code === "SKILL_PACK_VERSION")).toBe(false);
    expect(readFileSync(join(routerDir, "SKILL.md"), "utf-8")).toContain("user router without pack marker");
    expect(readFileSync(join(routerDir, "keep.txt"), "utf-8")).toBe("router keep\n");
    expect(existsSync(join(routerHome, "dev-skills-pack"))).toBe(false);
    expect(stagingEntries(routerHome)).toEqual([]);
  });

  test("refuses managed targets with a different pinned version and preserves them", () => {
    const home = tempDir();
    const spec = SKILL_PACKS["dev-skills"];
    const packDir = join(home, "dev-skills-pack");
    const routerDir = join(home, "skills", "dev-skills");
    mkdirSync(packDir, { recursive: true });
    mkdirSync(routerDir, { recursive: true });
    writeFileSync(
      join(packDir, "MYGRACE_PACK_PIN.json"),
      JSON.stringify(
        {
          schemaVersion: 1,
          pack: "dev-skills",
          version: "0.24.0",
          upstreamCommit: spec.upstreamCommit,
          archiveSha256: spec.archiveSha256,
          managedBy: "mygrace",
        },
        null,
        2
      )
    );
    writeFileSync(join(packDir, "keep.txt"), "old pack\n");
    writeFileSync(
      join(routerDir, "SKILL.md"),
      `---\nname: dev-skills\n---\nOld router pointing at ${join(home, "dev-skills-pack")}\n`
    );

    const result = runInstall("dev-skills", home);
    expect(result.problems.filter((entry) => entry.code === "SKILL_PACK_VERSION").length).toBe(2);
    expect(result.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(false);
    const pin = JSON.parse(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8")) as Record<string, unknown>;
    expect(pin["version"]).toBe("0.24.0");
    expect(readFileSync(join(packDir, "keep.txt"), "utf-8")).toBe("old pack\n");
    expect(readFileSync(join(routerDir, "SKILL.md"), "utf-8")).toContain("Old router pointing at");
    expect(skillPackStatus("dev-skills", home)).toEqual({
      installed: true,
      managed: false,
      version: "0.24.0",
    });
    expect(stagingEntries(home)).toEqual([]);

    const dry = runInstall("dev-skills", home, true);
    expect(dry.problems.filter((entry) => entry.code === "SKILL_PACK_VERSION").length).toBe(2);
    expect(readFileSync(join(routerDir, "SKILL.md"), "utf-8")).toContain("Old router pointing at");

    // Pack-only version conflict without a router still refuses and installs nothing.
    const packOnlyHome = tempDir();
    mkdirSync(join(packOnlyHome, "dev-skills-pack"), { recursive: true });
    writeFileSync(join(packOnlyHome, "dev-skills-pack", "MYGRACE_PACK_PIN.json"), JSON.stringify({
      schemaVersion: 1,
      pack: "dev-skills",
      version: "0.24.0",
      upstreamCommit: spec.upstreamCommit,
      archiveSha256: spec.archiveSha256,
      managedBy: "mygrace",
    }));
    const packOnly = runInstall("dev-skills", packOnlyHome);
    expect(packOnly.problems.filter((entry) => entry.code === "SKILL_PACK_VERSION").length).toBe(1);
    expect(existsSync(join(packOnlyHome, "skills", "dev-skills"))).toBe(false);
  });

  test("repairs only missing targets and leaves managed-current targets untouched", () => {
    const home = tempDir();
    expect(runInstall("dev-skills", home).problems).toEqual([]);
    const routerDir = join(home, "skills", "dev-skills");
    const routerContent = readFileSync(join(routerDir, "SKILL.md"), "utf-8");
    const routerMtime = statSync(join(routerDir, "SKILL.md")).mtimeMs;
    rmSync(join(home, "dev-skills-pack"), { recursive: true, force: true });

    const repaired = runInstall("dev-skills", home);
    expect(repaired.problems).toEqual([]);
    expect(
      repaired.actions.some(
        (action) =>
          action.status === "info" &&
          /already/i.test(action.message) &&
          action.message.includes("router") &&
          action.message.includes(routerDir)
      )
    ).toBe(true);
    expect(repaired.actions.filter((action) => action.status === "done").length).toBe(1);
    expect(existsSync(join(home, "dev-skills-pack", "MYGRACE_PACK_PIN.json"))).toBe(true);
    expect(readFileSync(join(routerDir, "SKILL.md"), "utf-8")).toBe(routerContent);
    expect(statSync(join(routerDir, "SKILL.md")).mtimeMs).toBe(routerMtime);
  });

  test("rejects an archive whose bytes do not match the pinned SHA-256 without writing", () => {
    const fixtureDir = tempDir();
    const badArchive = join(fixtureDir, SKILL_PACKS["devops-security"].archiveName);
    copyFileSync(skillPackArchivePath("devops-security"), badArchive);
    appendFileSync(badArchive, "\n");

    const home = tempDir();
    const result = runInstall("devops-security", home, false, badArchive);
    expect(result.problems.some((entry) => entry.code === "SKILL_PACK_HASH_MISMATCH")).toBe(true);
    expect(readdirSync(home)).toEqual([]);

    const dry = runInstall("devops-security", home, true, badArchive);
    expect(dry.problems.some((entry) => entry.code === "SKILL_PACK_HASH_MISMATCH")).toBe(true);
    expect(readdirSync(home)).toEqual([]);
  });

  test("rejects archives with unexpected top-level entries or missing required content", () => {
    // Unexpected top-level entry alongside an otherwise complete fixture tree.
    const unexpectedDir = tempDir("mygrace-skill-pack-unexpected-");
    const unexpectedRoot = join(unexpectedDir, "dev-skills");
    mkdirSync(join(unexpectedRoot, "skills", "cross-review"), { recursive: true });
    mkdirSync(join(unexpectedRoot, "skills", "review-rules"), { recursive: true });
    writeFileSync(join(unexpectedRoot, "skills", "cross-review", "SKILL.md"), "fixture\n");
    writeFileSync(join(unexpectedRoot, "skills", "review-rules", "SKILL.md"), "fixture\n");
    writeFileSync(join(unexpectedRoot, "LICENSE"), "fixture\n");
    writeFileSync(join(unexpectedRoot, "THIRD_PARTY_NOTICES.md"), "fixture\n");
    writeFileSync(join(unexpectedDir, "unexpected.txt"), "unexpected\n");
    const unexpectedArchive = join(tempDir("mygrace-skill-pack-archive-"), "unexpected-root.tgz");
    createTar(unexpectedArchive, unexpectedDir, ["dev-skills", "unexpected.txt"]);

    const unexpectedHome = tempDir();
    const unexpected = runInstall("dev-skills", unexpectedHome, false, unexpectedArchive);
    expect(unexpected.problems.some((entry) => entry.code === "SKILL_PACK_INVALID_ARCHIVE")).toBe(true);
    expect(unexpected.problems.some((entry) => entry.code === "SKILL_PACK_HASH_MISMATCH")).toBe(false);
    expect(readdirSync(unexpectedHome)).toEqual([]);

    // Safe tree that is missing THIRD_PARTY_NOTICES.md.
    const incompleteDir = tempDir("mygrace-skill-pack-incomplete-");
    const incompleteRoot = join(incompleteDir, "dev-skills");
    mkdirSync(join(incompleteRoot, "skills", "cross-review"), { recursive: true });
    mkdirSync(join(incompleteRoot, "skills", "review-rules"), { recursive: true });
    writeFileSync(join(incompleteRoot, "skills", "cross-review", "SKILL.md"), "fixture\n");
    writeFileSync(join(incompleteRoot, "skills", "review-rules", "SKILL.md"), "fixture\n");
    writeFileSync(join(incompleteRoot, "LICENSE"), "fixture\n");
    const incompleteArchive = join(tempDir("mygrace-skill-pack-archive-"), "incomplete.tgz");
    createTar(incompleteArchive, incompleteDir, ["dev-skills"]);

    const incompleteHome = tempDir();
    const incomplete = runInstall("dev-skills", incompleteHome, false, incompleteArchive);
    expect(incomplete.problems.some((entry) => entry.code === "SKILL_PACK_INVALID_ARCHIVE")).toBe(true);
    expect(incomplete.problems.some((entry) => entry.code === "SKILL_PACK_HASH_MISMATCH")).toBe(false);
    expect(readdirSync(incompleteHome)).toEqual([]);

    // Path-traversal entry disguised under the root prefix is rejected as unsafe.
    const tarVersion = spawnSync("tar", ["--version"], { encoding: "utf-8", windowsHide: true }).stdout ?? "";
    if (tarVersion.includes("GNU tar")) {
      const traversalDir = tempDir("mygrace-skill-pack-traversal-");
      const traversalRoot = join(traversalDir, "dev-skills");
      mkdirSync(join(traversalRoot, "skills", "cross-review"), { recursive: true });
      writeFileSync(join(traversalRoot, "skills", "cross-review", "SKILL.md"), "fixture\n");
      const traversalArchive = join(tempDir("mygrace-skill-pack-archive-"), "traversal.tgz");
      const traversalTar = spawnSync(
        "tar",
        [
          "-czf",
          traversalArchive,
          "-C",
          traversalDir,
          "--transform=s|^dev-skills/skills/cross-review/SKILL.md$|dev-skills/../evil|",
          "dev-skills/skills/cross-review/SKILL.md",
        ],
        { encoding: "utf-8", windowsHide: true }
      );
      expect(traversalTar.status).toBe(0);
      const traversalHome = tempDir();
      const traversal = runInstall("dev-skills", traversalHome, false, traversalArchive);
      expect(traversal.problems.some((entry) => entry.code === "SKILL_PACK_INVALID_ARCHIVE")).toBe(true);
      expect(readdirSync(traversalHome)).toEqual([]);
    }
  });

  test("reports SKILL_PACK_ARCHIVE_MISSING and SKILL_PACK_ROUTER_MISSING for missing overrides", () => {
    const home = tempDir();
    const missingArchive = join(home, "missing-archive.tgz");
    const missingArchiveResult = runInstall("dev-skills", home, false, missingArchive);
    expect(missingArchiveResult.problems.some((entry) => entry.code === "SKILL_PACK_ARCHIVE_MISSING")).toBe(true);
    expect(readdirSync(home)).toEqual([]);

    const routerHome = tempDir();
    const missingRouter = join(routerHome, "missing-router", "SKILL.md");
    const missingRouterResult = runInstall("dev-skills", routerHome, false, undefined, missingRouter);
    expect(missingRouterResult.problems.some((entry) => entry.code === "SKILL_PACK_ROUTER_MISSING")).toBe(true);
    expect(readdirSync(routerHome)).toEqual([]);
  });

  test("uninstall plans on dry-run, removes only managed pack and router, and is idempotent", () => {
    const home = tempDir();
    expect(runInstall("dev-skills", home).problems).toEqual([]);

    const dry = runUninstall("dev-skills", home, true);
    expect(dry.problems).toEqual([]);
    expect(dry.actions.filter((action) => action.status === "planned").length).toBe(2);
    expect(dry.actions.some((action) => action.status === "done")).toBe(false);
    expect(existsSync(join(home, "dev-skills-pack"))).toBe(true);
    expect(existsSync(join(home, "skills", "dev-skills"))).toBe(true);

    const removed = runUninstall("dev-skills", home);
    expect(removed.problems).toEqual([]);
    expect(removed.actions.filter((action) => action.status === "done").length).toBe(2);
    expect(existsSync(join(home, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "dev-skills"))).toBe(false);
    expect(skillPackStatus("dev-skills", home)).toEqual({ installed: false, managed: false, version: null });

    const again = runUninstall("dev-skills", home);
    expect(again.problems).toEqual([]);
    expect(again.actions.every((action) => action.status === "info")).toBe(true);
    expect(again.actions.some((action) => action.message.includes("nothing to remove"))).toBe(true);

    const emptyHome = tempDir();
    const absent = runUninstall("devops-security", emptyHome, true);
    expect(absent.problems).toEqual([]);
    expect(absent.actions.every((action) => action.status === "info")).toBe(true);
    expect(absent.actions.some((action) => action.message.includes("nothing to remove"))).toBe(true);
  });

  test("uninstall leaves unmanaged/foreign dirs and wrong-version packs in place, removes managed router only", () => {
    // Fully unmanaged home: both targets preserved.
    const unmanagedHome = tempDir();
    const userPack = join(unmanagedHome, "dev-skills-pack");
    const userRouter = join(unmanagedHome, "skills", "dev-skills");
    mkdirSync(userPack, { recursive: true });
    mkdirSync(userRouter, { recursive: true });
    writeFileSync(join(userPack, "keep.txt"), "user pack\n");
    writeFileSync(join(userRouter, "SKILL.md"), "user router\n");
    const preserved = runUninstall("dev-skills", unmanagedHome);
    expect(preserved.problems).toEqual([]);
    expect(preserved.actions.some((action) => action.status === "done")).toBe(false);
    expect(preserved.actions.filter((action) => action.status === "info" && action.message.includes("left unmanaged")).length).toBe(2);
    expect(readFileSync(join(userPack, "keep.txt"), "utf-8")).toBe("user pack\n");
    expect(readFileSync(join(userRouter, "SKILL.md"), "utf-8")).toBe("user router\n");
    expect(skillPackStatus("dev-skills", unmanagedHome)).toEqual({
      installed: true,
      managed: false,
      version: null,
    });

    // Managed pack with unmanaged router: only the pack is removed.
    const mixedHome = tempDir();
    expect(runInstall("dev-skills", mixedHome).problems).toEqual([]);
    writeFileSync(join(mixedHome, "skills", "dev-skills", "SKILL.md"), "user replaced router\n");
    const mixed = runUninstall("dev-skills", mixedHome);
    expect(mixed.problems).toEqual([]);
    expect(mixed.actions.filter((action) => action.status === "done").length).toBe(1);
    expect(existsSync(join(mixedHome, "dev-skills-pack"))).toBe(false);
    expect(readFileSync(join(mixedHome, "skills", "dev-skills", "SKILL.md"), "utf-8")).toBe(
      "user replaced router\n"
    );
    expect(mixed.actions.some((action) => action.status === "info" && action.message.includes("left unmanaged"))).toBe(
      true
    );

    // Wrong-version managed pack is preserved (pin mismatch) while its managed router is removed.
    const versionHome = tempDir();
    expect(runInstall("devops-security", versionHome).problems).toEqual([]);
    writeFileSync(
      join(versionHome, "devops-security-pack", "MYGRACE_PACK_PIN.json"),
      JSON.stringify({
        schemaVersion: 1,
        pack: "devops-security",
        version: "1.9.0",
        upstreamCommit: "0".repeat(40),
        archiveSha256: "1".repeat(64),
        managedBy: "mygrace",
      })
    );
    const version = runUninstall("devops-security", versionHome);
    expect(version.problems).toEqual([]);
    expect(existsSync(join(versionHome, "devops-security-pack"))).toBe(true);
    expect(existsSync(join(versionHome, "skills", "devops-security"))).toBe(false);
    expect(
      version.actions.some(
        (action) =>
          action.status === "done" && action.message.includes(join(versionHome, "skills", "devops-security"))
      )
    ).toBe(true);
    expect(
      version.actions.some(
        (action) => action.status === "info" && action.message.includes("version differs")
      )
    ).toBe(true);
  });

  describe.skipIf(process.platform === "win32")("extraction failure", () => {
    test("reports SKILL_PACK_EXTRACT_FAILED and cleans staging when tar extraction fails", () => {
      const home = tempDir();
      const fakeBin = tempDir("mygrace-skill-pack-bin-");
      const fakeTar = join(fakeBin, "tar");
      writeFileSync(
        fakeTar,
        `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-tzf" ]; then
    printf '%s\\n' \\
      devops-security/ \\
      devops-security/README.md \\
      devops-security/LICENSE \\
      devops-security/security/ai/mcp-server-security/SKILL.md \\
      devops-security/security/scanning/sbom-supply-chain/SKILL.md
    exit 0
  fi
done
echo "simulated tar extraction failure" >&2
exit 1
`,
        { mode: 0o755 }
      );
      chmodSync(fakeTar, 0o755);
      const originalPath = process.env.PATH;
      process.env.PATH = `${fakeBin}${delimiter}${originalPath ?? ""}`;
      try {
        const result = runInstall("devops-security", home);
        expect(result.problems.some((entry) => entry.code === "SKILL_PACK_EXTRACT_FAILED")).toBe(true);
        expect(readdirSync(home)).toEqual([]);
        expect(existsSync(join(home, "devops-security-pack"))).toBe(false);
      } finally {
        if (originalPath === undefined) delete process.env.PATH;
        else process.env.PATH = originalPath;
      }
    });
  });
});
