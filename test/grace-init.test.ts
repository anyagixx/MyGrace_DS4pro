import { describe, test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONFIG_FILENAME, DEFAULT_CONFIG } from "../src/grace-config";

const REPO_ROOT = join(import.meta.dirname, "..");
const CLI = join(REPO_ROOT, "src", "grace.ts");

interface RunResult {
  status: number;
  stdout: string;
}

/** Run `mygrace setup init` in a throwaway directory. */
function runInit(path: string, extraArgs: string[] = []): RunResult {
  try {
    const stdout = execFileSync(process.execPath, ["run", CLI, "setup", "init", "--path", path, ...extraArgs], {
      encoding: "utf-8",
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout };
  } catch (error) {
    const details = error as { status?: number; stdout?: string; stderr?: string };
    return { status: details.status ?? 1, stdout: `${details.stdout ?? ""}${details.stderr ?? ""}` };
  }
}

function withTempDir<T>(body: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "mygrace-init-"));
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("setup init", () => {
  test("bootstraps docs indexes, AGENTS.md, config and a .gitignore", () => {
    withTempDir((project) => {
      const result = runInit(project, ["--name", "InitTest"]);
      expect(result.status).toBe(0);

      for (const relativePath of [
        "docs/graph-index.xml",
        "docs/plan-index.xml",
        "docs/verification-index.xml",
        "docs/requirements.xml",
        "docs/technology.xml",
        "AGENTS.md",
        CONFIG_FILENAME,
        ".gitignore",
      ]) {
        expect(existsSync(join(project, relativePath))).toBe(true);
      }

      const graphIndex = readFileSync(join(project, "docs", "graph-index.xml"), "utf-8");
      expect(graphIndex).toContain('project="InitTest"');

      // ADR-1: local trust state must never be committed.
      expect(readFileSync(join(project, ".gitignore"), "utf-8")).toContain(".mygrace/");
    });
  }, 30_000);

  test("--from-code drafts modules, verification and a phase from the source tree", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "auth"), { recursive: true });
      mkdirSync(join(project, "src", "cart"), { recursive: true });
      mkdirSync(join(project, "src", "util"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "auth", "auth.ts"), "export const auth = 1;\n");
      writeFileSync(join(project, "src", "cart", "cart.ts"), "export const cart = 1;\n");
      writeFileSync(join(project, "src", "cart", "cart.test.ts"), 'test("cart", () => {});\n');
      writeFileSync(join(project, "src", "util", "util.ts"), "export const util = 1;\n");
      writeFileSync(join(project, "test", "auth.test.ts"), 'test("auth", () => {});\n');

      const result = runInit(project, ["--from-code", "--name", "AdoptTest"]);
      expect(result.status).toBe(0);
      const graph = readFileSync(join(project, "docs", "graph-index.xml"), "utf-8");
      expect(graph).toContain('M-001');
      expect(graph).toContain('M-002');
      expect(graph).toContain('M-003');
      expect(graph).toContain('src/auth');
      expect(graph).toContain('V-M-002');
      expect(existsSync(join(project, "docs", "verification", "V-M-002.xml"))).toBe(true);
      expect(existsSync(join(project, "docs", "plans", "Phase-1.xml"))).toBe(true);
      const verification = readFileSync(join(project, "docs", "verification", "V-M-002.xml"), "utf-8");
      expect(verification).toContain("src/cart/cart.test.ts");
      expect(verification).toContain("bun test src/cart/cart.test.ts");
      const report = readFileSync(join(project, "docs", "adoption-report.md"), "utf-8");
      expect(report).toContain("drafted modules: **3**");
      expect(report).toContain("modules needing tests: **1**");
      expect(report).toContain("suggested test: `test/util.test.ts`");

      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], {
        encoding: "utf-8",
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(lint).toContain("All checks passed");

      // A second --from-code run refuses to overwrite an existing module map.
      const second = runInit(project, ["--from-code", "--name", "AdoptTest"]);
      expect(second.status).toBe(2);
      expect(second.stdout).toContain("already contains modules");
    });
  }, 60_000);

  test("--from-code with a single module still produces a lint-clean phase", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "solo.ts"), "export const solo = 1;\n");
      writeFileSync(join(project, "test", "solo.test.ts"), 'test("solo", () => {});\n');
      expect(runInit(project, ["--from-code", "--name", "Solo"]).status).toBe(0);
      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], {
        encoding: "utf-8",
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(lint).toContain("All checks passed");
    });
  }, 60_000);

  test("--from-code merges groups instead of dropping files when max-modules is low", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "a"), { recursive: true });
      mkdirSync(join(project, "src", "b"), { recursive: true });
      writeFileSync(join(project, "src", "a", "a.ts"), "export const a = 1;\n");
      writeFileSync(join(project, "src", "b", "b.ts"), "export const b = 1;\n");
      expect(runInit(project, ["--from-code", "--max-modules", "1", "--name", "Merged"]).status).toBe(0);
      const graph = readFileSync(join(project, "docs", "graph-index.xml"), "utf-8");
      expect(graph).toContain("M-001");
      expect(graph).not.toContain("M-002");
      const report = readFileSync(join(project, "docs", "adoption-report.md"), "utf-8");
      expect(report).toContain("skipped source groups: **0**");
    });
  }, 60_000);

  test("--from-code auto-detects a Python project (pytest + package sourceDirs)", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "mypkg"), { recursive: true });
      mkdirSync(join(project, "tests"), { recursive: true });
      writeFileSync(join(project, "pyproject.toml"), "[project]\nname = \"mypkg\"\n");
      writeFileSync(join(project, "mypkg", "__init__.py"), "");
      writeFileSync(join(project, "mypkg", "calc.py"), "def add(a, b):\n    return a + b\n");
      writeFileSync(join(project, "tests", "test_calc.py"), "def test_add():\n    assert True\n");
      const result = runInit(project, ["--from-code", "--name", "PyAdopt"]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Detected: python / pytest");
      const config = JSON.parse(readFileSync(join(project, CONFIG_FILENAME), "utf-8")) as typeof DEFAULT_CONFIG;
      expect(config.language).toBe("python");
      expect(config.testRunner).toBe("pytest");
      expect(config.sourceDirs).toEqual(["mypkg"]);
      const graph = readFileSync(join(project, "docs", "graph-index.xml"), "utf-8");
      expect(graph).toContain('PATH="mypkg"');
      const verification = readFileSync(join(project, "docs", "verification", "V-M-001.xml"), "utf-8");
      expect(verification).toContain("tests/test_calc.py");
      expect(verification).toContain("pytest tests/test_calc.py");
      const report = readFileSync(join(project, "docs", "adoption-report.md"), "utf-8");
      expect(report).toContain("matched test files: **1**");
      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], {
        encoding: "utf-8",
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(lint).toContain("All checks passed");
    });
  }, 60_000);

  test("--from-code maps nested parent-dir tests and all tests for a single-module draft", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "pkg"), { recursive: true });
      mkdirSync(join(project, "tests", "test_exceptions"), { recursive: true });
      writeFileSync(join(project, "pyproject.toml"), "[project]\nname = \"pkg\"\n");
      writeFileSync(join(project, "src", "pkg", "__init__.py"), "");
      writeFileSync(join(project, "src", "pkg", "exceptions.py"), "class E(Exception): pass\n");
      writeFileSync(join(project, "src", "pkg", "core.py"), "x = 1\n");
      writeFileSync(join(project, "tests", "conftest.py"), "import pytest\n");
      writeFileSync(join(project, "tests", "test_exceptions", "__init__.py"), "");
      writeFileSync(join(project, "tests", "test_exceptions", "test_basic.py"), "def test_basic(): pass\n");
      writeFileSync(join(project, "tests", "test_integration.py"), "def test_integration(): pass\n");
      expect(runInit(project, ["--from-code", "--name", "Nested"]).status).toBe(0);
      const verification = readFileSync(join(project, "docs", "verification", "V-M-001.xml"), "utf-8");
      expect(verification).toContain("tests/test_exceptions/test_basic.py");
      expect(verification).toContain("tests/test_integration.py");
      expect(verification).not.toContain("tests/conftest.py");
      expect(verification).not.toContain("tests/test_exceptions/__init__.py");
      const report = readFileSync(join(project, "docs", "adoption-report.md"), "utf-8");
      expect(report).toContain("matched test files: **2**");
    });
  }, 60_000);

  test("--from-code keeps a large test list inside the verification line budget", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "pkg"), { recursive: true });
      mkdirSync(join(project, "tests"), { recursive: true });
      writeFileSync(join(project, "pyproject.toml"), "[project]\nname = \"pkg\"\n");
      writeFileSync(join(project, "src", "pkg", "core.py"), "x = 1\n");
      for (let index = 0; index < 35; index += 1) {
        writeFileSync(join(project, "tests", `test_part_${index}.py`), `def test_part_${index}(): pass\n`);
      }
      expect(runInit(project, ["--from-code", "--name", "ManyTests"]).status).toBe(0);
      const verificationPath = join(project, "docs", "verification", "V-M-001.xml");
      const used = readFileSync(verificationPath, "utf-8").split("\n").length - 1;
      expect(used).toBeLessThanOrEqual(60);
      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], {
        encoding: "utf-8",
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(lint).toContain("All checks passed");
    });
  }, 60_000);

  test("--from-code fails cleanly when no source files are present", () => {
    withTempDir((project) => {
      const result = runInit(project, ["--from-code", "--name", "Empty"]);
      expect(result.status).toBe(2);
      expect(result.stdout).toContain("found no source files");
    });
  }, 30_000);

  test("writes a config that matches the documented defaults", () => {
    withTempDir((project) => {
      expect(runInit(project, ["--name", "ConfigTest", "--language", "python", "--test-runner", "pytest"]).status).toBe(0);
      const config = JSON.parse(readFileSync(join(project, CONFIG_FILENAME), "utf-8")) as typeof DEFAULT_CONFIG;
      expect(config.sourceDirs).toEqual(DEFAULT_CONFIG.sourceDirs);
      expect(config.indexCaps).toEqual(DEFAULT_CONFIG.indexCaps);
      expect(config.sizeBudgets.module).toEqual(DEFAULT_CONFIG.sizeBudgets.module);
      expect(config.allowCommands).toBe(false);
      expect(config.language).toBe("python");
      expect(config.testRunner).toBe("pytest");
    });
  }, 30_000);

  test("is idempotent without --force: existing files are skipped, not overwritten", () => {
    withTempDir((project) => {
      expect(runInit(project, ["--name", "Once"]).status).toBe(0);
      const agentsPath = join(project, "AGENTS.md");
      const custom = "# Custom AGENTS.md — user edits must survive\n";
      writeFileSync(agentsPath, custom);

      const second = runInit(project, ["--name", "Twice"]);
      expect(second.status).toBe(0);
      expect(second.stdout).toContain("skipped");
      expect(readFileSync(agentsPath, "utf-8")).toBe(custom);
    });
  }, 45_000);

  test("--force overwrites an existing AGENTS.md", () => {
    withTempDir((project) => {
      expect(runInit(project, ["--name", "Force"]).status).toBe(0);
      const agentsPath = join(project, "AGENTS.md");
      writeFileSync(agentsPath, "stale content\n");

      expect(runInit(project, ["--name", "Force", "--force"]).status).toBe(0);
      const content = readFileSync(agentsPath, "utf-8");
      expect(content).not.toBe("stale content\n");
      expect(content).toContain("MyGRACE");
    });
  }, 45_000);

  test("appends a note instead of rewriting an existing .gitignore", () => {
    withTempDir((project) => {
      const gitignorePath = join(project, ".gitignore");
      writeFileSync(gitignorePath, "node_modules/\n");
      const result = runInit(project, ["--name", "ExistingIgnore"]);
      expect(result.status).toBe(0);
      expect(readFileSync(gitignorePath, "utf-8")).toBe("node_modules/\n");
      expect(result.stdout).toContain(".mygrace/");
    });
  }, 30_000);

  test("does not touch an existing .gitignore that already ignores .mygrace/", () => {
    withTempDir((project) => {
      const gitignorePath = join(project, ".gitignore");
      writeFileSync(gitignorePath, ".mygrace/\nnode_modules/\n");
      const result = runInit(project, ["--name", "AlreadyIgnored"]);
      expect(result.status).toBe(0);
      expect(readFileSync(gitignorePath, "utf-8")).toBe(".mygrace/\nnode_modules/\n");
      expect(result.stdout).not.toContain("add `.mygrace/`");
    });
  }, 30_000);
});
