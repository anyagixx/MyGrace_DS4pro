import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import YAML from "yaml";
import {
  MCP_ENTRY_ID,
  PANEL_ENTRY_ID,
  atomicWriteFile,
  beginMarker,
  ciInstallCommand,
  cleanupBackups,
  createTimestampedBackup,
  dshHome,
  endMarker,
  guardCommand,
  insertRowInPatch,
  launcherPath,
  launcherScript,
  listBackupFiles,
  ciWorkflowStatus,
  gitHooksDir,
  guardInstall,
  guardStats,
  guardPackageDir,
  guardRemove,
  guardStatus,
  hooksCommand,
  hooksStatus,
  installDshCommand,
  installGitHooks,
  installCiWorkflow,
  mcpPatchRow,
  mcpServerEntryPath,
  nodeMcpServerEntryPath,
  removeCiWorkflow,
  removeGitHooks,
  panelPatchRow,
  parsePatchContent,
  patchHasRow,
  profilePatchPath,
  removeRowFromPatch,
  runInstall,
  skillSourceDirs,
  writeLauncherFile,
} from "../src/grace-install";
import { ConfigError, EXIT, MyGraceError, UsageError } from "../src/grace-errors";

// The optional pack tests extract the real bundled archives (dev-skills ~2.6 MB,
// devops-security ~0.7 MB); give every test in this file a generous budget.
setDefaultTimeout(30_000);

const created: string[] = [];

function tempDir(prefix = "mygrace-unit-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** Home with an initialized `web` profile (patch written by the caller). */
function tempHome(patchContent = "[]\n"): string {
  const home = tempDir("mygrace-home-");
  mkdirSync(join(home, "profiles", "web"), { recursive: true });
  writeFileSync(join(home, "profiles", "web", "cordis.patch.yml"), patchContent);
  return home;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function extractRow(content: string, id: string): Record<string, any> {
  const rows = parsePatchContent(content);
  for (const row of rows as Array<Record<string, unknown>>) {
    if (row["id"] === id) return row as Record<string, any>;
    const insert = row["insert"];
    if (Array.isArray(insert)) {
      for (const child of insert as Array<Record<string, any>>) if (child["id"] === id) return child;
    }
  }
  throw new Error(`row ${id} not found`);
}

// ─── Patch parsing/validation ───────────────────────────────────────────

describe("parsePatchContent", () => {
  test("parses an array of loader rows", () => {
    const rows = parsePatchContent("- id: a\n  name: x\n- insert:\n    - id: b\n");
    expect(rows).toHaveLength(2);
    expect((rows[0] as any).id).toBe("a");
  });

  test("empty and comment-only documents count as an empty patch", () => {
    expect(parsePatchContent("")).toEqual([]);
    expect(parsePatchContent("# only comments\n\n")).toEqual([]);
    expect(parsePatchContent("[]\n")).toEqual([]);
  });

  test("malformed YAML throws a ConfigError with exit code 2 and a refusal hint", () => {
    let error: unknown;
    try {
      parsePatchContent("not: [valid\n", "cordis.patch.yml");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).exitCode).toBe(EXIT.USAGE);
    expect((error as ConfigError).message).toContain("Refusing to edit");
    expect((error as ConfigError).hint).toContain("never rewrites");
  });

  test("a non-array top-level value is refused", () => {
    expect(() => parsePatchContent("foo: bar\n")).toThrow(ConfigError);
  });
});

// ─── Structural idempotency ─────────────────────────────────────────────

describe("patchHasRow (structural, not substring)", () => {
  test("finds bare rows and insert-wrapped children", () => {
    const rows = parsePatchContent("- id: bare\n- insert:\n    - id: nested\n");
    expect(patchHasRow(rows, "bare")).toBe(true);
    expect(patchHasRow(rows, "nested")).toBe(true);
    expect(patchHasRow(rows, "missing")).toBe(false);
  });

  test("does not match a longer id that starts with ours (v1 substring bug)", () => {
    const rows = parsePatchContent("- insert:\n    - id: mcp-mygrace-extra\n");
    expect(patchHasRow(rows, MCP_ENTRY_ID)).toBe(false);
  });
});

// ─── Managed rows ───────────────────────────────────────────────────────

describe("mcpPatchRow", () => {
  test("has the exact DSH shape: insert / dsh-mcp-client / stdio transport", () => {
    const row = mcpPatchRow() as any;
    expect(Array.isArray(row.insert)).toBe(true);
    const entry = row.insert[0];
    expect(entry.id).toBe(MCP_ENTRY_ID);
    expect(entry.name).toBe("@deepseek-ai/dsh-mcp-client");
    expect(entry.config.transport).toBe("stdio");
    expect(entry.config.serverName).toBe("mygrace");
    // PATH-free: the command is the ABSOLUTE runtime that is executing us.
    expect(entry.config.command).toBe(process.execPath);
    expect(entry.config.args).toEqual(["run", mcpServerEntryPath()]);
    expect(entry.config.args[1].startsWith("/") || /^[A-Za-z]:\\/u.test(entry.config.args[1])).toBe(true);
  });

  test("--node row uses `node` + dist/grace-mcp.mjs without a Bun run wrapper", () => {
    const entry = (mcpPatchRow({ node: true }) as any).insert[0];
    expect(entry.config.command).toBe("node");
    expect(entry.config.args).toEqual([nodeMcpServerEntryPath()]);
    expect(entry.config.args[0].endsWith("dist/grace-mcp.mjs") || entry.config.args[0].endsWith("dist\\grace-mcp.mjs")).toBe(true);
    expect(entry.config.env).toBeUndefined();
  });

  test("adds MYGRACE_BIN when a launcher is supplied (POSIX)", () => {
    if (process.platform === "win32") return;
    const entry = (mcpPatchRow({ launcher: "/tmp/x/mygrace" }) as any).insert[0];
    expect(entry.config.env).toEqual({ MYGRACE_BIN: "/tmp/x/mygrace" });
  });

  test("panel row shape stays insert-wrapped", () => {
    const row = panelPatchRow() as any;
    expect(row.insert[0].id).toBe(PANEL_ENTRY_ID);
    expect(row.insert[0].name).toBe("mygrace-status-panel");
  });
});

describe("guard bundle delivery (setup guard)", () => {
  test("status reads profile deps; install/remove call dsh plugin with the shipped bundle", () => {
    const home = tempDir("mygrace-guard-home-");
    const profile = "web";
    const dir = join(home, "profiles", profile);
    mkdirSync(dir, { recursive: true });
    expect(guardPackageDir().replaceAll("\\", "/")).toContain("packages/mygrace-guard");
    expect(existsSync(guardPackageDir())).toBe(true);
    const absent = guardStatus({ home, profile });
    expect(absent.code).toBe(0);
    expect(absent.lines.join("\n")).toContain("guard: not installed");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "mygrace-guard": "link:../../x" } }));
    const present = guardStatus({ home, profile });
    expect(present.code).toBe(0);
    expect(present.lines.join("\n")).toContain("guard: installed");
    // Fake dsh records argv + DSH_HOME so the test does not need a DSH installation.
    // POSIX-only: a shebang script is not directly spawnable on Windows.
    if (process.platform === "win32") return;
    const fake = tempDir("mygrace-fake-dsh-");
    const fakeBin = join(fake, "dsh");
    writeFileSync(fakeBin, '#!/bin/sh\nprintf "%s\\n" "$@" > "$DSH_HOME/args.txt"\nprintf "DSH_HOME=%s\\n" "$DSH_HOME" >> "$DSH_HOME/args.txt"\n');
    chmodSync(fakeBin, 0o755);
    const installed = guardInstall({ home, profile, dshBin: fakeBin });
    expect(installed.code).toBe(0);
    const args = readFileSync(join(home, "args.txt"), "utf-8");
    expect(args).toContain("plugin");
    expect(args).toContain("--profile");
    expect(args).toContain("add");
    expect(args).toContain(guardPackageDir());
    expect(args).toContain(`DSH_HOME=${home}`);
    const removed = guardRemove({ home, profile, dshBin: fakeBin });
    expect(removed.code).toBe(0);
    expect(readFileSync(join(home, "args.txt"), "utf-8")).toContain("remove");
  });
});

describe("guard stats (local audit)", () => {
  test("aggregates edit coverage, warnings, denies, bypasses and gate clears; tolerates foreign lines", () => {
    const root = tempDir("mygrace-guard-stats-");
    expect(guardStats(root).lines.join("\n")).toContain("No local guard audit events yet");
    mkdirSync(join(root, ".mygrace"), { recursive: true });
    writeFileSync(
      join(root, ".mygrace", "audit.log"),
      [
        JSON.stringify({ event: "guard_edit", module: "M-A" }),
        JSON.stringify({ event: "guard_edit", module: "M-A" }),
        JSON.stringify({ event: "guard_warn", code: "MYGRACE_MODULE_MISSING" }),
        JSON.stringify({ event: "guard_deny", tool: "edit", code: "MYGRACE_MODULE_MISSING" }),
        JSON.stringify({ event: "guard_deny", tool: "bash", action: "commit", code: "MYGRACE_GATE_STALE" }),
        JSON.stringify({ event: "guard_bypass", tool: "edit" }),
        JSON.stringify({ event: "guard_bypass", tool: "bash" }),
        JSON.stringify({ event: "guard_gate_cleared" }),
        "not-json foreign line",
        "",
      ].join("\n")
    );
    const result = guardStats(root);
    expect(result.code).toBe(0);
    expect(result.counts.mapped).toBe(2);
    expect(result.counts.warned).toBe(1);
    expect(result.counts.denied).toBe(2);
    expect(result.counts.editDenied).toBe(1);
    expect(result.counts.editBypasses).toBe(1);
    expect(result.counts.bypasses).toBe(2);
    expect(result.counts.gateClears).toBe(1);
    const text = result.lines.join("\n");
    expect(text).toContain("2/5 mapped edits (40%)");
    expect(text).toContain("denied: 2 (edit: 1)");
    expect(text).toContain("Local only");
  });
});

describe("CI workflow generator (setup ci)", () => {
  test("installs a managed workflow, reports status, refuses unmanaged unless forced, and removes only managed", () => {
    const root = tempDir("mygrace-ci-");
    expect(ciWorkflowStatus(root).lines.join("\n")).toContain("missing");
    const installed = installCiWorkflow(root);
    expect(installed.code).toBe(0);
    const file = join(root, ".github", "workflows", "mygrace.yml");
    const content = readFileSync(file, "utf-8");
    expect(content).toContain("mygrace:ci");
    expect(content).toContain("dist/grace.mjs ci --path");
    expect(content).toContain("MYGRACE_VERSION:");
    // Supply-chain hardening: immutable action pins and fail-closed checksum verification.
    expect(content).toContain("uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0");
    expect(content).toContain("uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0");
    expect(content).not.toMatch(/uses:\s+actions\/(checkout|setup-node)@v\d/);
    const parsed = YAML.parse(content) as {
      jobs?: { mygrace?: { steps?: Array<{ uses?: string; run?: string }> } };
    };
    const steps = parsed.jobs?.mygrace?.steps ?? [];
    expect(steps[0]?.uses).toBe("actions/checkout@11d5960a326750d5838078e36cf38b85af677262");
    expect(steps[1]?.uses).toBe("actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020");
    const run = steps[2]?.run ?? "";
    expect(run).toContain("/SHA256SUMS");
    expect(run).toContain('grep -F "  mygrace-cli-${MYGRACE_VERSION}.tgz" SHA256SUMS | sha256sum --check --strict -');
    const verifyIndex = run.indexOf("sha256sum --check");
    const extractIndex = run.indexOf("tar -xzf");
    expect(verifyIndex).toBeGreaterThan(-1);
    expect(extractIndex).toBeGreaterThan(verifyIndex);
    expect(readFileSync(join("package.json"), "utf-8")).toBeDefined();
    expect(ciWorkflowStatus(root).lines.join("\n")).toContain("installed (managed)");
    // Unmanaged workflow: refuse, keep content, force creates backup.
    writeFileSync(file, "name: custom\non: push\n");
    const refused = installCiWorkflow(root);
    expect(refused.code).toBe(1);
    expect(readFileSync(file, "utf-8")).toContain("name: custom");
    const forced = installCiWorkflow(root, { force: true });
    expect(forced.code).toBe(0);
    expect(existsSync(`${file}.mygrace-backup`)).toBe(true);
    // Unmanaged workflow survives remove.
    writeFileSync(file, "name: custom\non: push\n");
    expect(removeCiWorkflow(root).code).toBe(0);
    expect(readFileSync(file, "utf-8")).toContain("name: custom");
    expect(installCiWorkflow(root, { force: true }).code).toBe(0);
    expect(removeCiWorkflow(root).code).toBe(0);
    expect(existsSync(file)).toBe(false);
  });
});

