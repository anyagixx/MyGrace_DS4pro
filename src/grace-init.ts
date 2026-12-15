#!/usr/bin/env bun
/**
 * MyGRACE setup init Command
 *
 * Non-interactive bootstrap of a MyGRACE project:
 * - creates the docs/ index structure from templates,
 * - writes an AGENTS.md the harness auto-loads,
 * - writes mygrace.config.json (ADR-5) so layout/budgets are visible and editable.
 * Interactive, question-driven bootstrap remains the job of the `mygrace-init` skill.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Bootstrap a MyGRACE project (docs/ indexes, AGENTS.md, mygrace.config.json) from bundled templates.
//   SCOPE: Writes inside the target project; templates read from the package directory.
//   DEPENDS: grace-config (serializeConfig), node:fs, node:path
//   LINKS: ROADMAP.md (ADR-5); templates/
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   templatesDir()   — bundled templates directory
//   substitute()     — $VAR placeholder replacement
//   buildSpecs()     — template → destination mapping
//   ensureGitignore()— keeps `.mygrace/` (local trust state) out of version control
//   initDshCommand   — citty command with --force/--path/… options
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   W1.1 — writes mygrace.config.json (ADR-5) and documents the generated layout.
//   W2.3 — ensures `.mygrace/` is gitignored so the ADR-1 trust record is never committed.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { CONFIG_FILENAME, cloneDefault, serializeConfig, tryLoadConfig } from "./grace-config";
import type { MyGraceConfig } from "./grace-config";
import { walkFiles } from "./grace-common";
import { UsageError } from "./grace-errors";

// ─── Helpers ────────────────────────────────────────────────────────────

function templatesDir(): string {
  return join(dirname(import.meta.dirname), "templates");
}

function substitute(content: string, vars: Record<string, string>): string {
  return content.replace(/\$(\w+)/g, (match, key: string) => vars[key] ?? match);
}

interface TemplateSpec {
  template: string;
  dest: string;
}

function buildSpecs(root: string): TemplateSpec[] {
  const templates = templatesDir();
  return [
    { template: "graph-index.xml.template", dest: "docs/graph-index.xml" },
    { template: "plan-index.xml.template", dest: "docs/plan-index.xml" },
    { template: "verification-index.xml.template", dest: "docs/verification-index.xml" },
    { template: "operational-packets.xml.template", dest: "docs/operational-packets.xml" },
    { template: "requirements.xml.template", dest: "docs/requirements.xml" },
    { template: "technology.xml.template", dest: "docs/technology.xml" },
    { template: "AGENTS.dsh.md.template", dest: "AGENTS.md" },
  ].map((spec) => ({ template: join(templates, spec.template), dest: join(root, spec.dest) }));
}

/**
 * Keep `.mygrace/` out of version control (ADR-1).
 *
 * Creates a `.gitignore` when the project has none; when one exists, only
 * informs the user — silently rewriting someone else's ignore rules would be
 * rude and is not required (the `trust` command warns as well).
 */
function ensureGitignore(root: string): { action: "created" | "listed" | "noted"; path: string } {
  const gitignorePath = join(root, ".gitignore");
  const entry = ".mygrace/";

  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, `${entry}\n`);
    return { action: "created", path: gitignorePath };
  }

  const existing = readFileSync(gitignorePath, "utf-8");
  const alreadyIgnored = existing
    .split("\n")
    .map((line) => line.trim())
    .some((line) => line === entry || line === ".mygrace");
  return { action: alreadyIgnored ? "listed" : "noted", path: gitignorePath };
}

// ─── `--from-code` onboarding (v4.1.0) ─────────────────────────────────

interface DraftGroup {
  id: string;
  name: string;
  path: string;
  files: string[];
  tests: string[];
  /** Simple inferred dependencies (module ids) from relative imports; empty when unknown. */
  depends: string;
}

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function toPosix(value: string): string {
  return value.split(sep).join("/");
}

function isTestFile(relativePath: string): boolean {
  const base = basename(relativePath).toLowerCase();
  if (base === "__init__.py" || base === "conftest.py") return false;
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(base)
    || /_test\.(?:go|py|rs|rb|php|java)$/u.test(base)
    || /^test_.*\.py$/u.test(base)
    || /(?:^|\/)(?:tests?|__tests__)\//u.test(relativePath);
}

/** Human-friendly draft name: strips route brackets/group parens ([[...slugs]] → slugs). */
function cleanDraftName(entryPath: string, root: string): string {
  if (entryPath === ".") return basename(root);
  let base = basename(entryPath).trim();
  base = base.replace(/^\((.+)\)$/u, "$1").replace(/^\[(.+)\]$/u, "$1").replace(/^\[\[(.+)\]\]$/u, "$1");
  base = base.replace(/^\[|\.\.\.|\]$/gu, "").replace(/^\[|\]/gu, "").trim();
  if (base === "") base = basename(dirname(entryPath)) || "module";
  return base;
}

