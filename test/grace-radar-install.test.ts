/**
 * Managed TrendRadar installer tests (ADR-18, v4.20.0).
 * All network, uv and tar side effects are injected: no real GitHub, uv, or
 * system changes happen in CI. A tiny real tar extraction test covers tar
 * validation/extraction separately.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { cloneDefault, resolveRadarInstallDir } from "../src/grace-config";
import { resolveTrendRadarIntegration } from "../src/grace-integrations";
import { MyGraceError, UsageError } from "../src/grace-errors";
import {
  RADAR_ARCHIVE_BASE,
  RADAR_RAW_BASE,
  RADAR_STATE_FILE,
  RADAR_TAGS_URL,
  checkRadarUpdates,
  checkRadarUpdatesSafe,
  extractTarGz,
  installRadar,
  normalizeRadarTag,
  readRadarInstallState,
  selectRadarRelease,
  uninstallRadar,
  updateRadar,
} from "../src/grace-radar-install";
import type { FetchLike, FetchResponse, RadarInstallDeps } from "../src/grace-radar-install";

interface ReleaseFixture {
  version: string;
  mcpVersion: string;
  commit?: string;
}

function response(text: string, status = 200): FetchResponse {
  const bytes = new TextEncoder().encode(text);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Not Found",
    text: async () => text,
    arrayBuffer: async () => buffer,
  };
}

function makeFetch(releases: Record<string, ReleaseFixture>, options: { failTags?: boolean; failArchive?: boolean } = {}): { fetchImpl: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    if (url === RADAR_TAGS_URL) {
      if (options.failTags === true) throw new Error("network down");
      return response(JSON.stringify(Object.entries(releases).map(([tag, info]) => ({
        name: tag,
        commit: { sha: info.commit ?? "a".repeat(40) },
      }))));
    }
    if (url.startsWith(`${RADAR_RAW_BASE}/`)) {
      const rest = url.slice(RADAR_RAW_BASE.length + 1).split("/");
      const tag = decodeURIComponent(rest[0] ?? "");
      const file = rest[1] ?? "";
      const info = releases[tag];
      if (info === undefined) return response("not found", 404);
      if (file === "version") return response(`${info.version}\n`);
      if (file === "version_mcp") return response(`${info.mcpVersion}\n`);
      return response("not found", 404);
    }
    if (url.startsWith(`${RADAR_ARCHIVE_BASE}/`)) {
      if (options.failArchive === true) return response("archive missing", 500);
      return response("archive-bytes");
    }
    return response("not found", 404);
  };
  return { fetchImpl, calls };
}

function fakeExtract(releases: Record<string, ReleaseFixture>): (archivePath: string, destDir: string) => void {
  return (archivePath, destDir) => {
    const match = /\.trendradar-(v\d+\.\d+\.\d+)-/u.exec(basename(archivePath));
    const tag = match?.[1] ?? "v6.12.0";
    const info = releases[tag];
    if (info === undefined) throw new Error(`unknown fake release ${tag}`);
    mkdirSync(join(destDir, "mcp_server"), { recursive: true });
    writeFileSync(join(destDir, "version"), `${info.version}\n`);
    writeFileSync(join(destDir, "version_mcp"), `${info.mcpVersion}\n`);
  };
}

function depsFor(releases: Record<string, ReleaseFixture>, extra: Partial<RadarInstallDeps> = {}): RadarInstallDeps {
  const { fetchImpl } = makeFetch(releases);
  return {
    fetchImpl,
    extractArchive: fakeExtract(releases),
    runUv: () => {},
    now: () => new Date("2026-12-16T12:00:00.000Z"),
    ...extra,
  };
}

function tempProject(): { root: string; installDir: string; config: ReturnType<typeof cloneDefault>; env: NodeJS.ProcessEnv; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "mygrace-radar-install-"));
  const config = cloneDefault();
  const installDir = join(root, "managed", "trendradar");
  config.integrations.trendradar.installDir = installDir;
  return {
    root,
    installDir,
    config,
    env: { HOME: root, PATH: "", TMPDIR: tmpdir() },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

async function expectCode(promise: Promise<unknown>, code: string, exitCode?: 1 | 2 | 3): Promise<MyGraceError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(MyGraceError);
    const typed = error as MyGraceError;
    expect(typed.code).toBe(code);
    if (exitCode !== undefined) expect(typed.exitCode).toBe(exitCode);
    return typed;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

function expectSyncCode(fn: () => unknown, code: string): MyGraceError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(MyGraceError);
    const typed = error as MyGraceError;
    expect(typed.code).toBe(code);
    return typed;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

describe("managed install directory + tags", () => {
  test("resolveRadarInstallDir uses env/config/default with ~ and relative expansion", () => {
    const config = cloneDefault();
    const base = join(tmpdir(), "mygrace-radar-paths-");
    const root = join(base, "project");
    const home = join(base, "home");
    const envDir = join(base, "opt-tr");
    expect(resolveRadarInstallDir(config, root, { HOME: home, PATH: "" })).toBe(resolve(home, ".mygrace", "integrations", "trendradar"));
    config.integrations.trendradar.installDir = "~/tools/trendradar";
    expect(resolveRadarInstallDir(config, root, { HOME: home, PATH: "" })).toBe(resolve(home, "tools", "trendradar"));
    config.integrations.trendradar.installDir = "local/trendradar";
    expect(resolveRadarInstallDir(config, root, { HOME: home, PATH: "" })).toBe(resolve(root, "local/trendradar"));
    expect(resolveRadarInstallDir(config, root, { HOME: home, MYGRACE_TRENDRADAR_INSTALL_DIR: envDir, PATH: "" })).toBe(resolve(envDir));
  });

  test("normalizeRadarTag accepts 6.12.0/v6.12.0 and rejects unsafe input", () => {
    expect(normalizeRadarTag("6.12.0")).toBe("v6.12.0");
    expect(normalizeRadarTag(" v6.12.0 ")).toBe("v6.12.0");
    expect(normalizeRadarTag("refs/tags/v6.12.0")).toBe("v6.12.0");
    try {
      normalizeRadarTag("main; rm -rf /");
      throw new Error("expected UsageError");
    } catch (error) {
      expect(error).toBeInstanceOf(UsageError);
    }
  });
});

describe("selectRadarRelease", () => {
  test("picks the newest tag compatible with both tested ranges", async () => {
    const releases = {
      "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" },
      "v6.12.1": { version: "6.12.1", mcpVersion: "4.2.0", commit: "b".repeat(40) },
      "v6.13.0": { version: "6.13.0", mcpVersion: "4.3.0" },
      "v6.11.0": { version: "6.11.0", mcpVersion: "4.2.0" },
    };
    const { fetchImpl } = makeFetch(releases);
    const release = await selectRadarRelease(cloneDefault(), { deps: { fetchImpl } });
    expect(release).toEqual({ tag: "v6.12.1", version: "6.12.1", mcpVersion: "4.2.0", commit: "b".repeat(40) });
    expect(await selectRadarRelease(cloneDefault(), { version: "6.12.0", deps: { fetchImpl } })).toMatchObject({ tag: "v6.12.0" });
  });

  test("explicit unsupported tag, missing tag, invalid input and no-compatible cases fail clearly", async () => {
    const releases = {
      "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" },
      "v6.13.0": { version: "6.13.0", mcpVersion: "4.3.0" },
    };
    const { fetchImpl } = makeFetch(releases);
    await expectCode(selectRadarRelease(cloneDefault(), { version: "v6.13.0", deps: { fetchImpl } }), "RADAR_VERSION_UNSUPPORTED", 2);
    await expectCode(selectRadarRelease(cloneDefault(), { version: "v9.9.9", deps: { fetchImpl } }), "RADAR_VERSION_NOT_FOUND", 2);
    await expectCode(selectRadarRelease(cloneDefault(), { version: "master", deps: { fetchImpl } }), "USAGE", 2);
    const unsupportedOnly = makeFetch({ "v6.13.0": { version: "6.13.0", mcpVersion: "4.3.0" } });
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: unsupportedOnly.fetchImpl } }), "RADAR_NO_COMPATIBLE_VERSION");
  });

  test("network failures and malformed metadata are typed errors", async () => {
    const failing = makeFetch({}, { failTags: true });
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: failing.fetchImpl } }), "RADAR_INSTALL_NETWORK");
    const badJson: FetchLike = async () => response("not-json{{");
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: badJson } }), "RADAR_INSTALL_NETWORK");
    const notList: FetchLike = async () => response("{}");
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: notList } }), "RADAR_INSTALL_NETWORK");
    const badVersion: FetchLike = async (url) => {
      if (url === RADAR_TAGS_URL) return response(JSON.stringify([{ name: "v6.12.0", commit: { sha: "x" } }]));
      return response("unknown\n");
    };
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: badVersion } }), "RADAR_INSTALL_ARCHIVE");
    const emptyTags: FetchLike = async () => response("[]");
    await expectCode(selectRadarRelease(cloneDefault(), { deps: { fetchImpl: emptyTags } }), "RADAR_INSTALL_NETWORK");
  });
});

describe("install/update/uninstall lifecycle", () => {
  test("install → preserve config/output → update → backup → uninstall", async () => {
    const project = tempProject();
    try {
      const releases: Record<string, ReleaseFixture> = { "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" } };
      const { fetchImpl } = makeFetch(releases);
      let uvCalls = 0;
      const deps: RadarInstallDeps = {
        fetchImpl,
        extractArchive: fakeExtract(releases),
        runUv: () => { uvCalls += 1; },
        now: () => new Date("2026-12-16T12:00:00.000Z"),
      };
      const installed = await installRadar({ root: project.root, config: project.config, env: project.env, deps, version: "v6.12.0" });
      expect(installed.changed).toBe(true);
      expect(installed.tag).toBe("v6.12.0");
      expect(installed.version).toBe("6.12.0");
      expect(installed.mcpVersion).toBe("4.2.0");
      expect(uvCalls).toBe(1);
      expect(readRadarInstallState(project.installDir)).toMatchObject({ tag: "v6.12.0", version: "6.12.0", mcpVersion: "4.2.0", installedBy: "mygrace radar install" });

      // User files that must survive updates.
      mkdirSync(join(project.installDir, "config"), { recursive: true });
      mkdirSync(join(project.installDir, "output", "news"), { recursive: true });
      writeFileSync(join(project.installDir, "config", "config.yaml"), "platforms: [zhihu]\n");
      writeFileSync(join(project.installDir, "output", "news", "today.db"), "user-data");
      writeFileSync(join(project.installDir, ".env"), "KEEP=1\n");

      // New compatible release appears.
      releases["v6.12.1"] = { version: "6.12.1", mcpVersion: "4.2.0", commit: "c".repeat(40) };
      const check = await updateRadar({ root: project.root, config: project.config, env: project.env, deps, check: true });
      expect(check.check).toBe(true);
      expect(check.changed).toBe(false);
      expect(check.updateAvailable).toBe(true);
      expect(check.latestVersion).toBe("6.12.1");
      expect(check.version).toBe("6.12.0");
      expect(readRadarInstallState(project.installDir)?.version).toBe("6.12.0");

      const updated = await updateRadar({ root: project.root, config: project.config, env: project.env, deps });
      expect(updated.changed).toBe(true);
      expect(updated.previousVersion).toBe("6.12.0");
      expect(updated.version).toBe("6.12.1");
      expect(updated.backup).not.toBeNull();
      expect(existsSync(updated.backup ?? "")).toBe(true);
      expect(readFileSync(join(updated.backup ?? "", "version"), "utf-8").trim()).toBe("6.12.0");
      expect(readFileSync(join(project.installDir, "config", "config.yaml"), "utf-8")).toBe("platforms: [zhihu]\n");
      expect(readFileSync(join(project.installDir, "output", "news", "today.db"), "utf-8")).toBe("user-data");
      expect(readFileSync(join(project.installDir, ".env"), "utf-8")).toBe("KEEP=1\n");
      expect(readRadarInstallState(project.installDir)).toMatchObject({ tag: "v6.12.1", version: "6.12.1", installedBy: "mygrace radar update" });

      const noChange = await updateRadar({ root: project.root, config: project.config, env: project.env, deps });
      expect(noChange.changed).toBe(false);
      expect(noChange.updateAvailable).toBe(false);

      const removed = uninstallRadar({ root: project.root, config: project.config, env: project.env });
      expect(removed.changed).toBe(true);
      expect(existsSync(project.installDir)).toBe(false);
      expect(uninstallRadar({ root: project.root, config: project.config, env: project.env }).changed).toBe(false);
    } finally {
      project.cleanup();
    }
  });

  test("install refuses an existing unmanaged dir and reinstall requires --force", async () => {
    const project = tempProject();
    try {
      mkdirSync(project.installDir, { recursive: true });
      writeFileSync(join(project.installDir, "keep.txt"), "precious");
      const releases = { "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" } };
      const deps = depsFor(releases);
      await expectCode(installRadar({ root: project.root, config: project.config, env: project.env, deps }), "RADAR_INSTALL_UNMANAGED", 2);
      expect(readFileSync(join(project.installDir, "keep.txt"), "utf-8")).toBe("precious");
      await expectCode(updateRadar({ root: project.root, config: project.config, env: project.env, deps }), "RADAR_INSTALL_UNMANAGED", 2);
      expectSyncCode(() => uninstallRadar({ root: project.root, config: project.config, env: project.env }), "RADAR_INSTALL_UNMANAGED");
      expect(readFileSync(join(project.installDir, "keep.txt"), "utf-8")).toBe("precious");

      // Managed install then plain install refuses; --force re-installs and keeps config.
      writeFileSync(join(project.installDir, "state.json"), JSON.stringify({
        schemaVersion: 1, tag: "v6.12.0", version: "6.12.0", mcpVersion: "4.2.0", commit: null,
        source: "https://github.com/sansan0/TrendRadar", installedAt: "2026-12-16T00:00:00Z", installedBy: "mygrace radar install",
      }));
      await expectCode(installRadar({ root: project.root, config: project.config, env: project.env, deps }), "RADAR_ALREADY_INSTALLED", 2);
      mkdirSync(join(project.installDir, "config"), { recursive: true });
      writeFileSync(join(project.installDir, "config", "mine.yaml"), "x: 1\n");
      const forced = await installRadar({ root: project.root, config: project.config, env: project.env, deps, force: true });
      expect(forced.changed).toBe(true);
      expect(readFileSync(join(project.installDir, "config", "mine.yaml"), "utf-8")).toBe("x: 1\n");
    } finally {
      project.cleanup();
    }
  });

  test.skipIf(process.platform === "win32")("rejects an injected extractor that leaves a symlink in staging", async () => {
    const project = tempProject();
    try {
      const releases: Record<string, ReleaseFixture> = { "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" } };
      const outside = join(project.root, "outside.txt");
      writeFileSync(outside, "keep\n");
      const linkingExtract = (archivePath: string, destDir: string) => {
        fakeExtract(releases)(archivePath, destDir);
        symlinkSync(outside, join(destDir, "config"));
      };
      const deps = depsFor(releases, { extractArchive: linkingExtract });
      await expectCode(
        installRadar({ root: project.root, config: project.config, env: project.env, deps }),
        "RADAR_INSTALL_ARCHIVE"
      );
      expect(existsSync(project.installDir)).toBe(false);
      expect(readFileSync(outside, "utf-8")).toBe("keep\n");
    } finally {
      project.cleanup();
    }
  });

  test("update requires an install, missing uv fails before download, and unsafe dirs are rejected", async () => {
    const project = tempProject();
    try {
      const releases = { "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" } };
      const deps = depsFor(releases);
      await expectCode(updateRadar({ root: project.root, config: project.config, env: project.env, deps }), "RADAR_NOT_INSTALLED", 2);

      const noUvDeps = depsFor(releases, { runUv: undefined });
      await expectCode(installRadar({ root: project.root, config: project.config, env: project.env, deps: noUvDeps }), "RADAR_INSTALL_UV", 2);
      expect(existsSync(project.installDir)).toBe(false);

      const unsafe = cloneDefault();
      unsafe.integrations.trendradar.installDir = project.root;
      await expectCode(installRadar({ root: project.root, config: unsafe, env: project.env, deps }), "RADAR_INSTALL_DIR_UNSAFE", 2);
    } finally {
      project.cleanup();
    }
  });

  test("checkRadarUpdatesSafe reports missing install and network failure without throwing", async () => {
    const project = tempProject();
    try {
      const releases = { "v6.12.0": { version: "6.12.0", mcpVersion: "4.2.0" } };
      const { fetchImpl } = makeFetch(releases);
      const check = await checkRadarUpdates({ root: project.root, config: project.config, env: project.env, deps: { fetchImpl } });
      expect(check.installed).toBeNull();
      expect(check.latest?.tag).toBe("v6.12.0");
      expect(check.updateAvailable).toBe(true);
      const failing = await checkRadarUpdatesSafe({ root: project.root, config: project.config, env: project.env, deps: { fetchImpl: makeFetch({}, { failTags: true }).fetchImpl } });
      expect(failing.error).toContain("GitHub tags");
    } finally {
      project.cleanup();
    }
  });
});

describe("managed root auto-detection", () => {
  test("a managed install directory is detected without integrations.trendradar.root", () => {
    const project = tempProject();
    try {
      mkdirSync(join(project.installDir, ".venv", "bin"), { recursive: true });
      writeFileSync(join(project.installDir, ".venv", "bin", "python"), "#!/bin/sh\n");
      writeFileSync(join(project.installDir, "version"), "6.12.0\n");
      writeFileSync(join(project.installDir, "version_mcp"), "4.2.0\n");
      writeFileSync(join(project.installDir, "state.json"), JSON.stringify({
        schemaVersion: 1, tag: "v6.12.0", version: "6.12.0", mcpVersion: "4.2.0", commit: null,
        source: "https://github.com/sansan0/TrendRadar", installedAt: "2026-12-16T00:00:00Z", installedBy: "mygrace radar install",
      }));
      const status = resolveTrendRadarIntegration(project.config, project.root, project.env);
      expect(status.available).toBe(true);
      expect(status.supported).toBe(true);
      expect(status.root).toBe(project.installDir);
      expect(status.managed).toBe(true);
      expect(status.installDir).toBe(project.installDir);
    } finally {
      project.cleanup();
    }
  });
});

describe("tar extraction", () => {
  test.skipIf(process.platform === "win32")("extracts a normal tar.gz with strip-components=1", () => {
    const root = mkdtempSync(join(tmpdir(), "mygrace-radar-tar-"));
    try {
      const source = join(root, "source");
      const dest = join(root, "dest");
      mkdirSync(join(source, "mcp_server"), { recursive: true });
      writeFileSync(join(source, "version"), "6.12.0\n");
      writeFileSync(join(source, "version_mcp"), "4.2.0\n");
      writeFileSync(join(source, "mcp_server", "server.py"), "# fixture\n");
      const archive = join(root, "fixture.tgz");
      const tar = spawnSync("tar", ["-czf", archive, "-C", source, "."], { encoding: "utf-8" });
      expect(tar.status).toBe(0);
      extractTarGz(archive, dest);
      expect(readFileSync(join(dest, "version"), "utf-8")).toBe("6.12.0\n");
      expect(readFileSync(join(dest, "mcp_server", "server.py"), "utf-8")).toBe("# fixture\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")("rejects archives with symlink or hardlink entries before extraction", () => {
    const root = mkdtempSync(join(tmpdir(), "mygrace-radar-tar-"));
    try {
      const source = join(root, "source");
      const dest = join(root, "dest");
      mkdirSync(join(source, "mcp_server"), { recursive: true });
      writeFileSync(join(source, "version"), "6.12.0\n");
      writeFileSync(join(source, "version_mcp"), "4.2.0\n");
      writeFileSync(join(source, "mcp_server", "server.py"), "# fixture\n");
      symlinkSync("/etc/passwd", join(source, "escape-link"));
      linkSync(join(source, "version"), join(source, "hard-version"));
      const archive = join(root, "unsafe.tgz");
      const tar = spawnSync("tar", ["-czf", archive, "-C", source, "."], { encoding: "utf-8" });
      expect(tar.status).toBe(0);

      const error = expectSyncCode(() => extractTarGz(archive, dest), "RADAR_INSTALL_ARCHIVE");
      expect(error.message).toMatch(/non-regular|symlink|hardlink/i);
      expect(existsSync(dest)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
