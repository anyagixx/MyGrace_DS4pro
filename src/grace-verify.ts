#!/usr/bin/env bun
/**
 * MyGRACE — Verification loop command (`mygrace verify`).
 *
 * This is the agent-loop entry point: run the scoped checks for one module (or
 * every module in `docs/graph-index.xml`) and emit a compact digest. On real
 * failures the full output is written to `.mygrace/last-failures.md`; the file
 * is never created on success.
 *
 * Security/runtime contract (shared with `mygrace test`, see grace-test.ts):
 *   - commands come from the canonical verification file and never execute
 *     without a trust record / `allowCommands: true` / `--allow-commands`
 *     (ROADMAP ADR-1);
 *   - ids are validated against docs/ (ADR-4) and resolved through grace-paths;
 *   - `--format json` always emits the ADR-8 envelope and exits per ADR-3;
 *   - failures exit 1, usage/config/trust refusals exit 2, never a stack trace.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Agent-loop verification digest: scoped module runs, trust gate, failure artifact, JSON envelope.
//   SCOPE: Orchestration only; planning/execution/trust live in grace-test.ts.
//   DEPENDS: grace-test (plans, authorization, runner), grace-errors, grace-common, grace-config
//   LINKS: ROADMAP.md (ADR-1 trust model, ADR-3 exit codes, ADR-4 ids, ADR-8 JSON)
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   verifyCommand — `mygrace verify [--module M-X | --all] [--allow-commands] [--format json]`
//   writeFailureReport() — .mygrace/last-failures.md writer (failure path only)
// END_MODULE_MAP

import { defineCommand } from "citty";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { findProjectRoot } from "./grace-common";
import { createEnvelope, finding } from "./grace-errors";
import type { Finding } from "./grace-errors";
import { loadConfig } from "./grace-config";
import {
  authorizeCommands,
  formatPlannedCommands,
  parseOutputFormat,
  planAllModules,
  resolveModuleIds,
  runCommandOutcome,
  runModulePlans,
  runModulePlansConcurrent,
} from "./grace-test";
import type { CommandOutcome, ModuleTestResult } from "./grace-test";
import { computeImpact } from "./grace-impact";
import { EXIT, MyGraceError, TrustError, UsageError } from "./grace-errors";

/** Directory and file used to persist the last failing digest (project-relative). */
export const FAILURE_REPORT_DIR = ".mygrace";
export const FAILURE_REPORT_FILENAME = "last-failures.md";

/**
 * Write the failure digest. Called only when at least one module failed, so a
 * stale artifact can never be mistaken for a passing run.
 */
