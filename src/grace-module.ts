#!/usr/bin/env bun
/**
 * MyGRACE Module Command
 *
 * Read-only navigation over the lazy-loading indexes:
 *   mygrace inspect module index              — show graph-index.xml
 *   mygrace inspect module find <query>       — search modules from the index
 *   mygrace inspect module show <id>          — show per-module file from docs/modules/
 *   mygrace inspect module list [--status=X]  — list modules with filters
 *   mygrace inspect phase index               — show plan-index.xml
 *   mygrace inspect phase show <name>         — show per-phase file from docs/plans/
 *   mygrace inspect verification index        — show verification-index.xml (with optional filters)
 *
 * Since v2 every id that reaches the filesystem is validated through
 * `grace-paths` (ADR-4: `..`, `/`, `\`, absolute and malformed ids are rejected)
 * and every index read goes through `readIndexFileSafe`, so malformed XML
 * becomes a readable typed error (exit 1) instead of a stack trace.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Expose index-first navigation commands (module/phase/verification) with validated ids and readable XML errors.
//   SCOPE: Reads docs indexes/entity files; prints text or JSON; no writes.
//   DEPENDS: grace-common, grace-paths, grace-errors, grace-xml
//   LINKS: ROADMAP.md (ADR-2, ADR-4); templates/
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   readIndexOrThrow()      — safe index read; throws typed XmlError on malformed XML
//   readIndexRawOrThrow()   — validate then return raw text (comments preserved for display)
//   moduleIndexCmd          — `module index`
//   moduleFindCmd           — `module find [query]` (flat + shard union)
//   moduleShardCmd          — `module shard [--group-by type|status|prefix] [--apply]` (dry-run default)
//   moduleShowCmd           — `module show <id>` (unique prefix resolution)
//   moduleListCmd           — `module list`
//   phaseIndexCmd/phaseShowCmd — `phase …`
//   verificationIndexCmd    — `verification index`
//   moduleCommand/phaseCommand/verificationCommand — citty groups
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   W1.1 — typed XML errors, id validation via grace-paths, structural
//          verification-ref resolution, JSON format validation.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  findProjectRoot,
  formatTable,
  readFileOrNull,
  readIndexFileSafe,
} from "./grace-common";
import { EXIT, MyGraceError, UsageError, XmlError, createEnvelope, printJson } from "./grace-errors";
import { assertEntityId, assertSafeRelativePath, entityPath, type EntityKind } from "./grace-paths";
import { tryLoadConfig } from "./grace-config";
import {
  applyShardPlan,
  buildShardPlan,
  loadGraphIndex,
  loadGraphIndexStrict,
} from "./grace-shard";
import { findElements, parseXml, textOf, tryParseXml } from "./grace-xml";
import type { IndexEntry } from "./grace-xml";

// ─── Safe index access ──────────────────────────────────────────────────

/** Read an index, surfacing malformed XML as a typed `XmlError` (guard prints one line, exit 1). */
function readIndexOrThrow(root: string, indexFile: string): IndexEntry[] {
  const result = readIndexFileSafe(join(root, "docs", indexFile));
  if (result.error !== undefined) throw result.error;
  return result.entries;
}

/** Validate an index (typed error on malformed XML), then return raw text for display. */
function readIndexRawOrThrow(root: string, indexFile: string): string {
  readIndexOrThrow(root, indexFile);
  const content = readFileOrNull(join(root, "docs", indexFile));
  if (content === null) {
    throw new UsageError(`Cannot read docs/${indexFile}.`, {
      hint: "Run `mygrace setup init` to create the index, or check its permissions.",
    });
  }
  return content;
}

/**
 * Shard-transparent module entries: flat root `<M-*>` plus every shard entry
 * (ADR-6). Strict: a broken shard layer throws a typed error instead of
 * silently returning a partial index.
 */
function loadGraphEntriesOrThrow(root: string): IndexEntry[] {
  return loadGraphIndexStrict(root).entries;
}

/**
 * Defensive check for ids printed from an index (ADR-4).
 *
 * `grace-xml` already restricts index tags to the documented grammar, but find/
 * list output is a trust boundary for other tools, so it is asserted here too.
 */
function assertIndexIds(entries: readonly IndexEntry[], kind: EntityKind, indexFile: string): void {
  for (const entry of entries) {
    try {
      assertEntityId(kind, entry.tag);
    } catch (error) {
      throw new MyGraceError(
        "INVALID_INDEX_ENTRY_ID",
        `docs/${indexFile} contains an invalid ${kind} id "${entry.tag}"`,
        {
          exitCode: EXIT.FINDINGS,
          file: `docs/${indexFile}`,
          hint: error instanceof MyGraceError ? error.message : "Fix the id in the index.",
        }
      );
    }
  }
}

function assertFormat(format: unknown): "text" | "json" {
  const value = String(format ?? "text");
  if (value !== "text" && value !== "json") {
    throw new UsageError(`Unknown --format "${value}".`, { hint: "Use --format text or --format json." });
  }
  return value;
}

// ─── Subcommand: module index ───────────────────────────────────────────

const moduleIndexCmd = defineCommand({
  meta: { name: "index", description: "Show graph-index.xml (lightweight module index, ≤100 lines)" },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
  },
  run: async ({ args }) => {
    const root = findProjectRoot(args.path);
    console.log(readIndexRawOrThrow(root, "graph-index.xml"));
    const loaded = loadGraphIndex(root);
    if (loaded.shards.length > 0) {
      console.log(`Shards (${loaded.shards.length}):`);
      for (const shard of loaded.shards) {
        const declared = Number.isFinite(shard.count) ? String(shard.count) : "?";
        const actual = loaded.entries.length;
        console.log(`  ${shard.href} — ${declared} declared module(s); ${actual} total entries in the union`);
      }
      console.log("Read modules transparently with `mygrace inspect module list` (flat + shard entries).");
    }
  },
});

// ─── Subcommand: module find ────────────────────────────────────────────

