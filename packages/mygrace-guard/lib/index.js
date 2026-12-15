// MyGRACE guard Host plugin (Phase 0 spike).
// Verified DSH 0.3.0-rc.2 extension points: systemPrompt.section(),
// tools.guard(), tools/result; see docs/adr/ADR-17.
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  evaluateBash,
  evaluateEdit,
  GUARD_MODES,
  isGateSuccess,
  graphEntries,
} from "./policy.js";

export const name = "mygrace-guard";
export const inject = ["tools", "systemPrompt", "workingDirectory"];

const PROMPT = `[MyGRACE] This repository is governed by MyGRACE.
Before editing source: run \`mygrace next\`/\`mygrace status\`; edit only files covered by a module PATH in docs/graph-index.xml (add/open a module first). After edits: \`mygrace lint --strict\`, then \`mygrace ci\`. Verification is trust-gated: never record trust yourself; ask the human to review changed commands and run \`mygrace trust\`. Use \`mygrace trace\`/\`mygrace show_module\` when unsure.`;

function filePathOf(exec) {
  const args = exec.arguments;
  if (args !== null && typeof args === "object" && typeof args.file_path === "string") return args.file_path;
  return undefined;
}

function commandOf(exec) {
  const args = exec.arguments;
  if (args !== null && typeof args === "object" && typeof args.command === "string") return args.command;
  return undefined;
}

function projectRoot(ctx, exec) {
  try {
    const session = exec.agent?.session;
    if (session === undefined) return process.cwd();
    return ctx.workingDirectory.get(session);
  } catch {
    return process.cwd();
  }
}

function logEvent(root, event) {
  try {
    const dir = join(root, ".mygrace");
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "audit.log"), `${JSON.stringify({ ts: new Date().toISOString(), ...event })}\n`);
  } catch {
    // Guard logging must never break the tool call.
  }
}

export function apply(ctx, config = {}) {
  const mode = GUARD_MODES.includes(config.mode) ? config.mode : "advisory";
  if (mode === "off") return;
  const states = new Map();

  const state = (exec) => {
    const key = exec.agent?.session?.id ?? "global";
    let current = states.get(key);
    if (current === undefined) {
      current = { dirty: false };
      states.set(key, current);
    }
    return current;
  };

  ctx.systemPrompt.section({
    name: "mygrace:guard",
    order: 390,
    text: PROMPT,
    retirement: "MyGRACE guard instructions no longer apply.",
  });

  ctx.tools.guard((exec) => {
    const root = projectRoot(ctx, exec);
    if (exec.name === "edit" || exec.name === "write") {
      const decision = evaluateEdit({ root, filePath: filePathOf(exec), mode });
      if (decision.kind === "bypass") {
        logEvent(root, { event: "guard_bypass", tool: exec.name, reason: decision.reason, code: decision.code });
        return undefined;
      }
      if (decision.kind === "warn") {
        logEvent(root, { event: "guard_warn", tool: exec.name, code: decision.code, reason: decision.reason });
        return undefined;
      }
      if (decision.kind === "deny") {
        logEvent(root, { event: "guard_deny", tool: exec.name, code: decision.code, reason: decision.reason });
        return { reason: decision.reason, info: { name: "MyGraceGuardError", code: decision.code } };
      }
      if (decision.module !== null) {
        logEvent(root, { event: "guard_edit", tool: exec.name, module: decision.module, file: filePathOf(exec) });
      }
      return undefined;
    }
    if (exec.name === "bash" || exec.name === "pwsh") {
      const decision = evaluateBash({ root, command: commandOf(exec), dirty: state(exec).dirty, mode });
      if (decision.kind === "bypass") {
        logEvent(root, { event: "guard_bypass", tool: exec.name, action: decision.action, code: decision.code });
        return undefined;
      }
      if (decision.kind === "deny") {
        logEvent(root, { event: "guard_deny", tool: exec.name, action: decision.action, code: decision.code });
        return { reason: decision.reason, info: { name: "MyGraceGuardError", code: decision.code } };
      }
    }
    return undefined;
  });

  ctx.on("tools/result", (exec, result) => {
    const root = projectRoot(ctx, exec);
    if (graphEntries(root) === null) return;
    const current = state(exec);
    if (exec.name === "edit" || exec.name === "write") {
      if (result.isError !== true) current.dirty = true;
      return;
    }
    if (isGateSuccess(exec.name, commandOf(exec), result.isError === true)) {
      if (current.dirty) logEvent(root, { event: "guard_gate_cleared", tool: exec.name });
      current.dirty = false;
    }
  });
}