describe("git hooks (setup hooks)", () => {
  test("install, status, idempotence and remove in a git worktree", () => {
    const root = tempDir("mygrace-hooks-");
    const init = spawnSync("git", ["init", "-q", root], { encoding: "utf-8" });
    expect(init.status).toBe(0);
    const dir = gitHooksDir(root);
    expect(dir).not.toBeNull();
    const installed = installGitHooks(root);
    expect(installed.code).toBe(0);
    const preCommit = join(dir!, "pre-commit");
    const prePush = join(dir!, "pre-push");
    expect(existsSync(preCommit)).toBe(true);
    expect(existsSync(prePush)).toBe(true);
    expect(readFileSync(preCommit, "utf-8")).toContain("mygrace:hooks");
    expect(readFileSync(preCommit, "utf-8")).toContain("ci --path");
    expect(readFileSync(prePush, "utf-8")).toContain("verify --all --path");
    if (process.platform !== "win32") expect(statSync(preCommit).mode & 0o111).not.toBe(0);
    const status = hooksStatus(root);
    expect(status.code).toBe(0);
    expect(status.lines.join("\n")).toContain("pre-commit: installed (managed)");
    expect(installGitHooks(root).code).toBe(0); // idempotent refresh
    const removed = removeGitHooks(root);
    expect(removed.code).toBe(0);
    expect(existsSync(preCommit)).toBe(false);
    expect(existsSync(prePush)).toBe(false);
  });

  test("refuses unmanaged hooks unless forced; unmanaged hooks survive remove; non-git is exit 2", () => {
    const root = tempDir("mygrace-hooks-unmanaged-");
    expect(spawnSync("git", ["init", "-q", root], { encoding: "utf-8" }).status).toBe(0);
    const dir = gitHooksDir(root)!;
    mkdirSync(dir, { recursive: true });
    const preCommit = join(dir, "pre-commit");
    writeFileSync(preCommit, "#!/bin/sh\necho custom\n");
    const refused = installGitHooks(root);
    expect(refused.code).toBe(1);
    expect(readFileSync(preCommit, "utf-8")).toContain("echo custom");
    const forced = installGitHooks(root, { force: true });
    expect(forced.code).toBe(0);
    expect(existsSync(`${preCommit}.mygrace-backup`)).toBe(true);
    expect(readFileSync(preCommit, "utf-8")).toContain("mygrace:hooks");
    // Recreate an unmanaged hook and confirm remove leaves it alone.
    writeFileSync(preCommit, "#!/bin/sh\necho custom\n");
    const removed = removeGitHooks(root);
    expect(removed.code).toBe(0);
    expect(readFileSync(preCommit, "utf-8")).toContain("echo custom");
    const nonGit = tempDir("mygrace-hooks-nongit-");
    expect(installGitHooks(nonGit).code).toBe(2);
    expect(hooksStatus(nonGit).code).toBe(2);
  });
});

describe("insertRowInPatch / removeRowFromPatch", () => {
  test("inserts into an empty array literal and keeps comments", () => {
    const original = "# profile patch\n[]\n";
    const edit = insertRowInPatch(original, mcpPatchRow(), MCP_ENTRY_ID);
    expect(edit.changed).toBe(true);
    expect(edit.content).toContain("# profile patch");
    expect(edit.content).toContain(beginMarker(MCP_ENTRY_ID));
    expect(edit.content).toContain(endMarker(MCP_ENTRY_ID));
    expect(patchHasRow(parsePatchContent(edit.content), MCP_ENTRY_ID)).toBe(true);
  });

  test("is structurally idempotent", () => {
    const once = insertRowInPatch("[]\n", mcpPatchRow(), MCP_ENTRY_ID).content;
    const twice = insertRowInPatch(once, mcpPatchRow(), MCP_ENTRY_ID);
    expect(twice.changed).toBe(false);
    expect(twice.content).toBe(once);
  });

  test("appends after foreign rows and preserves them", () => {
    const original = '- id: foreign\n  name: "@example/foreign"\n';
    const edit = insertRowInPatch(original, panelPatchRow(), PANEL_ENTRY_ID);
    expect(edit.content).toContain("foreign");
    expect(edit.content.indexOf("foreign")).toBeLessThan(edit.content.indexOf(PANEL_ENTRY_ID));
  });

  test.each([
    ["empty array literal", "[]\n"],
    ["array literal with comment", "# keep me\n[]\n"],
    ["foreign rows", '- id: foreign\n  name: "@example/x"\n'],
    ["foreign rows without trailing newline", '- id: foreign\n  name: "@example/x"'],
    ["DSH-like template", "# Your patch layer\n# a top-level YAML array\n[]\n"],
  ])("uninstall restores the original bytes exactly: %s", (_label, original) => {
    const added = insertRowInPatch(original, mcpPatchRow(), MCP_ENTRY_ID);
    expect(added.changed).toBe(true);
    const removed = removeRowFromPatch(added.content, MCP_ENTRY_ID);
    expect(removed.changed).toBe(true);
    expect(removed.content).toBe(original);
  });

  test("removes the MCP row and keeps the panel row independent", () => {
    let content = insertRowInPatch("[]\n", mcpPatchRow(), MCP_ENTRY_ID).content;
    content = insertRowInPatch(content, panelPatchRow(), PANEL_ENTRY_ID).content;
    const withoutMcp = removeRowFromPatch(content, MCP_ENTRY_ID);
    expect(patchHasRow(parsePatchContent(withoutMcp.content), MCP_ENTRY_ID)).toBe(false);
    expect(patchHasRow(parsePatchContent(withoutMcp.content), PANEL_ENTRY_ID)).toBe(true);
    const withoutPanel = removeRowFromPatch(content, PANEL_ENTRY_ID);
    expect(patchHasRow(parsePatchContent(withoutPanel.content), PANEL_ENTRY_ID)).toBe(false);
    expect(patchHasRow(parsePatchContent(withoutPanel.content), MCP_ENTRY_ID)).toBe(true);
  });

  test("removing an absent row is a no-op", () => {
    const edit = removeRowFromPatch("[]\n", MCP_ENTRY_ID);
    expect(edit.changed).toBe(false);
    expect(edit.content).toBe("[]\n");
  });

  test("removes a v1 marker-less row (legacy format) structurally", () => {
    const legacy = [
      "- id: other",
      "  name: x",
      "- insert:",
      "    - id: mcp-mygrace",
      "      name: '@deepseek-ai/dsh-mcp-client'",
      "      config:",
      "        transport: stdio",
      "",
    ].join("\n");
    const edit = removeRowFromPatch(legacy, MCP_ENTRY_ID);
    expect(edit.changed).toBe(true);
    expect(edit.content).toContain("other");
    expect(edit.content).not.toContain(MCP_ENTRY_ID);
    expect(patchHasRow(parsePatchContent(edit.content), MCP_ENTRY_ID)).toBe(false);
  });

  test("never writes when the input YAML is invalid", () => {
    expect(() => insertRowInPatch("not: [valid\n", mcpPatchRow(), MCP_ENTRY_ID)).toThrow(ConfigError);
    expect(() => removeRowFromPatch("not: [valid\n", MCP_ENTRY_ID)).toThrow(ConfigError);
  });
});

// ─── Atomic writes / backups ────────────────────────────────────────────