export const moduleFindCmd = defineCommand({
  meta: { name: "find", description: "Search modules by name, path, type, status, or dependency" },
  args: {
    query: { type: "positional", default: "", description: "Search query (empty = list all)" },
    path: { type: "string", default: ".", description: "Project root" },
    status: { type: "string", description: "Filter by status (pending/wip/done)" },
    type: { type: "string", description: "Filter by module type" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = assertFormat(args.format);
    const root = findProjectRoot(args.path);
    const entries = loadGraphEntriesOrThrow(root);
    assertIndexIds(entries, "module", "graph-index.xml");
    const query = (typeof args.query === "string" ? args.query : "").toLowerCase();

    const matches = entries.filter((entry) => {
      const searchable = Object.values(entry.attrs).join(" ").toLowerCase();
      const matchesQuery = !query || searchable.includes(query);
      const matchesStatus = !args.status || entry.attrs.STATUS === args.status;
      const matchesType = !args.type || entry.attrs.TYPE === args.type;
      return matchesQuery && matchesStatus && matchesType;
    });

    if (format === "json") {
      console.log(JSON.stringify(matches.map((match) => ({ id: match.tag, ...match.attrs })), null, 2));
      return;
    }

    if (matches.length === 0) {
      console.log("No modules found.");
      return;
    }

    console.log(`Found ${matches.length} module(s):\n`);
    for (const line of formatTable(
      ["ID", "NAME", "TYPE", "STATUS", "PATH"],
      matches.map((match) => [
        match.tag,
        match.attrs.NAME || "",
        match.attrs.TYPE || "",
        match.attrs.STATUS || "",
        match.attrs.PATH || "",
      ])
    )) {
      console.log(line);
    }
  },
});

// ─── Subcommand: module show ────────────────────────────────────────────

export const moduleShowCmd = defineCommand({
  meta: { name: "show", description: "Show per-module file from docs/modules/ (unique ID prefix allowed)" },
  args: {
    id: { type: "positional", description: "Module ID or unique ID prefix (e.g. M-AUTH, M-A)" },
    path: { type: "string", default: ".", description: "Project root" },
    withVerification: { type: "boolean", default: false, description: "Include verification file" },
  },
  run: async ({ args }) => {
    const root = findProjectRoot(args.path);
    const requested = assertEntityId("module", typeof args.id === "string" ? args.id : "");
    const entries = loadGraphEntriesOrThrow(root);
    assertIndexIds(entries, "module", "graph-index.xml");

    let moduleId = requested;
    const exact = entries.some((entry) => entry.tag === requested);
    if (!exact) {
      const prefixMatches = entries.filter((entry) => entry.tag.startsWith(requested));
      if (prefixMatches.length === 1) {
        const [resolved] = prefixMatches;
        if (resolved === undefined) {
          throw new UsageError(`Cannot resolve module prefix "${requested}".`);
        }
        moduleId = assertEntityId("module", resolved.tag);
      } else if (prefixMatches.length === 0) {
        console.error(`Error: docs/modules/${requested}.xml not found.`);
        console.error("Check docs/graph-index.xml for the correct module ID and path.");
        process.exit(1);
      } else {
        console.error(
          `Error: ambiguous module prefix "${requested}": ${prefixMatches.map((match) => match.tag).join(", ")}. Use the full ID.`
        );
        process.exit(1);
      }
    }

    const modulePath = entityPath(root, "module", moduleId);
    const content = readFileOrNull(modulePath);
    if (content === null) {
      console.error(`Error: docs/modules/${moduleId}.xml not found.`);
      console.error("Check docs/graph-index.xml for the correct module ID and path.");
      process.exit(1);
    }
    console.log(`=== ${moduleId} ===\n`);
    console.log(content);

    if (args.withVerification === true) {
      const parsed = tryParseXml(content, modulePath);
      if (!parsed.ok) {
        throw new XmlError(modulePath, parsed.issue.message, {
          ...(parsed.issue.line === undefined ? {} : { line: parsed.issue.line }),
          ...(parsed.issue.column === undefined ? {} : { column: parsed.issue.column }),
        });
      }
      const refs = findElements(parsed.document, (element) => element.tag === "verification-ref")
        .map((element) => textOf(element))
        .filter((ref) => ref !== "");
      for (const ref of refs) {
        let verId: string;
        try {
          verId = assertEntityId("verification", ref);
        } catch {
          console.error(`(Invalid verification-ref "${ref}" in docs/modules/${moduleId}.xml)`);
          continue;
        }
        console.log(`\n=== ${verId} ===\n`);
        const verContent = readFileOrNull(entityPath(root, "verification", verId));
        console.log(verContent === null ? `(Verification file ${verId}.xml not found)` : verContent);
      }
    }
  },
});

// ─── Subcommand: module list ────────────────────────────────────────────

export const moduleListCmd = defineCommand({
  meta: { name: "list", description: "List modules with optional status/type filter" },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    status: { type: "string", description: "Filter by status (pending/wip/done)" },
    type: { type: "string", description: "Filter by module type" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = assertFormat(args.format);
    const root = findProjectRoot(args.path);
    const entries = loadGraphEntriesOrThrow(root);
    assertIndexIds(entries, "module", "graph-index.xml");

    const filtered = entries.filter((entry) => {
      const matchesStatus = !args.status || entry.attrs.STATUS === args.status;
      const matchesType = !args.type || entry.attrs.TYPE === args.type;
      return matchesStatus && matchesType;
    });

    if (format === "json") {
      console.log(JSON.stringify(filtered.map((match) => ({ id: match.tag, ...match.attrs })), null, 2));
      return;
    }

    console.log(`Modules (${filtered.length}):\n`);
    for (const line of formatTable(
      ["ID", "NAME", "TYPE", "STATUS", "DEPENDS", "PATH"],
      filtered.map((match) => [
        match.tag,
        match.attrs.NAME || "",
        match.attrs.TYPE || "",
        match.attrs.STATUS || "",
        match.attrs.DEPENDS || "",
        match.attrs.PATH || "",
      ])
    )) {
      console.log(line);
    }
  },
});

// ─── Subcommand: phase index ────────────────────────────────────────────

const phaseIndexCmd = defineCommand({
  meta: { name: "index", description: "Show plan-index.xml (lightweight phase index, ≤50 lines)", hidden: true },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
  },
  run: async ({ args }) => {
    const root = findProjectRoot(args.path);
    const entries = readIndexOrThrow(root, "plan-index.xml");
    assertIndexIds(entries, "phase", "plan-index.xml");
    const indexPath = join(root, "docs", "plan-index.xml");
    const raw = readFileOrNull(indexPath);
    if (raw === null) throw new UsageError("Cannot read docs/plan-index.xml.");
    console.log(raw);
  },
});

