// Pure guard policy (Phase 0 spike). Zero dependencies so the plugin can be
// loaded from a profile-installed package without a build step.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export const DEFAULT_SOURCE_DIRS = ["src", "lib", "apps", "packages"];
export const GUARD_MODES = ["off", "advisory", "strict"];
export const MODULE_MISSING_CODE = "MYGRACE_MODULE_MISSING";
export const GATE_STALE_CODE = "MYGRACE_GATE_STALE";
export const TRUST_REQUIRED_CODE = "MYGRACE_TRUST_REQUIRED";

function toPosix(value) {
  return value.split(sep).join("/");
}

/** Read sourceDirs from mygrace.config.json; default when absent/invalid. */
export function sourceDirsOf(root) {
  const file = resolve(root, "mygrace.config.json");
  if (!existsSync(file)) return [...DEFAULT_SOURCE_DIRS];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf-8"));
    if (Array.isArray(parsed.sourceDirs) && parsed.sourceDirs.every((item) => typeof item === "string")) {
      return parsed.sourceDirs.map((item) => item.replace(/^\.\//, "").replace(/\/+$/, "") || ".");
    }
  } catch {
    // Unreadable config: keep the default; lint will report the real problem.
  }
  return [...DEFAULT_SOURCE_DIRS];
}

/** Flat graph-index entries: M-xxx -> PATH (Phase 0; shards arrive in Wave 18). */
export function graphEntries(root) {
  const file = resolve(root, "docs", "graph-index.xml");
  if (!existsSync(file)) return null;
  const content = readFileSync(file, "utf-8").replace(/<!--[\s\S]*?-->/g, "");
  const entries = [];
  const re = /<(M-[A-Za-z0-9][A-Za-z0-9_-]*)\b[^>]*\bPATH="([^"]+)"/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    entries.push({ id: match[1], path: match[2].replace(/^\.\//, "").replace(/\/+$/, "") });
  }
  return entries;
}

function isInside(root, absolute) {
  const rel = relative(root, absolute);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Module whose PATH covers the file (exact file or directory prefix). */
export function moduleForFile(root, filePath, entries) {
  const absolute = isAbsolute(filePath) ? filePath : resolve(root, filePath);
  if (!isInside(root, absolute)) return null;
  const rel = toPosix(relative(root, absolute));
  for (const entry of entries) {
    if (entry.path === "" || entry.path === ".") return entry.id;
    if (rel === entry.path || rel.startsWith(`${entry.path}/`)) return entry.id;
  }
  return null;
}

/** Whether a project-relative path falls under configured sourceDirs. */
export function isSourcePath(root, filePath, sourceDirs) {
  const absolute = isAbsolute(filePath) ? filePath : resolve(root, filePath);
  if (!isInside(root, absolute)) return false;
  const rel = toPosix(relative(root, absolute));
  return sourceDirs.some((dir) => dir === "." || rel === dir || rel.startsWith(`${dir}/`));
}

function missingModuleReason(rel, root) {
  return (
    `MyGRACE guard: source file "${rel}" is not covered by any module PATH in docs/graph-index.xml. ` +
    `Add or open a module first (mygrace module new M-XXX / mygrace module open M-XXX), or map the tree with ` +
    `\`mygrace setup init --from-code --path "${root}"\`. Then edit the file.`
  );
}

/**
 * Decide one edit/write in a MyGRACE project.
 * @returns {{kind:'allow'|'warn'|'deny'|'bypass', code?:string, reason?:string, module?:string|null, root?:string}}
 */
export function evaluateEdit({ root, filePath, mode = "advisory", env = process.env }) {
  if (mode === "off") return { kind: "allow" };
  const entries = graphEntries(root);
  if (entries === null) return { kind: "allow" }; // not a MyGRACE project; never block foreign repos
  if (typeof filePath !== "string" || filePath.trim() === "") return { kind: "allow" };
  const absolute = isAbsolute(filePath) ? filePath : resolve(root, filePath);
  if (!isInside(root, absolute)) return { kind: "allow", module: null, root };
  const sourceDirs = sourceDirsOf(root);
  if (!isSourcePath(root, filePath, sourceDirs)) return { kind: "allow", module: null, root };
  const moduleId = moduleForFile(root, filePath, entries);
  if (moduleId !== null) return { kind: "allow", module: moduleId, root };
  if (env.MYGRACE_GUARD_BYPASS === "1") {
    return { kind: "bypass", code: MODULE_MISSING_CODE, reason: `bypassed: ${toPosix(relative(root, absolute))}`, root };
  }
  const rel = toPosix(relative(root, absolute));
  const reason = missingModuleReason(rel, root);
  return mode === "strict"
    ? { kind: "deny", code: MODULE_MISSING_CODE, reason, module: null, root }
    : { kind: "warn", code: MODULE_MISSING_CODE, reason, module: null, root };
}

/** Detect a git commit/push invocation; conservative and shell-agnostic. */
export function parseGitAction(command) {
  if (typeof command !== "string") return null;
  if (/(?:^|[;&|]\s*)git(?:\s+-C\s+\S+)?(?:\s+--[^\s]+)*\s+(commit|push)\b/.test(command)) {
    return /(?:^|[;&|]\s*)git(?:\s+-C\s+\S+)?(?:\s+--[^\s]+)*\s+push\b/.test(command) ? "push" : "commit";
  }
  return null;
}

/** Decide a bash command that might commit or push while the gate is stale. */
export function evaluateBash({ root, command, dirty, mode = "advisory", env = process.env }) {
  if (mode === "off") return { kind: "allow" };
  const action = parseGitAction(command);
  if (action === null) return { kind: "allow" };
  if (graphEntries(root) === null) return { kind: "allow" }; // foreign repo
  if (!dirty) return { kind: "allow", action };
  if (env.MYGRACE_GUARD_BYPASS === "1") return { kind: "bypass", action, code: GATE_STALE_CODE, reason: `bypassed: git ${action}` };
  if (action === "push") {
    const reason =
      "MyGRACE guard: git push is blocked while the project gate is stale. Run `mygrace ci`, " +
      "review any changed commands and record trust with `mygrace trust` (human only), then `mygrace verify`; " +
      "the guard never records trust automatically.";
    return mode === "strict"
      ? { kind: "deny", action, code: TRUST_REQUIRED_CODE, reason }
      : { kind: "warn", action, code: TRUST_REQUIRED_CODE, reason };
  }
  const reason =
    "MyGRACE guard: git commit is blocked because files changed since the last successful MyGRACE gate. " +
    "Run `mygrace lint --strict` and `mygrace ci` (they are trust-free), then commit.";
  return mode === "strict"
    ? { kind: "deny", action, code: GATE_STALE_CODE, reason }
    : { kind: "warn", action, code: GATE_STALE_CODE, reason };
}

/** Clear dirty state when a MyGRACE gate succeeded. */
export function isGateSuccess(toolName, command, isError) {
  if (isError) return false;
  if (["mcp__mygrace__ci", "mcp__mygrace__lint", "mcp__mygrace__verify", "mygrace_ci", "mygrace_lint", "mygrace_verify"].includes(toolName)) {
    return true;
  }
  return typeof command === "string" && /\bmygrace\s+(?:ci|lint\b[^;&|]*--strict|verify)\b/.test(command);
}
