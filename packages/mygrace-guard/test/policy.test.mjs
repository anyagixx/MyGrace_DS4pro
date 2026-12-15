import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  evaluateBash,
  evaluateEdit,
  graphEntries,
  isGateSuccess,
  moduleForFile,
  parseGitAction,
  sourceDirsOf,
} from "../lib/policy.js";
import { apply, name, inject } from "../lib/index.js";

function project() {
  const root = mkdtempSync(join(tmpdir(), "mygrace-guard-"));
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "src", "auth"), { recursive: true });
  mkdirSync(join(root, "src", "new"), { recursive: true });
  writeFileSync(
    join(root, "docs", "graph-index.xml"),
    `<GraphIndex project="T" version="1.0.0">\n  <M-AUTH NAME="Auth" TYPE="CORE_LOGIC" STATUS="done" PATH="src/auth" DEPENDS="" VERIFICATION_REF="V-M-AUTH" />\n</GraphIndex>\n`
  );
  writeFileSync(join(root, "src", "auth", "index.js"), "export {};\n");
  writeFileSync(join(root, "src", "new", "untracked.js"), "export {};\n");
  return root;
}

test("sourceDirsOf reads config and falls back to defaults", () => {
  const root = project();
  try {
    assert.deepEqual(sourceDirsOf(root), ["src", "lib", "apps", "packages"]);
    writeFileSync(join(root, "mygrace.config.json"), JSON.stringify({ sourceDirs: ["app/"] }));
    assert.deepEqual(sourceDirsOf(root), ["app"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("graphEntries and moduleForFile resolve directory and file PATHs", () => {
  const root = project();
  try {
    const entries = graphEntries(root);
    assert.deepEqual(entries, [{ id: "M-AUTH", path: "src/auth" }]);
    assert.equal(moduleForFile(root, join(root, "src", "auth", "index.js"), entries), "M-AUTH");
    assert.equal(moduleForFile(root, join(root, "src", "auth", "new.js"), entries), "M-AUTH");
    assert.equal(moduleForFile(root, join(root, "src", "new", "untracked.js"), entries), null);
    assert.equal(moduleForFile(root, "/etc/passwd", entries), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("evaluateEdit: mapped allow, unmapped strict deny, advisory warn, bypass, docs allow", () => {
  const root = project();
  try {
    assert.equal(evaluateEdit({ root, filePath: "src/auth/index.js", mode: "strict" }).kind, "allow");
    const denied = evaluateEdit({ root, filePath: "src/new/untracked.js", mode: "strict" });
    assert.equal(denied.kind, "deny");
    assert.equal(denied.code, "MYGRACE_MODULE_MISSING");
    assert.match(denied.reason, /module new M-XXX/);
    assert.equal(evaluateEdit({ root, filePath: "src/new/untracked.js", mode: "advisory" }).kind, "warn");
    assert.equal(evaluateEdit({ root, filePath: "src/new/untracked.js", mode: "strict", env: { MYGRACE_GUARD_BYPASS: "1" } }).kind, "bypass");
    assert.equal(evaluateEdit({ root, filePath: "docs/requirements.xml", mode: "strict" }).kind, "allow");
    assert.equal(evaluateEdit({ root, filePath: "../outside.js", mode: "strict" }).kind, "allow");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("evaluateEdit never blocks a non-MyGRACE repository", () => {
  const root = mkdtempSync(join(tmpdir(), "mygrace-guard-foreign-"));
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    assert.equal(evaluateEdit({ root, filePath: "src/a.js", mode: "strict" }).kind, "allow");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("parseGitAction detects commit/push and ignores ordinary git commands", () => {
  assert.equal(parseGitAction("git commit -am 'x'"), "commit");
  assert.equal(parseGitAction("git -C /repo push origin main"), "push");
  assert.equal(parseGitAction("cd /repo && git push --force-with-lease"), "push");
  assert.equal(parseGitAction("git status"), null);
  assert.equal(parseGitAction("echo git commit"), null);
});

test("evaluateBash gates commit and push only when dirty; strict denies, advisory warns", () => {
  const root = project();
  try {
    assert.equal(evaluateBash({ root, command: "git commit -m x", dirty: false, mode: "strict" }).kind, "allow");
    const commit = evaluateBash({ root, command: "git commit -m x", dirty: true, mode: "strict" });
    assert.equal(commit.kind, "deny");
    assert.equal(commit.code, "MYGRACE_GATE_STALE");
    assert.match(commit.reason, /mygrace ci/);
    const push = evaluateBash({ root, command: "git push", dirty: true, mode: "strict" });
    assert.equal(push.kind, "deny");
    assert.equal(push.code, "MYGRACE_TRUST_REQUIRED");
    assert.match(push.reason, /never records trust automatically/);
    assert.equal(evaluateBash({ root, command: "git push", dirty: true, mode: "advisory" }).kind, "warn");
    assert.equal(evaluateBash({ root, command: "git push", dirty: true, mode: "strict", env: { MYGRACE_GUARD_BYPASS: "1" } }).kind, "bypass");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("isGateSuccess clears dirty only for successful MyGRACE gates", () => {
  assert.equal(isGateSuccess("mcp__mygrace__ci", undefined, false), true);
  assert.equal(isGateSuccess("mcp__mygrace__ci", undefined, true), false);
  assert.equal(isGateSuccess("bash", "mygrace lint --strict --path .", false), true);
  assert.equal(isGateSuccess("bash", "mygrace lint --path .", false), false);
});

test("apply registers prompt + guard and deny/allow paths work with a mock ctx", () => {
  const root = project();
  try {
    const sections = [];
    const handlers = {};
    let guardFn;
    const ctx = {
      systemPrompt: { section: (section) => sections.push(section) },
      tools: { guard: (fn) => { guardFn = fn; } },
      on: (event, fn) => { handlers[event] = fn; },
      workingDirectory: { get: () => root },
    };
    apply(ctx, { mode: "strict" });
    assert.equal(name, "mygrace-guard");
    assert.deepEqual(inject, ["tools", "systemPrompt", "workingDirectory"]);
    assert.equal(sections.length, 1);
    assert.match(sections[0].text, /\[MyGRACE\]/);
    const exec = (name, args) => ({ name, arguments: args, agent: { session: { id: "s1" } } });
    assert.equal(guardFn(exec("edit", { file_path: "src/new/untracked.js" })).info.code, "MYGRACE_MODULE_MISSING");
    assert.equal(guardFn(exec("edit", { file_path: "src/auth/index.js" })), undefined);
    handlers["tools/result"](exec("edit", { file_path: "src/auth/index.js" }), { isError: false });
    assert.equal(guardFn(exec("bash", { command: "git commit -m x" })).info.code, "MYGRACE_GATE_STALE");
    handlers["tools/result"](exec("mcp__mygrace__ci", {}), { isError: false });
    assert.equal(guardFn(exec("bash", { command: "git commit -m x" })), undefined);
    // Audit log records deny/edit/gate-clear events locally (M1/M3 inputs).
    const audit = readFileSync(join(root, ".mygrace", "audit.log"), "utf-8");
    assert.match(audit, /guard_deny/);
    assert.match(audit, /guard_edit/);
    assert.match(audit, /guard_gate_cleared/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