// ─── Subcommand: phase show ─────────────────────────────────────────────

export const phaseShowCmd = defineCommand({
  meta: { name: "show", description: "Show per-phase file from docs/plans/", hidden: true },
  args: {
    name: { type: "positional", description: "Phase name (e.g. Phase-1)" },
    path: { type: "string", default: ".", description: "Project root" },
  },
  run: async ({ args }) => {
    const root = findProjectRoot(args.path);
    const phaseId = assertEntityId("phase", typeof args.name === "string" ? args.name : "");
    const phasePath = entityPath(root, "phase", phaseId);
    if (!existsSync(phasePath)) {
      console.error(`Error: docs/plans/${phaseId}.xml not found.`);
      process.exit(1);
    }
    console.log(readFileOrNull(phasePath));
  },
});

// ─── Subcommand: verification index ─────────────────────────────────────

const verificationIndexCmd = defineCommand({
  meta: {
    name: "index",
    description: "Show verification-index.xml (lightweight verification index, ≤80 lines); --priority/--format filters apply",
    hidden: true,
  },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    priority: { type: "string", description: "Filter by priority (high/medium/low)" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = assertFormat(args.format);
    const root = findProjectRoot(args.path);
    const entries = readIndexOrThrow(root, "verification-index.xml");
    assertIndexIds(entries, "verification", "verification-index.xml");
    const priority = typeof args.priority === "string" ? args.priority.toLowerCase() : undefined;

    // No filters: preserve the raw-file behavior (fastest, shows comments).
    if (priority === undefined && format === "text") {
      const raw = readFileOrNull(join(root, "docs", "verification-index.xml"));
      if (raw === null) throw new UsageError("Cannot read docs/verification-index.xml.");
      console.log(raw);
      return;
    }

    const filtered =
      priority === undefined
        ? entries
        : entries.filter((entry) => (entry.attrs.PRIORITY || entry.attrs.priority || "").toLowerCase() === priority);

    if (format === "json") {
      console.log(JSON.stringify(filtered.map((entry) => ({ id: entry.tag, ...entry.attrs })), null, 2));
      return;
    }

    for (const entry of filtered) {
      console.log(entry.raw.replace(/^\s+|\s+$/g, ""));
    }
  },
});

// ─── Subcommand: module shard (ADR-6) ───────────────────────────────────