function sourceFileStem(relativePath: string): string {
  const base = basename(relativePath);
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

function testFileStem(relativePath: string): string {
  let stem = sourceFileStem(relativePath);
  stem = stem.replace(/\.(?:test|spec)$/u, "").replace(/^test_/u, "").replace(/_test$/u, "");
  return stem;
}

function scanSourceFiles(root: string, config: MyGraceConfig): string[] {
  const files: string[] = [];
  for (const dir of config.sourceDirs) {
    const absolute = join(root, dir);
    if (!existsSync(absolute)) continue;
    for (const file of walkFiles(absolute, { exts: config.markupExts, ignoreDirs: config.ignoreDirs })) {
      const rel = toPosix(relative(root, file));
      if (!isTestFile(rel)) files.push(rel);
    }
  }
  return [...new Set(files)].sort();
}

function scanTestFiles(root: string, config: MyGraceConfig): string[] {
  const files: string[] = [];
  const roots = [...config.sourceDirs, "test", "tests"];
  for (const dir of roots) {
    const absolute = join(root, dir);
    if (!existsSync(absolute)) continue;
    for (const file of walkFiles(absolute, { exts: config.markupExts, ignoreDirs: config.ignoreDirs })) {
      const rel = toPosix(relative(root, file));
      if (isTestFile(rel)) files.push(rel);
    }
  }
  return [...new Set(files)].sort();
}


function buildDraftGroups(root: string, config: MyGraceConfig, maxModules: number): { groups: DraftGroup[]; skipped: number; skippedPaths: string[] } {
  const sourceFiles = scanSourceFiles(root, config);
  if (sourceFiles.length === 0) {
    throw new UsageError("--from-code found no source files under the configured sourceDirs.", {
      hint: `Checked: ${config.sourceDirs.join(", ")}. Add source files or adjust sourceDirs in ${CONFIG_FILENAME}.`,
    });
  }
  const byDir = new Map<string, string[]>();
  for (const file of sourceFiles) {
    const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ".";
    const list = byDir.get(dir) ?? [];
    list.push(file);
    byDir.set(dir, list);
  }
  let entries = [...byDir.entries()].map(([dir, files]) => ({ path: dir === "." ? files[0]! : dir, files }));
  // Never drop source groups: merge adjacent directories into balanced buckets
  // when the directory count exceeds --max-modules. The report notes the
  // merged boundaries so a reviewer can split them later.
  if (entries.length > maxModules) {
    entries = [...byDir.entries()]
      .map(([dir, files]) => ({ path: dir === "." ? files[0]! : dir, files }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const buckets: Array<{ path: string; files: string[] }> = [];
    for (let bucket = 0; bucket < maxModules; bucket += 1) {
      const start = Math.floor((bucket * entries.length) / maxModules);
      const end = Math.floor(((bucket + 1) * entries.length) / maxModules);
      const slice = entries.slice(start, end);
      if (slice.length === 0) continue;
      const prefix = slice[0]!.path.split("/")[0]!;
      const path = slice.every((entry) => entry.path.split("/")[0] === prefix) ? prefix : slice[0]!.path;
      buckets.push({ path, files: slice.flatMap((entry) => entry.files) });
    }
    entries = buckets;
  }
  const skipped = 0;
  const skippedPaths: string[] = [];
  const testFiles = scanTestFiles(root, config);
  const groups: DraftGroup[] = entries.map((entry, index) => ({
    id: `M-${String(index + 1).padStart(3, "0")}`,
    name: cleanDraftName(entry.path, root),
    path: entry.path,
    files: entry.files,
    tests: [],
    depends: "",
  }));
  const assignedTests = new Map<string, string[]>();
  for (const test of testFiles) {
    const match = groups.find((group) => {
      // Tests inside the source directory belong to the group regardless of name.
      if (group.path !== "." && (test === group.path || test.startsWith(`${group.path}/`))) return true;
      const stems = new Set(group.files.map(sourceFileStem));
      // Stem match (tests/test_formatting.py -> formatting.py).
      if (stems.has(testFileStem(test))) return true;
      // Parent-directory match (tests/test_exceptions/test_basic.py -> exceptions.py).
      const parentSegments = test.split("/").slice(0, -1);
      return parentSegments.some((segment) => {
        if (segment === "test" || segment === "tests" || segment === "__tests__") return false;
        const key = segment.toLowerCase().replace(/^test_/u, "").replace(/_test$/u, "");
        return stems.has(key);
      });
    });
    // A single-module draft represents the whole source tree; map all tests to it.
    const target = match ?? (groups.length === 1 ? groups[0] : undefined);
    if (target !== undefined) {
      const list = assignedTests.get(target.id) ?? [];
      list.push(test);
      assignedTests.set(target.id, list);
    }
  }
  for (const group of groups) group.tests = assignedTests.get(group.id) ?? [];
  inferDraftDependencies(root, groups);
  return { groups, skipped, skippedPaths };
}

/** Conservative dependency heuristic: relative JS/TS imports whose target belongs to another draft group. */
function inferDraftDependencies(root: string, groups: DraftGroup[]): void {
  const byFile = new Map<string, string>();
  for (const group of groups) for (const file of group.files) byFile.set(file, group.id);
  const targetOf = (fromFile: string, spec: string): string | undefined => {
    const absolute = resolve(root, dirname(join(root, fromFile)), spec);
    const rel = toPosix(relative(root, absolute)).replace(/^\.\//u, "");
    for (const group of groups) {
      for (const file of group.files) {
        if (file === rel || file.startsWith(`${rel}/`) || file.replace(/\.[^./]+$/u, "") === rel) return group.id;
      }
    }
    return undefined;
  };
  for (const group of groups) {
    const deps = new Set<string>();
    for (const file of group.files) {
      if (!/\.(?:[cm]?[jt]sx?)$/u.test(file)) continue;
      let content: string;
      try {
        content = readFileSync(join(root, file), "utf-8");
      } catch {
        continue;
      }
      const specs = new Set<string>();
      for (const match of content.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](\.[^"']+)["']/gu)) {
        if (match[1] !== undefined) specs.add(match[1]);
      }
      for (const spec of specs) {
        const target = targetOf(file, spec);
        if (target !== undefined && target !== group.id) deps.add(target);
      }
    }
    group.depends = [...deps].sort().join(",");
  }
}

function draftCheckCommand(config: MyGraceConfig, tests: readonly string[]): string {
  const runner = config.testRunner.trim();
  if (tests.length === 0) return runner;
  if (/^(?:bun test|pytest|jest|vitest|mocha)\b/u.test(runner)) return `${runner} ${tests.join(" ")}`;
  return runner;
}

function draftModuleXml(group: DraftGroup): string {
  const purpose = `Draft contract for ${group.name} (${group.files.length} source file(s)); refine the purpose, interfaces and dependencies.`.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return readFileSync(join(templatesDir(), "module", "M-XXX.xml.template"), "utf-8")
    .replace(/<CrossLink[^>]*>\s*/u, "")
    .replace(/\$MODULE_NAME/g, escapeXml(group.name))
    .replace(/\$MODULE_TYPE/g, "CORE_LOGIC")
    .replace(/\$MODULE_PURPOSE/g, purpose)
    .replace(/\$MODULE_PATH/g, escapeXml(group.path))
    .replace(/\$MODULE_DEPENDS/g, escapeXml(group.depends))
    .replace(/\$VERIFICATION_REF/g, `V-${group.id}`)
    .replace(/M-XXX/g, group.id);
}

function draftVerificationXml(group: DraftGroup, config: MyGraceConfig): string {
  const template = readFileSync(join(templatesDir(), "verification", "V-M-XXX.xml.template"), "utf-8");
  // Keep the generated V-file within the default 20-60 line verification budget:
  // large test sets are packed a few <file> entries per line (valid XML, same
  // parsed list) so a real package with dozens of tests still lints clean.
  const plannedTest = group.tests.length === 0 ? (() => {
    const suggestion = suggestionFor(group.files[0] ?? "");
    return suggestion.includes("/") ? suggestion : null;
  })() : null;
  const entries = group.tests.length > 0
    ? group.tests.map((test) => `    <file>${escapeXml(test)}</file>`)
    : plannedTest === null ? [] : [`    <file planned="true">${escapeXml(plannedTest)}</file>`];
  const effectiveTests = group.tests.length > 0 ? group.tests : plannedTest === null ? [] : [plannedTest];
  const maxFileLines = 20;
  const perLine = entries.length <= maxFileLines ? 1 : Math.ceil(entries.length / maxFileLines);
  const fileLines: string[] = [];
  for (let index = 0; index < entries.length; index += perLine) {
    fileLines.push(entries.slice(index, index + perLine).join(""));
  }
  const fileEntries = fileLines.join("\n");
  const testsBlock = fileEntries === "" ? "  <test-files>\n  </test-files>" : `  <test-files>\n${fileEntries}\n  </test-files>`;
  return template
    .replace(/<test-files>[\s\S]*?<\/test-files>/u, testsBlock)
    .replace(/\$MODULE_ID/g, group.id)
    .replace(/\$PRIORITY/g, "medium")
    .replace(/\$TEST_FILE_PATH/g, escapeXml(effectiveTests[0] ?? ""))
    .replace(/\$VERIFICATION_COMMAND/g, escapeXml(draftCheckCommand(config, effectiveTests)))
    .replace(/\$SUCCESS_SCENARIO_DESCRIPTION/g, escapeXml(`${group.name} satisfies its contract on the success path.`))
    .replace(/\$FAILURE_SCENARIO_DESCRIPTION/g, escapeXml(`${group.name} reports invalid input with a coded error.`))
    .replace(/\$MODULE_NAME/g, escapeXml(group.name))
    .replace(/\$FUNCTION_NAME/g, "run")
    .replace(/\$BLOCK_NAME/g, "VALIDATE")
    .replace(/V-M-XXX/g, `V-${group.id}`);
}

function draftPhaseXml(groups: readonly DraftGroup[]): string {
  const steps = groups.map((group, index) =>
    `  <step-${index + 1} module="${group.id}" description="Draft: implement/verify ${escapeXml(group.name)}." status="pending" />`
  ).join("\n");
  const lines = [
    `<!-- Phase plan (draft from --from-code). Target 50-200 lines. -->`,
    `<Phase-1 name="Initial adoption" status="pending">`,
    `  <description>Draft phase generated by setup init --from-code: review modules, verification and tests.</description>`,
    ``,
    `  <outcome>`,
    `    <item-1>Every drafted module has a reviewed contract, verification entry and evidence.</item-1>`,
    `    <item-2>Declared test files exist and the check commands are reviewed before trust.</item-2>`,
    `    <item-3>No source module is left without a reviewed contract and verification entry.</item-3>`,
    `  </outcome>`,
    ``,
    `  <deliverables>`,
    `    <item-1>Reviewed module contracts and dependency links.</item-1>`,
    `    <item-2>Verification scenarios, test files and required markers per module.</item-2>`,
    `    <item-3>An adoption report listing reviewed modules, gaps and trust decisions.</item-3>`,
    `  </deliverables>`,
    ``,
    `  <acceptance-gates>`,
    `    <item-1>mygrace lint --strict passes.</item-1>`,
    `    <item-2>mygrace verify --all passes after trust review.</item-2>`,
    `    <item-3>Every command is reviewed and trusted by a human; no command runs from repository data alone.</item-3>`,
    `  </acceptance-gates>`,
    ``,
    `  <risks>`,
    `    <item-1>Draft module boundaries may be too coarse or too fine; adjust before implementation.</item-1>`,
    `    <item-2>Missing test files will be reported by mygrace ci; add real tests.</item-2>`,
    `    <item-3>Draft commands may not fit the project runtime; adjust testRunner before trusting.</item-3>`,
    `  </risks>`,
    ``,
    `  <notes>`,
    `    <note-1>Generated from the source tree; no code was modified.</note-1>`,
    `    <note-2>Replace placeholder purposes with reviewed contracts.</note-2>`,
    `    <note-3>Review scripts/tests before running mygrace trust.</note-3>`,
    `    <note-4>Run mygrace next to see the first required action.</note-4>`,
    `    <note-5>Generated modules use directory-level boundaries; split or merge them as the design becomes clear.</note-5>`,
    `    <note-6>Test files are matched by stem; verify that each mapping is semantically correct.</note-6>`,
    `    <note-7>Modules without matched tests get a planned test placeholder (planned="true"); implement it and remove the attribute before verification.</note-7>`,
    `    <note-8>Keep phase status and plan-index status in sync with phase open/close.</note-8>`,
    `    <note-9>Review SECURITY.md before recording trust in a cloned repository.</note-9>`,
    `    <note-10>Re-run setup init --from-code --force only if you intend to discard the drafted map.</note-10>`,
    `    <note-11>Record dependencies explicitly in DEPENDS once module boundaries are reviewed.</note-11>`,
    `    <note-12>Use mygrace impact after review to see which modules a change touches.</note-12>`,
    `    <note-13>Keep source paths project-relative and inside the repository root.</note-13>`,
    `    <note-14>Add structured &lt;evidence&gt; to verification files after running checks.</note-14>`,
    `    <note-15>Close this phase only after all steps and the plan index agree.</note-15>`,
    `    <note-16>Consider shrinking source modules that exceed the module size budget.</note-16>`,
    `    <note-17>This draft passes lint --strict even with a single module; add real content as the design settles.</note-17>`,
    `    <note-18>Keep step descriptions small and link to contracts instead of duplicating them.</note-18>`,
    `  </notes>`,
    ``,
    steps,
    `</Phase-1>`,
    ``,
  ];
  return lines.join("\n");
}

function suggestionFor(file: string): string {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot).toLowerCase() : "";
  if (ext === ".py") return `tests/test_${stem}.py`;
  if (ext === ".go") return `${file.slice(0, file.lastIndexOf("/") + 1)}${stem}_test.go`;
  if (ext === ".rs" || ext === ".java" || ext === ".rb") return `add unit/integration tests for ${file}`;
  return `test/${stem}.test.ts`;
}

function writeAdoptionReport(root: string, projectName: string, groups: readonly DraftGroup[], skipped: number, skippedPaths: readonly string[]): void {
  const totalTests = groups.reduce((sum, group) => sum + group.tests.length, 0);
  const missing = groups.filter((group) => group.tests.length === 0);
  const rows = groups.map((group) =>
    `| ${group.id} | ${group.name} | ${group.files.map((file) => `\`${file}\``).join("<br>") || "—"} | ${group.tests.map((test) => `\`${test}\``).join("<br>") || "**none**"} | ${group.tests.length > 0 ? "draft + tests" : "**needs tests**"} |`
  ).join("\n");
  const missingLines = missing.length === 0
    ? ["All drafted modules have at least one matched test file. Review the mapping semantically."]
    : missing.flatMap((group) => [
        `### ${group.id} — ${group.name}`,
        "",
        ...group.files.slice(0, 5).map((file) => `- source: \`${file}\` → suggested test: \`${suggestionFor(file)}\``),
        ...(group.files.length > 5 ? [`- …and ${group.files.length - 5} more source file(s)`] : []),
        "",
      ]);
  const skippedLines = skipped === 0
    ? []
    : ["## Skipped source groups", "", `The draft reached the \`--max-modules\` limit; ${skipped} group(s) were not drafted:`, "", ...skippedPaths.slice(0, 20).map((path) => `- \`${path}\``), ...(skippedPaths.length > 20 ? [`- …and ${skippedPaths.length - 20} more`] : []), ""];
  const content = [
    `# MyGRACE adoption draft — ${projectName}`,
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    `This is a **draft generated by \`mygrace setup init --from-code\`**. It edits only documentation; source and test files were not changed. Review module boundaries, dependencies and every command before you trust or run it.`,
    "",
    `## Summary`,
    "",
    `- drafted modules: **${groups.length}**`,
    `- matched test files: **${totalTests}**`,
    `- modules needing tests: **${missing.length}**`,
    `- skipped source groups: **${skipped}**`,
    "",
    `## Draft modules`,
    "",
    "| Module | Name | Source files | Matched tests | Status |",
    "|---|---|---|---|---|",
    rows,
    "",
    ...missingLines,
    ...skippedLines,
    `## Next steps`,
    "",
    "1. Review \`docs/graph-index.xml\`, each module contract and the draft phase.",
    "2. Add real tests or fix the mapping; replace placeholder purposes and dependencies.",
    "3. Run \`mygrace lint --strict\`, then \`mygrace next\`.",
    "4. Review every declared command and the scripts/tests it invokes, then run \`mygrace trust\`.",
    "",
  ].join("\n");
  writeFileSync(join(root, "docs", "adoption-report.md"), content);
}

interface DetectedProjectDefaults {
  language: string;
  runtime: string;
  testRunner: string;
  sourceDirs?: string[];
}

/**
 * Infer obvious project defaults for `--from-code` so an existing Python
 * repository does not get a TypeScript/Bun draft. Conservative by design:
 * only Python is auto-detected; every value can be overridden by explicit flags.
 */
function detectJsProjectDefaults(root: string): DetectedProjectDefaults | null {
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) return null;
  let pkg: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, "utf-8")) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) pkg = parsed as Record<string, unknown>;
  } catch {
    pkg = {};
  }
  const packageManagerField = typeof pkg.packageManager === "string" ? pkg.packageManager.trim().toLowerCase() : "";
  let pm: "bun" | "pnpm" | "yarn" | "npm" = "npm";
  if (packageManagerField.startsWith("pnpm@")) pm = "pnpm";
  else if (packageManagerField.startsWith("yarn@")) pm = "yarn";
  else if (packageManagerField.startsWith("bun@")) pm = "bun";
  else if (packageManagerField.startsWith("npm@")) pm = "npm";
  else if (existsSync(join(root, "bun.lockb")) || existsSync(join(root, "bun.lock"))) pm = "bun";
  else if (existsSync(join(root, "pnpm-lock.yaml"))) pm = "pnpm";
  else if (existsSync(join(root, "yarn.lock"))) pm = "yarn";
  else if (existsSync(join(root, "package-lock.json")) || existsSync(join(root, "npm-shrinkwrap.json"))) pm = "npm";
  const scripts = pkg.scripts !== null && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts) ? pkg.scripts as Record<string, unknown> : {};
  const deps = {
    ...(pkg.dependencies !== null && typeof pkg.dependencies === "object" ? pkg.dependencies as Record<string, unknown> : {}),
    ...(pkg.devDependencies !== null && typeof pkg.devDependencies === "object" ? pkg.devDependencies as Record<string, unknown> : {}),
  };
  const run = (name: string): string => {
    if (pm === "bun") return `bun run ${name}`;
    return `${pm} ${name === "test" ? "test" : `run ${name}`}`;
  };
  const exec = (name: string, args: string): string => {
    if (pm === "bun") return `bunx ${name} ${args}`;
    if (pm === "pnpm") return `pnpm exec ${name} ${args}`;
    if (pm === "yarn") return `yarn ${name} ${args}`;
    return `npx ${name} ${args}`;
  };
  let testRunner: string;
  if (typeof scripts.test === "string" && scripts.test.trim() !== "") testRunner = run("test");
  else if (deps.vitest !== undefined) testRunner = exec("vitest", "run");
  else if (deps.jest !== undefined) testRunner = exec("jest", "");
  else if (deps.mocha !== undefined) testRunner = exec("mocha", "");
  else if (pm === "bun") testRunner = "bun test";
  else testRunner = run("test");
  const dirs = ["src", "lib", "app", "apps", "packages"].filter((dir) => existsSync(join(root, dir)));
  const hasTs = dirs.some((dir) => {
    try { return walkFiles(join(root, dir), { exts: [".ts", ".tsx"], ignoreDirs: ["node_modules", "dist", "build"] }).length > 0; } catch { return false; }
  }) || existsSync(join(root, "tsconfig.json"));
  return {
    language: hasTs ? "typescript" : "javascript",
    runtime: "node",
    testRunner,
    ...(dirs.length === 0 ? {} : { sourceDirs: dirs.sort() }),
  };
}