describe("atomicWriteFile", () => {
  // POSIX file-mode semantics (chmod bits) do not exist on Windows.
  test.skipIf(process.platform === "win32")("writes the content atomically and preserves the previous file mode", () => {
    const dir = tempDir();
    const file = join(dir, "cordis.patch.yml");
    writeFileSync(file, "[]\n", { mode: 0o600 });
    chmodSync(file, 0o600);
    atomicWriteFile(file, "- insert: []\n");
    expect(readFileSync(file, "utf-8")).toBe("- insert: []\n");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    // No tmp files left behind.
    expect(readdirSync(dir).filter((name) => name.includes(".mygrace-tmp-"))).toHaveLength(0);
  });

  test.skipIf(process.platform === "win32")("throws a typed error (exit 1) and leaves the original intact when the directory is read-only", () => {
    const dir = tempDir();
    const sub = join(dir, "readonly");
    mkdirSync(sub);
    const file = join(sub, "cordis.patch.yml");
    writeFileSync(file, "[]\n");
    chmodSync(sub, 0o555);
    try {
      let error: unknown;
      try {
        atomicWriteFile(file, "changed\n");
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(MyGraceError);
      expect((error as MyGraceError).code).toBe("CONFIG_WRITE_FAILED");
      expect((error as MyGraceError).exitCode).toBe(EXIT.FINDINGS);
      expect(readFileSync(file, "utf-8")).toBe("[]\n");
    } finally {
      chmodSync(sub, 0o755);
    }
  });
});

describe("timestamped backups", () => {
  test("never overwrite an existing backup", () => {
    const dir = tempDir();
    const file = join(dir, "cordis.patch.yml");
    writeFileSync(file, "one\n");
    const first = createTimestampedBackup(file);
    writeFileSync(file, "two\n");
    const second = createTimestampedBackup(file);
    expect(first).not.toBe(second);
    expect(readFileSync(first, "utf-8")).toBe("one\n");
    expect(readFileSync(second, "utf-8")).toBe("two\n");
    expect(listBackupFiles(file)).toHaveLength(2);
    cleanupBackups(file);
    expect(listBackupFiles(file)).toHaveLength(0);
  });
});

// ─── PATH-free launcher ─────────────────────────────────────────────────

describe("PATH-free launcher", () => {
  test("script quotes the runtime and CLI entry and forwards arguments", () => {
    const script = launcherScript("/usr/bin/bun", "/repo/src/grace.ts");
    expect(script.startsWith("#!/bin/sh\n")).toBe(true);
    expect(script).toContain("exec '/usr/bin/bun' 'run' '/repo/src/grace.ts' \"$@\"");
  });

  test("writes an executable launcher that runs the CLI without PATH", () => {
    if (process.platform === "win32") return;
    const home = tempHome();
    const result = writeLauncherFile(home);
    expect(result.path).toBe(launcherPath(home));
    const path = launcherPath(home);
    expect(statSync(path).mode & 0o111).toBeGreaterThan(0);
    const run = spawnSync(path, ["--version"], {
      env: { PATH: "/nonexistent", HOME: home },
      encoding: "utf-8",
    });
    expect(run.status).toBe(0);
    expect(run.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/u);
  });
});

// ─── runInstall (unit integration) ──────────────────────────────────────

describe("runInstall", () => {
  test("dry run is a true no-op", () => {
    const home = tempHome("# c\n[]\n");
    const patch = profilePatchPath(home, "web");
    const before = readFileSync(patch, "utf-8");
    const result = runInstall({ home, profile: "web", dryRun: true });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(result.actions.some((a) => a.message.startsWith("would"))).toBe(true);
    expect(readFileSync(patch, "utf-8")).toBe(before);
    expect(existsSync(join(home, "skills"))).toBe(false);
    expect(existsSync(launcherPath(home))).toBe(false);
  });

  test("install → idempotent → uninstall restores the patch byte-for-byte", () => {
    const original = "# profile patch\n[]\n";
    const home = tempHome(original);
    const patch = profilePatchPath(home, "web");

    const install = runInstall({ home, profile: "web" });
    expect(install.exitCode).toBe(EXIT.OK);
    expect(install.problems).toEqual([]);
    const installed = readFileSync(patch, "utf-8");
    expect(patchHasRow(parsePatchContent(installed), MCP_ENTRY_ID)).toBe(true);
    expect(skillSourceDirs().length).toBeGreaterThan(0);
    expect(existsSync(join(home, "skills", "mygrace-status", "SKILL.md"))).toBe(true);
    if (process.platform !== "win32") expect(existsSync(launcherPath(home))).toBe(true);
    expect(existsSync(join(home, "mygrace", "state.json"))).toBe(true);

    const reinstall = runInstall({ home, profile: "web" });
    expect(reinstall.exitCode).toBe(EXIT.OK);
    expect(readFileSync(patch, "utf-8")).toBe(installed); // idempotent

    const uninstall = runInstall({ home, profile: "web", uninstall: true });
    expect(uninstall.exitCode).toBe(EXIT.OK);
    expect(readFileSync(patch, "utf-8")).toBe(original); // byte-identical
    expect(existsSync(join(home, "skills"))).toBe(false);
    if (process.platform !== "win32") expect(existsSync(join(home, "mygrace"))).toBe(false);
    expect(listBackupFiles(patch)).toHaveLength(0);

    // A second uninstall is a calm no-op.
    const again = runInstall({ home, profile: "web", uninstall: true });
    expect(again.exitCode).toBe(EXIT.OK);
  });

  test("missing profile is reported with exit 1 but skills/launcher are installed", () => {
    const home = tempDir("mygrace-home-");
    const result = runInstall({ home, profile: "web" });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.map((p) => p.code)).toContain("PROFILE_NOT_FOUND");
    expect(existsSync(join(home, "skills", "mygrace-status"))).toBe(true);
  });

  test("unparseable user YAML exits 2 and writes nothing (fatal preflight)", () => {
    const home = tempHome("not: [valid\n");
    const patch = profilePatchPath(home, "web");
    const before = readFileSync(patch, "utf-8");
    const result = runInstall({ home, profile: "web" });
    expect(result.exitCode).toBe(EXIT.USAGE);
    expect(result.problems[0]?.code).toBe("CONFIG_INVALID");
    expect(readFileSync(patch, "utf-8")).toBe(before);
    expect(existsSync(join(home, "skills"))).toBe(false);
  });

  test("read-only profile directory exits 1 and leaves the patch unchanged", () => {
    if (process.platform === "win32" || typeof process.getuid === "function" && process.getuid() === 0) return;
    const home = tempHome("[]\n");
    const profileDir = join(home, "profiles", "web");
    const patch = profilePatchPath(home, "web");
    chmodSync(profileDir, 0o555);
    try {
      const result = runInstall({ home, profile: "web" });
      expect(result.exitCode).toBe(EXIT.FINDINGS);
      const codes = result.problems.map((p) => p.code);
      // The backup is created before the write, so a read-only directory fails
      // at either step — both are honest, actionable errors.
      expect(codes.some((code) => code === "CONFIG_BACKUP_FAILED" || code === "CONFIG_WRITE_FAILED")).toBe(true);
      expect(readFileSync(patch, "utf-8")).toBe("[]\n");
    } finally {
      chmodSync(profileDir, 0o755);
    }
  });

  test("a patch edited by the user after install is not clobbered by uninstall", () => {
    const home = tempHome("# mine\n[]\n");
    const patch = profilePatchPath(home, "web");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    // The user appends their own row after installing MyGRACE.
    const edited = `${readFileSync(patch, "utf-8")}- id: user-row\n  name: "@me/thing"\n`;
    writeFileSync(patch, edited);
    const uninstall = runInstall({ home, profile: "web", uninstall: true });
    expect(uninstall.exitCode).toBe(EXIT.OK);
    const after = readFileSync(patch, "utf-8");
    expect(after).toContain("user-row"); // user edit preserved
    expect(after).not.toContain(MCP_ENTRY_ID); // our row removed
    expect(patchHasRow(parsePatchContent(after), MCP_ENTRY_ID)).toBe(false);
  });

  test("dry-run uninstall never writes installer state or files", () => {
    const home = tempHome("# c\n[]\n");
    const patch = profilePatchPath(home, "web");
    const stateFile = join(home, "mygrace", "state.json");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    const installed = readFileSync(patch, "utf-8");
    const state = readFileSync(stateFile, "utf-8");
    const dry = runInstall({ home, profile: "web", uninstall: true, dryRun: true });
    expect(dry.exitCode).toBe(EXIT.OK);
    expect(readFileSync(patch, "utf-8")).toBe(installed); // nothing restored
    expect(readFileSync(stateFile, "utf-8")).toBe(state); // state untouched
    expect(existsSync(join(home, "skills"))).toBe(true);
  });

  test("invalid profile name is a usage error", () => {
    const home = tempHome();
    expect(() => runInstall({ home, profile: "../evil" })).toThrow();
    try {
      runInstall({ home, profile: "../evil" });
    } catch (error) {
      expect(error).toBeInstanceOf(MyGraceError);
      expect((error as MyGraceError).exitCode).toBe(EXIT.USAGE);
    }
  });
});

// ─── Panel (opt-in) with a controllable fake package manager ────────────

const FAKE_PNPM = `#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "node:fs";
const [command, spec] = process.argv.slice(2);
const manifestPath = process.cwd() + "/package.json";
const pkg = JSON.parse(readFileSync(manifestPath, "utf8"));
pkg.dependencies ??= {};
if (command === "add") {
  pkg.dependencies["mygrace-status-panel"] = spec;
  writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + "\\n");
  process.exit(0);
}
if (command === "remove") {
  delete pkg.dependencies["mygrace-status-panel"];
  writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + "\\n");
  process.exit(0);
}
process.exit(1);
`;

function withFakePackageManager<T>(script: string | null, fn: () => T): T {
  const previousPath = process.env.PATH;
  const binDir = tempDir("mygrace-fakebin-");
  if (script !== null) {
    const file = join(binDir, "pnpm");
    writeFileSync(file, script, { mode: 0o755 });
    chmodSync(file, 0o755);
  }
  // Only the fake bin dir + the bun dir: no real `dsh`/`pnpm` can leak in.
  process.env.PATH = `${binDir}:${dirname(process.execPath)}`;
  try {
    return fn();
  } finally {
    process.env.PATH = previousPath;
  }
}

function manifestWithProfile(): string {
  const home = tempHome();
  writeFileSync(join(home, "profiles", "web", "package.json"), '{"name":"p","private":true,"dependencies":{}}\n');
  return home;
}