export const moduleShardCmd = defineCommand({
  meta: {
    name: "shard",
    description:
      "Generate docs/modules/shard-<group>.xml index shards and rewrite docs/graph-index.xml (dry-run by default, --apply to write)",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    groupBy: { type: "string", default: "type", description: "Grouping strategy: type | status | prefix" },
    apply: { type: "boolean", default: false, description: "Write the plan (atomic writes + timestamped backup); default is dry-run" },
    dryRun: { type: "boolean", default: false, description: "Explicit dry run (default when --apply is absent)" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = assertFormat(args.format);
    if (args.apply === true && args.dryRun === true) {
      throw new UsageError("Use either --apply or --dry-run, not both.", {
        hint: "Dry-run is the default; pass --apply to write shards.",
      });
    }
    const root = findProjectRoot(args.path);
    const loadedConfig = tryLoadConfig(root);
    if (!loadedConfig.ok) throw loadedConfig.error;
    const plan = buildShardPlan(root, {
      groupBy: typeof args.groupBy === "string" ? args.groupBy : "type",
      config: loadedConfig.result.config,
    });
    if (plan.errors.length > 0) {
      throw new UsageError(`Cannot shard: ${plan.errors.join("; ")}`, {
        hint: "Run without --apply to inspect the plan; choose a coarser --group-by.",
      });
    }

    const dryRun = args.apply !== true;
    const result = dryRun ? null : applyShardPlan(plan);
    const actions = dryRun ? plan.actions : (result?.actions ?? []);
    const envelope = createEnvelope({
      data: {
        root,
        dryRun,
        groupBy: typeof args.groupBy === "string" ? args.groupBy : "type",
        moduleCount: plan.moduleCount,
        shards: plan.groups.map((group) => ({ href: group.href, group: group.key, count: group.count })),
        removals: plan.removals.map((file) => file.replace(`${root}/`, "")),
        changed: result?.changed ?? false,
        backupDir: result?.backupDir ?? null,
        actions,
      },
      meta: { command: "module shard", root },
    });

    if (format === "json") {
      printJson(envelope);
      process.exit(envelope.exitCode);
    }

    console.log(`MyGRACE module shard (group-by: ${envelope.data?.groupBy ?? "type"})`);
    console.log("==================");
    console.log(`Project: ${root}`);
    console.log(`Modules: ${plan.moduleCount} in ${plan.groups.length} shard(s)`);
    console.log("");
    for (const action of actions) console.log(`  • ${action}`);
    console.log("");
    if (dryRun) {
      console.log("Dry run — no files were written. Pass --apply to generate the shards.");
    } else if (result?.changed === false) {
      console.log("No changes — the project already matches this sharding plan (idempotent).");
    } else {
      console.log(`Sharding applied. Backup: ${result?.backupDir ?? "(none)"}`);
      console.log("Next: run `mygrace lint --path . --strict` to verify the sharded index.");
    }
    process.exit(envelope.exitCode);
  },
});

// ─── Scaffolds (v3.11.0): docs entities + indexes only ─────────────────

function templatePath(name: string): string {
  return join(import.meta.dirname, "..", "templates", name);
}

function renderTemplate(name: string, vars: Record<string, string>): string {
  const raw = readFileSync(templatePath(name), "utf-8");
  return raw.replace(/\$(\w+)/g, (_match, key: string) => vars[key] ?? "");
}

function insertBeforeClosing(content: string, closing: string, line: string): string {
  const index = content.lastIndexOf(closing);
  if (index === -1) throw new UsageError(`Cannot find ${closing}; restore the index from templates/.`);
  return `${content.slice(0, index)}${line}\n${content.slice(index)}`;
}

function writeValidated(path: string, content: string, file: string): void {
  validateXmlOrThrow(content, file);
  atomicRewrite(path, content);
}

function existingRelativeFile(root: string, value: string, label: string): string {
  const safe = assertSafeRelativePath(value, label).split("\\").join("/");
  if (!existsSync(join(root, safe))) throw new UsageError(`${label} "${safe}" does not exist; variant A creates docs only.`);
  return safe;
}

/** Suggested planned test path when --test is omitted (planning workflow; marked planned="true"). */
function plannedTestPathForSource(sourcePath: string): string {
  const base = sourcePath.split("/").pop() ?? "module";
  const stem = base.replace(/\.[^.]+$/u, "") || "module";
  return assertSafeRelativePath(`test/${stem}.test.ts`, "test file path").split("\\").join("/");
}

function plannedTestPathForModule(moduleId: string): string {
  return assertSafeRelativePath(`test/${moduleId.toLowerCase()}.test.ts`, "test file path").split("\\").join("/");
}

function moduleNewCommand(): unknown {
  return defineCommand({
    meta: { name: "new", description: "Create a module contract + verification entry and both index rows (docs only)" },
    args: {
      id: { type: "positional", description: "Module ID (e.g. M-AUTH)" },
      name: { type: "string", description: "Human-readable module name", required: true },
      type: { type: "string", default: "CORE_LOGIC", description: "Module TYPE" },
      path: { type: "string", description: "Existing source file (project-relative)", required: true },
      depends: { type: "string", default: "", description: "Comma-separated module dependencies" },
      phase: { type: "string", default: "", description: "Optional Phase-N to append a step to" },
      priority: { type: "string", default: "medium", description: "Verification priority" },
      test: { type: "string", description: "Test file (project-relative); omit to create a planned placeholder (planned=\"true\")" },
      command: { type: "string", description: "Check command (default: bun test <test>)" },
      root: { type: "string", default: ".", description: "Project root" },
      format: { type: "string", default: "text", description: "Output format: text or json" },
    },
    run: ({ args }) => {
      const root = findProjectRoot(args.root);
      const id = assertEntityId("module", typeof args.id === "string" ? args.id : "");
      const path = existingRelativeFile(root, typeof args.path === "string" ? args.path : "", "source path");
      const explicitTest = typeof args.test === "string" && args.test.trim() !== "" ? args.test : null;
      const plannedTest = explicitTest === null;
      const test = plannedTest ? plannedTestPathForSource(path) : existingRelativeFile(root, explicitTest ?? "", "test file");
      const phase = typeof args.phase === "string" && args.phase.trim() !== "" ? assertEntityId("phase", args.phase.trim()) : null;
      const graphPath = join(root, "docs", "graph-index.xml");
      const graph = readFileOrNull(graphPath);
      if (graph === null) throw new UsageError("docs/graph-index.xml not found.");
      if (new RegExp(`<${id}\\b`, "u").test(graph)) throw new UsageError(`${id} already exists in docs/graph-index.xml.`);
      const modulePath = entityPath(root, "module", id);
      if (existsSync(modulePath)) throw new UsageError(`docs/modules/${id}.xml already exists.`);
      const verificationPath = join(root, "docs", "verification", `V-${id}.xml`);
      if (existsSync(verificationPath)) throw new UsageError(`docs/verification/V-${id}.xml already exists.`);

      const purpose = `Contract for ${String(args.name)}.`;
      const moduleXml = renderTemplate("module/M-XXX.xml.template", {
        MODULE_ID: id,
        MODULE_NAME: String(args.name),
        MODULE_TYPE: String(args.type),
        MODULE_PURPOSE: purpose,
        MODULE_PATH: path,
        MODULE_DEPENDS: String(args.depends),
        VERIFICATION_REF: `V-${id}`,
      })
        .replace(/<CrossLink[^>]*>\s*/u, "")
        .replace(/M-XXX/g, id);
      const command = typeof args.command === "string" && args.command.trim() !== "" ? args.command : `bun test ${test}`;
      const verificationXml = renderTemplate("verification/V-M-XXX.xml.template", {
        MODULE_ID: id,
        PRIORITY: String(args.priority),
        TEST_FILE_PATH: test,
        VERIFICATION_COMMAND: command,
        SUCCESS_SCENARIO_DESCRIPTION: `${String(args.name)} works on the success path.`,
        FAILURE_SCENARIO_DESCRIPTION: `${String(args.name)} rejects invalid input with a coded error.`,
        MODULE_NAME: String(args.name),
        FUNCTION_NAME: "run",
        BLOCK_NAME: "VALIDATE",
      })
        .replace(/V-M-XXX/g, `V-${id}`)
        .replace(`<file>${test}</file>`, `<file${plannedTest ? ' planned="true"' : ""}>${test}</file>`);

      const nextGraph = insertBeforeClosing(
        graph,
        "</GraphIndex>",
        `  <${id} NAME="${String(args.name)}" TYPE="${String(args.type)}" STATUS="pending" PATH="${path}" DEPENDS="${String(args.depends)}" VERIFICATION_REF="V-${id}" />`
      );
      const verificationIndexPath = join(root, "docs", "verification-index.xml");
      const verificationIndex = readFileOrNull(verificationIndexPath);
      if (verificationIndex === null) throw new UsageError("docs/verification-index.xml not found.");
      const nextVerificationIndex = insertBeforeClosing(
        verificationIndex,
        "</VerificationIndex>",
        `  <V-${id} MODULE="${id}" PRIORITY="${String(args.priority)}" STATUS="pending" />`
      );

      let phaseWrite: { path: string; content: string; file: string } | null = null;
      let planWrite: { path: string; content: string; file: string } | null = null;
      let addedStep: number | null = null;
      if (phase !== null) {
        const phasePath = join(root, "docs", "plans", `${phase}.xml`);
        const phaseContent = readFileOrNull(phasePath);
        if (phaseContent === null) throw new UsageError(`docs/plans/${phase}.xml not found.`);
        const steps = [...phaseContent.matchAll(/<step-(\d+)\b/gu)].map((match) => Number(match[1]));
        const nextStep = (steps.length === 0 ? 0 : Math.max(...steps)) + 1;
        const nextPhase = phaseContent.replace(
          `</${phase}>`,
          `  <step-${nextStep} module="${id}" description="Implement ${String(args.name)}." status="pending" />\n</${phase}>`
        );
        validateXmlOrThrow(nextPhase, `docs/plans/${phase}.xml`);
        const planIndexPath = join(root, "docs", "plan-index.xml");
        const planIndex = readFileOrNull(planIndexPath);
        if (planIndex === null) throw new UsageError("docs/plan-index.xml not found.");
        const nextPlanIndex = planIndex.replace(
          new RegExp(`(<${phase}\\b[^>]*\\bsteps=")([^"]*)(")`, "u"),
          `$1${nextStep}$3`
        );
        validateXmlOrThrow(nextPlanIndex, "docs/plan-index.xml");
        phaseWrite = { path: phasePath, content: nextPhase, file: `docs/plans/${phase}.xml` };
        planWrite = { path: planIndexPath, content: nextPlanIndex, file: "docs/plan-index.xml" };
        addedStep = nextStep;
      }

      writeValidated(modulePath, moduleXml, `docs/modules/${id}.xml`);
      writeValidated(verificationPath, verificationXml, `docs/verification/V-${id}.xml`);
      writeValidated(graphPath, nextGraph, "docs/graph-index.xml");
      writeValidated(verificationIndexPath, nextVerificationIndex, "docs/verification-index.xml");
      if (phaseWrite !== null && planWrite !== null) {
        atomicRewrite(phaseWrite.path, phaseWrite.content);
        atomicRewrite(planWrite.path, planWrite.content);
      }

      const data = { root, id, module: `docs/modules/${id}.xml`, verification: `docs/verification/V-${id}.xml`, path, test, command, phase, ...(addedStep === null ? {} : { step: addedStep }) };
      if (String(args.format) === "json") console.log(JSON.stringify({ ok: true, exitCode: 0, data, findings: [], meta: { command: "module new", root } }, null, 2));
      else {
        console.log(`Created ${id}`);
        console.log(`  module:       docs/modules/${id}.xml`);
        console.log(`  verification: docs/verification/V-${id}.xml`);
        console.log(`  indexes:      docs/graph-index.xml, docs/verification-index.xml`);
        if (phase !== null) console.log(`  phase step:   ${phase} (step-${addedStep ?? "?"})`);
        console.log("Next: fill the contract purpose/annotations, implement the source, then `mygrace lint --strict`.");
      }
    },
  });
}

function phaseNewCommand(): unknown {
  return defineCommand({
    meta: { name: "new", description: "Create a phase plan and plan-index row (no steps; docs only)" },
    args: {
      id: { type: "positional", description: "Phase ID (e.g. Phase-2)" },
      name: { type: "string", description: "Phase name", required: true },
      description: { type: "string", default: "Describe the phase outcome and scope.", description: "Phase description" },
      root: { type: "string", default: ".", description: "Project root" },
      format: { type: "string", default: "text", description: "Output format: text or json" },
    },
    run: ({ args }) => {
      const root = findProjectRoot(args.root);
      const id = assertEntityId("phase", typeof args.id === "string" ? args.id : "");
      const phasePath = join(root, "docs", "plans", `${id}.xml`);
      if (existsSync(phasePath)) throw new UsageError(`docs/plans/${id}.xml already exists.`);
      const planIndexPath = join(root, "docs", "plan-index.xml");
      const planIndex = readFileOrNull(planIndexPath);
      if (planIndex === null) throw new UsageError("docs/plan-index.xml not found.");
      if (new RegExp(`<${id}\\b`, "u").test(planIndex)) throw new UsageError(`${id} already exists in docs/plan-index.xml.`);

      const description = String(args.description);
      const body = [
        `<!-- Phase plan. Target length: 50-200 lines. -->`,
        `<${id} name="${String(args.name)}" status="pending">`,
        `  <description>${description}</description>`,
        ``,
        `  <outcome>`,
        `    <item-1>Phase outcome: ${description}</item-1>`,
        `    <item-2>Every step is executed through mygrace-execute with its module contract.</item-2>`,
        `    <item-3>All declared module checks pass and the phase is closed with mygrace phase close ${id}.</item-3>`,
        `  </outcome>`,
        ``,
        `  <deliverables>`,
        `    <item-1>Modules and verification entities for this phase, recorded in the three indexes.</item-1>`,
        `    <item-2>Runbooks/API notes needed by operators, linked from module contracts.</item-2>`,
        `    <item-3>Evidence recorded from mygrace status and mygrace verify.</item-3>`,
        `  </deliverables>`,
        ``,
        `  <acceptance-gates>`,
        `    <item-1>mygrace lint --strict passes.</item-1>`,
        `    <item-2>mygrace ci passes; project commands are trusted only after review.</item-2>`,
        `    <item-3>mygrace phase close ${id} updates the phase and plan index atomically.</item-3>`,
        `  </acceptance-gates>`,
        ``,
        `  <risks>`,
        `    <item-1>Scope creep: keep each scope item tied to a module id.</item-1>`,
        `    <item-2>Unverified assumptions: resolve them in mygrace-grilling before adding steps.</item-2>`,
        `  </risks>`,
        ``,
        `  <notes>`,
        `    <note-1>Add steps with <step-1 module="M-XXX" description="..." status="pending" />.</note-1>`,
        `    <note-2>Keep this file within the 50-200 line phase budget.</note-2>`,
        `    <note-3>Do not create code in this file; contracts live in docs/modules/.</note-3>`,
        `    <note-4>Run mygrace lint --strict after editing.</note-4>`,
        `    <note-5>This scaffold intentionally contains no steps; add them from mygrace-plan.</note-5>`,
        `    <note-6>Use one step per module so a worker can execute without rereading the phase.</note-6>`,
        `    <note-7>Record operational consequences in the relevant module notes.</note-7>`,
        `    <note-8>Keep phase status and plan-index status in sync (lifecycle command).</note-8>`,
        `    <note-9>Every step names a module id that exists in docs/graph-index.xml.</note-9>`,
        `    <note-10>A step is done only after its module checks pass and evidence is recorded.</note-10>`,
        `    <note-11>Keep step descriptions actionable; link to the module contract instead of duplicating it.</note-11>`,
        `    <note-12>If a step grows beyond one module, split it into separate steps.</note-12>`,
        `    <note-13>Record deviations as module notes, not as hidden changes to this plan.</note-13>`,
        `    <note-14>Run mygrace impact after changing this phase to see affected modules.</note-14>`,
        `    <note-15>Keep the phase outcome measurable so close is evidence-based.</note-15>`,
        `    <note-16>Update requirements/technology links when scope changes.</note-16>`,
        `    <note-17>Do not archive the phase before all steps and indexes agree.</note-17>`,
        `    <note-18>Use mygrace next to choose the first executable step.</note-18>`,
        `    <note-19>If blocked, record the blocker in the step description and ask for a decision.</note-19>`,
        `    <note-20>Close only after mygrace ci passes on the final tree.</note-20>`,
        `  </notes>`,
        `</${id}>`,
        ``,
      ].join("\n");
      const nextPlanIndex = insertBeforeClosing(
        planIndex,
        "</PlanIndex>",
        `  <${id} name="${String(args.name)}" status="pending" steps="0" />`
      );
      mkdirSync(join(root, "docs", "plans"), { recursive: true });
      writeValidated(phasePath, body, `docs/plans/${id}.xml`);
      writeValidated(planIndexPath, nextPlanIndex, "docs/plan-index.xml");
      const data = { root, id, phase: `docs/plans/${id}.xml`, steps: 0 };
      if (String(args.format) === "json") console.log(JSON.stringify({ ok: true, exitCode: 0, data, findings: [], meta: { command: "phase new", root } }, null, 2));
      else {
        console.log(`Created ${id}`);
        console.log(`  phase: docs/plans/${id}.xml`);
        console.log("Next: add steps via mygrace-plan or module new --phase, then `mygrace lint --strict`.");
      }
    },
  });
}

function verificationScaffoldCommand(): unknown {
  return defineCommand({
    meta: { name: "scaffold", description: "Create docs/verification/V-M-XXX.xml and its index row for an existing module" },
    args: {
      id: { type: "positional", description: "Module ID (e.g. M-AUTH)" },
      test: { type: "string", description: "Test file (project-relative); omit to create a planned placeholder (planned=\"true\")" },
      command: { type: "string", description: "Check command (default: bun test <test>)" },
      priority: { type: "string", default: "medium", description: "Verification priority" },
      root: { type: "string", default: ".", description: "Project root" },
      format: { type: "string", default: "text", description: "Output format: text or json" },
    },
    run: ({ args }) => {
      const root = findProjectRoot(args.root);
      const id = assertEntityId("module", typeof args.id === "string" ? args.id : "");
      const graphPath = join(root, "docs", "graph-index.xml");
      const graph = readFileOrNull(graphPath);
      if (graph === null || !new RegExp(`<${id}\\b`, "u").test(graph)) throw new UsageError(`${id} is not in docs/graph-index.xml.`);
      const verificationPath = join(root, "docs", "verification", `V-${id}.xml`);
      if (existsSync(verificationPath)) throw new UsageError(`docs/verification/V-${id}.xml already exists.`);
      const explicitTest = typeof args.test === "string" && args.test.trim() !== "" ? args.test : null;
      const plannedTest = explicitTest === null;
      const test = plannedTest ? plannedTestPathForModule(id) : existingRelativeFile(root, explicitTest ?? "", "test file");
      const command = typeof args.command === "string" && args.command.trim() !== "" ? args.command : `bun test ${test}`;
      const content = renderTemplate("verification/V-M-XXX.xml.template", {
        MODULE_ID: id,
        PRIORITY: String(args.priority),
        TEST_FILE_PATH: test,
        VERIFICATION_COMMAND: command,
        SUCCESS_SCENARIO_DESCRIPTION: `${id} works on the success path.`,
        FAILURE_SCENARIO_DESCRIPTION: `${id} rejects invalid input with a coded error.`,
        MODULE_NAME: id,
        FUNCTION_NAME: "run",
        BLOCK_NAME: "VALIDATE",
      })
        .replace(/V-M-XXX/g, `V-${id}`)
        .replace(`<file>${test}</file>`, `<file${plannedTest ? ' planned="true"' : ""}>${test}</file>`);
      const verificationIndexPath = join(root, "docs", "verification-index.xml");
      const verificationIndex = readFileOrNull(verificationIndexPath);
      if (verificationIndex === null) throw new UsageError("docs/verification-index.xml not found.");
      const nextIndex = insertBeforeClosing(
        verificationIndex,
        "</VerificationIndex>",
        `  <V-${id} MODULE="${id}" PRIORITY="${String(args.priority)}" STATUS="pending" />`
      );
      writeValidated(verificationPath, content, `docs/verification/V-${id}.xml`);
      writeValidated(verificationIndexPath, nextIndex, "docs/verification-index.xml");
      const data = { root, id, verification: `docs/verification/V-${id}.xml`, test, command };
      if (String(args.format) === "json") console.log(JSON.stringify({ ok: true, exitCode: 0, data, findings: [], meta: { command: "verification scaffold", root } }, null, 2));
      else {
        console.log(`Created docs/verification/V-${id}.xml`);
        console.log("Review the command/scenarios, then run `mygrace trust` before executing it.");
      }
    },
  });
}

// ─── Lifecycle: module/phase open·close (v3.10.0) ─────────────────────

type LifecycleKind = "module" | "phase";
type LifecycleAction = "open" | "close";

function lifecycleStatus(kind: LifecycleKind, action: LifecycleAction): string {
  return action === "close" ? "done" : kind === "module" ? "wip" : "wip";
}

function replaceStatusAttribute(tagText: string, status: string): string {
  // Modules, graph/verification indexes and V-M files use uppercase STATUS;
  // phase files and plan-index use lowercase status. Replace the existing
  // attribute in place (preserving its spelling) instead of appending a second
  // case-variant attribute.
  if (/\bSTATUS="[^"]*"/u.test(tagText)) return tagText.replace(/\bSTATUS="[^"]*"/u, `STATUS="${status}"`);
  if (/\bstatus="[^"]*"/u.test(tagText)) return tagText.replace(/\bstatus="[^"]*"/u, `status="${status}"`);
  return tagText;
}

function hasStatusAttribute(tagText: string): boolean {
  return /\b(?:STATUS|status)="[^"]*"/u.test(tagText);
}