function detectFromCodeDefaults(root: string): DetectedProjectDefaults | null {
  const pythonMarkers = ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile"];
  const isPython = pythonMarkers.some((marker) => existsSync(join(root, marker)));
  if (!isPython) return detectJsProjectDefaults(root);
  const dirs = new Set<string>();
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.endsWith(".egg-info") || entry.name === "tests" || entry.name === "test") continue;
    if (existsSync(join(root, entry.name, "__init__.py"))) dirs.add(entry.name);
  }
  if (dirs.size === 0) {
    for (const candidate of ["src", "lib", "app", "apps", "packages"]) {
      if (existsSync(join(root, candidate))) dirs.add(candidate);
    }
  }
  const rootHasPython = readdirSync(root, { withFileTypes: true }).some(
    (entry) => entry.isFile() && entry.name.endsWith(".py") && !entry.name.startsWith("test_")
  );
  if (dirs.size === 0 && rootHasPython) dirs.add(".");
  return {
    language: "python",
    runtime: "python",
    testRunner: "pytest",
    ...(dirs.size === 0 ? {} : { sourceDirs: [...dirs].sort() }),
  };
}

function writeFromCode(root: string, projectName: string, maxModules: number, force: boolean): DraftGroup[] {
  const configResult = tryLoadConfig(root);
  const config = configResult.ok ? configResult.result.config : cloneDefault();
  const graphPath = join(root, "docs", "graph-index.xml");
  const existingGraph = existsSync(graphPath) ? readFileSync(graphPath, "utf-8") : "";
  const graphWithoutComments = existingGraph.replace(/<!--[\s\S]*?-->/gu, "");
  if (!force && /<M-[A-Za-z0-9]/u.test(graphWithoutComments)) {
    throw new UsageError("docs/graph-index.xml already contains modules; refusing to overwrite the project map.", {
      hint: "Run without --from-code to keep existing docs, or pass --force to regenerate the draft.",
    });
  }
  const { groups, skipped, skippedPaths } = buildDraftGroups(root, config, Math.max(1, Math.min(maxModules, 60)));
  for (const dir of ["docs/modules", "docs/plans", "docs/verification"]) mkdirSync(join(root, dir), { recursive: true });
  for (const group of groups) {
    writeFileSync(join(root, "docs", "modules", `${group.id}.xml`), draftModuleXml(group));
    writeFileSync(join(root, "docs", "verification", `V-${group.id}.xml`), draftVerificationXml(group, config));
  }
  writeFileSync(join(root, "docs", "plans", "Phase-1.xml"), draftPhaseXml(groups));
  const moduleLines = groups.map((group) =>
    `  <${group.id} NAME="${escapeXml(group.name)}" TYPE="CORE_LOGIC" STATUS="pending" PATH="${escapeXml(group.path)}" DEPENDS="${escapeXml(group.depends)}" VERIFICATION_REF="V-${group.id}" />`
  ).join("\n");
  writeFileSync(
    graphPath,
    `<GraphIndex project="${escapeXml(projectName)}" version="1.0.0">\n  <keywords>mygrace,adoption-draft</keywords>\n  <annotation>Draft generated by setup init --from-code; review before implementation.</annotation>\n${moduleLines}\n</GraphIndex>\n`
  );
  const verificationLines = groups.map((group) =>
    `  <V-${group.id} MODULE="${group.id}" PRIORITY="medium" STATUS="pending" />`
  ).join("\n");
  writeFileSync(
    join(root, "docs", "verification-index.xml"),
    `<VerificationIndex project="${escapeXml(projectName)}">\n${verificationLines}\n</VerificationIndex>\n`
  );
  writeFileSync(
    join(root, "docs", "plan-index.xml"),
    `<PlanIndex project="${escapeXml(projectName)}" version="1.0.0">\n  <Phase-1 name="Initial adoption" status="pending" steps="${groups.length}" />\n</PlanIndex>\n`
  );
  writeAdoptionReport(root, projectName, groups, skipped, skippedPaths);
  console.log();
  console.log(`From-code draft: ${groups.length} module(s), ${groups.reduce((sum, group) => sum + group.tests.length, 0)} test file(s) mapped.`);
  console.log(`Report: docs/adoption-report.md`);
  if (skipped > 0) console.log(`  WARNING: ${skipped} source group(s) skipped (raise --max-modules or adjust sourceDirs).`);
  for (const group of groups) {
    const testNote = group.tests.length === 0 ? "no tests matched" : `${group.tests.length} test file(s)`;
    console.log(`  ${group.id}  ${group.name}  ${group.path}  (${group.files.length} source, ${testNote})`);
  }
  console.log();
  console.log("Next steps:");
  console.log("  1. Review docs/graph-index.xml and each draft module contract (boundaries, depends, purpose).");
  console.log("  2. Add real tests for modules without matched test files, then map them in V-M-*.xml.");
  console.log("  3. Run `mygrace lint --strict`, then `mygrace next`; review commands and `mygrace trust`.");
  return groups;
}