// The fake package manager is a POSIX shell script; covered on ubuntu/macos.
describe.skipIf(process.platform === "win32")("LIVE status panel (--panel)", () => {
  test("installs the package + row, then uninstall removes both and restores the patch", () => {
    const home = manifestWithProfile();
    const patch = profilePatchPath(home, "web");
    const original = readFileSync(patch, "utf-8");
    withFakePackageManager(FAKE_PNPM, () => {
      const install = runInstall({ home, profile: "web", panel: true });
      expect(install.exitCode).toBe(EXIT.OK);
      const content = readFileSync(patch, "utf-8");
      expect(patchHasRow(parsePatchContent(content), PANEL_ENTRY_ID)).toBe(true);
      const manifest = JSON.parse(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8"));
      expect(manifest.dependencies["mygrace-status-panel"]).toContain("file:");

      const uninstall = runInstall({ home, profile: "web", uninstall: true });
      expect(uninstall.exitCode).toBe(EXIT.OK);
      expect(readFileSync(patch, "utf-8")).toBe(original);
      const after = JSON.parse(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8"));
      expect(after.dependencies["mygrace-status-panel"]).toBeUndefined();
    });
  });

  test("ENOEXEC package manager fails the requested component with an actionable error", () => {
    const home = manifestWithProfile();
    withFakePackageManager("this is not an executable script", () => {
      const result = runInstall({ home, profile: "web", panel: true });
      expect(result.exitCode).toBe(EXIT.FINDINGS);
      const problem = result.problems.find((p) => p.code === "PANEL_INSTALL_FAILED");
      expect(problem).toBeDefined();
      expect(problem?.message).toContain("ENOEXEC");
      expect(problem?.hint).toContain("--panel");
      // A failed package step must not leave a dangling loader row behind.
      expect(patchHasRow(parsePatchContent(readFileSync(profilePatchPath(home, "web"), "utf-8")), PANEL_ENTRY_ID)).toBe(false);
    });
  });

  test("without --panel the panel is not installed", () => {
    const home = manifestWithProfile();
    withFakePackageManager(FAKE_PNPM, () => {
      const result = runInstall({ home, profile: "web" });
      expect(result.exitCode).toBe(EXIT.OK);
      expect(patchHasRow(parsePatchContent(readFileSync(profilePatchPath(home, "web"), "utf-8")), PANEL_ENTRY_ID)).toBe(false);
    });
  });
});

// `tar` extraction is POSIX-tested here; Windows 10+ also ships tar, but the
// fixture paths are covered on ubuntu/macos like the panel package-manager test.
describe.skipIf(process.platform === "win32")("optional pstack companion pack (--pstack)", () => {
  test("installs the pinned pack + rewritten bridge, is idempotent, and uninstalls both", () => {
    const home = tempHome();
    const install = runInstall({ home, profile: "web", pstack: true });
    expect(install.exitCode).toBe(EXIT.OK);
    expect(install.problems).toEqual([]);

    const packDir = join(home, "pstack-pack");
    const pin = JSON.parse(readFileSync(join(packDir, "PSTACK_PIN.json"), "utf-8"));
    expect(pin.version).toBe("0.15.51");
    expect(pin.upstreamCommit).toBe("52d0bb07a1618e8b5e097efa206f5f5352ae5898");
    expect(existsSync(join(packDir, "skills", "poteto-mode", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "DSH_ADAPTER.md"))).toBe(true);
    expect(existsSync(join(packDir, "PSTACK_VERIFICATION_BRIDGE.md"))).toBe(true);
    expect(existsSync(join(packDir, "LICENSE"))).toBe(true);

    const bridge = readFileSync(join(home, "skills", "pstack", "SKILL.md"), "utf-8");
    expect(bridge).toContain(join(home, "pstack-pack"));
    expect(bridge).not.toContain("~/.dsh/pstack-pack");
    // Core skills still install alongside the optional pack (no count change).
    expect(existsSync(join(home, "skills", "mygrace-ask", "SKILL.md"))).toBe(true);

    const second = runInstall({ home, profile: "web", pstack: true });
    expect(second.exitCode).toBe(EXIT.OK);
    expect(second.problems).toEqual([]);

    const uninstall = runInstall({ home, profile: "web", uninstall: true, pstack: true });
    expect(uninstall.exitCode).toBe(EXIT.OK);
    expect(existsSync(packDir)).toBe(false);
    expect(existsSync(join(home, "skills", "pstack"))).toBe(false);
  });

  test("--dry-run plans pstack without writing the pack or bridge", () => {
    const home = tempHome();
    const result = runInstall({ home, profile: "web", pstack: true, dryRun: true });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(result.actions.some((action) => action.status === "planned" && action.message.includes("pstack"))).toBe(true);
    expect(existsSync(join(home, "pstack-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "pstack"))).toBe(false);
  });

  test("without --pstack the pack and bridge are not installed", () => {
    const home = tempHome();
    const result = runInstall({ home, profile: "web" });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "pstack-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "pstack"))).toBe(false);
  });

  test("refuses an unmanaged existing pstack-pack and leaves it untouched", () => {
    const home = tempHome();
    mkdirSync(join(home, "pstack-pack"), { recursive: true });
    writeFileSync(join(home, "pstack-pack", "keep.txt"), "keep\n");
    const result = runInstall({ home, profile: "web", pstack: true });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.some((entry) => entry.code === "PSTACK_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(home, "pstack-pack", "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(home, "skills", "pstack", "SKILL.md"))).toBe(false);
  });
});

// The Archify pack is extracted with `tar`, like pstack (POSIX-tested here).
describe.skipIf(process.platform === "win32")("optional Archify companion pack (--archify)", () => {
  test("installs the pinned Archify 3.4.0 pack, keeps core skills/MCP, and is idempotent", () => {
    const home = tempHome();
    const base = runInstall({ home, profile: "web" });
    expect(base.exitCode).toBe(EXIT.OK);
    const patchBefore = readFileSync(profilePatchPath(home, "web"), "utf-8");
    const mcpRowBefore = extractRow(patchBefore, MCP_ENTRY_ID);

    const install = runInstall({ home, profile: "web", archify: true });
    expect(install.exitCode).toBe(EXIT.OK);
    expect(install.problems).toEqual([]);

    const skillsRoot = join(home, "skills");
    expect(existsSync(join(skillsRoot, "archify", "SKILL.md"))).toBe(true);
    const archifyPkg = JSON.parse(readFileSync(join(skillsRoot, "archify", "package.json"), "utf-8"));
    expect(archifyPkg.name).toBe("archify");
    expect(archifyPkg.version).toBe("3.4.0");
    expect(existsSync(join(skillsRoot, "archify-pr", "SKILL.md"))).toBe(true);

    const metaDir = join(home, "archify-pack");
    expect(existsSync(join(metaDir, "ARCHIFY_PIN.json"))).toBe(true);
    const pin = JSON.parse(readFileSync(join(metaDir, "ARCHIFY_PIN.json"), "utf-8"));
    expect(pin.version).toBe("3.4.0");
    expect(pin.upstreamCommit).toBe("50e924bcff4a9c89feb831b3ba94539e9cd84f72");
    expect(existsSync(join(metaDir, "LICENSE"))).toBe(true);
    expect(existsSync(join(metaDir, "LICENSE-MIT"))).toBe(true);
    expect(existsSync(join(metaDir, "NOTICE"))).toBe(true);
    expect(existsSync(join(metaDir, "THIRD_PARTY_NOTICES.md"))).toBe(true);
    const wrapperPath = join(metaDir, "bin", "mygrace-archify.mjs");
    expect(existsSync(wrapperPath)).toBe(true);
    const wrapper = readFileSync(wrapperPath, "utf-8");
    expect(wrapper).toContain("ARCHIFY_UPDATE_CHECK_DISABLED");
    expect(wrapper).toContain("archify.mjs");

    // Core 17 MyGRACE skills remain installed alongside the optional pack.
    const graceSkills = readdirSync(skillsRoot).filter((name) => name.startsWith("mygrace-"));
    expect(graceSkills.length).toBe(17);
    expect(existsSync(join(skillsRoot, "mygrace-ask", "SKILL.md"))).toBe(true);

    // The MCP row is byte-identical and no extra MCP row is added.
    const patchAfter = readFileSync(profilePatchPath(home, "web"), "utf-8");
    expect(patchAfter).toBe(patchBefore);
    expect(extractRow(patchAfter, MCP_ENTRY_ID)).toEqual(mcpRowBefore);
    expect(parsePatchContent(patchAfter).length).toBe(parsePatchContent(patchBefore).length);

    const skillMarker = readFileSync(join(skillsRoot, "archify", ".mygrace-archify-pack.json"), "utf-8");
    const second = runInstall({ home, profile: "web", archify: true });
    expect(second.exitCode).toBe(EXIT.OK);
    expect(second.problems).toEqual([]);
    expect(second.actions.some((action) => action.status === "info" && /archify/i.test(action.message) && /already/i.test(action.message))).toBe(true);
    expect(readFileSync(join(skillsRoot, "archify", ".mygrace-archify-pack.json"), "utf-8")).toBe(skillMarker);
    expect(readFileSync(profilePatchPath(home, "web"), "utf-8")).toBe(patchBefore);
  });

  test("--dry-run plans Archify without writing skills or archify-pack, and default install omits it", () => {
    const dryHome = tempHome();
    const planned = runInstall({ home: dryHome, profile: "web", archify: true, dryRun: true });
    expect(planned.exitCode).toBe(EXIT.OK);
    expect(planned.problems).toEqual([]);
    expect(planned.actions.some((action) => action.status === "planned" && /archify/i.test(action.message))).toBe(true);
    expect(existsSync(join(dryHome, "skills"))).toBe(false);
    expect(existsSync(join(dryHome, "archify-pack"))).toBe(false);

    const plainHome = tempHome();
    const plain = runInstall({ home: plainHome, profile: "web" });
    expect(plain.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(plainHome, "skills", "archify"))).toBe(false);
    expect(existsSync(join(plainHome, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(plainHome, "archify-pack"))).toBe(false);
    expect(existsSync(join(plainHome, "pstack-pack"))).toBe(false);
  });

  test("refuses an unmanaged existing skills/archify and leaves user files untouched", () => {
    const home = tempHome();
    const userSkill = join(home, "skills", "archify");
    mkdirSync(userSkill, { recursive: true });
    writeFileSync(join(userSkill, "SKILL.md"), "user archify skill\n");
    writeFileSync(join(userSkill, "keep.txt"), "keep\n");

    const result = runInstall({ home, profile: "web", archify: true });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(userSkill, "SKILL.md"), "utf-8")).toBe("user archify skill\n");
    expect(readFileSync(join(userSkill, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);
  });

  test("refuses unmanaged metadata and differently versioned managed Archify skill markers", () => {
    const metadataHome = tempHome();
    const unmanagedMeta = join(metadataHome, "archify-pack");
    mkdirSync(unmanagedMeta, { recursive: true });
    writeFileSync(join(unmanagedMeta, "keep.txt"), "keep\n");
    const metadataResult = runInstall({ home: metadataHome, profile: "web", archify: true });
    expect(metadataResult.exitCode).toBe(EXIT.FINDINGS);
    expect(metadataResult.problems.some((entry) => entry.code === "ARCHIFY_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(unmanagedMeta, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(metadataHome, "skills", "archify"))).toBe(false);
    expect(existsSync(join(metadataHome, "skills", "archify-pr"))).toBe(false);

    const versionHome = tempHome();
    const oldSkill = join(versionHome, "skills", "archify");
    mkdirSync(oldSkill, { recursive: true });
    writeFileSync(join(oldSkill, "SKILL.md"), "old archify skill\n");
    writeFileSync(
      join(oldSkill, ".mygrace-archify-pack.json"),
      JSON.stringify({
        schemaVersion: 1,
        pack: "archify",
        version: "3.3.0",
        upstreamCommit: "50e924bcff4a9c89feb831b3ba94539e9cd84f72",
        archiveSha256: "18d05a3418427c50fd0e49cfb98e8dbd26f3118a24feb8674ebdda2ea15de002",
        managedBy: "mygrace",
      })
    );
    const versionResult = runInstall({ home: versionHome, profile: "web", archify: true });
    expect(versionResult.exitCode).toBe(EXIT.FINDINGS);
    expect(versionResult.problems.some((entry) => entry.code === "ARCHIFY_PACK_VERSION")).toBe(true);
    expect(readFileSync(join(oldSkill, "SKILL.md"), "utf-8")).toBe("old archify skill\n");
    expect(existsSync(join(versionHome, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(versionHome, "archify-pack"))).toBe(false);
  });

  test("--uninstall --archify removes managed paths and preserves unmanaged directories", () => {
    const home = tempHome();
    expect(runInstall({ home, profile: "web", archify: true }).exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "skills", "archify", "SKILL.md"))).toBe(true);

    const unmanaged = join(home, "skills", "user-archify-extra");
    mkdirSync(unmanaged, { recursive: true });
    writeFileSync(join(unmanaged, "keep.txt"), "keep\n");

    const removed = runInstall({ home, profile: "web", uninstall: true, archify: true });
    expect(removed.exitCode).toBe(EXIT.OK);
    expect(removed.problems).toEqual([]);
    expect(existsSync(join(home, "skills", "archify"))).toBe(false);
    expect(existsSync(join(home, "skills", "archify-pr"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);
    expect(readFileSync(join(unmanaged, "keep.txt"), "utf-8")).toBe("keep\n");

    // Unmanaged existing Archify dirs/metadata are left in place on uninstall.
    const userHome = tempHome();
    const userSkill = join(userHome, "skills", "archify");
    mkdirSync(userSkill, { recursive: true });
    writeFileSync(join(userSkill, "SKILL.md"), "user archify skill\n");
    const userMeta = join(userHome, "archify-pack");
    mkdirSync(userMeta, { recursive: true });
    writeFileSync(join(userMeta, "keep.txt"), "keep\n");
    const preserved = runInstall({ home: userHome, profile: "web", uninstall: true, archify: true });
    expect(preserved.exitCode).toBe(EXIT.OK);
    expect(preserved.problems).toEqual([]);
    expect(readFileSync(join(userSkill, "SKILL.md"), "utf-8")).toBe("user archify skill\n");
    expect(readFileSync(join(userMeta, "keep.txt"), "utf-8")).toBe("keep\n");
  });

  test("--archify and --pstack are independent and keep pstack behavior unchanged", () => {
    const home = tempHome();
    const both = runInstall({ home, profile: "web", archify: true, pstack: true });
    expect(both.exitCode).toBe(EXIT.OK);
    expect(both.problems).toEqual([]);
    expect(existsSync(join(home, "skills", "archify", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "pstack-pack", "PSTACK_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "skills", "pstack", "SKILL.md"))).toBe(true);

    const archifyOnlyUninstall = runInstall({ home, profile: "web", uninstall: true, archify: true });
    expect(archifyOnlyUninstall.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "skills", "archify"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);
    expect(existsSync(join(home, "pstack-pack", "PSTACK_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "skills", "pstack", "SKILL.md"))).toBe(true);

    const pstackOnlyUninstall = runInstall({ home, profile: "web", uninstall: true, pstack: true });
    expect(pstackOnlyUninstall.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "pstack-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "pstack"))).toBe(false);
  });
});

// External skill packs are extracted with `tar`, like pstack/Archify (POSIX-tested here).
describe.skipIf(process.platform === "win32")("optional external skill packs (--dev-skills / --devops-security)", () => {
  const countSkillFiles = (root: string): number => {
    let count = 0;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const full = join(root, entry.name);
      if (entry.isDirectory()) count += countSkillFiles(full);
      else if (entry.isFile() && entry.name === "SKILL.md") count += 1;
    }
    return count;
  };

  test("installs the pinned dev-skills 0.25.0 pack + router, keeps core skills/MCP, and is idempotent", () => {
    const home = tempHome();
    const base = runInstall({ home, profile: "web" });
    expect(base.exitCode).toBe(EXIT.OK);
    const patchBefore = readFileSync(profilePatchPath(home, "web"), "utf-8");
    const mcpRowBefore = extractRow(patchBefore, MCP_ENTRY_ID);

    const install = runInstall({ home, profile: "web", devSkills: true });
    expect(install.exitCode).toBe(EXIT.OK);
    expect(install.problems).toEqual([]);

    const packDir = join(home, "dev-skills-pack");
    expect(existsSync(join(packDir, "skills", "cross-review", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "skills", "review-rules", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "LICENSE"))).toBe(true);
    expect(existsSync(join(packDir, "THIRD_PARTY_NOTICES.md"))).toBe(true);
    expect(countSkillFiles(packDir)).toBe(10);
    const pin = JSON.parse(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8"));
    expect(pin.pack).toBe("dev-skills");
    expect(pin.version).toBe("0.25.0");
    expect(pin.managedBy).toBe("mygrace");

    const router = readFileSync(join(home, "skills", "dev-skills", "SKILL.md"), "utf-8");
    expect(router).toContain("name: dev-skills");
    expect(router).toContain(packDir);
    expect(router).not.toContain("~/.dsh/dev-skills-pack");
    expect(existsSync(join(home, "devops-security-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "devops-security"))).toBe(false);

    // Core 17 MyGRACE skills remain installed alongside the optional pack.
    const graceSkills = readdirSync(join(home, "skills")).filter((name) => name.startsWith("mygrace-"));
    expect(graceSkills.length).toBe(17);
    expect(existsSync(join(home, "skills", "mygrace-ask", "SKILL.md"))).toBe(true);

    // The MCP row is byte-identical and no extra MCP row is added.
    const patchAfter = readFileSync(profilePatchPath(home, "web"), "utf-8");
    expect(patchAfter).toBe(patchBefore);
    expect(extractRow(patchAfter, MCP_ENTRY_ID)).toEqual(mcpRowBefore);
    expect(parsePatchContent(patchAfter).length).toBe(parsePatchContent(patchBefore).length);

    const pinBefore = readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8");
    const second = runInstall({ home, profile: "web", devSkills: true });
    expect(second.exitCode).toBe(EXIT.OK);
    expect(second.problems).toEqual([]);
    expect(
      second.actions.some((action) => action.status === "info" && /dev-skills/i.test(action.message) && /already/i.test(action.message))
    ).toBe(true);
    expect(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8")).toBe(pinBefore);
    expect(readFileSync(profilePatchPath(home, "web"), "utf-8")).toBe(patchBefore);
  });

  test("installs the pinned devops-security 2.0.0 pack (163 SKILL.md) with README/LICENSE and rewritten router", () => {
    const home = tempHome();
    const install = runInstall({ home, profile: "web", devopsSecurity: true });
    expect(install.exitCode).toBe(EXIT.OK);
    expect(install.problems).toEqual([]);

    const packDir = join(home, "devops-security-pack");
    expect(countSkillFiles(packDir)).toBe(163);
    expect(existsSync(join(packDir, "README.md"))).toBe(true);
    expect(existsSync(join(packDir, "LICENSE"))).toBe(true);
    expect(existsSync(join(packDir, "security", "ai", "mcp-server-security", "SKILL.md"))).toBe(true);
    expect(existsSync(join(packDir, "security", "scanning", "sbom-supply-chain", "SKILL.md"))).toBe(true);
    const pin = JSON.parse(readFileSync(join(packDir, "MYGRACE_PACK_PIN.json"), "utf-8"));
    expect(pin.pack).toBe("devops-security");
    expect(pin.version).toBe("2.0.0");
    expect(pin.managedBy).toBe("mygrace");

    const router = readFileSync(join(home, "skills", "devops-security", "SKILL.md"), "utf-8");
    expect(router).toContain("name: devops-security");
    expect(router).toContain(packDir);
    expect(router).not.toContain("~/.dsh/devops-security-pack");

    // Core 17 MyGRACE skills remain installed; the other pack is absent.
    expect(readdirSync(join(home, "skills")).filter((name) => name.startsWith("mygrace-")).length).toBe(17);
    expect(existsSync(join(home, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "dev-skills"))).toBe(false);

    const second = runInstall({ home, profile: "web", devopsSecurity: true });
    expect(second.exitCode).toBe(EXIT.OK);
    expect(second.problems).toEqual([]);
    expect(
      second.actions.some((action) => action.status === "info" && /devops-security/i.test(action.message) && /already/i.test(action.message))
    ).toBe(true);
  });

  test("--dev-skills dry-run plans without writing; default install installs neither pack", () => {
    const dryHome = tempHome();
    const planned = runInstall({ home: dryHome, profile: "web", devSkills: true, dryRun: true });
    expect(planned.exitCode).toBe(EXIT.OK);
    expect(planned.problems).toEqual([]);
    expect(planned.actions.some((action) => action.status === "planned" && /dev-skills/i.test(action.message))).toBe(true);
    expect(existsSync(join(dryHome, "skills"))).toBe(false);
    expect(existsSync(join(dryHome, "dev-skills-pack"))).toBe(false);

    const plainHome = tempHome();
    const plain = runInstall({ home: plainHome, profile: "web" });
    expect(plain.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(plainHome, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(plainHome, "devops-security-pack"))).toBe(false);
    expect(existsSync(join(plainHome, "skills", "dev-skills"))).toBe(false);
    expect(existsSync(join(plainHome, "skills", "devops-security"))).toBe(false);
    expect(existsSync(join(plainHome, "pstack-pack"))).toBe(false);
    expect(existsSync(join(plainHome, "archify-pack"))).toBe(false);
  });

  test("refuses unmanaged existing dev-skills pack or router and leaves user files untouched", () => {
    const packHome = tempHome();
    const userPack = join(packHome, "dev-skills-pack");
    mkdirSync(userPack, { recursive: true });
    writeFileSync(join(userPack, "keep.txt"), "keep\n");
    const packResult = runInstall({ home: packHome, profile: "web", devSkills: true });
    expect(packResult.exitCode).toBe(EXIT.FINDINGS);
    expect(packResult.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(userPack, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(packHome, "skills", "dev-skills", "SKILL.md"))).toBe(false);

    const routerHome = tempHome();
    const userRouter = join(routerHome, "skills", "dev-skills");
    mkdirSync(userRouter, { recursive: true });
    writeFileSync(join(userRouter, "SKILL.md"), "user dev-skills router\n");
    const routerResult = runInstall({ home: routerHome, profile: "web", devSkills: true });
    expect(routerResult.exitCode).toBe(EXIT.FINDINGS);
    expect(routerResult.problems.some((entry) => entry.code === "SKILL_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(userRouter, "SKILL.md"), "utf-8")).toBe("user dev-skills router\n");
    expect(existsSync(join(routerHome, "dev-skills-pack"))).toBe(false);
  });

  test("refuses a differently versioned managed pack without overwriting it", () => {
    const home = tempHome();
    const oldPack = join(home, "dev-skills-pack");
    mkdirSync(oldPack, { recursive: true });
    writeFileSync(join(oldPack, "keep.txt"), "old pack\n");
    writeFileSync(
      join(oldPack, "MYGRACE_PACK_PIN.json"),
      JSON.stringify({
        schemaVersion: 1,
        pack: "dev-skills",
        version: "0.24.0",
        upstreamCommit: "aaa962ce1f4c89859f6970b23edf5bbf9c57a015",
        archiveSha256: "403a51e5cc5556ae2a5cf3a0beec4813ce383bc0091c1acb5fbeb30b769208ab",
        managedBy: "mygrace",
      })
    );
    const result = runInstall({ home, profile: "web", devSkills: true });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.some((entry) => entry.code === "SKILL_PACK_VERSION")).toBe(true);
    expect(readFileSync(join(oldPack, "keep.txt"), "utf-8")).toBe("old pack\n");
    expect(existsSync(join(home, "skills", "dev-skills", "SKILL.md"))).toBe(false);
  });

  test("both flags combine with --archify/--pstack; selective uninstall removes only managed paths", () => {
    const home = tempHome();
    const all = runInstall({ home, profile: "web", devSkills: true, devopsSecurity: true, archify: true, pstack: true });
    expect(all.exitCode).toBe(EXIT.OK);
    expect(all.problems).toEqual([]);
    for (const dir of [
      join(home, "dev-skills-pack"),
      join(home, "devops-security-pack"),
      join(home, "archify-pack"),
      join(home, "pstack-pack"),
    ]) {
      expect(existsSync(dir)).toBe(true);
    }
    for (const router of ["dev-skills", "devops-security", "archify", "archify-pr", "pstack"]) {
      expect(existsSync(join(home, "skills", router, "SKILL.md"))).toBe(true);
    }

    const unmanaged = join(home, "skills", "user-packs-extra");
    mkdirSync(unmanaged, { recursive: true });
    writeFileSync(join(unmanaged, "keep.txt"), "keep\n");

    const devOnly = runInstall({ home, profile: "web", uninstall: true, devSkills: true });
    expect(devOnly.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "dev-skills"))).toBe(false);
    // Other packs and unrelated user content survive the selective uninstall.
    expect(existsSync(join(home, "devops-security-pack", "MYGRACE_PACK_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "skills", "devops-security", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "archify-pack", "ARCHIFY_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "pstack-pack", "PSTACK_PIN.json"))).toBe(true);
    expect(readFileSync(join(unmanaged, "keep.txt"), "utf-8")).toBe("keep\n");

    const devopsOnly = runInstall({ home, profile: "web", uninstall: true, devopsSecurity: true });
    expect(devopsOnly.exitCode).toBe(EXIT.OK);
    expect(existsSync(join(home, "devops-security-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "devops-security"))).toBe(false);
    expect(existsSync(join(home, "archify-pack", "ARCHIFY_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "pstack-pack", "PSTACK_PIN.json"))).toBe(true);
  });

  test("--uninstall --devops-security preserves unmanaged pack/router and reports nothing to remove when absent", () => {
    const userHome = tempHome();
    const userPack = join(userHome, "devops-security-pack");
    mkdirSync(userPack, { recursive: true });
    writeFileSync(join(userPack, "keep.txt"), "keep\n");
    const userRouter = join(userHome, "skills", "devops-security");
    mkdirSync(userRouter, { recursive: true });
    writeFileSync(join(userRouter, "SKILL.md"), "user router\n");
    const preserved = runInstall({ home: userHome, profile: "web", uninstall: true, devopsSecurity: true });
    expect(preserved.exitCode).toBe(EXIT.OK);
    expect(preserved.problems).toEqual([]);
    expect(readFileSync(join(userPack, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(readFileSync(join(userRouter, "SKILL.md"), "utf-8")).toBe("user router\n");

    const absentHome = tempHome();
    const absent = runInstall({ home: absentHome, profile: "web", uninstall: true, devSkills: true });
    expect(absent.exitCode).toBe(EXIT.OK);
    expect(absent.actions.some((entry) => entry.status === "info" && /nothing to remove/i.test(entry.message))).toBe(true);
  });
});

// ─── Existing status snapshot coverage (kept from v1 test file) ─────────

import { buildStatusSnapshot, statusCommand, statusFindings } from "../src/grace-status";

describe("buildStatusSnapshot", () => {
  test("summarizes the fixture project", () => {
    const snapshot = buildStatusSnapshot(join(import.meta.dirname, "fixtures", "mygrace-project"));
    expect(snapshot.modules.total).toBe(2);
    expect(snapshot.phases.total).toBeGreaterThan(0);
    expect(snapshot.verifications.total).toBeGreaterThan(0);
    expect(snapshot.lint.errors).toBe(0);
    expect(snapshot.lint.warnings).toBe(0);
    expect(snapshot.modules.byStatus["wip"]).toBe(1);
  });
});

// ─── status command branches ────────────────────────────────────────────

const STATUS_FIXTURE = join(import.meta.dirname, "fixtures", "mygrace-project");

class InstallExitSignal extends Error {}

interface CommandRun {
  exit: number;
  stdout: string;
  stderr: string;
  thrown: unknown;
}

async function runInstallCommand(fn: () => Promise<unknown>): Promise<CommandRun> {
  const originalExit = process.exit;
  const originalLog = console.log;
  const originalError = console.error;
  const originalStdoutWrite = process.stdout.write;
  const originalStderrWrite = process.stderr.write;
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode: number | undefined;
  let thrown: unknown;
  process.exit = ((code?: number) => {
    exitCode = code ?? 0;
    throw new InstallExitSignal(`exit:${code ?? 0}`);
  }) as never;
  console.log = ((...values: unknown[]) => {
    stdout.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.log;
  console.error = ((...values: unknown[]) => {
    stderr.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.error;
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof InstallExitSignal)) thrown = error;
  } finally {
    process.exit = originalExit;
    console.log = originalLog;
    console.error = originalError;
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
  return { exit: exitCode ?? 0, stdout: stdout.join(""), stderr: stderr.join(""), thrown };
}

async function withInstallEnv<T>(patch: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(patch)) previous[key] = process.env[key];
  try {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function statusFixtureCopy(): string {
  const root = join(tempDir("mygrace-status-project-"), "project");
  cpSync(STATUS_FIXTURE, root, { recursive: true });
  return root;
}

describe("statusCommand", () => {
  test("text output reports counts, breakdowns and a consistent project (exit 0)", async () => {
    const result = await runInstallCommand(() =>
      statusCommand.run!({ args: { path: STATUS_FIXTURE, format: "text" } } as never)
    );
    expect(result.thrown).toBeUndefined();
    expect(result.exit).toBe(0);
    expect(result.stdout).toContain("MyGRACE Project Status");
    expect(result.stdout).toContain("Modules:       2 (done=1, wip=1)");
    expect(result.stdout).toContain("Phases:        1 (wip=1)");
    expect(result.stdout).toContain("Verifications: 2 (done=1, pending=1)");
    expect(result.stdout).toContain("Lint:          0 errors, 0 warnings");
    expect(result.stdout).toContain("✓ Indexes are consistent.");
  });

  test("json output emits a parseable envelope and exits 0", async () => {
    const result = await runInstallCommand(() =>
      statusCommand.run!({ args: { path: STATUS_FIXTURE, format: "json" } } as never)
    );
    expect(result.thrown).toBeUndefined();
    expect(result.exit).toBe(0);
    const envelope = JSON.parse(result.stdout) as {
      ok: boolean;
      data: { modules: { total: number }; lint: { errors: number; warnings: number } };
      findings: unknown[];
    };
    expect(envelope.ok).toBe(true);
    expect(envelope.data.modules.total).toBe(2);
    expect(envelope.data.lint).toEqual({ errors: 0, warnings: 0 });
    expect(envelope.findings).toEqual([]);
  });

  test("malformed index files become findings with an empty-breakdown placeholder", async () => {
    const root = statusFixtureCopy();
    writeFileSync(join(root, "docs", "plan-index.xml"), "<PlanIndex><broken");
    const snapshot = buildStatusSnapshot(root);
    expect(snapshot.indexErrors.some((entry) => entry.file === "docs/plan-index.xml")).toBe(true);
    expect(snapshot.phases.total).toBe(0);

    const result = await runInstallCommand(() =>
      statusCommand.run!({ args: { path: root, format: "text" } } as never)
    );
    expect(result.exit).toBe(1);
    expect(result.stdout).toContain("Phases:        0 (—)");
    expect(result.stdout).toContain("✗ docs/plan-index.xml:");
    expect(result.stdout).toContain("Some index files could not be read");
  });

  test("lint warnings stay exit 0 while lint errors exit 1 without an index-error hint", async () => {
    const warned = statusFixtureCopy();
    writeFileSync(
      join(warned, "src", "extra.ts"),
      "// START_BLOCK_A\n// END_BLOCK_A\n// START_BLOCK_B\n// END_BLOCK_B\n// START_BLOCK_C\n// END_BLOCK_C\n"
    );
    const warningRun = await runInstallCommand(() =>
      statusCommand.run!({ args: { path: warned, format: "text" } } as never)
    );
    expect(warningRun.thrown).toBeUndefined();
    expect(warningRun.exit).toBe(0);
    expect(warningRun.stdout).toContain("Lint:          0 errors, 1 warnings");
    expect(warningRun.stdout).toContain("Indexes are consistent, but there are 1 lint warning(s)");

    const broken = statusFixtureCopy();
    rmSync(join(broken, "docs", "modules", "M-AUTH.xml"));
    const errorRun = await runInstallCommand(() =>
      statusCommand.run!({ args: { path: broken, format: "text" } } as never)
    );
    expect(errorRun.exit).toBe(1);
    expect(errorRun.stdout).toContain("✗ Run `mygrace lint` for details.");
    expect(errorRun.stdout).not.toContain("Some index files could not be read");
  });

  test("statusFindings maps index errors and lint totals to coded findings", () => {
    const base = buildStatusSnapshot(STATUS_FIXTURE);
    const findings = statusFindings({
      ...base,
      indexErrors: [{ file: "docs/plan-index.xml", message: "BAD_XML: broken" }],
      lint: { errors: 2, warnings: 3 },
    });
    expect(findings.map((entry) => entry.code)).toEqual(["INDEX_UNREADABLE", "LINT_ERRORS", "LINT_WARNINGS"]);
    expect(findings[0]?.message).toContain("docs/plan-index.xml");
    expect(findings[1]?.hint).toContain("mygrace lint --format json");
    expect(findings[2]?.severity).toBe("warning");
  });
});

// ─── DSH home / launcher failure branches ──────────────────────────────

describe("DSH home and launcher failure", () => {
  test("dshHome honours DSH_HOME, ignores whitespace and defaults to ~/.dsh", async () => {
    await withInstallEnv({ DSH_HOME: "/tmp/custom-dsh-home" }, async () => {
      expect(dshHome()).toBe(resolve("/tmp/custom-dsh-home"));
    });
    await withInstallEnv({ DSH_HOME: "   " }, async () => {
      expect(dshHome()).toBe(join(homedir(), ".dsh"));
    });
    await withInstallEnv({ DSH_HOME: undefined }, async () => {
      expect(dshHome()).toBe(join(homedir(), ".dsh"));
    });
  });

  test.skipIf(process.platform === "win32")("runInstall reports LAUNCHER_WRITE_FAILED when the launcher path is a directory", () => {
    const home = tempHome("[]\n");
    mkdirSync(join(home, "mygrace", "bin", "mygrace"), { recursive: true });
    const result = runInstall({ home, profile: "web" });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.some((entry) => entry.code === "LAUNCHER_WRITE_FAILED")).toBe(true);
    // The MCP row install continues independently and is still written.
    const content = readFileSync(profilePatchPath(home, "web"), "utf-8");
    expect(patchHasRow(parsePatchContent(content), MCP_ENTRY_ID)).toBe(true);
  });

  test("writeLauncherFile reports a typed LAUNCHER_WRITE_FAILED when the bin directory is read-only", () => {
    if (process.platform === "win32" || (typeof process.getuid === "function" && process.getuid() === 0)) return;
    const home = tempHome();
    const binDir = join(home, "mygrace", "bin");
    mkdirSync(binDir, { recursive: true });
    chmodSync(binDir, 0o555);
    try {
      let error: unknown;
      try {
        writeLauncherFile(home);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(MyGraceError);
      expect((error as MyGraceError).code).toBe("LAUNCHER_WRITE_FAILED");
      expect((error as MyGraceError).exitCode).toBe(EXIT.FINDINGS);
      expect(existsSync(launcherPath(home))).toBe(false);
    } finally {
      chmodSync(binDir, 0o755);
    }
  });
});

// ─── Installer state recovery / uninstall branches ─────────────────────

describe("installer state and uninstall recovery", () => {
  test("uninstall after the profile patch was deleted reports the missing patch and succeeds", () => {
    const home = tempHome("# c\n[]\n");
    const patch = profilePatchPath(home, "web");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    rmSync(patch);
    const result = runInstall({ home, profile: "web", uninstall: true });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(result.problems).toEqual([]);
    expect(result.actions.some((entry) => entry.message.includes("already gone"))).toBe(true);
    expect(existsSync(join(home, "skills"))).toBe(false);
  });

  test("corrupt installer state falls back to structural row removal", () => {
    const home = tempHome();
    const patch = profilePatchPath(home, "web");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    writeFileSync(join(home, "mygrace", "state.json"), "not-json\n");
    const result = runInstall({ home, profile: "web", uninstall: true });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(result.problems).toEqual([]);
    expect(patchHasRow(parsePatchContent(readFileSync(patch, "utf-8")), MCP_ENTRY_ID)).toBe(false);
    expect(result.actions.some((entry) => entry.message.includes("removed the mcp-mygrace MCP row"))).toBe(true);
  });

  test("malformed state entries are ignored during uninstall", () => {
    const home = tempHome();
    const patch = profilePatchPath(home, "web");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    writeFileSync(
      join(home, "mygrace", "state.json"),
      JSON.stringify({
        version: 1,
        profiles: {
          web: { patch, originalB64: "W10K", installedHash: "deadbeef" },
          other: null,
          broken: { patch, originalB64: 42, installedHash: "h" },
        },
      })
    );
    const result = runInstall({ home, profile: "web", uninstall: true });
    expect(result.exitCode).toBe(EXIT.OK);
    expect(result.problems).toEqual([]);
    expect(patchHasRow(parsePatchContent(readFileSync(patch, "utf-8")), MCP_ENTRY_ID)).toBe(false);
  });

  test("a reinstall after user patch edits resets the restore baseline", () => {
    const home = tempHome("# mine\n[]\n");
    const patch = profilePatchPath(home, "web");
    expect(runInstall({ home, profile: "web" }).exitCode).toBe(EXIT.OK);
    const edited = `${readFileSync(patch, "utf-8")}- id: user-row\n  name: "@me/thing"\n`;
    writeFileSync(patch, edited);
    const reinstall = runInstall({ home, profile: "web" });
    expect(reinstall.exitCode).toBe(EXIT.OK);
    expect(reinstall.actions.some((entry) => entry.message.includes("changed since the last install"))).toBe(true);
    const uninstall = runInstall({ home, profile: "web", uninstall: true });
    expect(uninstall.exitCode).toBe(EXIT.OK);
    const after = readFileSync(patch, "utf-8");
    expect(after).toContain("user-row");
    expect(patchHasRow(parsePatchContent(after), MCP_ENTRY_ID)).toBe(false);
  });

  test("dry-run uninstall on a fresh home reports a missing launcher and writes nothing", () => {
    const home = tempHome("[]\n");
    const patch = profilePatchPath(home, "web");
    const result = runInstall({ home, profile: "web", uninstall: true, dryRun: true });
    expect(result.exitCode).toBe(EXIT.OK);
    // POSIX generates/removes the PATH-free launcher; Windows intentionally has no launcher.
    expect(result.actions.some((entry) => entry.message.includes("no launcher at"))).toBe(process.platform !== "win32");
    expect(readFileSync(patch, "utf-8")).toBe("[]\n");
  });
});

// ─── Panel edge cases ───────────────────────────────────────────────────

describe.skipIf(process.platform === "win32")("LIVE status panel edge cases", () => {
  test("panel install on an uninitialized profile reports the missing manifest without a row", () => {
    const home = tempHome("[]\n");
    const result = runInstall({ home, profile: "web", panel: true });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    const problem = result.problems.find((entry) => entry.code === "PANEL_INSTALL_FAILED");
    expect(problem?.message).toContain("not initialized");
    expect(patchHasRow(parsePatchContent(readFileSync(profilePatchPath(home, "web"), "utf-8")), PANEL_ENTRY_ID)).toBe(false);
  });

  test("panel install and uninstall fail clearly when no package manager is available", () => {
    const home = manifestWithProfile();
    const install = withFakePackageManager(null, () => runInstall({ home, profile: "web", panel: true }));
    expect(install.exitCode).toBe(EXIT.FINDINGS);
    const installProblem = install.problems.find((entry) => entry.code === "PANEL_INSTALL_FAILED");
    expect(installProblem?.message).toContain("pnpm was not found");

    expect(withFakePackageManager(FAKE_PNPM, () => runInstall({ home, profile: "web", panel: true })).exitCode).toBe(EXIT.OK);
    const uninstall = withFakePackageManager(null, () => runInstall({ home, profile: "web", uninstall: true }));
    expect(uninstall.exitCode).toBe(EXIT.FINDINGS);
    const removeProblem = uninstall.problems.find((entry) => entry.code === "PANEL_REMOVE_FAILED");
    expect(removeProblem?.message).toContain("pnpm was not found");
    const manifest = JSON.parse(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8"));
    expect(manifest.dependencies["mygrace-status-panel"]).toBeDefined();
  });

  test("an unreadable profile manifest counts as no dependency and surfaces the install failure", () => {
    const home = tempHome("[]\n");
    writeFileSync(join(home, "profiles", "web", "package.json"), "{ not json");
    const result = withFakePackageManager(null, () => runInstall({ home, profile: "web", panel: true }));
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    const problem = result.problems.find((entry) => entry.code === "PANEL_INSTALL_FAILED");
    expect(problem?.message).toContain("pnpm was not found");
  });

  test("a failing package manager reports its stderr and exit status", () => {
    const home = manifestWithProfile();
    const failing = "#!/bin/sh\necho 'pnpm failed detail' >&2\nexit 1\n";
    const result = withFakePackageManager(failing, () => runInstall({ home, profile: "web", panel: true }));
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    const problem = result.problems.find((entry) => entry.code === "PANEL_INSTALL_FAILED");
    expect(problem?.message).toContain("exited with 1");
    expect(problem?.message).toContain("pnpm failed detail");
  });

  test("a profile that already lists the panel dependency skips the package step", () => {
    const home = manifestWithProfile();
    const manifestPath = join(home, "profiles", "web", "package.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({ name: "p", private: true, dependencies: { "mygrace-status-panel": "file:../../x" } })
    );
    const dry = withFakePackageManager(FAKE_PNPM, () => runInstall({ home, profile: "web", panel: true, dryRun: true }));
    expect(dry.exitCode).toBe(EXIT.OK);
    expect(dry.actions.some((entry) => entry.message.includes("already in profile web dependencies"))).toBe(true);
    expect(JSON.parse(readFileSync(manifestPath, "utf-8")).dependencies["mygrace-status-panel"]).toBe("file:../../x");
  });

  test("panel install and uninstall prefer the dsh plugin path when dsh is available", () => {
    const home = manifestWithProfile();
    const binDir = tempDir("mygrace-dsh-plugin-");
    const impl = join(binDir, "dsh-plugin.mjs");
    writeFileSync(
      impl,
      [
        "import { readFileSync, writeFileSync } from 'node:fs';",
        "const args = process.argv.slice(2);",
        "const manifestPath = process.cwd() + '/package.json';",
        "const pkg = JSON.parse(readFileSync(manifestPath, 'utf8'));",
        "pkg.dependencies ??= {};",
        "if (args.includes('add')) pkg.dependencies['mygrace-status-panel'] = args[args.length - 1];",
        "else delete pkg.dependencies['mygrace-status-panel'];",
        "writeFileSync(manifestPath, JSON.stringify(pkg, null, 2) + '\\n');",
        "",
      ].join("\n")
    );
    const dsh = join(binDir, "dsh");
    writeFileSync(dsh, `#!/bin/sh\nexec '${process.execPath.replaceAll("'", "'\\''")}' '${impl.replaceAll("'", "'\\''")}' "$@"\n`, { mode: 0o755 });
    chmodSync(dsh, 0o755);
    const previousPath = process.env.PATH;
    process.env.PATH = `${binDir}:${dirname(process.execPath)}`;
    try {
      const install = runInstall({ home, profile: "web", panel: true });
      expect(install.exitCode).toBe(EXIT.OK);
      expect(install.actions.some((entry) => entry.message.includes("dsh plugin"))).toBe(true);
      expect(JSON.parse(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8")).dependencies["mygrace-status-panel"]).toContain("file:");
      const uninstall = runInstall({ home, profile: "web", uninstall: true });
      expect(uninstall.exitCode).toBe(EXIT.OK);
      expect(uninstall.actions.some((entry) => entry.message.includes("dsh plugin"))).toBe(true);
      expect(JSON.parse(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8")).dependencies["mygrace-status-panel"]).toBeUndefined();
    } finally {
      process.env.PATH = previousPath;
    }
  });

  test("dry-run panel uninstall plans package removal without touching the manifest", () => {
    const home = manifestWithProfile();
    withFakePackageManager(FAKE_PNPM, () => {
      expect(runInstall({ home, profile: "web", panel: true }).exitCode).toBe(EXIT.OK);
      const patchBefore = readFileSync(profilePatchPath(home, "web"), "utf-8");
      const manifestBefore = readFileSync(join(home, "profiles", "web", "package.json"), "utf-8");
      const dry = runInstall({ home, profile: "web", uninstall: true, dryRun: true });
      expect(dry.exitCode).toBe(EXIT.OK);
      expect(dry.actions.some((entry) => entry.message.includes("would remove mygrace-status-panel"))).toBe(true);
      expect(readFileSync(profilePatchPath(home, "web"), "utf-8")).toBe(patchBefore);
      expect(readFileSync(join(home, "profiles", "web", "package.json"), "utf-8")).toBe(manifestBefore);
    });
  });
});

// ─── pstack refusal and cleanup branches ────────────────────────────────

describe.skipIf(process.platform === "win32")("pstack refusal paths", () => {
  test("install refuses a mismatched pinned pack and an unreadable pin without overwriting", () => {
    const mismatchHome = tempHome();
    const mismatchPack = join(mismatchHome, "pstack-pack");
    mkdirSync(mismatchPack, { recursive: true });
    writeFileSync(join(mismatchPack, "PSTACK_PIN.json"), JSON.stringify({ version: "0.0.1", upstreamCommit: "bad" }));
    writeFileSync(join(mismatchPack, "keep.txt"), "keep\n");
    const mismatch = runInstall({ home: mismatchHome, profile: "web", pstack: true });
    expect(mismatch.exitCode).toBe(EXIT.FINDINGS);
    expect(mismatch.problems.some((entry) => entry.code === "PSTACK_PACK_VERSION")).toBe(true);
    expect(readFileSync(join(mismatchPack, "keep.txt"), "utf-8")).toBe("keep\n");
    expect(existsSync(join(mismatchHome, "skills", "pstack", "SKILL.md"))).toBe(false);

    const invalidHome = tempHome();
    const invalidPack = join(invalidHome, "pstack-pack");
    mkdirSync(invalidPack, { recursive: true });
    writeFileSync(join(invalidPack, "PSTACK_PIN.json"), "not-json");
    const invalid = runInstall({ home: invalidHome, profile: "web", pstack: true });
    expect(invalid.exitCode).toBe(EXIT.FINDINGS);
    expect(invalid.problems.some((entry) => entry.code === "PSTACK_PACK_UNMANAGED")).toBe(true);
    expect(readFileSync(join(invalidPack, "PSTACK_PIN.json"), "utf-8")).toBe("not-json");
  });

  test("uninstall preserves unrecognized bridges, removes managed ones and reports when absent", () => {
    const customHome = tempHome();
    const customBridge = join(customHome, "skills", "pstack", "SKILL.md");
    mkdirSync(join(customHome, "skills", "pstack"), { recursive: true });
    writeFileSync(customBridge, "custom skill\n");
    const preserved = runInstall({ home: customHome, profile: "web", uninstall: true, pstack: true });
    expect(preserved.exitCode).toBe(EXIT.OK);
    expect(preserved.problems).toEqual([]);
    expect(preserved.actions.some((entry) => entry.message.includes("left unrecognized"))).toBe(true);
    expect(readFileSync(customBridge, "utf-8")).toBe("custom skill\n");

    const emptyHome = tempHome();
    const absent = runInstall({ home: emptyHome, profile: "web", uninstall: true, pstack: true });
    expect(absent.exitCode).toBe(EXIT.OK);
    expect(absent.actions.some((entry) => entry.message.includes("pstack pack and bridge not installed"))).toBe(true);

    const managedHome = tempHome();
    const managedBridge = join(managedHome, "skills", "pstack", "SKILL.md");
    mkdirSync(join(managedHome, "skills", "pstack"), { recursive: true });
    writeFileSync(managedBridge, "name: pstack\ndocs: ~/.dsh/pstack-pack\n");
    const removed = runInstall({ home: managedHome, profile: "web", uninstall: true, pstack: true });
    expect(removed.exitCode).toBe(EXIT.OK);
    expect(removed.actions.some((entry) => entry.message.includes("removed"))).toBe(true);
    expect(existsSync(join(managedHome, "skills", "pstack"))).toBe(false);

    const unmanagedHome = tempHome();
    const unmanagedPack = join(unmanagedHome, "pstack-pack");
    mkdirSync(unmanagedPack, { recursive: true });
    writeFileSync(join(unmanagedPack, "PSTACK_PIN.json"), "not-json");
    writeFileSync(join(unmanagedPack, "keep.txt"), "keep\n");
    const unmanaged = runInstall({ home: unmanagedHome, profile: "web", uninstall: true, pstack: true });
    expect(unmanaged.exitCode).toBe(EXIT.OK);
    expect(unmanaged.actions.some((entry) => entry.message.includes("left unmanaged"))).toBe(true);
    expect(readFileSync(join(unmanagedPack, "keep.txt"), "utf-8")).toBe("keep\n");
  });

  test("dry-run pstack uninstall plans pack and bridge removal without deleting them", () => {
    const home = tempHome();
    expect(runInstall({ home, profile: "web", pstack: true }).exitCode).toBe(EXIT.OK);
    const packDir = join(home, "pstack-pack");
    const dry = runInstall({ home, profile: "web", uninstall: true, pstack: true, dryRun: true });
    expect(dry.exitCode).toBe(EXIT.OK);
    expect(dry.actions.some((entry) => entry.message.includes(`would remove ${packDir}`))).toBe(true);
    expect(dry.actions.some((entry) => entry.message.includes("would remove") && entry.message.includes("pstack"))).toBe(true);
    expect(existsSync(packDir)).toBe(true);
    expect(existsSync(join(home, "skills", "pstack", "SKILL.md"))).toBe(true);
  });

  test("a blocked bridge path reports PSTACK_BRIDGE_FAILED without removing the pack", () => {
    const home = tempHome();
    expect(runInstall({ home, profile: "web", pstack: true }).exitCode).toBe(EXIT.OK);
    rmSync(join(home, "skills", "pstack"), { recursive: true, force: true });
    writeFileSync(join(home, "skills", "pstack"), "blocker\n");
    const result = runInstall({ home, profile: "web", pstack: true });
    expect(result.exitCode).toBe(EXIT.FINDINGS);
    expect(result.problems.some((entry) => entry.code === "PSTACK_BRIDGE_FAILED")).toBe(true);
    expect(existsSync(join(home, "pstack-pack", "PSTACK_PIN.json"))).toBe(true);
  });

  test("a read-only home reports PSTACK_EXTRACT_FAILED", () => {
    if (process.platform === "win32" || (typeof process.getuid === "function" && process.getuid() === 0)) return;
    const home = tempHome();
    chmodSync(home, 0o555);
    try {
      const result = runInstall({ home, profile: "web", pstack: true });
      expect(result.exitCode).toBe(EXIT.FINDINGS);
      expect(result.problems.some((entry) => entry.code === "PSTACK_EXTRACT_FAILED")).toBe(true);
      expect(existsSync(join(home, "pstack-pack"))).toBe(false);
    } finally {
      chmodSync(home, 0o755);
    }
  });
});

// ─── Guard failure branches ─────────────────────────────────────────────

describe("guard bundle failure branches", () => {
  test("guardStatus reports an unreadable profile manifest", () => {
    const home = tempDir("mygrace-guard-bad-");
    const profileDir = join(home, "profiles", "web");
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(join(profileDir, "package.json"), "{ not json");
    const status = guardStatus({ home, profile: "web" });
    expect(status.code).toBe(1);
    expect(status.lines.join("\n")).toContain("cannot read profile package.json");
  });

  test("guardInstall/guardRemove report a missing dsh and a non-zero dsh failure", () => {
    const home = tempDir("mygrace-guard-fail-");
    const missingInstall = guardInstall({ home, profile: "web", dshBin: join(home, "no-such-dsh") });
    expect(missingInstall.code).toBe(1);
    expect(missingInstall.lines.join("\n")).toContain("`dsh` was not found on PATH");
    const missingRemove = guardRemove({ home, profile: "web", dshBin: join(home, "no-such-dsh") });
    expect(missingRemove.code).toBe(1);
    expect(missingRemove.lines.join("\n")).toContain("`dsh` was not found on PATH");

    if (process.platform === "win32") return;
    const failing = join(home, "dsh-fail");
    writeFileSync(failing, "#!/bin/sh\necho 'plugin boom' >&2\nexit 1\n", { mode: 0o755 });
    chmodSync(failing, 0o755);
    const failed = guardInstall({ home, profile: "web", dshBin: failing });
    expect(failed.code).toBe(1);
    expect(failed.lines.join("\n")).toContain("plugin boom");
    expect(failed.lines.join("\n")).toContain("Guard install failed");
  });
});

// ─── Setup command routing (in-process) ─────────────────────────────────

describe("setup subcommands (in-process)", () => {
  test("hooks command routes install/status/remove, is idempotent and rejects unknown actions", async () => {
    const root = tempDir("mygrace-hooks-cmd-");
    expect(spawnSync("git", ["init", "-q", root], { encoding: "utf-8" }).status).toBe(0);
    const install = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "install", path: root } } as never)
    );
    expect(install.thrown).toBeUndefined();
    expect(install.stdout).toContain("installed pre-commit");
    const status = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "status", path: root } } as never)
    );
    expect(status.stdout).toContain("pre-commit: installed (managed)");
    const remove = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "remove", path: root } } as never)
    );
    expect(remove.stdout).toContain("removed pre-commit");
    const again = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "remove", path: root } } as never)
    );
    expect(again.stdout).toContain("pre-commit: already absent");
    const unknown = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "bogus", path: root } } as never)
    );
    expect(unknown.thrown).toBeInstanceOf(UsageError);
    const nonGit = tempDir("mygrace-hooks-cmd-nongit-");
    const nonGitRemove = await runInstallCommand(() =>
      hooksCommand.run!({ args: { action: "remove", path: nonGit } } as never)
    );
    expect(nonGitRemove.exit).toBe(2);
    expect(nonGitRemove.stdout).toContain("Not a git repository");
  });

  test("ci command routes install/status/remove, is idempotent and rejects unknown actions", async () => {
    const root = tempDir("mygrace-ci-cmd-");
    const status = await runInstallCommand(() =>
      ciInstallCommand.run!({ args: { action: "status", path: root } } as never)
    );
    expect(status.stdout).toContain("missing");
    const install = await runInstallCommand(() =>
      ciInstallCommand.run!({ args: { action: "install", path: root } } as never)
    );
    expect(install.thrown).toBeUndefined();
    expect(install.stdout).toContain("installed .github/workflows/mygrace.yml");
    const remove = await runInstallCommand(() =>
      ciInstallCommand.run!({ args: { action: "remove", path: root } } as never)
    );
    expect(remove.stdout).toContain("removed .github/workflows/mygrace.yml");
    const again = await runInstallCommand(() =>
      ciInstallCommand.run!({ args: { action: "remove", path: root } } as never)
    );
    expect(again.stdout).toContain("already absent");
    const unknown = await runInstallCommand(() =>
      ciInstallCommand.run!({ args: { action: "bogus", path: root } } as never)
    );
    expect(unknown.thrown).toBeInstanceOf(UsageError);
  });

  test("guard command routes status/stats and rejects unknown actions", async () => {
    const home = tempDir("mygrace-guard-cmd-");
    const root = tempDir("mygrace-guard-stats-");
    await withInstallEnv({ DSH_HOME: home }, async () => {
      const status = await runInstallCommand(() =>
        guardCommand.run!({ args: { action: "status", profile: "web" } } as never)
      );
      expect(status.thrown).toBeUndefined();
      expect(status.exit).toBe(0);
      expect(status.stdout).toContain("Guard bundle:");
      const stats = await runInstallCommand(() =>
        guardCommand.run!({ args: { action: "stats", path: root } } as never)
      );
      expect(stats.thrown).toBeUndefined();
      expect(stats.stdout).toContain("No local guard audit events yet");
      const unknown = await runInstallCommand(() =>
        guardCommand.run!({ args: { action: "bogus", path: root } } as never)
      );
      expect(unknown.thrown).toBeInstanceOf(UsageError);
    });
  });

  test("setup install command rejects --bundle, reports incomplete profiles and runs install/uninstall", async () => {
    const missingHome = tempDir("mygrace-install-cmd-missing-");
    const baseArgs = {
      profile: "web",
      dryRun: false,
      uninstall: false,
      panel: false,
      pstack: false,
      archify: false,
      devSkills: false,
      devopsSecurity: false,
      node: false,
      bundle: false,
    };
    const bundle = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, bundle: true, dshHome: missingHome } } as never)
    );
    expect((bundle.thrown as { message?: string }).message).toContain("removed in v1.1");

    const incomplete = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, dshHome: missingHome } } as never)
    );
    expect((incomplete.thrown as { code?: string }).code).toBe("INSTALL_INCOMPLETE");
    expect((incomplete.thrown as { exitCode?: number }).exitCode).toBe(EXIT.FINDINGS);
    expect(incomplete.stderr).toContain("ERROR");
    expect(incomplete.stderr).toContain("PROFILE_NOT_FOUND");

    const dryHome = tempHome("[]\n");
    const dryRun = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, dryRun: true, dshHome: dryHome } } as never)
    );
    expect(dryRun.thrown).toBeUndefined();
    expect(dryRun.stdout).toContain("DRY RUN");
    expect(dryRun.stdout).toContain("Dry run complete");
    expect(existsSync(join(dryHome, "skills"))).toBe(false);

    const invalidConfigHome = tempHome("not: [valid\n");
    const uninstallFailure = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, uninstall: true, dshHome: invalidConfigHome } } as never)
    );
    expect((uninstallFailure.thrown as { code?: string }).code).toBe("INSTALL_INCOMPLETE");
    expect((uninstallFailure.thrown as { exitCode?: number }).exitCode).toBe(EXIT.USAGE);
    expect((uninstallFailure.thrown as { hint?: string }).hint).toContain("--uninstall");

    const home = tempHome("# c\n[]\n");
    const install = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, dshHome: home } } as never)
    );
    expect(install.thrown).toBeUndefined();
    expect(install.exit).toBe(0);
    expect(install.stdout).toContain("Done. To activate:");
    expect(install.stdout).toContain("MCP tools: restart");
    expect(existsSync(join(home, "skills", "mygrace-status", "SKILL.md"))).toBe(true);

    const uninstall = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...baseArgs, uninstall: true, dshHome: home } } as never)
    );
    expect(uninstall.thrown).toBeUndefined();
    expect(uninstall.exit).toBe(0);
    expect(uninstall.stdout).toContain("Uninstall complete");
  });

  test("setup install --archify routes through the CLI, is dry-run safe and uninstalls", async () => {
    const home = tempHome("[]\n");
    const dryHome = tempHome("[]\n");
    const args = {
      profile: "web",
      dryRun: false,
      uninstall: false,
      panel: false,
      pstack: false,
      archify: true,
      devSkills: false,
      devopsSecurity: false,
      node: false,
      bundle: false,
      dshHome: home,
    };
    const dry = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...args, dryRun: true, dshHome: dryHome } } as never)
    );
    expect(dry.thrown).toBeUndefined();
    expect(dry.exit).toBe(0);
    expect(dry.stdout).toContain("DRY RUN");
    expect(dry.stdout.toLowerCase()).toContain("archify");
    expect(existsSync(join(dryHome, "skills"))).toBe(false);
    expect(existsSync(join(dryHome, "archify-pack"))).toBe(false);

    const install = await runInstallCommand(() =>
      installDshCommand.run!({ args } as never)
    );
    expect(install.thrown).toBeUndefined();
    expect(install.exit).toBe(0);
    expect(install.stdout.toLowerCase()).toContain("archify");
    expect(existsSync(join(home, "skills", "archify", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "archify-pack", "ARCHIFY_PIN.json"))).toBe(true);

    const uninstall = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...args, uninstall: true } } as never)
    );
    expect(uninstall.thrown).toBeUndefined();
    expect(uninstall.exit).toBe(0);
    expect(existsSync(join(home, "skills", "archify"))).toBe(false);
    expect(existsSync(join(home, "archify-pack"))).toBe(false);
  });

  test("setup install --dev-skills/--devops-security routes through the CLI, is dry-run safe and uninstalls", async () => {
    const home = tempHome("[]\n");
    const dryHome = tempHome("[]\n");
    const args = {
      profile: "web",
      dryRun: false,
      uninstall: false,
      panel: false,
      pstack: false,
      archify: false,
      devSkills: true,
      devopsSecurity: true,
      node: false,
      bundle: false,
      dshHome: home,
    };
    const dry = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...args, dryRun: true, dshHome: dryHome } } as never)
    );
    expect(dry.thrown).toBeUndefined();
    expect(dry.exit).toBe(0);
    expect(dry.stdout).toContain("DRY RUN");
    expect(dry.stdout).toContain("dev-skills");
    expect(dry.stdout).toContain("devops-security");
    expect(existsSync(join(dryHome, "skills"))).toBe(false);
    expect(existsSync(join(dryHome, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(dryHome, "devops-security-pack"))).toBe(false);

    const install = await runInstallCommand(() =>
      installDshCommand.run!({ args } as never)
    );
    expect(install.thrown).toBeUndefined();
    expect(install.exit).toBe(0);
    expect(install.stdout).toContain("dev-skills");
    expect(install.stdout).toContain("devops-security");
    expect(existsSync(join(home, "dev-skills-pack", "MYGRACE_PACK_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "skills", "dev-skills", "SKILL.md"))).toBe(true);
    expect(existsSync(join(home, "devops-security-pack", "MYGRACE_PACK_PIN.json"))).toBe(true);
    expect(existsSync(join(home, "skills", "devops-security", "SKILL.md"))).toBe(true);

    const uninstall = await runInstallCommand(() =>
      installDshCommand.run!({ args: { ...args, uninstall: true } } as never)
    );
    expect(uninstall.thrown).toBeUndefined();
    expect(uninstall.exit).toBe(0);
    expect(existsSync(join(home, "dev-skills-pack"))).toBe(false);
    expect(existsSync(join(home, "devops-security-pack"))).toBe(false);
    expect(existsSync(join(home, "skills", "dev-skills"))).toBe(false);
    expect(existsSync(join(home, "skills", "devops-security"))).toBe(false);
  });
});
