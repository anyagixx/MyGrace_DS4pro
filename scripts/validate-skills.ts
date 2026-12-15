#!/usr/bin/env bun
/**
 * MyGRACE skills truth check (Wave 20).
 *
 * Validates every source skill under skills/mygrace:
 *  - SKILL.md exists with frontmatter name (matching dir), description, whenToUse;
 *  - non-empty body with at least one heading;
 *  - unique names and catalog counts/names in AGENTS.md and README.md;
 *  - CLI command/flag references resolve against the live citty tree;
 *  - generated DSH bundle (packages/dsh-skill-mygrace), when present, has the
 *    same skill set and per-skill files.
 *
 * Usage:
 *   bun run scripts/validate-skills.ts [--root <repo>] [--json]
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  commandAcceptsFlag,
  extractCommandRefs,
  loadCommandTree,
  resolveCommand,
} from "./lib/docs-scan";

export interface SkillIssue {
  file: string;
  message: string;
}

export interface SkillValidationResult {
  root: string;
  skills: string[];
  issues: SkillIssue[];
}

interface Frontmatter {
  name?: string;
  description?: string;
  whenToUse?: string;
}

export function parseSkillFrontmatter(content: string): Frontmatter {
  const normalized = content.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---/);
  if (match === null) return {};
  const lines = match[1]!.split("\n");
  const get = (key: string): string | undefined => {
    const line = lines.find((candidate) => candidate.startsWith(`${key}:`));
    if (line === undefined) return undefined;
    return line.slice(key.length + 1).trim().replace(/^"|"$/g, "");
  };
  return { name: get("name"), description: get("description"), whenToUse: get("whenToUse") };
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function skillIdsFromDisk(root: string): string[] {
  const dir = join(root, "skills", "mygrace");
  if (!isDirectory(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => isDirectory(join(dir, entry)))
    .sort()
    .map((entry) => `mygrace-${entry.replace(/^grace-/, "")}`);
}

/** Validate skill structure, catalog claims, CLI references and generated bundle. */
export function validateSkills(rootInput: string): SkillValidationResult {
  const root = resolve(rootInput);
  const dir = join(root, "skills", "mygrace");
  const issues: SkillIssue[] = [];
  const skills: string[] = [];
  if (!isDirectory(dir)) {
    return { root, skills, issues: [{ file: "skills/mygrace", message: "skills source directory is missing" }] };
  }

  let tree: ReturnType<typeof loadCommandTree> | undefined;
  try {
    tree = loadCommandTree();
  } catch (error) {
    issues.push({ file: "src/grace.ts", message: `cannot load CLI command tree: ${error instanceof Error ? error.message : String(error)}` });
  }

  for (const entry of readdirSync(dir).filter((name) => isDirectory(join(dir, name))).sort()) {
    const skillFile = join(dir, entry, "SKILL.md");
    const rel = relative(root, skillFile);
    if (!existsSync(skillFile)) {
      issues.push({ file: rel, message: "SKILL.md is missing" });
      continue;
    }
    const content = readFileSync(skillFile, "utf-8").replace(/\r\n/g, "\n");
    const frontmatter = parseSkillFrontmatter(content);
    const expectedName = `mygrace-${entry.replace(/^grace-/, "")}`;
    skills.push(expectedName);
    if (frontmatter.name !== expectedName) {
      issues.push({ file: rel, message: `frontmatter name "${frontmatter.name ?? ""}" must be "${expectedName}"` });
    }
    if (frontmatter.description === undefined || frontmatter.description.length < 20) {
      issues.push({ file: rel, message: "frontmatter description must be present and non-trivial" });
    }
    if (frontmatter.whenToUse === undefined || frontmatter.whenToUse.trim() === "") {
      issues.push({ file: rel, message: "frontmatter whenToUse must be present" });
    }
    const body = content.replace(/^---\n[\s\S]*?\n---\n?/, "").trim();
    if (body === "") issues.push({ file: rel, message: "skill body is empty" });
    else if (!/^##\s+/mu.test(body)) issues.push({ file: rel, message: "skill body should have at least one ## heading" });

    if (tree !== undefined) {
      for (const ref of extractCommandRefs(content, rel)) {
        const command = resolveCommand(tree, ref.commandPath);
        if (command === undefined) {
          issues.push({ file: rel, message: `line ${ref.line}: unknown CLI command "mygrace ${ref.commandPath.join(" ")}"` });
          continue;
        }
        for (const flag of ref.flags) {
          if (!commandAcceptsFlag(command, flag)) {
            issues.push({ file: rel, message: `line ${ref.line}: unknown flag "--${flag}" for "mygrace ${command.path.join(" ")}"` });
          }
        }
      }
    }
  }

  const unique = new Set(skills);
  if (unique.size !== skills.length) issues.push({ file: "skills/mygrace", message: "duplicate skill names" });
  if (skills.length === 0) issues.push({ file: "skills/mygrace", message: "no skills found" });

  // Catalog claims: AGENTS.md and README.md counts + names.
  for (const catalog of ["AGENTS.md", "README.md"]) {
    const path = join(root, catalog);
    if (!existsSync(path)) continue;
    const content = readFileSync(path, "utf-8");
    const countMatch = content.match(/^## Skills \((\d+)[^)]*\)/mu);
    if (countMatch === null) {
      issues.push({ file: catalog, message: "missing '## Skills (N)' catalog heading" });
      continue;
    }
    const declared = Number(countMatch[1]);
    if (declared !== skills.length) {
      issues.push({ file: catalog, message: `catalog claims ${declared} skills, disk has ${skills.length}` });
    }
    for (const skill of skills) {
      if (!content.includes(`\`${skill}\``)) issues.push({ file: catalog, message: `skill "${skill}" is missing from the catalog table` });
    }
  }

  // Generated bundle (optional): same skill set and files.
  const bundle = join(root, "packages", "dsh-skill-mygrace");
  const bundleSkills = join(bundle, "assets", "skills");
  if (isDirectory(bundleSkills)) {
    const generated = readdirSync(bundleSkills).filter((entry) => isDirectory(join(bundleSkills, entry))).sort();
    for (const skill of skills) {
      if (!generated.includes(skill)) issues.push({ file: "packages/dsh-skill-mygrace", message: `generated bundle is missing "${skill}"` });
      else if (!existsSync(join(bundleSkills, skill, "SKILL.md"))) {
        issues.push({ file: `packages/dsh-skill-mygrace/assets/skills/${skill}/SKILL.md`, message: "generated SKILL.md is missing" });
      }
    }
    for (const extra of generated) {
      if (!skills.includes(extra)) issues.push({ file: "packages/dsh-skill-mygrace", message: `generated bundle has unexpected "${extra}"` });
    }
  }

  return { root, skills, issues };
}

function main(): void {
  const argv = process.argv.slice(2);
  let root = resolve(process.env.MYGRACE_VALIDATE_ROOT ?? join(import.meta.dirname, ".."));
  let json = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (arg === "--help" || arg === "-h") {
      console.log("Usage: bun run scripts/validate-skills.ts [--root <repo>] [--json]");
      process.exit(0);
    } else if (arg === "--json") json = true;
    else if (arg === "--root") {
      const value = argv[++index];
      if (value === undefined) {
        console.error("validate-skills: --root requires a path");
        process.exit(2);
      }
      root = resolve(value);
    } else {
      console.error(`validate-skills: unknown argument "${arg}"`);
      process.exit(2);
    }
  }
  const result = validateSkills(root);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.issues.length === 0) {
    console.log(`✓ Skills are true: ${result.skills.length} skills with valid frontmatter/catalog/CLI references/generated bundle.`);
  } else {
    console.error(`✗ Skills check failed (${result.issues.length} issue(s)):`);
    for (const issue of result.issues) console.error(`  [${issue.file}] ${issue.message}`);
  }
  process.exit(result.issues.length === 0 ? 0 : 1);
}

if (import.meta.main) main();