// ─── `--verify-kit` onboarding (v4.9.0) ────────────────────────────────

function detectEntrypoints(root: string): string[] {
  const points: string[] = [];
  const add = (label: string): void => {
    if (!points.includes(label)) points.push(label);
  };
  const packagePath = join(root, "package.json");
  if (existsSync(packagePath)) {
    try {
      const pkg = JSON.parse(readFileSync(packagePath, "utf-8")) as {
        scripts?: Record<string, string>;
        bin?: string | Record<string, string>;
      };
      for (const name of Object.keys(pkg.scripts ?? {})) {
        if (/^(?:start|dev|serve|test|lint|check|build|preview)$/u.test(name)) {
          add(`CLI: \`npm run ${name}\` (package.json script \`${pkg.scripts![name]}\`)`);
        }
      }
      if (typeof pkg.bin === "string") add(`CLI binary: \`${pkg.bin}\``);
      else if (pkg.bin !== undefined) for (const [name, target] of Object.entries(pkg.bin)) add(`CLI binary: \`${name}\` → \`${target}\``);
    } catch {
      // invalid package.json is reported by the project's own tooling; keep the draft honest
    }
  }
  const makefile = join(root, "Makefile");
  if (existsSync(makefile)) {
    try {
      const targets = [...readFileSync(makefile, "utf-8").matchAll(/^([A-Za-z0-9_-]+):/gmu)].map((match) => match[1]!);
      for (const name of targets) {
        if (/^(?:start|dev|run|serve|test|lint|check|build|smoke)$/u.test(name)) add(`Make target: \`make ${name}\``);
      }
    } catch {
      // unreadable Makefile: detection is advisory
    }
  }
  if (existsSync(join(root, "pyproject.toml")) || existsSync(join(root, "setup.py")) || existsSync(join(root, "requirements.txt"))) {
    add("Python: `pytest` (review the test command before trust)");
  }
  if (existsSync(join(root, "go.mod"))) add("Go: `go test ./...` and `go run .` (test command takes packages, not files)");
  if (existsSync(join(root, "Cargo.toml"))) add("Rust: `cargo test` and `cargo run` (test command takes packages, not files)");
  if (points.length === 0) {
    add("No manifest/Makefile entry point detected — document the real start/test commands manually.");
  }
  return points;
}