export function writeFailureReport(root: string, results: readonly ModuleTestResult[]): { path: string } | { error: string } {
  const failed = results.filter((result) => !result.ok && result.refused !== true);
  if (failed.length === 0) return { error: "not called: no test failures (refusals are not test failures)" };
  const commit = (() => {
    try {
      const result = spawnSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { encoding: "utf-8", timeout: 2000 });
      return result.status === 0 ? (result.stdout ?? "").trim() : "unknown";
    } catch {
      return "unknown";
    }
  })();
  const lines: string[] = [
    "# MyGRACE failure digest",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Commit: ${commit}`,
    "",
  ];
  for (const result of failed) {
    lines.push(`=== ${result.module} — FAILED ===`);
    if (result.commands !== undefined && result.commands.length > 1) {
      result.commands.forEach((command, index) => lines.push(`check-${index + 1}: ${command}`));
    } else if (result.command !== undefined) {
      lines.push(`command: ${result.command}`);
    }
    if (result.checks !== undefined) {
      for (const check of result.checks) {
        if (!check.ok) lines.push(`failed check-${check.index + 1}: ${check.command}`);
      }
    }
    if (result.files.length > 0) lines.push(`files: ${result.files.join(", ")}`);
    if (result.error !== undefined) lines.push(`error: [${result.error.code}] ${result.error.message}`);
    if (result.output) lines.push(result.output);
    lines.push("");
  }
  const path = join(root, FAILURE_REPORT_DIR, FAILURE_REPORT_FILENAME);
  try {
    mkdirSync(join(root, FAILURE_REPORT_DIR), { recursive: true });
    writeFileSync(path, `${lines.join("\n")}\n`);
    return { path };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export const verifyCommand = defineCommand({
  meta: {
    name: "verify",
    description:
      "Scoped module tests with a compact digest; refuses untrusted commands, writes .mygrace/last-failures.md on failure, exits 1 on failures (text or json)",
  },
  args: {
    module: { type: "string", description: "Module ID (e.g. M-AUTH); omit with --all or alone = all modules" },
    all: { type: "boolean", default: false, description: "Run every module in docs/graph-index.xml (default when --module is omitted)" },
    path: { type: "string", default: ".", description: "Project root" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
    allowCommands: {
      type: "boolean",
      default: false,
      description: "Execute project-declared commands for this run without a trust record (also enables shell-style commands; opt-in only)",
    },
    allowUnsafeCommands: {
      type: "boolean",
      default: false,
      description: "One-off opt-in for deny-listed dangerous command patterns (privilege escalation, network tools, destructive commands)",
    },
    requireMarkers: {
      type: "boolean",
      default: false,
      description: "Treat declared <required-log-markers> missing from captured output as errors (default: warning)",
    },
    changed: {
      type: "boolean",
      default: false,
      description: "Verify only modules affected by changed files (requires git or --files)",
    },
    base: { type: "string", default: "HEAD", description: "With --changed: git revision to diff against" },
    files: { type: "string", default: "", description: "With --changed: explicit comma/space-separated changed files (no git needed)" },
    concurrency: { type: "string", default: "1", description: "Parallel modules (1-8); checks inside a module stay sequential" },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    await runCommandOutcome<unknown>(format, { command: "verify" }, async (): Promise<CommandOutcome<unknown>> => {
      const root = findProjectRoot(args.path ?? ".");
      const config = loadConfig(root).config;
      if (args.changed === true && (args.module !== undefined || args.all === true)) {
        throw new UsageError("--changed cannot be combined with --module or --all.", {
          hint: "Use --changed alone (with --base/--files) to verify the impact set.",
        });
      }
      let modules: string[];
      if (args.changed === true) {
        const base = typeof args.base === "string" ? args.base : "HEAD";
        const files = typeof args.files === "string" ? args.files : "";
        const impact = computeImpact(root, {
          ...(files === "" ? {} : { files }),
          ...(base === "HEAD" || base === "" ? {} : { since: base }),
        });
        modules = impact.directModules;
        if (modules.length === 0) {
          throw new UsageError("--changed found no affected modules.", {
            hint: 'Pass --files a,b,c or a --base with real changes; "mygrace impact --changed" explains the scope.',
          });
        }
      } else {
        modules = resolveModuleIds(root, args.module, args.all, "verify");
      }
      const plans = planAllModules(root, modules, config);
      const concurrency = Number(args.concurrency ?? 1);
      if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
        throw new UsageError("--concurrency must be an integer between 1 and 8.", {
          hint: "Use 1 for sequential (default), or 2-8 for independent modules.",
        });
      }
      const authorization = authorizeCommands(root, config, args.allowCommands === true);
      const runnable = plans.filter((plan) => plan.status === "ready");
      const findings: Finding[] = [];

      if (!authorization.authorized && runnable.length > 0) {
        const commands = runnable.map((plan) => `${plan.module}: ${plan.command}`).join("; ");
        const trustError = new TrustError(root, commands, {
          hint:
            `Review the commands listed above in docs/verification/V-M-XXX.xml (canonical; docs/modules/*.xml is a deprecated fallback), ` +
            `then run \`mygrace trust --path ${root}\` or pass --allow-commands.`,
        });
        findings.push(...plans.filter((plan) => plan.status === "invalid").map((plan) => planFinding(plan.module, plan.error)));
        const lines = [
          "MyGRACE refused to run project commands (no trust).",
          ...formatPlannedCommands(plans),
          "",
          `reason: ${authorization.trust.reason}`,
          `mygrace: ${trustError.toLine()}`,
        ];
        const envelope = createEnvelope({
          data: {
            root,
            planned: runnable.map((plan) => ({ module: plan.module, command: plan.command, source: plan.source })),
            modules: plans.map((plan) => ({ module: plan.module, status: plan.status, command: plan.command })),
          },
          findings,
          error: trustError,
          meta: { command: "verify", root },
        });
        return { envelope, print: () => lines.forEach((line) => console.log(line)) };
      }

      const batch = concurrency > 1
        ? await runModulePlansConcurrent(root, plans, authorization, true, args.allowUnsafeCommands === true, concurrency)
        : runModulePlans(root, plans, authorization, true, args.allowUnsafeCommands === true);
      findings.push(...batch.findings);

      const markerFindings = batch.results.flatMap((result) => {
        if (result.missingMarkers === undefined || result.missingMarkers.length === 0) return [];
        return [
          finding(
            args.requireMarkers === true ? "error" : "warning",
            "REQUIRED_MARKER_MISSING",
            `${result.module}: required log marker(s) not observed: ${result.missingMarkers.join(", ")}`,
            {
              hint: "Emit the declared markers in test output, or update <required-log-markers>.",
            }
          ),
        ];
      });
      findings.push(...markerFindings);

      const failedResults = batch.results.filter((result) => !result.ok && result.refused !== true);
      const refusedResults = batch.results.filter((result) => result.refused === true);

      let reportNote = "";
      let reportPath: string | null = null;
      if (failedResults.length > 0) {
        const report = writeFailureReport(root, failedResults);
        if ("error" in report) {
          findings.push(
            finding("warning", "FAILURE_REPORT_UNWRITABLE", `Could not write .mygrace/${FAILURE_REPORT_FILENAME}: ${report.error}`, {
              hint: "Check that the project directory is writable.",
            })
          );
          reportNote = ` (failure report not written: ${report.error})`;
        } else {
          reportPath = `${FAILURE_REPORT_DIR}/${FAILURE_REPORT_FILENAME}`;
          reportNote = ` — see ${reportPath}`;
        }
      }

      const lines: string[] = [];
      for (const result of batch.results) {
        if (result.ok) continue;
        const refused = result.refused === true;
        lines.push(`=== ${result.module} — ${refused ? "REFUSED (policy)" : "FAILED"} ===`);
        if (result.commands !== undefined && result.commands.length > 1) {
          for (const command of result.commands) lines.push(`command: ${command}`);
        } else if (result.command !== undefined) {
          lines.push(`command: ${result.command}`);
        }
        if (result.error !== undefined) lines.push(`error: [${result.error.code}] ${result.error.message}`);
        if (result.checks !== undefined && result.checks.length > 0) {
          for (const check of result.checks) {
            lines.push(`  check-${check.index + 1}: ${check.ok ? "ok" : "FAILED"} — ${check.command}`);
          }
        }
        if (result.output) lines.push(result.output);
        lines.push("");
      }
      for (const marker of markerFindings) {
        lines.push(`${marker.severity === "error" ? "✗" : "⚠"} [${marker.code}] ${marker.message}`);
      }
      const summaryLine =
        batch.refused > 0
          ? `Verify: ${batch.checksOk} ok, ${batch.checksFailed} failed, ${batch.refused} refused${reportNote}`
          : batch.failed > 0
            ? `Verify: ${batch.checksOk} ok, ${batch.checksFailed} failed${reportNote}`
            : `Verify: ${batch.checksOk} ok`;
      lines.push(summaryLine);

      const refusalError =
        batch.refused > 0
          ? new MyGraceError(
              "COMMAND_REFUSED",
              `${batch.refused} module(s) were refused before execution (policy or shell opt-in); nothing from those modules ran.`,
              {
                exitCode: EXIT.USAGE,
                hint: "Review the commands; pass --allow-commands for shell-style checks and --allow-unsafe-commands only for intentional deny-listed commands.",
              }
            )
          : undefined;

      const envelope = createEnvelope({
        data: {
          root,
          modules: batch.results.map((result) => ({
            module: result.module,
            ok: result.ok,
            refused: result.refused === true,
            command: result.command ?? null,
            commands: result.commands ?? (result.command === undefined ? [] : [result.command]),
            checks: result.checks ?? [],
            source: result.source ?? null,
            files: result.files,
            ...(result.error === undefined ? {} : { error: result.error }),
          })),
          summary: { total: batch.results.length, failed: batch.failed, ok: batch.results.length - batch.failed - batch.refused },
          commands: { total: batch.checksTotal, failed: batch.checksFailed, ok: batch.checksOk, refused: batch.refused },
          authorization: { via: authorization.via, trusted: authorization.trust.trusted },
          failureReport: reportPath,
        },
        findings,
        ...(refusalError === undefined ? {} : { error: refusalError }),
        meta: { command: "verify", root },
      });
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
    });
  },
});

function planFinding(module: string, error: { code: string; message: string; hint?: string; file?: string } | undefined): Finding {
  return finding("error", error?.code ?? "INVALID_PLAN", `${module}: ${error?.message ?? "invalid plan"}`, {
    ...(error?.file === undefined ? {} : { file: error.file }),
    ...(error?.hint === undefined ? {} : { hint: error.hint }),
  });
}
