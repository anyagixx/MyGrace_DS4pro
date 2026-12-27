import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import {
  ARCHIFY_PACK_ARCHIVE_NAME,
  ARCHIFY_PACK_ARCHIVE_SHA256,
  ARCHIFY_PACK_COMMIT,
  ARCHIFY_PACK_VERSION,
  archifyPackArchivePath,
  archifyPackStatus,
  installArchifyPack,
  uninstallArchifyPack,
  type ArchifyPackAction,
  type ArchifyPackProblem,
} from "../src/grace-archify-pack";

setDefaultTimeout(30_000);

const created: string[] = [];

function tempDir(prefix = "mygrace-archify-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runInstall(home: string, dryRun = false, archivePath?: string): {
  actions: ArchifyPackAction[];
  problems: ArchifyPackProblem[];
} {
  const actions: ArchifyPackAction[] = [];
  const problems: ArchifyPackProblem[] = [];
  installArchifyPack(home, dryRun, actions, problems, archivePath);
  return { actions, problems };
}

function runUninstall(home: string, dryRun = false): {
  actions: ArchifyPackAction[];
  problems: ArchifyPackProblem[];
} {
  const actions: ArchifyPackAction[] = [];
  const problems: ArchifyPackProblem[] = [];
  uninstallArchifyPack(home, dryRun, actions, problems);
  return { actions, problems };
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

const hasTar = spawnSync("tar", ["--version"], { windowsHide: true }).error === undefined;

describe.skipIf(!hasTar)("M-ARCHIFY-PACK:", () => {
  test("pins Archify 3.4.0 and resolves the bundled archive asset", () => {
    expect(ARCHIFY_PACK_VERSION).toBe("3.4.0");
    expect(ARCHIFY_PACK_COMMIT).toBe("50e924bcff4a9c89feb831b3ba94539e9cd84f72");
    expect(ARCHIFY_PACK_ARCHIVE_NAME).toBe("archify-pack-3.4.0.tgz");
    expect(ARCHIFY_PACK_ARCHIVE_SHA256).toBe("18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002");
    const archive = archifyPackArchivePath();
    expect(archive.endsWith(join("packages", "archify-pack", "assets", ARCHIFY_PACK_ARCHIVE_NAME))).toBe(true);
    expect(existsSync(archive)).toBe(true);
  });

  test("installs the bundled pinned pack: skills, markers, metadata, wrapper and status", () => {
    const home = tempDir();
    const { actions, problems } = runInstall(home);
    expect(problems).toEqual([]);

    const skillA = join(home, "skills", "archify");
    const skillPr = join(home, "skills", "archify-pr");
    const metaDir = join(home, "archify-pack");

    expect(existsSync(join(skillA, "SKILL.md"))).toBe(true);
    expect(existsSync(join(skillA, "bin", "archify.mjs"))).toBe(true);
    expect(existsSync(join(skillPr, "SKILL.md"))).toBe(true);
    expect(readFileSync(join(skillPr, "SKILL.md"), "utf-8")).toContain("name: archify-pr");

    const pkg = JSON.parse(readFileSync(join(skillA, "package.json"), "utf-8")) as Record<string, unknown>;
    expect(pkg["name"]).toBe("archify");
    expect(pkg["version"]).toBe("3.4.0");

    for (const dir of [skillA, skillPr]) {
      const marker = JSON.parse(readFileSync(join(dir, ".mygrace-archify-pack.json"), "utf-8")) as Record<string, unknown>;
      expect(marker).toEqual({
        schemaVersion: 1,
        pack: "archify",
        version: ARCHIFY_PACK_VERSION,
        upstreamCommit: ARCHIFY_PACK_COMMIT,
        archiveSha256: ARCHIFY_PACK_ARCHIVE_SHA256,
        managedBy: "mygrace",
      });
    }

    for (const file of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      expect(existsSync(join(metaDir, file))).toBe(true);
    }
    const pin = JSON.parse(readFileSync(join(metaDir, "ARCHIFY_PIN.json"), "utf-8")) as Record<string, unknown>;
    expect(pin["version"]).toBe(ARCHIFY_PACK_VERSION);
    expect(pin["upstreamCommit"]).toBe(ARCHIFY_PACK_COMMIT);
    expect(pin["upstreamZipSha256"]).toBe("559015d0ad1e863ad381d6fe42c0b7362a966a5d3ac41b161681603213dfa799");

    // Legal files are preserved byte-for-byte from the pinned package copies.
    const packageRoot = join(dirname(archifyPackArchivePath()), "..");
    for (const file of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      expect(readFileSync(join(metaDir, file), "utf-8").replace(/\r\n/g, "\n")).toBe(readFileSync(join(packageRoot, file), "utf-8").replace(/\r\n/g, "\n"));
    }

    const wrapper = readFileSync(join(metaDir, "bin", "mygrace-archify.mjs"), "utf-8");
    expect(wrapper.startsWith("#!/usr/bin/env node")).toBe(true);
    expect(wrapper).toContain('ARCHIFY_UPDATE_CHECK_DISABLED: "1"');
    expect(wrapper).toContain('ARCHIFY_UPDATE_NOTICE_DISABLED: "1"');
    expect(wrapper).toContain("../../skills/archify/bin/archify.mjs");
    expect(wrapper).toContain("spawnSync");
    expect(wrapper).toContain("process.execPath");

    expect(archifyPackStatus(home)).toEqual({
      installed: true,
      managed: true,
      version: ARCHIFY_PACK_VERSION,
      skills: ["archify", "archify-pr"],
    });
    expect(actions.some((action) => action.status === "done")).toBe(true);
    expect(actions.filter((action) => action.status === "done").length).toBe(3);
    expect(readdirSync(home).some((name) => name.startsWith(".archify-pack-staging-"))).toBe(false);
  });

  test("reinstall is idempotent: reports already installed and changes no files", () => {
    const home = tempDir();
    expect(runInstall(home).problems).toEqual([]);
    const watched = [
      join(home, "skills", "archify", ".mygrace-archify-pack.json"),
      join(home, "skills", "archify", "package.json"),
      join(home, "skills", "archify-pr", "SKILL.md"),
      join(home, "archify-pack", "ARCHIFY_PIN.json"),
      join(home, "archify-pack", "bin", "mygrace-archify.mjs"),
    ];
    const before = watched.map((file) => ({
      content: readFileSync(file, "utf-8"),
      mtimeMs: statSync(file).mtimeMs,
    }));

    const second = runInstall(home);
    expect(second.problems).toEqual([]);
    expect(
      second.actions.some((action) => action.status === "info" && action.message.includes("already installed"))
    ).toBe(true);
    expect(second.actions.some((action) => action.status === "done" || action.status === "planned")).toBe(false);
    watched.forEach((file, index) => {
      expect(readFileSync(file, "utf-8")).toBe(before[index].content);
      expect(statSync(file).mtimeMs).toBe(before[index].mtimeMs);
    });
    expect(readdirSync(home).filter((name) => name.startsWith(".archify-pack-staging-"))).toEqual([]);
  });

  test("dry-run plans installs and writes nothing", () => {
    const parent = tempDir();
    const home = join(parent, "home");
    const { actions, problems } = runInstall(home, true);
    expect(problems).toEqual([]);
    expect(existsSync(home)).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
    expect(actions.filter((action) => action.status === "planned").length).toBe(3);
    expect(actions.some((action) => action.status === "planned" && action.message.includes("archify"))).toBe(true);
    expect(actions.some((action) => action.status === "done")).toBe(false);
  });

  test("refuses unmanaged skill and metadata targets without overwriting or partial installs", () => {
    const home = tempDir();
    const userSkill = join(home, "skills", "archify");
    mkdirSync(userSkill, { recursive: true });
    writeFileSync(join(userSkill, "SKILL.md"), "user archify\n");
    writeFileSync(join(userSkill, "keep.txt"), "keep\n");

    const result = runInstall(home);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(userSkill, "SKILL.md"), "utf-8")).toBe("user archify\n");
    expect(readFileSync(join(userSkill, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(userSkill, ".mygrace-archify-pack.json"))).toBe(false);
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);

    const dry = runInstall(home, true);
    expect(dry.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(true);
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);

    const metaHome = tempDir();
    const userMeta = join(metaHome, "archify-pack");
    mkdirSync(userMeta, { recursive: true });
    writeFileSync(join(userMeta, "keep.txt"), "keep\n");
    const metaResult = runInstall(metaHome);
    expect(metaResult.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(userMeta, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(metaHome, "skills", "archify"))).toBe(false);
    expect(existsSync(join(metaHome, "skills", "archify-pr"))).toBe(false);
  });

  test("refuses managed targets with a different pinned version and preserves them", () => {
    const home = tempDir();
    const wrongMarker = JSON.stringify(
      {
        schemaVersion: 1,
        pack: "archify",
        version: "3.3.0",
        upstreamCommit: "0".repeat(40),
        archiveSha256: "1".repeat(64),
        managedBy: "mygrace",
      },
      null,
      2
    );
    for (const skill of ["archify", "archify-pr"]) {
      const dir = join(home, "skills", skill);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, ".mygrace-archify-pack.json"), wrongMarker);
      writeFileSync(join(dir, "keep.txt"), `${skill} keep\n`);
    }
    const metaDir = join(home, "archify-pack");
    mkdirSync(metaDir, { recursive: true });
    writeFileSync(
      join(metaDir, "ARCHIFY_PIN.json"),
      JSON.stringify({
        schemaVersion: 1,
        pack: "archify",
        version: "3.3.0",
        upstreamTag: "v3.3.0",
        upstreamCommit: "0".repeat(40),
        upstreamZipSha256: "2".repeat(64),
        skills: ["archify", "archify-pr"],
      })
    );
    writeFileSync(join(metaDir, "keep.txt"), "meta keep\n");

    const result = runInstall(home);
    expect(result.problems.filter((entry) => entry.code === "ARCHIFY_PACK_VERSION").length).toBe(3);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(false);
    const marker = JSON.parse(
      readFileSync(join(home, "skills", "archify", ".mygrace-archify-pack.json"), "utf-8")
    ) as Record<string, unknown>;
    expect(marker["version"]).toBe("3.3.0");
    expect(readFileSync(join(home, "skills", "archify", "keep.txt"), "utf-8")).toBe("archify keep\n");
    expect(readFileSync(join(home, "skills", "archify-pr", "keep.txt"), "utf-8")).toBe("archify-pr keep\n");
    expect(readFileSync(join(metaDir, "keep.txt"), "utf-8")).toBe("meta keep\n");
    expect(existsSync(join(home, "skills", "archify", "SKILL.md"))).toBe(false);
    expect(archifyPackStatus(home)).toEqual({
      installed: true,
      managed: false,
      version: "3.3.0",
      skills: ["archify", "archify-pr"],
    });
  });

  test("repairs missing targets without overwriting existing managed ones", () => {
    const home = tempDir();
    expect(runInstall(home).problems).toEqual([]);
    rmSync(join(home, "skills", "archify-pr"), { recursive: true, force: true });
    rmSync(join(home, "archify-pack"), { recursive: true, force: true });
    const customFile = join(home, "skills", "archify", "user-note.txt");
    writeFileSync(customFile, "keep\n");

    const result = runInstall(home);
    expect(result.problems).toEqual([]);
    expect(
      result.actions.some(
        (action) =>
          action.status === "info" &&
          action.message.includes("archify skill") &&
          action.message.includes("already installed at")
      )
    ).toBe(true);
    expect(result.actions.filter((action) => action.status === "done").length).toBe(2);
    expect(existsSync(join(home, "skills", "archify-pr", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "archify-pack", "ARCHIFY_PIN.json"))).toBe(true);
    expect(readFileSync(customFile, "utf-8")).toBe("keep\n");
  });

  test("rejects an archive whose bytes do not match the pinned SHA-256 without writing", () => {
    const home = tempDir();
    const fixtureDir = tempDir("mygrace-archify-badhash-");
    const badArchive = join(fixtureDir, ARCHIFY_PACK_ARCHIVE_NAME);
    copyFileSync(archifyPackArchivePath(), badArchive);
    appendFileSync(badArchive, "\n");

    const result = runInstall(home, false, badArchive);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_HASH_MISMATCH")).toBe(true);
    expect(readdirSync(home)).toEqual([]);

    const dry = runInstall(home, true, badArchive);
    expect(dry.problems.some((entry) => entry.code === "ARCHIFY_PACK_HASH_MISMATCH")).toBe(true);
    expect(readdirSync(home)).toEqual([]);
  });

  test("rejects an archive with unexpected root entries or missing required skills", () => {
    const fixtureDir = tempDir("mygrace-archify-fixture-");
    mkdirSync(join(fixtureDir, "archify"), { recursive: true });
    mkdirSync(join(fixtureDir, "archify-pr"), { recursive: true });
    writeFileSync(join(fixtureDir, "archify", "SKILL.md"), "fixture archify\n");
    writeFileSync(join(fixtureDir, "archify-pr", "SKILL.md"), "fixture archify-pr\n");
    for (const file of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      writeFileSync(join(fixtureDir, file), "fixture\n");
    }
    writeFileSync(join(fixtureDir, "unexpected.txt"), "unexpected\n");
    const badArchive = join(fixtureDir, "unexpected-root.tgz");
    createTar(badArchive, fixtureDir, [
      "archify",
      "archify-pr",
      "ARCHIFY_PIN.json",
      "LICENSE",
      "LICENSE-MIT",
      "NOTICE",
      "THIRD_PARTY_NOTICES.md",
      "unexpected.txt",
    ]);

    const home = tempDir();
    const unexpected = runInstall(home, false, badArchive);
    expect(unexpected.problems.some((entry) => entry.code === "ARCHIFY_PACK_INVALID_ARCHIVE")).toBe(true);
    expect(readdirSync(home)).toEqual([]);

    // A tar whose top-level entries are allowed but lacks archify/SKILL.md is also invalid.
    const incompleteDir = tempDir("mygrace-archify-incomplete-");
    mkdirSync(join(incompleteDir, "archify"), { recursive: true });
    mkdirSync(join(incompleteDir, "archify-pr"), { recursive: true });
    writeFileSync(join(incompleteDir, "archify-pr", "SKILL.md"), "fixture archify-pr\n");
    for (const file of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      writeFileSync(join(incompleteDir, file), "fixture\n");
    }
    const incompleteArchive = join(incompleteDir, "incomplete.tgz");
    createTar(incompleteArchive, incompleteDir, [
      "archify",
      "archify-pr",
      "ARCHIFY_PIN.json",
      "LICENSE",
      "LICENSE-MIT",
      "NOTICE",
      "THIRD_PARTY_NOTICES.md",
    ]);
    const incomplete = runInstall(tempDir(), false, incompleteArchive);
    expect(incomplete.problems.some((entry) => entry.code === "ARCHIFY_PACK_INVALID_ARCHIVE")).toBe(true);
  });

  test.skipIf(process.platform === "win32")("rejects archives containing symlink or hardlink entries", () => {
    const fixtureDir = tempDir("mygrace-archify-links-");
    mkdirSync(join(fixtureDir, "archify"), { recursive: true });
    mkdirSync(join(fixtureDir, "archify-pr"), { recursive: true });
    writeFileSync(join(fixtureDir, "archify", "SKILL.md"), "fixture archify\n");
    writeFileSync(join(fixtureDir, "archify-pr", "SKILL.md"), "fixture archify-pr\n");
    for (const file of ["ARCHIFY_PIN.json", "LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
      writeFileSync(join(fixtureDir, file), "fixture\n");
    }
    symlinkSync("/etc/passwd", join(fixtureDir, "archify", "escape-link"));
    linkSync(join(fixtureDir, "LICENSE"), join(fixtureDir, "archify", "hard-license"));
    const badArchive = join(fixtureDir, "links.tgz");
    createTar(badArchive, fixtureDir, [
      "archify",
      "archify-pr",
      "ARCHIFY_PIN.json",
      "LICENSE",
      "LICENSE-MIT",
      "NOTICE",
      "THIRD_PARTY_NOTICES.md",
    ]);

    const home = tempDir();
    const result = runInstall(home, false, badArchive);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_INVALID_ARCHIVE")).toBe(true);
    expect(readdirSync(home)).toEqual([]);
  });

  test("uninstalls managed skills and metadata only, plans on dry-run, and is idempotent", () => {
    const home = tempDir();
    expect(runInstall(home).problems).toEqual([]);

    const dry = runUninstall(home, true);
    expect(dry.problems).toEqual([]);
    expect(dry.actions.filter((action) => action.status === "planned").length).toBe(3);
    expect(dry.actions.some((action) => action.status === "done")).toBe(false);
    expect(existsSync(join(home, "skills", "archify"))).toBe(true);
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(true);
    expect(existsSync(join(home, "archify-pack"))).toBe(true);

    const removed = runUninstall(home);
    expect(removed.problems).toEqual([]);
    expect(removed.actions.filter((action) => action.status === "done").length).toBe(3);
    expect(existsSync(join(home, "skills", "archify"))).toBe(false);
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);
    expect(archifyPackStatus(home)).toEqual({ installed: false, managed: false, version: null, skills: [] });

    const again = runUninstall(home);
    expect(again.problems).toEqual([]);
    expect(again.actions.every((action) => action.status === "info")).toBe(true);
    expect(again.actions.some((action) => action.message.includes("nothing to remove"))).toBe(true);

    // Unmanaged directories are preserved.
    const userHome = tempDir();
    const userSkill = join(userHome, "skills", "archify");
    mkdirSync(userSkill, { recursive: true });
    writeFileSync(join(userSkill, "SKILL.md"), "user archify\n");
    const userMeta = join(userHome, "archify-pack");
    mkdirSync(userMeta, { recursive: true });
    writeFileSync(join(userMeta, "keep.txt"), "keep\n");
    const preserved = runUninstall(userHome);
    expect(preserved.problems).toEqual([]);
    expect(preserved.actions.some((action) => action.status === "done")).toBe(false);
    expect(preserved.actions.filter((action) => action.status === "info").length).toBeGreaterThanOrEqual(2);
    expect(readFileSync(join(userSkill, "SKILL.md"), "utf-8")).toBe("user archify\n");
    expect(readFileSync(join(userMeta, "keep.txt"), "utf-8")).toBe("keep\n");

    // Mixed: a target whose marker was removed is left untouched while other managed targets are removed.
    const mixedHome = tempDir();
    expect(runInstall(mixedHome).problems).toEqual([]);
    rmSync(join(mixedHome, "skills", "archify-pr", ".mygrace-archify-pack.json"));
    const mixed = runUninstall(mixedHome);
    expect(mixed.problems).toEqual([]);
    expect(existsSync(join(mixedHome, "skills", "archify"))).toBe(false);
    expect(existsSync(join(mixedHome, "archify-pack"))).toBe(false);
    expect(existsSync(join(mixedHome, "skills", "archify-pr", "SKILL.md"))).toBe(true);
    expect(mixed.actions.some((action) => action.status === "info" && action.message.includes("left unmanaged"))).toBe(true);
  });

  test("reports ARCHIFY_PACK_ARCHIVE_MISSING for a missing archive override", () => {
    const home = tempDir();
    const missing = join(home, "missing", ARCHIFY_PACK_ARCHIVE_NAME);
    const result = runInstall(home, false, missing);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_ARCHIVE_MISSING")).toBe(true);
    expect(readdirSync(home)).toEqual([]);
  });

  test("status reports empty and partial installs without throwing", () => {
    const empty = tempDir();
    expect(archifyPackStatus(empty)).toEqual({ installed: false, managed: false, version: null, skills: [] });

    const partial = tempDir();
    mkdirSync(join(partial, "skills", "archify"), { recursive: true });
    expect(archifyPackStatus(partial)).toEqual({
      installed: false,
      managed: false,
      version: null,
      skills: ["archify"],
    });
  });

  describe.skipIf(process.platform === "win32")("extraction failure", () => {
    test("reports ARCHIFY_PACK_EXTRACT_FAILED and cleans staging when tar extraction fails", () => {
      const home = tempDir();
      const fakeBin = tempDir("mygrace-archify-bin-");
      const fakeTar = join(fakeBin, "tar");
      writeFileSync(
        fakeTar,
        `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-tzf" ]; then
    printf '%s\\n' ARCHIFY_PIN.json LICENSE LICENSE-MIT NOTICE THIRD_PARTY_NOTICES.md archify/ archify/SKILL.md archify/package.json archify-pr/ archify-pr/SKILL.md
    exit 0
  fi
  if [ "$arg" = "-tvzf" ]; then
    printf '%s\\n' "-rw-r--r-- 0/0 1 2026-01-01 00:00 ARCHIFY_PIN.json" "-rw-r--r-- 0/0 1 2026-01-01 00:00 archify/SKILL.md"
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
        const result = runInstall(home, false, archifyPackArchivePath());
        expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_EXTRACT_FAILED")).toBe(true);
        expect(readdirSync(home)).toEqual([]);
      } finally {
        if (originalPath === undefined) delete process.env.PATH;
        else process.env.PATH = originalPath;
      }
    });

    test("rejects a link created during extraction even when listings claim regular files", () => {
      const home = tempDir();
      const fakeBin = tempDir("mygrace-archify-bin-");
      const outsideDir = tempDir("mygrace-archify-outside-");
      const outside = join(outsideDir, "secret.txt");
      writeFileSync(outside, "secret\n");
      const fakeTar = join(fakeBin, "tar");
      writeFileSync(
        fakeTar,
        `#!/bin/sh
case "$1" in
  -tzf)
    printf '%s\\n' ARCHIFY_PIN.json LICENSE LICENSE-MIT NOTICE THIRD_PARTY_NOTICES.md archify/ archify/SKILL.md archify/package.json archify-pr/ archify-pr/SKILL.md
    exit 0
    ;;
  -tvzf)
    printf '%s\\n' "-rw-r--r-- 0/0 1 2026-01-01 00:00 ARCHIFY_PIN.json" "-rw-r--r-- 0/0 1 2026-01-01 00:00 archify/SKILL.md"
    exit 0
    ;;
  -xzf)
    ln -s '${outside.replaceAll("'", "'\\''")}' "$4/escape-link"
    exit 0
    ;;
esac
exit 1
`,
        { mode: 0o755 }
      );
      chmodSync(fakeTar, 0o755);
      const originalPath = process.env.PATH;
      process.env.PATH = `${fakeBin}${delimiter}${originalPath ?? ""}`;
      try {
        const result = runInstall(home, false, archifyPackArchivePath());
        expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_INVALID_ARCHIVE" && entry.message.includes("symlink"))).toBe(true);
        expect(readdirSync(home)).toEqual([]);
      } finally {
        if (originalPath === undefined) delete process.env.PATH;
        else process.env.PATH = originalPath;
      }
    });
  });
});