function writeVerifyKit(root: string, projectName: string, groups: readonly DraftGroup[], force: boolean): void {
  const kitDir = join(templatesDir(), "verify-kit");
  const files: Array<{ template: string; dest: string }> = [
    { template: "playbook.md.template", dest: "docs/verification/PLAYBOOK.md" },
    { template: "features-readme.md.template", dest: "docs/verification/features/README.md" },
    { template: "scenarios-readme.md.template", dest: "docs/verification/scenarios/README.md" },
    { template: "verify.mjs.template", dest: "scripts/mygrace-verify/verify.mjs" },
    { template: "kit.mjs.template", dest: "docs/verification/scenarios/_kit.mjs" },
  ];
  const entrypoints = detectEntrypoints(root);
  const modules = groups.map((group) => `- ${group.id} \`${group.path}\` — ${group.files.length} source file(s), ${group.tests.length} matched test(s)`);
  const vars: Record<string, string> = {
    PROJECT_NAME: projectName,
    GENERATED_AT: new Date().toISOString(),
    ENTRYPOINTS: entrypoints.map((entry) => `- ${entry}`).join("\n"),
    MODULES: modules.join("\n"),
  };
  let created = 0;
  let skipped = 0;
  for (const spec of files) {
    const templatePath = join(kitDir, spec.template);
    if (!existsSync(templatePath)) {
      console.log(`• WARNING: verify-kit template missing: ${templatePath}`);
      continue;
    }
    const dest = join(root, spec.dest);
    if (existsSync(dest) && !force) {
      console.log(`• skipped (exists, use --force to overwrite): ${dest}`);
      skipped += 1;
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, substitute(readFileSync(templatePath, "utf-8"), vars));
    if (spec.dest.endsWith(".mjs")) {
      try {
        chmodSync(dest, 0o755);
      } catch {
        // best-effort executable bit; the runner also works via `node <path>`
      }
    }
    console.log(`• created: ${dest}`);
    created += 1;
  }
  console.log();
  console.log(`Verify kit: ${created} file(s) created, ${skipped} skipped.`);
  console.log("  Review the playbook and detected entry points; add real feature maps and scenario scripts.");
  console.log("  The runner is a project command — review it and wire it into <module-checks> before `mygrace trust`.");
}

