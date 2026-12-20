import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const ORACLES_DIR = join(REPO_ROOT, "templates", "verify-kit", "oracles");
const PLAYWRIGHT_DIR = join(REPO_ROOT, "templates", "verify-kit", "playwright");
const WRAPPER_TEMPLATE = join(ORACLES_DIR, "run-oracles.mjs.template");
const PLAYWRIGHT_TEMPLATE = join(PLAYWRIGHT_DIR, "playwright-scenario.mjs.template");
const POSIX_ONLY = process.platform !== "win32";
const posixTest = test.skipIf(!POSIX_ONLY);

const created: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function readText(path: string): string {
  return readFileSync(path, "utf-8");
}

function isolatedEnv(baseHome: string, overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    ...process.env,
    HOME: baseHome,
    USERPROFILE: baseHome,
    XDG_CONFIG_HOME: join(baseHome, ".config"),
    XDG_CACHE_HOME: join(baseHome, ".cache"),
    XDG_DATA_HOME: join(baseHome, ".local", "share"),
    NODE_PATH: "",
    ...overrides,
  };
}

function samePath(actual: string | undefined, expected: string): boolean {
  if (typeof actual !== "string") return false;
  const normalize = (value: string): string => {
    const abs = resolve(value);
    try {
      return realpathSync(abs);
    } catch {
      return abs;
    }
  };
  return normalize(actual) === normalize(expected);
}

interface FixtureProject {
  root: string;
  home: string;
  wrapper: string;
  evidenceDir: string;
}

let fixtureCounter = 0;

function fixturePath(project: FixtureProject, name: string): string {
  const dir = join(project.root, ".fixtures");
  mkdirSync(dir, { recursive: true });
  fixtureCounter += 1;
  return join(dir, `${fixtureCounter}-${name}`);
}

function createProject(): FixtureProject {
  const root = tempDir("mygrace-oracles-project-");
  const home = tempDir("mygrace-oracles-home-");
  mkdirSync(join(root, "scripts", "mygrace-verify"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "oracles-fixture", private: true }, null, 2) + "\n");
  writeFileSync(join(root, "src", "value.ts"), "export const value = 1;\n");
  writeFileSync(join(root, "vitest.oracle.config.ts"), "export default {};\n");
  const wrapper = join(root, "scripts", "mygrace-verify", "run-oracles.mjs");
  writeFileSync(wrapper, readText(WRAPPER_TEMPLATE));
  return { root, home, wrapper, evidenceDir: join(root, ".mygrace", "evidence", "run") };
}

function runWrapper(project: FixtureProject, args: string[], extraEnv: Record<string, string | undefined> = {}) {
  const result = spawnSync("node", [project.wrapper, ...args], {
    cwd: project.root,
    encoding: "utf-8",
    env: isolatedEnv(project.home, extraEnv),
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: String(result.stdout ?? ""),
    stderr: String(result.stderr ?? ""),
    error: result.error,
  };
}

function writeFixtureReport(project: FixtureProject, name: string, content: string): string {
  const path = fixturePath(project, name);
  writeFileSync(path, content);
  return path;
}

function installFakeOracleGaps(project: FixtureProject): string {
  const binDir = join(project.root, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, "oracle-gaps");
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
if (process.env.FAKE_ARGS_FILE) {
  fs.writeFileSync(
    process.env.FAKE_ARGS_FILE,
    JSON.stringify({ args, cwd: process.cwd(), home: process.env.HOME ?? null }, null, 2) + "\\n",
  );
}
const outIndex = args.indexOf("--out");
const outDir = outIndex === -1 ? null : args[outIndex + 1];
if (process.env.FAKE_REPORT_FILE && outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "results.json"), fs.readFileSync(process.env.FAKE_REPORT_FILE, "utf8"));
}
if (process.env.FAKE_STDOUT) process.stdout.write(process.env.FAKE_STDOUT);
if (process.env.FAKE_STDERR) process.stderr.write(process.env.FAKE_STDERR);
process.exit(Number(process.env.FAKE_EXIT_CODE ?? "0"));
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

function installFakeVitest(project: FixtureProject): string {
  const binDir = join(project.root, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, "vitest");
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_VITEST_ARGS_FILE) {
  fs.writeFileSync(
    process.env.FAKE_VITEST_ARGS_FILE,
    JSON.stringify({ args, cwd: process.cwd(), home: process.env.HOME ?? null }, null, 2) + "\\n",
  );
}
if (process.env.FAKE_VITEST_STDOUT) process.stdout.write(process.env.FAKE_VITEST_STDOUT);
if (process.env.FAKE_VITEST_STDERR) process.stderr.write(process.env.FAKE_VITEST_STDERR);
process.exit(Number(process.env.FAKE_VITEST_EXIT_CODE ?? "0"));
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