function setRootStatus(content: string, tag: string, status: string): string {
  const opening = new RegExp(`<${tag}\\b[^>]*>`, "u");
  const match = opening.exec(content);
  if (match === null) throw new UsageError(`Cannot find <${tag}> root in the entity file.`);
  const tagText = match[0];
  const next = hasStatusAttribute(tagText)
    ? replaceStatusAttribute(tagText, status)
    : tagText.replace(/>$/, ` STATUS="${status}">`);
  return content.slice(0, match.index) + next + content.slice(match.index + tagText.length);
}

function setIndexStatus(content: string, tag: string, status: string): string {
  const line = new RegExp(`<${tag}\\b[^>]*>`, "u");
  const match = line.exec(content);
  if (match === null) throw new UsageError(`Index entry ${tag} not found in the root index.`);
  const tagText = match[0];
  const next = hasStatusAttribute(tagText)
    ? replaceStatusAttribute(tagText, status)
    : tagText.replace(/\s*\/?>$/, (ending) => ` STATUS="${status}"${ending}`);
  return content.slice(0, match.index) + next + content.slice(match.index + tagText.length);
}

function atomicRewrite(path: string, content: string): void {
  const temp = `${path}.mygrace-tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temp, content, "utf-8");
  renameSync(temp, path);
}

function validateXmlOrThrow(content: string, file: string): void {
  parseXml(content, file);
}

/**
 * Update a module/phase status in the two entity files and the two indexes.
 *
 * Deliberately narrow: only STATUS is changed; contracts, scenarios, phase
 * steps and verification commands stay untouched. This removes the six-file
 * manual sync that produced drift in real projects.
 */
function runLifecycle(
  root: string,
  kind: LifecycleKind,
  action: LifecycleAction,
  id: string,
  format: string
): void {
  const status = lifecycleStatus(kind, action);
  const changes: Array<{ file: string; before: string; after: string }> = [];

  const entityId = assertEntityId(kind, id);
  const entityFile = entityPath(root, kind, entityId);
  const entityRel = `docs/${kind === "module" ? "modules" : "plans"}/${entityId}.xml`;
  const entityContent = readFileOrNull(entityFile);
  if (entityContent === null) throw new UsageError(`${entityRel} not found.`);
  const entityStatus = /<[^>]+\b(?:STATUS|status)="([^"]*)"/u.exec(entityContent)?.[1] ?? "(none)";
  const nextEntity = setRootStatus(entityContent, entityId, status);
  validateXmlOrThrow(nextEntity, entityRel);
  changes.push({ file: entityRel, before: entityStatus, after: status });

  const indexFile = kind === "module" ? "graph-index.xml" : "plan-index.xml";
  const indexPath = join(root, "docs", indexFile);
  const indexContent = readFileOrNull(indexPath);
  if (indexContent === null) throw new UsageError(`docs/${indexFile} not found.`);
  const nextIndex = setIndexStatus(indexContent, entityId, status);
  validateXmlOrThrow(nextIndex, `docs/${indexFile}`);
  changes.push({ file: `docs/${indexFile}`, before: "entry", after: status });

  if (kind === "module") {
    const verificationId = `V-${entityId}`;
    const verificationPath = join(root, "docs", "verification", `${verificationId}.xml`);
    const verificationContent = readFileOrNull(verificationPath);
    if (verificationContent === null) throw new UsageError(`docs/verification/${verificationId}.xml not found.`);
    const nextVerification = setRootStatus(verificationContent, verificationId, status);
    validateXmlOrThrow(nextVerification, `docs/verification/${verificationId}.xml`);
    changes.push({ file: `docs/verification/${verificationId}.xml`, before: "entry", after: status });

    const verificationIndexPath = join(root, "docs", "verification-index.xml");
    const verificationIndexContent = readFileOrNull(verificationIndexPath);
    if (verificationIndexContent === null) throw new UsageError("docs/verification-index.xml not found.");
    const nextVerificationIndex = setIndexStatus(verificationIndexContent, verificationId, status);
    validateXmlOrThrow(nextVerificationIndex, "docs/verification-index.xml");
    changes.push({ file: "docs/verification-index.xml", before: "entry", after: status });

    atomicRewrite(verificationPath, nextVerification);
    atomicRewrite(verificationIndexPath, nextVerificationIndex);
  }

  atomicRewrite(entityFile, nextEntity);
  atomicRewrite(indexPath, nextIndex);

  const payload = {
    root,
    kind,
    action,
    id: entityId,
    status,
    changes,
  };
  if (format === "json") {
    console.log(JSON.stringify({ ok: true, exitCode: 0, data: payload, findings: [], meta: { command: `${kind} ${action}`, root } }, null, 2));
    return;
  }
  console.log(`MyGRACE ${kind} ${action}`);
  console.log("=====================");
  for (const change of changes) console.log(`  ${change.file}: ${change.before} → ${change.after}`);
  console.log("");
  console.log("Next: run `mygrace lint --strict` (and `mygrace ci`) to confirm the indexes are consistent.");
}

export const moduleLifecycleCommand = defineCommand({
  meta: { name: "module", description: "Module lifecycle: new/open/close atomically across entity + indexes" },
  subCommands: {
    new: moduleNewCommand() as never,
    open: defineCommand({
      meta: { name: "open", description: "Set a module and its verification entry to STATUS=wip" },
      args: {
        id: { type: "positional", description: "Module ID (e.g. M-AUTH)" },
        path: { type: "string", default: ".", description: "Project root" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: ({ args }) => runLifecycle(findProjectRoot(args.path), "module", "open", typeof args.id === "string" ? args.id : "", assertFormat(args.format)),
    }),
    close: defineCommand({
      meta: { name: "close", description: "Set a module and its verification entry to STATUS=done" },
      args: {
        id: { type: "positional", description: "Module ID (e.g. M-AUTH)" },
        path: { type: "string", default: ".", description: "Project root" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: ({ args }) => runLifecycle(findProjectRoot(args.path), "module", "close", typeof args.id === "string" ? args.id : "", assertFormat(args.format)),
    }),
  },
});

// ─── Acceptance freeze (Wave 19, v4.12.0) ──────────────────────────────

const FREEZE_FILE = join("docs", "freeze.json");

function sha256File(path: string): string | null {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Hash requirements + verification entities (sorted) and optional decisions list. */
export function computeFreezeHashes(root: string): {
  requirementsSha256: string | null;
  verificationSha256: string | null;
  verificationFiles: number;
  decisionsSha256: string | null;
  reviewsSha256: string | null;
} {
  const requirements = sha256File(join(root, "docs", "requirements.xml"));
  const verificationDir = join(root, "docs", "verification");
  const files = existsSync(verificationDir)
    ? readdirSync(verificationDir).filter((name) => /^V-M-.*\.xml$/u.test(name)).sort()
    : [];
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file);
    hash.update("\0");
    hash.update(readFileSync(join(verificationDir, file)));
    hash.update("\0");
  }
  return {
    requirementsSha256: requirements,
    verificationSha256: files.length === 0 ? null : hash.digest("hex"),
    verificationFiles: files.length,
    decisionsSha256: null,
    reviewsSha256: null,
  };
}

export interface FreezeResult {
  code: number;
  lines: string[];
}

/** Write/check the phase acceptance freeze record (docs/freeze.json, committed). */
export function freezePhase(root: string, phaseId: string, options: { force?: boolean } = {}): FreezeResult {
  const id = assertEntityId("phase", phaseId);
  const phasePath = join(root, "docs", "plans", `${id}.xml`);
  if (!existsSync(phasePath)) {
    return { code: 2, lines: [`Phase file not found: docs/plans/${id}.xml`] };
  }
  const hashes = computeFreezeHashes(root);
  const decisionsPath = join(root, "docs", "decisions", `${id}.md`);
  const decisionsSha256 = sha256File(decisionsPath);
  const reviewsPath = join(root, "docs", "reviews", `${id}.md`);
  const reviewsSha256 = sha256File(reviewsPath);
  const record = {
    version: 1,
    phase: id,
    frozenAt: new Date().toISOString(),
    requirementsSha256: hashes.requirementsSha256,
    verificationSha256: hashes.verificationSha256,
    verificationFiles: hashes.verificationFiles,
    decisionsSha256,
    reviewsSha256,
  };
  const file = join(root, FREEZE_FILE);
  if (existsSync(file)) {
    let existing: { requirementsSha256?: string | null; verificationSha256?: string | null; decisionsSha256?: string | null; reviewsSha256?: string | null; phase?: string } | null = null;
    try {
      existing = JSON.parse(readFileSync(file, "utf-8")) as {
        requirementsSha256?: string | null;
        verificationSha256?: string | null;
        decisionsSha256?: string | null;
        reviewsSha256?: string | null;
        phase?: string;
      };
    } catch {
      existing = null;
    }
    if (existing !== null) {
      const same =
        existing.phase === record.phase &&
        existing.requirementsSha256 === record.requirementsSha256 &&
        existing.verificationSha256 === record.verificationSha256 &&
        existing.decisionsSha256 === record.decisionsSha256 &&
        existing.reviewsSha256 === record.reviewsSha256;
      if (same) return { code: 0, lines: [`Acceptance artifacts already frozen for ${id} (docs/freeze.json).`] };
      if (options.force !== true) {
        return {
          code: 1,
          lines: [
            `docs/freeze.json already exists for ${existing.phase ?? "another phase"} and acceptance artifacts changed.`,
            "Review the changes; re-run with --force to refreeze (record the reason in docs/decisions/).",
          ],
        };
      }
    }
  }
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  return {
    code: 0,
    lines: [
      `Frozen acceptance artifacts for ${id}:`,
      `  requirements: ${record.requirementsSha256 ?? "(missing)"}`,
      `  verification: ${record.verificationSha256 ?? "(missing)"} (${record.verificationFiles} file(s))`,
      `  decisions: ${record.decisionsSha256 ?? "not recorded (docs/decisions/" + id + ".md absent)"}`,
      `  reviews: ${record.reviewsSha256 ?? "not recorded (docs/reviews/" + id + ".md absent)"}`,
      `  record: docs/freeze.json`,
    ],
  };
}

export const phaseFreezeCommand = defineCommand({
  meta: {
    name: "freeze",
    description:
      "Freeze acceptance artifacts (requirements + verification files, optional docs/decisions/<Phase>.md) into committed docs/freeze.json; use --force to refreeze after review. Check drift with lint/ci --frozen.",
  },
  args: {
    id: { type: "positional", description: "Phase ID (e.g. Phase-1)" },
    path: { type: "string", default: ".", description: "Project root" },
    force: { type: "boolean", default: false, description: "Refreeze even if acceptance artifacts changed" },
  },
  run: ({ args }) => {
    const root = findProjectRoot(String(args.path ?? "."));
    const result = freezePhase(root, typeof args.id === "string" ? args.id : "", { force: args.force === true });
    for (const line of result.lines) console.log(line);
    if (result.code !== 0) process.exit(result.code);
  },
});

export const phaseLifecycleCommand = defineCommand({
  meta: { name: "phase", description: "Phase lifecycle: new/open/close/freeze across phase + plan index" },
  subCommands: {
    new: phaseNewCommand() as never,
    freeze: phaseFreezeCommand as never,
    open: defineCommand({
      meta: { name: "open", description: "Set a phase to STATUS=wip" },
      args: {
        id: { type: "positional", description: "Phase ID (e.g. Phase-1)" },
        path: { type: "string", default: ".", description: "Project root" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: ({ args }) => runLifecycle(findProjectRoot(args.path), "phase", "open", typeof args.id === "string" ? args.id : "", assertFormat(args.format)),
    }),
    close: defineCommand({
      meta: { name: "close", description: "Set a phase to STATUS=done" },
      args: {
        id: { type: "positional", description: "Phase ID (e.g. Phase-1)" },
        path: { type: "string", default: ".", description: "Project root" },
        format: { type: "string", default: "text", description: "Output format: text or json" },
      },
      run: ({ args }) => runLifecycle(findProjectRoot(args.path), "phase", "close", typeof args.id === "string" ? args.id : "", assertFormat(args.format)),
    }),
  },
});

// ─── Main module command with subcommands ───────────────────────────────

export const moduleCommand = defineCommand({
  meta: { name: "module", description: "Module and phase operations (index-based, lazy-loading)" },
  subCommands: {
    index: moduleIndexCmd,
    find: moduleFindCmd,
    show: moduleShowCmd,
    list: moduleListCmd,
    shard: moduleShardCmd,
    new: moduleNewCommand() as never,
  },
});

// ─── Exports ────────────────────────────────────────────────────────────

export const phaseCommand = defineCommand({
  meta: { name: "phase", description: "Phase operations (index-based)" },
  subCommands: {
    index: phaseIndexCmd,
    show: phaseShowCmd,
    new: phaseNewCommand() as never,
  },
});

export const verificationCommand = defineCommand({
  meta: { name: "verification", description: "Verification operations (index-based)" },
  subCommands: {
    index: verificationIndexCmd,
  },
});

export const verificationScaffoldGroup = defineCommand({
  meta: { name: "verification", description: "Verification authoring: scaffold a V-M-XXX file" },
  subCommands: {
    scaffold: verificationScaffoldCommand() as never,
  },
});