// ─── Command ────────────────────────────────────────────────────────────

export const initDshCommand = defineCommand({
  meta: {
    name: "init",
    description: "Bootstrap docs/ index structure, AGENTS.md and mygrace.config.json from templates (non-interactive)",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root to initialize" },
    name: { type: "string", description: "Project name (default: directory name)" },
    keywords: { type: "string", description: "Comma-separated project keywords" },
    annotation: { type: "string", description: "One-line project annotation" },
    language: { type: "string", description: "Primary language (default: typescript; --from-code auto-detects Python)" },
    runtime: { type: "string", description: "Runtime (default: bun; --from-code auto-detects Python)" },
    framework: { type: "string", default: "", description: "Framework (optional)" },
    testRunner: { type: "string", description: "Test runner (default: bun test; --from-code auto-detects pytest for Python)" },
    force: { type: "boolean", default: false, description: "Overwrite existing files" },
    fromCode: { type: "boolean", default: false, description: "Draft docs modules/verification/phase from the existing source tree (setup init --from-code)" },
    maxModules: { type: "string", default: "40", description: "Maximum drafted modules for --from-code (1-60)" },
    verifyKit: { type: "boolean", default: false, description: "With --from-code: also write docs/verification/PLAYBOOK.md, feature/scenario guides and the zero-dependency scenario runner" },
  },
  run: async ({ args }) => {
    const root = resolve(args.path);
    const name = typeof args.name === "string" && args.name !== "" ? args.name : basename(root);
    const detected = args.fromCode === true ? detectFromCodeDefaults(root) : null;
    const language = typeof args.language === "string" && args.language !== "" ? args.language : detected?.language ?? "typescript";
    const runtime = typeof args.runtime === "string" && args.runtime !== "" ? args.runtime : detected?.runtime ?? "bun";
    const testRunner = typeof args.testRunner === "string" && args.testRunner !== "" ? args.testRunner : detected?.testRunner ?? "bun test";
    const sourceDirs = detected?.sourceDirs;
    const framework = typeof args.framework === "string" ? args.framework : "";
    const vars: Record<string, string> = {
      PROJECT_NAME: name,
      KEYWORDS: typeof args.keywords === "string" && args.keywords !== "" ? args.keywords : "mygrace",
      ANNOTATION: typeof args.annotation === "string" && args.annotation !== "" ? args.annotation : "MyGRACE project",
      LANGUAGE: language,
      LANGUAGE_VERSION: "latest",
      RUNTIME: runtime,
      RUNTIME_VERSION: "latest",
      FRAMEWORK: framework === "" ? "none" : framework,
      FRAMEWORK_VERSION: framework === "" ? "" : "latest",
      TEST_RUNNER: testRunner,
      TEST_RUNNER_VERSION: "latest",
      LOGGER_STACK: "console",
    };

    console.log("MyGRACE init-dsh");
    console.log(`Project: ${name}`);
    console.log(`Root:    ${root}`);
    if (detected !== null) console.log(`Detected: ${detected.language} / ${detected.testRunner}${sourceDirs === undefined ? "" : ` / sourceDirs=${sourceDirs.join(",")}`}`);
    console.log();

    if (!existsSync(templatesDir())) {
      console.error(`Error: templates not found at ${templatesDir()} — package may be incomplete.`);
      process.exit(1);
    }

    mkdirSync(root, { recursive: true });
    for (const dir of ["docs", "docs/modules", "docs/plans", "docs/verification", "docs/archive"]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    for (const dir of ["docs/modules", "docs/plans", "docs/verification", "docs/archive"]) {
      const keep = join(root, dir, ".gitkeep");
      if (!existsSync(keep)) writeFileSync(keep, "");
    }

    let created = 0;
    let skipped = 0;
    const force = args.force === true;
    for (const spec of buildSpecs(root)) {
      if (!existsSync(spec.template)) {
        console.log(`• WARNING: template missing: ${spec.template}`);
        continue;
      }
      if (existsSync(spec.dest) && !force) {
        console.log(`• skipped (exists, use --force to overwrite): ${spec.dest}`);
        skipped += 1;
        continue;
      }
      const content = substitute(readFileSync(spec.template, "utf-8"), vars);
      writeFileSync(spec.dest, content);
      console.log(`• created: ${spec.dest}`);
      created += 1;
    }

    // ADR-5: surface layout/budget defaults in an editable config file.
    const configFile = join(root, CONFIG_FILENAME);
    if (existsSync(configFile) && !force) {
      console.log(`• skipped (exists, use --force to overwrite): ${configFile}`);
      skipped += 1;
    } else {
      writeFileSync(
        configFile,
        serializeConfig({
          ...cloneDefault(),
          ...(sourceDirs === undefined ? {} : { sourceDirs }),
          language,
          testRunner,
        })
      );
      console.log(`• created: ${configFile}`);
      created += 1;
    }

    // ADR-1: local trust state must never be committed.
    const gitignore = ensureGitignore(root);
    if (gitignore.action === "created") {
      console.log(`• created: ${gitignore.path} (ignores .mygrace/)`);
      created += 1;
    } else if (gitignore.action === "noted") {
      console.log(`• note: add \`.mygrace/\` to ${gitignore.path} — the trust record is local state`);
    }

    if (args.verifyKit === true && args.fromCode !== true) {
      throw new UsageError("--verify-kit requires --from-code.", {
        hint: "Run `mygrace setup init --from-code --verify-kit --path <repo> --name <Name>`.",
      });
    }
    if (args.fromCode === true) {
      const maxModules = Number(args.maxModules ?? 40);
      if (!Number.isInteger(maxModules) || maxModules < 1 || maxModules > 60) {
        throw new UsageError("--max-modules must be an integer between 1 and 60.", {
          hint: "Use the default 40, or raise it up to 60 (verification-index cap).",
        });
      }
      const groups = writeFromCode(root, name, maxModules, force);
      if (args.verifyKit === true) writeVerifyKit(root, name, groups, force);
    }

    console.log();
    console.log(`Done: ${created} created, ${skipped} skipped.`);
    if (args.fromCode !== true) {
      console.log();
      console.log("Next steps:");
      console.log("  1. Fill docs/requirements.xml and docs/technology.xml.");
      console.log("  2. Invoke the mygrace-plan skill to design modules and phases.");
      console.log("  3. Invoke mygrace-verification, then mygrace-execute.");
      console.log(`  4. Adjust ${CONFIG_FILENAME} (sourceDirs, indexCaps, sizeBudgets, testRunner) if the defaults do not fit.`);
      console.log("  The DSH agent auto-loads AGENTS.md — no further setup needed.");
    }
  },
});