function happyReport(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify(
    {
      run: {
        id: "fake-run",
        inputs: "1 source file, 1 oracle file, 0 ordinary test files, 0 authored mutants, seed 1, pool threads",
      },
      options: { pkg: ".", out: ".mygrace/evidence/fake" },
      provisional: false,
      baseline: [
        {
          file: "docs/verification/oracles/example.oracle.ts",
          ordinary: false,
          passed: 1,
          failed: 0,
          skipped: 0,
        },
      ],
      excluded: [],
      nondeterministic: [],
      results: [
        {
          outcome: "killed",
          key: "src/value.ts#value:===:x===1",
          id: "src/value.ts:M1",
          line: 1,
          original: "1",
          replacement: "2",
        },
      ],
      ...overrides,
    },
    null,
    2,
  );
}

function gapResult(outcome: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    outcome,
    key: `src/value.ts#value:${outcome}`,
    id: `src/value.ts:${outcome}`,
    line: 1,
    original: "1",
    replacement: "2",
    ...extra,
  };
}

function runFakeOracleGaps(
  project: FixtureProject,
  reportContent: string | undefined,
  wrapperArgs: string[],
  extraEnv: Record<string, string | undefined> = {},
) {
  installFakeOracleGaps(project);
  const argsFile = fixturePath(project, "args.json");
  const env: Record<string, string | undefined> = { FAKE_ARGS_FILE: argsFile, ...extraEnv };
  if (reportContent !== undefined) env.FAKE_REPORT_FILE = writeFixtureReport(project, "report.json", reportContent);
  const result = runWrapper(project, wrapperArgs, env);
  const recorded = existsSync(argsFile)
    ? (JSON.parse(readText(argsFile)) as { args: string[]; cwd: string; home: string | null })
    : undefined;
  return { ...result, recorded, argsFile };
}

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

