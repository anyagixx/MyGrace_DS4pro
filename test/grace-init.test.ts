import { describe, test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONFIG_FILENAME, DEFAULT_CONFIG } from "../src/grace-config";
import { writeTrustRecord } from "../src/grace-test";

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

  test("--from-code keeps a large test list (55 tests) inside the verification line budget", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "pkg"), { recursive: true });
      mkdirSync(join(project, "tests"), { recursive: true });
      writeFileSync(join(project, "pyproject.toml"), "[project]\nname = \"pkg\"\n");
      writeFileSync(join(project, "src", "pkg", "core.py"), "x = 1\n");
      for (let index = 0; index < 55; index += 1) {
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

  test("--verify-kit generates playbook, guides and a working scenario runner", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "app"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "package.json"), JSON.stringify({ name: "kit-demo", scripts: { test: "bun test", start: "node src/app/index.js" } }));
      writeFileSync(join(project, "src", "app", "index.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "index.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--verify-kit", "--name", "VKit"]).status).toBe(0);
      for (const file of [
        "docs/verification/PLAYBOOK.md",
        "docs/verification/features/README.md",
        "docs/verification/scenarios/README.md",
        "scripts/mygrace-verify/verify.mjs",
      ]) {
        expect(existsSync(join(project, file))).toBe(true);
      }
      expect(readFileSync(join(project, "docs/verification/PLAYBOOK.md"), "utf-8")).toContain("npm run test");
      const help = execFileSync("node", ["scripts/mygrace-verify/verify.mjs", "--help"], { cwd: project, encoding: "utf-8" });
      expect(help).toContain("verify.mjs run");

      mkdirSync(join(project, "docs", "verification", "features", "checkout", "feature-map"), { recursive: true });
      mkdirSync(join(project, "docs", "verification", "scenarios", "checkout"), { recursive: true });
      writeFileSync(
        join(project, "docs", "verification", "features", "checkout", "feature-map", "checkout.md"),
        [
          "# Map: checkout",
          "",
          "Module: M-001",
          "Entry points: cli",
          "",
          "## Sub-features",
          "",
          "### cli",
          "- `checkout.submit#1` — smoke passes; scenario: `docs/verification/scenarios/checkout/submit-ok.mjs`",
          "- `checkout.submit#2` — second criterion on the same sub-feature stays distinct; scenario: `docs/verification/scenarios/checkout/submit-ok2.mjs`",
          "",
          "## Not covered",
          "- none",
          "",
        ].join("\n")
      );
      writeFileSync(
        join(project, "docs", "verification", "scenarios", "checkout", "submit-ok.mjs"),
        'import { writeFileSync } from "node:fs";\nimport { join } from "node:path";\nwriteFileSync(join(process.env.MYGRACE_EVIDENCE_DIR, "note.txt"), "ok");\nconsole.log("checkout.submit#1 PASS");\n'
      );
      writeFileSync(
        join(project, "docs", "verification", "scenarios", "checkout", "submit-ok2.mjs"),
        'console.log("checkout.submit#2 PASS");\n'
      );
      const out = execFileSync("node", ["scripts/mygrace-verify/verify.mjs", "run", "--evidence-dir", ".mygrace/evidence/test-run"], { cwd: project, encoding: "utf-8" });
      expect(out).toContain("2 passed, 0 failed");
      expect(existsSync(join(project, ".mygrace", "evidence", "test-run", "checkout", "submit-ok", "note.txt"))).toBe(true);
      const summary = JSON.parse(readFileSync(join(project, ".mygrace", "evidence", "test-run", "summary.json"), "utf-8")) as { passed: number; scenarios: Array<{ id: string }> };
      expect(summary.passed).toBe(2);
      expect(summary.scenarios[0]?.id).toBe("checkout/submit-ok.mjs");

      // Failing scenarios make the runner exit non-zero and record the failure.
      writeFileSync(join(project, "docs", "verification", "scenarios", "checkout", "submit-ok.mjs"), "process.exit(1);\n");
      let failedStatus = 0;
      try {
        execFileSync("node", ["scripts/mygrace-verify/verify.mjs", "run", "--evidence-dir", ".mygrace/evidence/fail-run"], { cwd: project, encoding: "utf-8", stdio: "pipe" });
      } catch (error) {
        failedStatus = (error as { status?: number }).status ?? 1;
      }
      expect(failedStatus).toBe(1);
      const failedSummary = JSON.parse(readFileSync(join(project, ".mygrace", "evidence", "fail-run", "summary.json"), "utf-8")) as { failed: number };
      expect(failedSummary.failed).toBe(1);

      // Restore a passing scenario and verify the feature map + V-M readiness blocks lint clean.
      writeFileSync(join(project, "docs", "verification", "scenarios", "checkout", "submit-ok.mjs"), "process.exit(0);\n");
      const vPath = join(project, "docs", "verification", "V-M-001.xml");
      const v = readFileSync(vPath, "utf-8")
        .replace("</V-M-001>", '  <blind-spots>\n    <blind-spot scenario="scenario-2" substitute="test/index.test.js">native dialog cannot be driven</blind-spot>\n  </blind-spots>\n  <counterexamples>\n    <counterexample scenario="scenario-1" baseline="fail" evidence="counterexample-run" />\n  </counterexamples>\n</V-M-001>');
      writeFileSync(vPath, v);
      const traceOut = execFileSync(process.execPath, ["run", CLI, "trace", "M-001", "--path", project, "--format", "json"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      const traceEnvelope = JSON.parse(traceOut) as { data: { verification: { readiness?: { blindSpots: number; blindSpotSubstitutes: number; counterexamples: number } } } };
      expect(traceEnvelope.data.verification.readiness).toEqual({ blindSpots: 1, blindSpotSubstitutes: 1, counterexamples: 1 });
      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(lint).toContain("All checks passed");
    });
  }, 60_000);

  test("lint rejects a feature map with a missing scenario or an invalid counterexample", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--name", "MapLint"]).status).toBe(0);
      mkdirSync(join(project, "docs", "verification", "features", "checkout", "feature-map"), { recursive: true });
      writeFileSync(
        join(project, "docs", "verification", "features", "checkout", "feature-map", "checkout.md"),
        "# Map: checkout\n\n## Sub-features\n\n### cli\n- `checkout.submit#1` — works; scenario: `docs/verification/scenarios/checkout/missing.mjs`\n\n## Not covered\n- none\n"
      );
      const vPath = join(project, "docs", "verification", "V-M-001.xml");
      writeFileSync(vPath, readFileSync(vPath, "utf-8").replace("</V-M-001>", '  <counterexamples>\n    <counterexample scenario="scenario-1" baseline="sometimes" evidence="run" />\n  </counterexamples>\n</V-M-001>'));
      let status = 0;
      let output = "";
      try {
        execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      } catch (error) {
        const details = error as { status?: number; stdout?: string; stderr?: string };
        status = details.status ?? 1;
        output = `${details.stdout ?? ""}${details.stderr ?? ""}`;
      }
      expect(status).toBe(1);
      expect(output).toContain("FEATURE_MAP_SCENARIO_MISSING");
      expect(output).toContain("COUNTEREXAMPLE_INVALID");
    });
  }, 60_000);

  test("--verify-kit without --from-code is a usage error", () => {
    withTempDir((project) => {
      const result = runInit(project, ["--verify-kit", "--name", "NoCode"]);
      expect(result.status).toBe(2);
      expect(result.stdout).toContain("--verify-kit requires --from-code");
    });
  }, 30_000);

  test("verify-kit adapters isolate a service, run CLI and record evidence", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--verify-kit", "--name", "AdapterKit"]).status).toBe(0);
      mkdirSync(join(project, "docs", "verification", "scenarios", "checkout"), { recursive: true });
      writeFileSync(
        join(project, "docs", "verification", "scenarios", "checkout", "http-smoke.mjs"),
        [
          'import { assert, cleanup, freePort, requestJson, runCommand, startService, tmpDir, writeEvidence } from "../_kit.mjs";',
          'const cli = runCommand(process.execPath, ["-e", "console.log(\\"cli ok\\")"]);',
          'assert(cli.ok && cli.stdout.includes("cli ok"), "CLI helper should capture stdout");',
          'const dataDir = tmpDir("mygrace-scenario-data-");',
          'const port = await freePort();',
          'const service = await startService({',
          '  command: process.execPath,',
          '  args: ["-e", "require(\\"node:http\\").createServer((req, res) => { res.setHeader(\\"content-type\\", \\"application/json\\"); res.end(JSON.stringify({ ok: true, marker: process.env.MARKER })); }).listen(Number(process.env.PORT), \\"127.0.0.1\\")"],',
          '  env: { PORT: String(port), MARKER: "isolated" },',
          '  readyUrl: `http://127.0.0.1:${port}/health`,',
          '});',
          'try {',
          '  const response = await requestJson(`http://127.0.0.1:${port}/`);',
          '  assert(response.ok && response.json?.marker === "isolated", "HTTP helper should reach the isolated instance");',
          '  writeEvidence("probe.json", { port, response: response.json });',
          '  await service.stop();',
          '  await service.stop();',
          '} finally {',
          '  await service.stop();',
          '  cleanup(dataDir);',
          '}',
          'console.log("http-smoke PASS");',
          "",
        ].join("\n")
      );
      const out = execFileSync("node", ["scripts/mygrace-verify/verify.mjs", "run", "--evidence-dir", ".mygrace/evidence/adapter-run"], { cwd: project, encoding: "utf-8" });
      expect(out).toContain("1 passed, 0 failed");
      const probe = JSON.parse(readFileSync(join(project, ".mygrace", "evidence", "adapter-run", "checkout", "http-smoke", "probe.json"), "utf-8")) as { response: { marker: string } };
      expect(probe.response.marker).toBe("isolated");
      const summary = JSON.parse(readFileSync(join(project, ".mygrace", "evidence", "adapter-run", "summary.json"), "utf-8")) as { passed: number };
      expect(summary.passed).toBe(1);
    });
  }, 60_000);

  test("a scenario runner check is trust-gated and runs through mygrace verify", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--verify-kit", "--name", "TrustedKit"]).status).toBe(0);
      mkdirSync(join(project, "docs", "verification", "scenarios", "checkout"), { recursive: true });
      writeFileSync(join(project, "docs", "verification", "scenarios", "checkout", "smoke.mjs"), 'console.log("smoke PASS");\n');
      const vPath = join(project, "docs", "verification", "V-M-001.xml");
      writeFileSync(vPath, readFileSync(vPath, "utf-8").replace("</module-checks>", '  <check-2>node scripts/mygrace-verify/verify.mjs run --evidence-dir .mygrace/evidence/trusted-run</check-2>\n  </module-checks>'));
      // Without trust, verify must refuse rather than execute the runner.
      let refused = 0;
      let refusalOutput = "";
      try {
        execFileSync(process.execPath, ["run", CLI, "verify", "--module", "M-001", "--path", project], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      } catch (error) {
        const details = error as { status?: number; stdout?: string; stderr?: string };
        refused = details.status ?? 1;
        refusalOutput = `${details.stdout ?? ""}${details.stderr ?? ""}`;
      }
      expect(refused).toBe(2);
      expect(refusalOutput.toLowerCase()).toContain("trust");
      // After human trust is recorded, both checks run and the runner writes evidence.
      writeTrustRecord(project);
      const verified = execFileSync(process.execPath, ["run", CLI, "verify", "--module", "M-001", "--path", project], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(verified).toContain("2 ok");
      const summary = JSON.parse(readFileSync(join(project, ".mygrace", "evidence", "trusted-run", "summary.json"), "utf-8")) as { passed: number };
      expect(summary.passed).toBe(1);
      expect(readFileSync(join(project, ".mygrace", "evidence", "trusted-run", "checkout", "smoke", "stdout.log"), "utf-8")).toContain("smoke PASS");
    });
  }, 60_000);

  test("--require-counterexamples is opt-in and fails scenarios without a counterexample", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--name", "CounterTest"]).status).toBe(0);
      // The draft V-M has scenarios but no counterexample: default lint stays clean, opt-in flags it.
      const defaultLint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(defaultLint).toContain("All checks passed");
      let status = 0;
      let output = "";
      try {
        execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict", "--require-counterexamples"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      } catch (error) {
        const details = error as { status?: number; stdout?: string; stderr?: string };
        status = details.status ?? 1;
        output = `${details.stdout ?? ""}${details.stderr ?? ""}`;
      }
      expect(status).toBe(1);
      expect(output).toContain("COUNTEREXAMPLE_MISSING");
      let ciStatus = 0;
      try {
        execFileSync(process.execPath, ["run", CLI, "ci", "--path", project, "--require-counterexamples"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      } catch (error) {
        ciStatus = (error as { status?: number }).status ?? 1;
      }
      expect(ciStatus).toBe(1);
      // Adding one counterexample satisfies the strict mode.
      const vPath = join(project, "docs", "verification", "V-M-001.xml");
      writeFileSync(vPath, readFileSync(vPath, "utf-8").replace("</V-M-001>", '  <counterexamples>\n    <counterexample scenario="scenario-1" baseline="fail" evidence="counterexample-run" />\n  </counterexamples>\n</V-M-001>'));
      const strictLint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict", "--require-counterexamples"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(strictLint).toContain("All checks passed");
    });
  }, 60_000);

  test("--require-independent checks verifier provenance and implementer family", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--name", "Independent"]).status).toBe(0);
      const vPath = join(project, "docs", "verification", "V-M-001.xml");
      const original = readFileSync(vPath, "utf-8");
      const runLint = (extra: string[]): { status: number; output: string } => {
        try {
          const stdout = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict", ...extra], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
          return { status: 0, output: stdout };
        } catch (error) {
          const details = error as { status?: number; stdout?: string; stderr?: string };
          return { status: details.status ?? 1, output: `${details.stdout ?? ""}${details.stderr ?? ""}` };
        }
      };
      // Opt-in only: default lint is clean; --require-independent flags missing evidence.
      expect(runLint([]).status).toBe(0);
      const missing = runLint(["--require-independent", "--implementer-family", "deepseek"]);
      expect(missing.status).toBe(1);
      expect(missing.output).toContain("VERIFIER_EVIDENCE_MISSING");
      // Passing evidence from another family satisfies the check.
      const evidence = (family: string): string => `  <evidence source="independent review" generatedAt="${new Date().toISOString()}" verifierModel="reviewer-x" verifierFamily="${family}" verdict="pass" head="1234567">\n    <item>Reviewed the module chain.</item>\n  </evidence>\n</V-M-001>`;
      writeFileSync(vPath, original.replace("</V-M-001>", evidence("anthropic")));
      const independent = runLint(["--require-independent", "--implementer-family", "deepseek"]);
      expect(independent.status).toBe(0);
      // Same family as the implementer is flagged; an invalid verdict is an error.
      writeFileSync(vPath, original.replace("</V-M-001>", evidence("deepseek")));
      const same = runLint(["--require-independent", "--implementer-family", "deepseek"]);
      expect(same.status).toBe(1);
      expect(same.output).toContain("VERIFIER_NOT_INDEPENDENT");
      writeFileSync(vPath, original.replace("</V-M-001>", evidence("anthropic").replace('verdict="pass"', 'verdict="maybe"')));
      const invalid = runLint([]);
      expect(invalid.status).toBe(1);
      expect(invalid.output).toContain("EVIDENCE_VERDICT_INVALID");
    });
  }, 60_000);

  test("phase freeze records acceptance hashes and lint/ci --frozen detect drift", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src"), { recursive: true });
      mkdirSync(join(project, "test"), { recursive: true });
      writeFileSync(join(project, "src", "app.js"), "export const x = 1;\n");
      writeFileSync(join(project, "test", "app.test.js"), 'test("x", () => {});\n');
      expect(runInit(project, ["--from-code", "--name", "Freeze"]).status).toBe(0);
      const run = (args: string[]): { status: number; output: string } => {
        try {
          const stdout = execFileSync(process.execPath, ["run", CLI, ...args], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
          return { status: 0, output: stdout };
        } catch (error) {
          const details = error as { status?: number; stdout?: string; stderr?: string };
          return { status: details.status ?? 1, output: `${details.stdout ?? ""}${details.stderr ?? ""}` };
        }
      };
      mkdirSync(join(project, "docs", "reviews"), { recursive: true });
      const reviewPath = join(project, "docs", "reviews", "Phase-1.md");
      writeFileSync(reviewPath, "# Cross-review — Phase-1\n\n- Independent: no — second model family unavailable\n");
      const frozen = run(["phase", "freeze", "Phase-1", "--path", project]);
      expect(frozen.status).toBe(0);
      expect(frozen.output).toContain("Frozen acceptance artifacts for Phase-1");
      expect(frozen.output).toContain("requirements:");
      expect(frozen.output).toContain("verification:");
      expect(frozen.output).toContain("reviews:");
      const record = JSON.parse(readFileSync(join(project, "docs", "freeze.json"), "utf-8")) as { phase: string; requirementsSha256: string; verificationSha256: string };
      expect(record.phase).toBe("Phase-1");
      expect(record.requirementsSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(record.verificationSha256).toMatch(/^[0-9a-f]{64}$/);
      // Idempotent while artifacts are unchanged.
      expect(run(["phase", "freeze", "Phase-1", "--path", project]).status).toBe(0);
      expect(run(["lint", "--path", project, "--strict", "--frozen"]).status).toBe(0);
      // Cross-review ledger drift is detected too; restoring it clears the warning.
      writeFileSync(reviewPath, "# Cross-review — Phase-1\n\n- changed\n");
      const reviewDrift = run(["lint", "--path", project, "--strict", "--frozen"]);
      expect(reviewDrift.status).toBe(1);
      expect(reviewDrift.output).toContain("FREEZE_REVIEWS_DRIFT");
      writeFileSync(reviewPath, "# Cross-review — Phase-1\n\n- Independent: no — second model family unavailable\n");
      expect(run(["lint", "--path", project, "--strict", "--frozen"]).status).toBe(0);
      // Requirements drift fails --frozen under strict lint and ci.
      const reqPath = join(project, "docs", "requirements.xml");
      writeFileSync(reqPath, readFileSync(reqPath, "utf-8") + "\n<!-- drift -->\n");
      const drifted = run(["lint", "--path", project, "--strict", "--frozen"]);
      expect(drifted.status).toBe(1);
      expect(drifted.output).toContain("FREEZE_DRIFT");
      const ciDrift = run(["ci", "--path", project, "--frozen"]);
      expect(ciDrift.status).toBe(1);
      expect(ciDrift.output).toContain("FREEZE_DRIFT");
      // Plain lint/ci (without --frozen) are unchanged.
      expect(run(["lint", "--path", project, "--strict"]).status).toBe(0);
      // Refreeze only with --force; then drift is gone.
      expect(run(["phase", "freeze", "Phase-1", "--path", project]).status).toBe(1);
      expect(run(["phase", "freeze", "Phase-1", "--path", project, "--force"]).status).toBe(0);
      expect(run(["lint", "--path", project, "--strict", "--frozen"]).status).toBe(0);
      // Missing freeze is a --frozen warning (fails strict).
      rmSync(join(project, "docs", "freeze.json"));
      const missing = run(["lint", "--path", project, "--strict", "--frozen"]);
      expect(missing.status).toBe(1);
      expect(missing.output).toContain("FREEZE_MISSING");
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

  test("--from-code handles npm/route-bracket/planned-test/dependency heuristics without bogus bun commands", () => {
    withTempDir((project) => {
      mkdirSync(join(project, "src", "auth"), { recursive: true });
      mkdirSync(join(project, "src", "cart"), { recursive: true });
      mkdirSync(join(project, "src", "app", "[[...slugs]]"), { recursive: true });
      mkdirSync(join(project, "src", "app", "[roomId]"), { recursive: true });
      writeFileSync(join(project, "package.json"), JSON.stringify({
        name: "next-fixture",
        packageManager: "npm@10.0.0",
        scripts: { build: "next build" },
      }, null, 2));
      writeFileSync(join(project, "package-lock.json"), "{}\n");
      writeFileSync(join(project, "src", "auth", "auth.ts"), 'import { cart } from "../cart/cart";\nexport const auth = cart;\n');
      writeFileSync(join(project, "src", "cart", "cart.ts"), "export const cart = 1;\n");
      writeFileSync(join(project, "src", "app", "[[...slugs]]", "page.tsx"), "export default function Page() { return null; }\n");
      writeFileSync(join(project, "src", "app", "[roomId]", "page.tsx"), "export default function Room() { return null; }\n");
      const result = runInit(project, ["--from-code", "--name", "NextAdopt"]);
      expect(result.status).toBe(0);
      const config = JSON.parse(readFileSync(join(project, CONFIG_FILENAME), "utf-8")) as { testRunner: string; sourceDirs?: string[] };
      expect(config.testRunner).toBe("npm test");
      expect(config.testRunner).not.toBe("bun test");
      const graph = readFileSync(join(project, "docs", "graph-index.xml"), "utf-8");
      // Route-bracket names are cleaned; no raw brackets remain in NAME attributes.
      expect(graph).toContain('NAME="slugs"');
      expect(graph).toContain('NAME="roomId"');
      expect(graph).not.toContain('NAME="[[...slugs]]"');
      // Simple relative-import dependency between auth and cart is inferred.
      const authLine = graph.split("\n").find((line) => line.includes('PATH="src/auth"')) ?? "";
      const cartMatch = /<(M-[A-Za-z0-9_-]+) [^>]*PATH="src\/cart"/u.exec(graph);
      expect(cartMatch).not.toBeNull();
      expect(authLine).toContain(`DEPENDS="${cartMatch?.[1] ?? ""}"`);
      // Modules without matched tests get explicit planned placeholders, not a bare bun test command.
      const vAuth = readFileSync(join(project, "docs", "verification", "V-M-001.xml"), "utf-8");
      expect(vAuth).toContain('planned="true"');
      expect(vAuth).not.toContain("bun test");
      const lint = execFileSync(process.execPath, ["run", CLI, "lint", "--path", project, "--strict"], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(lint).toContain("All checks passed");
      const next = execFileSync(process.execPath, ["run", CLI, "next", "--path", project], { encoding: "utf-8", env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
      expect(next).toContain("CODE: ADD_VERIFICATION_COVERAGE");
    });
  }, 60_000);
});