describe("oracles template files", () => {
  test("all opt-in template files exist and are non-empty", () => {
    for (const file of [
      join(ORACLES_DIR, "README.md"),
      join(ORACLES_DIR, "vitest.oracle.config.ts.template"),
      join(ORACLES_DIR, "example.oracle.ts.template"),
      join(ORACLES_DIR, "run-oracles.mjs.template"),
      join(PLAYWRIGHT_DIR, "playwright-scenario.mjs.template"),
      join(PLAYWRIGHT_DIR, "README.md"),
    ]) {
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(0);
    }
  });

  test("JavaScript templates parse with node --check", () => {
    for (const [template, name] of [
      [WRAPPER_TEMPLATE, "run-oracles.mjs"],
      [PLAYWRIGHT_TEMPLATE, "playwright-scenario.mjs"],
    ] as const) {
      const dir = tempDir("mygrace-template-syntax-");
      const copy = join(dir, name);
      writeFileSync(copy, readText(template));
      const checked = spawnSync("node", ["--check", copy], {
        encoding: "utf-8",
        env: isolatedEnv(tempDir("mygrace-template-home-")),
      });
      expect(checked.status).toBe(0);
      expect(String(checked.stderr ?? "")).toBe("");
    }
  });

  test("README pins @tanstack/oracles 0.0.7 facts and the opt-in/trust path", () => {
    const readme = readText(join(ORACLES_DIR, "README.md"));
    for (const text of [
      "@tanstack/oracles@0.0.7",
      "Node.js >= 20",
      "Vitest >= 4.1",
      "fast-check ^4",
      "opt-in",
      "mygrace setup init --from-code --verify-kit",
      "does not copy them",
      "docs/harness/oracles-verification-bridge.md",
      "scripts/mygrace-verify/run-oracles.mjs",
      "vitest.oracle.config.ts",
      "docs/verification/oracles/**/*.oracle.ts",
      "mygrace trust",
      "never uses `npx`",
      ".mygrace/evidence",
      "--strict",
      "--no-mutants",
      "results.json",
    ]) {
      expect(readme).toContain(text);
    }
  });

  test("dedicated Vitest config selects only oracle files", () => {
    const config = readText(join(ORACLES_DIR, "vitest.oracle.config.ts.template"));
    expect(config).toContain('from "vitest/config"');
    expect(config).toContain("defineConfig");
    expect(config).toContain("include: [\"docs/verification/oracles/**/*.oracle.ts\"]");
    expect(config).toContain("passWithNoTests: false");
    expect(config).toContain("@tanstack/oracles@0.0.7");
    expect(config).not.toContain("*.test.ts");
  });

  test("example oracle has law, model, driver, check, calibration and owns placeholders", () => {
    const example = readText(join(ORACLES_DIR, "example.oracle.ts.template"));
    for (const text of [
      'from "@tanstack/oracles"',
      'from "fast-check"',
      "oracleProperty<History, Expected>",
      "id:",
      "law:",
      "statement:",
      "authority:",
      "limits:",
      "owns:",
      "histories:",
      "arbitrary:",
      "constructed:",
      "model:",
      "driver:",
      "observe(",
      "check:",
      "differs(",
      "?? pass",
      "calibrations:",
      "corrupt:",
      "PLACEHOLDER",
    ]) {
      expect(example).toContain(text);
    }
  });

  test("wrapper template exposes the CLI contract and never uses a shell or installer", () => {
    const wrapper = readText(WRAPPER_TEMPLATE);
    for (const text of [
      "--source",
      "--seed",
      "--package",
      "--config",
      "--strict",
      "--no-mutants",
      "--evidence-dir",
      "--out",
      "--help",
      "vitest.oracle.config.ts",
      "node_modules",
      ".bin",
      "@tanstack/oracles",
      "spawnSync",
      "shell: false",
      "results.json",
      "ORACLES_MISSING",
      "ORACLES_BASELINE_FAILED",
      "ORACLES_GAPS_STRICT",
      "provisional",
      "baseline",
      "GAP_OUTCOMES",
      "PASS oracles:",
      "FAIL oracles:",
    ]) {
      expect(wrapper).toContain(text);
    }
    expect(wrapper).not.toContain("shell: true");
    expect(wrapper).not.toContain("execSync");
    expect(wrapper).not.toContain("execFileSync");
    expect(wrapper).not.toContain("spawn(");
    expect(wrapper).not.toContain("npx ");
    expect(wrapper).not.toContain("npm_config");
  });

  test("Playwright template is runner-driven, closes in finally and has no auto-install", () => {
    const scenario = readText(PLAYWRIGHT_TEMPLATE);
    for (const text of [
      "MYGRACE_EVIDENCE_DIR",
      "MYGRACE_PROJECT_ROOT",
      "MYGRACE_RUN_ID",
      "PLAYWRIGHT_BASE_URL",
      'await import("playwright")',
      "chromium.launch",
      "browser.newContext",
      "page.goto",
      "page.screenshot",
      "tracing.start",
      "tracing.stop",
      "finally",
      "browser.close()",
      "PLAYWRIGHT_UNAVAILABLE",
      "result.json",
      "screenshot.png",
      "trace.zip",
    ]) {
      expect(scenario).toContain(text);
    }
    expect(scenario).not.toContain("child_process");
    expect(scenario).not.toContain("spawnSync");
    expect(scenario).not.toContain("spawn(");
    expect(scenario).not.toContain("execSync");
    expect(scenario).not.toContain("exec(");
    expect(scenario).not.toContain("npx ");
    expect(scenario).not.toContain("playwright install");
    expect(scenario).not.toContain("download(");
    expect(scenario).toMatch(/finally\s*\{[\s\S]*browser\.close\(\)/);
    const kit = readText(join(REPO_ROOT, "templates", "verify-kit", "kit.mjs.template"));
    expect(kit).not.toContain("playwright");
    expect(kit).not.toContain("oracles");
  });

  test("default verify-kit generator does not emit Oracles/Playwright templates and no dependency was added", () => {
    const initSource = readText(join(REPO_ROOT, "src", "grace-init.ts"));
    expect(initSource).not.toContain("oracles");
    expect(initSource).not.toContain("playwright");

    const pkg = JSON.parse(readText(join(REPO_ROOT, "package.json"))) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    expect(allDeps["@tanstack/oracles"]).toBeUndefined();
    expect(allDeps["fast-check"]).toBeUndefined();
    expect(allDeps["vitest"]).toBeUndefined();

    const lockPath = join(REPO_ROOT, "bun.lock");
    if (existsSync(lockPath)) {
      expect(readText(lockPath)).not.toContain("@tanstack/oracles");
    }
  });
});

describe("run-oracles wrapper with fake local oracle-gaps", () => {
  posixTest("--help prints usage and exits 0 without creating evidence", () => {
    const project = createProject();
    const result = runWrapper(project, ["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("--source");
    expect(result.stdout).toContain("--strict");
    expect(result.stdout).toContain("--no-mutants");
    expect(result.stdout).toContain("--evidence-dir");
    expect(result.stdout).toContain("--out");
    expect(existsSync(join(project.root, ".mygrace"))).toBe(false);
  });

  posixTest("happy path: resolves local binary, passes args, parses report and exits 0", () => {
    const project = createProject();
    const evidence = ".mygrace/evidence/happy";
    const { status, stdout, stderr, recorded, error } = runFakeOracleGaps(
      project,
      happyReport(),
      ["--source", "src/value.ts", "--seed", "7", "--evidence-dir", evidence, "--strict"],
    );
    expect(error).toBeUndefined();
    expect(status).toBe(0);
    expect(stderr).toBe("");
    expect(stdout).toContain("PASS oracles:");
    expect(stdout).toContain("baseline 1 test file passed");
    expect(stdout).toContain("1 killed");
    expect(stdout).toContain("0 gaps");
    expect(stdout).toContain(`evidence: ${evidence}`);
    expect(recorded).toBeDefined();
    expect(recorded!.cwd).toBe(realpathSync(project.root));
    expect(samePath(recorded!.home ?? undefined, project.home)).toBe(true);
    expect(recorded!.args).toContain("--package");
    expect(samePath(argValue(recorded!.args, "--package"), project.root)).toBe(true);
    expect(argValue(recorded!.args, "--source")).toBe("src/value.ts");
    expect(argValue(recorded!.args, "--seed")).toBe("7");
    expect(argValue(recorded!.args, "--config")).toBe("vitest.oracle.config.ts");
    expect(samePath(argValue(recorded!.args, "--out"), join(project.root, evidence))).toBe(true);
    expect(recorded!.args).not.toContain("--no-mutants");
    for (const file of [
      join(project.root, evidence, "results.json"),
      join(project.root, evidence, "oracle-gaps.stdout.log"),
      join(project.root, evidence, "oracle-gaps.stderr.log"),
      join(project.root, evidence, "invocation.json"),
    ]) {
      expect(existsSync(file)).toBe(true);
    }
    const invocation = JSON.parse(readText(join(project.root, evidence, "invocation.json"))) as {
      tool: string;
      seed: number;
      outDir: string;
      cwd: string;
    };
    expect(invocation.tool).toBe("oracle-gaps");
    expect(invocation.seed).toBe(7);
    expect(invocation.outDir).toBe(evidence);
    expect(invocation.cwd).toBe(realpathSync(project.root));
    expect(existsSync(join(project.root, "results.json"))).toBe(false);
  });

  posixTest("supports --package, project-relative source remapping, default seed and custom --out", () => {
    const project = createProject();
    mkdirSync(join(project.root, "packages", "app", "src"), { recursive: true });
    writeFileSync(join(project.root, "packages", "app", "package.json"), '{"name":"app","private":true}\n');
    writeFileSync(join(project.root, "packages", "app", "src", "x.ts"), "export const x = 1;\n");
    const { status, stdout, recorded } = runFakeOracleGaps(
      project,
      happyReport(),
      [
        "--source",
        "packages/app/src/x.ts",
        "--package",
        "packages/app",
        "--evidence-dir",
        ".mygrace/evidence/pkg",
        "--out",
        ".mygrace/evidence/raw",
      ],
    );
    expect(status).toBe(0);
    expect(stdout).toContain("PASS oracles:");
    expect(recorded).toBeDefined();
    expect(samePath(argValue(recorded!.args, "--package"), join(project.root, "packages", "app"))).toBe(true);
    expect(argValue(recorded!.args, "--source")).toBe("src/x.ts");
    expect(argValue(recorded!.args, "--seed")).toBe("1");
    expect(argValue(recorded!.args, "--config")).toBe("vitest.oracle.config.ts");
    expect(samePath(argValue(recorded!.args, "--out"), join(project.root, ".mygrace", "evidence", "raw"))).toBe(true);
    expect(existsSync(join(project.root, ".mygrace", "evidence", "raw", "results.json"))).toBe(true);
    expect(existsSync(join(project.root, ".mygrace", "evidence", "pkg", "results.json"))).toBe(false);
    expect(existsSync(join(project.root, ".mygrace", "evidence", "pkg", "invocation.json"))).toBe(true);
  });

  posixTest("non-strict open gaps are reported and allowed; --strict fails on any open gap", () => {
    const project = createProject();
    const gapsReport = happyReport({
      results: [
        gapResult("survived", { class: "not-judged" }),
        gapResult("survived", { class: "not-judged" }),
        gapResult("blocked"),
        { outcome: "unowned", key: "src/value.ts#other:call", id: "M4", line: 2 },
      ],
    });
    const nonStrict = runFakeOracleGaps(project, gapsReport, [
      "--source",
      "src/value.ts",
      "--evidence-dir",
      ".mygrace/evidence/gaps",
    ]);
    expect(nonStrict.status).toBe(0);
    expect(nonStrict.stdout).toContain("open gaps: 3");
    expect(nonStrict.stdout).toContain("not-judged=2");
    expect(nonStrict.stdout).toContain("blocked=1");
    expect(nonStrict.stdout).toContain("1 unowned");
    expect(nonStrict.stdout).toContain("PASS oracles:");
    expect(nonStrict.stdout).toContain("open gaps allowed without --strict");
    expect(nonStrict.stdout).toContain("evidence: .mygrace/evidence/gaps");
    expect(existsSync(join(project.root, ".mygrace", "evidence", "gaps", "results.json"))).toBe(true);

    const strict = runFakeOracleGaps(project, gapsReport, [
      "--source",
      "src/value.ts",
      "--evidence-dir",
      ".mygrace/evidence/gaps-strict",
      "--strict",
    ]);
    expect(strict.status).toBe(1);
    expect(strict.stderr).toContain("FAIL oracles: ORACLES_GAPS_STRICT");
    expect(strict.stderr).toContain("3 open gaps");
    expect(strict.stderr).toContain("--strict");
    expect(strict.stderr).toContain("evidence: .mygrace/evidence/gaps-strict");
    expect(existsSync(join(project.root, ".mygrace", "evidence", "gaps-strict", "results.json"))).toBe(true);
  });

  posixTest("missing local binary fails closed and never falls back to PATH", () => {
    const project = createProject();
    const fakePathDir = tempDir("mygrace-fake-path-");
    const marker = join(fakePathDir, "called");
    const fakePathBin = join(fakePathDir, "oracle-gaps");
    writeFileSync(
      fakePathBin,
      `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(marker)}, "called");\n`,
    );
    chmodSync(fakePathBin, 0o755);
    const result = runWrapper(
      project,
      ["--source", "src/value.ts", "--evidence-dir", ".mygrace/evidence/missing"],
      { PATH: `${fakePathDir}${delimiter}${process.env.PATH ?? ""}` },
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("FAIL oracles: ORACLES_MISSING");
    expect(result.stderr).toContain("node_modules/.bin/oracle-gaps");
    expect(result.stderr).toContain("node_modules/@tanstack/oracles");
    expect(result.stderr).toContain("never uses npx");
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(join(project.root, ".mygrace", "evidence", "missing"))).toBe(false);
  });

  posixTest("nonzero oracle-gaps exits 1/2/3 are propagated even when a report exists", () => {
    for (const code of [1, 2, 3]) {
      const project = createProject();
      const evidence = `.mygrace/evidence/exit-${code}`;
      const result = runFakeOracleGaps(
        project,
        happyReport(),
        ["--source", "src/value.ts", "--evidence-dir", evidence],
        { FAKE_EXIT_CODE: String(code), FAKE_STDERR: `oracle-gaps: done refused\n` },
      );
      expect(result.status).toBe(code);
      expect(result.stderr).toContain(`FAIL oracles: oracle-gaps exited with code ${code}`);
      expect(result.stderr).toContain("FAIL oracles:");
      expect(result.stdout).not.toContain("PASS oracles:");
      expect(existsSync(join(project.root, evidence, "oracle-gaps.stderr.log"))).toBe(true);
      expect(existsSync(join(project.root, evidence, "invocation.json"))).toBe(true);
    }
  });

  posixTest("fails closed on missing, malformed or structurally invalid report", () => {
    const cases: Array<{ name: string; report: string | undefined; expected: string }> = [
      { name: "missing", report: undefined, expected: "report missing" },
      { name: "malformed-json", report: "{not valid json", expected: "malformed results.json" },
      {
        name: "missing-results",
        report: JSON.stringify({ baseline: [{ file: "docs/verification/oracles/x.oracle.ts" }] }),
        expected: "missing results[]",
      },
      {
        name: "empty-baseline",
        report: JSON.stringify({ baseline: [], results: [] }),
        expected: "no baseline test files",
      },
      {
        name: "unknown-outcome",
        report: happyReport({ results: [{ outcome: "mystery", key: "x", id: "M1" }] }),
        expected: "unknown or missing result outcome",
      },
      {
        name: "bad-provisional",
        report: happyReport({ provisional: "yes" }),
        expected: "provisional must be a boolean",
      },
    ];
    for (const item of cases) {
      const project = createProject();
      const evidence = `.mygrace/evidence/report-${item.name}`;
      const result = runFakeOracleGaps(project, item.report, [
        "--source",
        "src/value.ts",
        "--evidence-dir",
        evidence,
      ]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("FAIL oracles: ORACLES_BASELINE_FAILED");
      expect(result.stderr).toContain(item.expected);
      expect(result.stdout).not.toContain("PASS oracles:");
      expect(existsSync(join(project.root, evidence, "invocation.json"))).toBe(true);
    }
  });

  posixTest("fails closed on baseline failure, failed count, provisional report and excluded failures", () => {
    const cases: Array<{ name: string; report: string; expected: string }> = [
      {
        name: "baseline-failure",
        report: happyReport({
          provisional: true,
          baseline: [
            {
              file: "docs/verification/oracles/example.oracle.ts",
              ordinary: false,
              failure: "law violated: output differs",
              laws: ["docs/verification/oracles/example.oracle.ts > output"],
              passed: 0,
              failed: 1,
              skipped: 0,
            },
          ],
        }),
        expected: "ORACLES_BASELINE_FAILED baseline law failure",
      },
      {
        name: "failed-count",
        report: happyReport({
          baseline: [
            {
              file: "docs/verification/oracles/example.oracle.ts",
              ordinary: false,
              passed: 0,
              failed: 1,
              skipped: 0,
            },
          ],
        }),
        expected: "ORACLES_BASELINE_FAILED baseline law failure",
      },
      {
        name: "provisional",
        report: happyReport({ provisional: true }),
        expected: "ORACLES_BASELINE_FAILED baseline law failure",
      },
      {
        name: "excluded",
        report: happyReport({ excluded: ["ordinary.test.ts"] }),
        expected: "ordinary test files failed",
      },
    ];
    for (const item of cases) {
      const project = createProject();
      const result = runFakeOracleGaps(project, item.report, [
        "--source",
        "src/value.ts",
        "--evidence-dir",
        `.mygrace/evidence/${item.name}`,
      ]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(item.expected);
      expect(result.stdout).not.toContain("PASS oracles:");
      expect(existsSync(join(project.root, ".mygrace", "evidence", item.name, "results.json"))).toBe(true);
    }
  });

  posixTest("usage errors exit 2 with clear messages and never write evidence", () => {
    const project = createProject();
    const cases: Array<{ name: string; args: string[]; expected: string }> = [
      { name: "missing-source", args: [], expected: "--source is required" },
      { name: "bad-seed", args: ["--source", "src/value.ts", "--seed", "abc"], expected: "--seed must be an integer" },
      {
        name: "unknown-arg",
        args: ["--source", "src/value.ts", "--bogus"],
        expected: 'unknown argument "--bogus"',
      },
      {
        name: "source-outside-package",
        args: ["--source", "../outside.ts"],
        expected: "must be a project-relative file inside --package",
      },
      {
        name: "evidence-outside",
        args: ["--source", "src/value.ts", "--evidence-dir", "../outside-evidence"],
        expected: "must stay under .mygrace/evidence",
      },
      {
        name: "out-outside",
        args: ["--source", "src/value.ts", "--out", "../outside-out"],
        expected: "must stay under .mygrace/evidence",
      },
    ];
    for (const item of cases) {
      const result = runWrapper(project, item.args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("oracles:");
      expect(result.stderr).toContain(item.expected);
      expect(result.stdout).not.toContain("PASS oracles:");
    }
    expect(existsSync(join(project.root, ".mygrace"))).toBe(false);
    expect(existsSync(resolve(project.root, "..", "outside-evidence"))).toBe(false);
    expect(existsSync(resolve(project.root, "..", "outside-out"))).toBe(false);
  });

  posixTest("--no-mutants requires local vitest and never invokes oracle-gaps", () => {
    const project = createProject();
    const missing = runWrapper(project, [
      "--source",
      "src/value.ts",
      "--no-mutants",
      "--evidence-dir",
      ".mygrace/evidence/no-vitest",
    ]);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("FAIL oracles: ORACLES_MISSING");
    expect(missing.stderr).toContain("vitest");
    expect(existsSync(join(project.root, ".mygrace", "evidence", "no-vitest"))).toBe(false);

    installFakeVitest(project);
    const argsFile = fixturePath(project, "vitest-args.json");
    const passed = runWrapper(
      project,
      ["--source", "src/value.ts", "--no-mutants", "--evidence-dir", ".mygrace/evidence/no-mutants"],
      { FAKE_VITEST_ARGS_FILE: argsFile, FAKE_VITEST_STDOUT: "Test Files  1 passed (1)\n" },
    );
    expect(passed.status).toBe(0);
    expect(passed.stdout).toContain("PASS oracles:");
    expect(passed.stdout).toContain("--no-mutants baseline passed with local vitest");
    expect(passed.stdout).toContain("no gap analysis was run");
    const recorded = JSON.parse(readText(argsFile)) as { args: string[]; cwd: string };
    expect(recorded.args).toEqual(["run", "--config", "vitest.oracle.config.ts"]);
    expect(recorded.cwd).toBe(realpathSync(project.root));
    expect(existsSync(join(project.root, ".mygrace", "evidence", "no-mutants", "vitest.stdout.log"))).toBe(true);
    expect(existsSync(join(project.root, ".mygrace", "evidence", "no-mutants", "oracle-gaps.stdout.log"))).toBe(false);
    const invocation = JSON.parse(
      readText(join(project.root, ".mygrace", "evidence", "no-mutants", "invocation.json")),
    ) as {
      sourceApplied: boolean;
      seed: null;
      seedRequested: number;
      seedApplied: boolean;
      strict: boolean;
      strictRequested: boolean;
      strictApplied: boolean;
      scope: string;
    };
    expect(invocation.sourceApplied).toBe(false);
    expect(invocation.seed).toBeNull();
    expect(invocation.seedRequested).toBe(1);
    expect(invocation.seedApplied).toBe(false);
    expect(invocation.strict).toBe(false);
    expect(invocation.strictRequested).toBe(false);
    expect(invocation.strictApplied).toBe(false);
    expect(invocation.scope).toContain("all oracle files selected by config");
    expect(passed.stdout).toContain("--seed and --source scoping are not applied");

    const failed = runWrapper(
      project,
      ["--source", "src/value.ts", "--no-mutants", "--evidence-dir", ".mygrace/evidence/no-mutants-fail"],
      { FAKE_VITEST_EXIT_CODE: "1", FAKE_VITEST_STDERR: "FAIL one law\n" },
    );
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("FAIL oracles: vitest baseline exited with code 1");
    expect(failed.stdout).not.toContain("PASS oracles:");
  });
});

describe("Playwright scenario template", () => {
  function installFakePlaywright(
    project: string,
    options: { launchError?: string } = {},
  ): void {
    const pkgDir = join(project, "node_modules", "playwright");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify(
        {
          name: "playwright",
          version: "0.0.0-fake",
          type: "module",
          main: "index.js",
          exports: "./index.js",
        },
        null,
        2,
      ),
    );
    const launch = options.launchError
      ? `async launch() { throw new Error(${JSON.stringify(options.launchError)}); }`
      : `async launch() {
    mark("launch");
    return {
      async newContext() {
        return {
          tracing: {
            async start() { mark("tracing-start"); },
            async stop({ path }) { writeFileSync(path, "fake-trace"); mark("tracing-stop"); },
          },
          async newPage() {
            return {
              async goto(url) { mark("goto"); return { status: () => 200 }; },
              locator() { return { async waitFor() { mark("waitFor"); } }; },
              async evaluate() {
                return { title: "Fixture", bodyText: (process.env.FAKE_BODY_TEXT ?? "ready").trim() };
              },
              async screenshot({ path }) { writeFileSync(path, "fake-png"); mark("screenshot"); },
            };
          },
        };
      },
      async close() { mark("close"); },
    };
  }`;
    writeFileSync(
      join(pkgDir, "index.js"),
      `import { appendFileSync, writeFileSync } from "node:fs";
const mark = (name) => {
  if (process.env.FAKE_PLAYWRIGHT_MARKERS) appendFileSync(process.env.FAKE_PLAYWRIGHT_MARKERS, name + "\\n");
};
export const chromium = {
  ${launch},
};
`,
    );
  }

  function runScenario(project: string, home: string, envOverrides: Record<string, string | undefined>) {
    const scenarioDir = join(project, "docs", "verification", "scenarios", "e2e");
    mkdirSync(scenarioDir, { recursive: true });
    const scenario = join(scenarioDir, "smoke.mjs");
    writeFileSync(scenario, readText(PLAYWRIGHT_TEMPLATE));
    return spawnSync("node", [scenario], {
      cwd: project,
      encoding: "utf-8",
      env: isolatedEnv(home, envOverrides),
    });
  }

  test("fails clearly when the project has no playwright package and writes result.json", () => {
    const project = tempDir("mygrace-playwright-project-");
    const home = tempDir("mygrace-playwright-home-");
    const evidence = join(project, ".mygrace", "evidence", "run-1", "e2e", "smoke");
    const result = runScenario(project, home, {
      MYGRACE_EVIDENCE_DIR: evidence,
      MYGRACE_PROJECT_ROOT: project,
      MYGRACE_RUN_ID: "run-1",
      PLAYWRIGHT_BASE_URL: "http://127.0.0.1:9/",
    });
    expect(result.status).not.toBe(0);
    const stderr = String(result.stderr ?? "");
    expect(stderr).toContain("FAIL playwright:");
    expect(stderr).toContain("PLAYWRIGHT_UNAVAILABLE");
    expect(stderr).toContain('"playwright" package is not available');
    expect(stderr).toContain("never installs packages or downloads browsers");
    const resultPath = join(evidence, "result.json");
    expect(existsSync(resultPath)).toBe(true);
    const parsed = JSON.parse(readText(resultPath)) as {
      status: string;
      runId: string;
      baseUrl: string;
      error: string;
    };
    expect(parsed.status).toBe("fail");
    expect(parsed.runId).toBe("run-1");
    expect(parsed.baseUrl).toBe("http://127.0.0.1:9/");
    expect(parsed.error).toContain("PLAYWRIGHT_UNAVAILABLE");
    expect(existsSync(join(evidence, "screenshot.png"))).toBe(false);
    expect(existsSync(join(evidence, "trace.zip"))).toBe(false);
    expect(existsSync(join(project, "node_modules"))).toBe(false);
  });

  test("requires PLAYWRIGHT_BASE_URL before importing playwright", () => {
    const project = tempDir("mygrace-playwright-project-");
    const home = tempDir("mygrace-playwright-home-");
    const evidence = join(project, ".mygrace", "evidence", "run-2", "e2e", "smoke");
    const env: Record<string, string | undefined> = {
      MYGRACE_EVIDENCE_DIR: evidence,
      MYGRACE_PROJECT_ROOT: project,
      MYGRACE_RUN_ID: "run-2",
    };
    const scenarioDir = join(project, "docs", "verification", "scenarios", "e2e");
    mkdirSync(scenarioDir, { recursive: true });
    const scenario = join(scenarioDir, "smoke.mjs");
    writeFileSync(scenario, readText(PLAYWRIGHT_TEMPLATE));
    const spawnEnv = isolatedEnv(home, env);
    delete spawnEnv.PLAYWRIGHT_BASE_URL;
    const result = spawnSync("node", [scenario], { cwd: project, encoding: "utf-8", env: spawnEnv });
    expect(result.status).not.toBe(0);
    expect(String(result.stderr ?? "")).toContain("PLAYWRIGHT_BASE_URL is required");
    const parsed = JSON.parse(readText(join(evidence, "result.json"))) as { status: string; error: string };
    expect(parsed.status).toBe("fail");
    expect(parsed.error).toContain("PLAYWRIGHT_BASE_URL is required");
  });

  test("drives a page, writes screenshot/trace/result and closes the browser in finally", () => {
    const project = tempDir("mygrace-playwright-project-");
    const home = tempDir("mygrace-playwright-home-");
    installFakePlaywright(project);
    const markers = join(project, "markers.txt");
    const evidence = join(project, ".mygrace", "evidence", "run-3", "e2e", "smoke");
    const result = runScenario(project, home, {
      MYGRACE_EVIDENCE_DIR: evidence,
      MYGRACE_PROJECT_ROOT: project,
      MYGRACE_RUN_ID: "run-3",
      PLAYWRIGHT_BASE_URL: "http://127.0.0.1:9/app",
      PLAYWRIGHT_EXPECT_TEXT: "ready",
      FAKE_PLAYWRIGHT_MARKERS: markers,
    });
    expect(result.status).toBe(0);
    expect(String(result.stdout ?? "")).toContain("PASS playwright:");
    expect(String(result.stdout ?? "")).toContain(`evidence: ${evidence}`);
    expect(readText(markers)).toContain("launch");
    expect(readText(markers)).toContain("screenshot");
    expect(readText(markers)).toContain("tracing-stop");
    expect(readText(markers)).toContain("close");
    expect(readText(join(evidence, "screenshot.png"))).toBe("fake-png");
    expect(readText(join(evidence, "trace.zip"))).toBe("fake-trace");
    const parsed = JSON.parse(readText(join(evidence, "result.json"))) as {
      status: string;
      runId: string;
      screenshot: string;
      trace: string;
      title: string;
      httpStatus: number;
    };
    expect(parsed.status).toBe("pass");
    expect(parsed.runId).toBe("run-3");
    expect(parsed.screenshot).toBe("screenshot.png");
    expect(parsed.trace).toBe("trace.zip");
    expect(parsed.title).toBe("Fixture");
    expect(parsed.httpStatus).toBe(200);
  });

  test("still captures evidence and closes the browser when the observable assertion fails", () => {
    const project = tempDir("mygrace-playwright-project-");
    const home = tempDir("mygrace-playwright-home-");
    installFakePlaywright(project);
    const markers = join(project, "markers.txt");
    const evidence = join(project, ".mygrace", "evidence", "run-4", "e2e", "smoke");
    const result = runScenario(project, home, {
      MYGRACE_EVIDENCE_DIR: evidence,
      MYGRACE_PROJECT_ROOT: project,
      MYGRACE_RUN_ID: "run-4",
      PLAYWRIGHT_BASE_URL: "http://127.0.0.1:9/app",
      FAKE_BODY_TEXT: "   ",
      FAKE_PLAYWRIGHT_MARKERS: markers,
    });
    expect(result.status).not.toBe(0);
    expect(String(result.stderr ?? "")).toContain("FAIL playwright:");
    expect(String(result.stderr ?? "")).toContain("observable state assertion failed");
    expect(readText(markers)).toContain("screenshot");
    expect(readText(markers)).toContain("tracing-stop");
    expect(readText(markers)).toContain("close");
    const parsed = JSON.parse(readText(join(evidence, "result.json"))) as {
      status: string;
      error: string;
      screenshot: string;
      trace: string;
    };
    expect(parsed.status).toBe("fail");
    expect(parsed.error).toContain("observable state assertion failed");
    expect(parsed.screenshot).toBe("screenshot.png");
    expect(parsed.trace).toBe("trace.zip");
  });

  test("fails clearly with PLAYWRIGHT_UNAVAILABLE when Chromium launch fails", () => {
    const project = tempDir("mygrace-playwright-project-");
    const home = tempDir("mygrace-playwright-home-");
    installFakePlaywright(project, { launchError: "Executable doesn't exist at /fake/chromium" });
    const evidence = join(project, ".mygrace", "evidence", "run-5", "e2e", "smoke");
    const result = runScenario(project, home, {
      MYGRACE_EVIDENCE_DIR: evidence,
      MYGRACE_PROJECT_ROOT: project,
      MYGRACE_RUN_ID: "run-5",
      PLAYWRIGHT_BASE_URL: "http://127.0.0.1:9/app",
    });
    expect(result.status).not.toBe(0);
    expect(String(result.stderr ?? "")).toContain("PLAYWRIGHT_UNAVAILABLE");
    expect(String(result.stderr ?? "")).toContain("Chromium browser is not installed or could not launch");
    const parsed = JSON.parse(readText(join(evidence, "result.json"))) as { status: string; error: string };
    expect(parsed.status).toBe("fail");
    expect(parsed.error).toContain("PLAYWRIGHT_UNAVAILABLE");
  });
});
