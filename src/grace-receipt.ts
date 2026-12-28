#!/usr/bin/env bun
/**
 * MyGRACE — Evidence receipt (M-RECEIPT, Phase-13).
 *
 * A receipt is not a promise: it is a deterministic, machine-generated summary
 * assembled from real local state — the trust-free CI gate (lint/status/
 * coverage), trust-gated module checks (unless `--no-tests`), the mutation-proof
 * ledger classification and an explicit `notChecked` list. No model call, agent
 * memory, network request or new dependency is involved.
 *
 * Safety boundaries:
 *   - Tests are never run without a trust record / config opt-in / explicit
 *     `--allow-commands`; refusal is recorded (`TESTS_REFUSED`) and exits 2.
 *   - Raw stdout/stderr and environment variables are never stored. Each test
 *     result/check stores the command text, ok/duration/error summary and a
 *     SHA-256 digest of the captured output; secrets in output stay out.
 *   - `--out` must be a safe project-relative path contained inside the project
 *     (lexical check plus realpath containment of the nearest existing
 *     ancestor); violations are `RECEIPT_OUT_INVALID` (exit 2) before any test
 *     executes. The default file is `.mygrace/receipts/receipt-TIMESTAMP.json`
 *     (local, gitignored state) and is written atomically.
 *   - The receipt is evidence for a reader, not a signature or independent
 *     review; `HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED` is always listed.
 *
 * The concept is adapted (not code) from DeadInternetStudios/100x-engineer-skill
 * (MIT): a summary built from saved evidence, with a real section for what
 * nobody checked.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Assemble a deterministic receipt from actual lint/status/coverage, trust-gated
//            module checks, mutation-proof status and explicit not-checked items; no agent
//            memory, no AI narration, no raw output.
//   SCOPE: `mygrace receipt [--module] [--no-tests] [--out] [--allow-commands]
//          [--allow-unsafe-commands] [--path] [--format]`; reads gate/test/mutation state,
//          writes one confined JSON receipt (default .mygrace/receipts/receipt-TIMESTAMP.json).
//   DEPENDS: grace-ci, grace-test, grace-mutation, grace-config, grace-common, grace-errors, grace-paths, citty, node:fs/crypto/path
//   LINKS: docs/modules/M-RECEIPT.xml, docs/verification/V-M-RECEIPT.xml, docs/plans/Phase-13.xml
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   Receipt / ReceiptTests / ReceiptGate / ReceiptTestResult — stable receipt schema v1
//   buildReceipt()      — run trust-free gate + optional trust-gated tests + mutation status,
//                         return receipt plus exit code/findings/refusal error (writes nothing)
//   runReceipt()        — buildReceipt plus atomic, confined receipt file write
//   receiptCommand      — `mygrace receipt [--module] [--no-tests] [--out] [--allow-commands]
//                         [--allow-unsafe-commands] [--path] [--format]`
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   2026-12-29 (Phase-13, M-RECEIPT) — introduced the evidence receipt: gate (lint/status/
//   coverage), trust-gated module checks or refusal/--no-tests, mutation ledger status,
//   explicit notChecked gaps, confined atomic receipt file, text/JSON output.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { findProjectRoot } from "./grace-common";
import { loadConfig } from "./grace-config";
import { runCiGate } from "./grace-ci";
import type { CoverageReport } from "./grace-ci";
import { EXIT, MyGraceError, TrustError, createEnvelope, finding } from "./grace-errors";
import type { ExitCode, Finding } from "./grace-errors";
import { readMutationStatus } from "./grace-mutation";
import type { MutationStatusSummary } from "./grace-mutation";
import { assertEntityId, assertSafeRelativePath, isWithin, resolveWithin } from "./grace-paths";
import type { StatusSnapshot } from "./grace-status";
import {
  authorizeCommands,
  parseOutputFormat,
  planAllModules,
  resolveModuleIds,
  runCommandOutcome,
  runModulePlans,
  trustRefusalHint,
} from "./grace-test";
import type { CommandOutcome, ModuleTestResult, OutputFormat } from "./grace-test";

// START_BLOCK_CONSTANTS
/** Receipt schema version understood by this module. */
export const RECEIPT_VERSION = 1 as const;
/** Receipt document kind (helps a reader distinguish evidence from an envelope). */
export const RECEIPT_KIND = "mygrace-receipt" as const;
/** Default project-relative directory for receipt files (local, gitignored state). */
export const RECEIPT_DIR = ".mygrace/receipts";
/** Always-present limit: MyGRACE alone cannot provide human/dynamic/independent verification. */
export const RECEIPT_STATIC_LIMIT_CODE = "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED";
export const RECEIPT_STATIC_LIMIT_DETAIL =
  "This receipt is generated by MyGRACE only. No independent human review, penetration test, " +
  "dynamic verification, external adoption or other-OS verification was performed.";

const RECEIPT_STATIC_LIMIT: NotCheckedItem = {
  code: RECEIPT_STATIC_LIMIT_CODE,
  detail: RECEIPT_STATIC_LIMIT_DETAIL,
};
// END_BLOCK_CONSTANTS

// START_BLOCK_TYPES
export interface ReceiptOptions {
  /** Optional module id for the tests scope. */
  module?: string;
  /** Skip test execution and record TESTS_SKIPPED. */
  noTests?: boolean;
  /** Optional project-relative JSON output path. */
  out?: string;
  /** Explicit CLI-only per-invocation trust opt-in. */
  allowCommands?: boolean;
  /** Explicit per-invocation opt-in for deny-listed dangerous command patterns. */
  allowUnsafeCommands?: boolean;
}

export interface ReceiptAuthorizationTests {
  requested: boolean;
  executed: boolean;
  authorized: boolean;
  via?: "flag" | "config" | "trust";
  refusal?: string;
}

export interface ReceiptAuthorization {
  tests: ReceiptAuthorizationTests;
}

export interface ReceiptFindingsCounts {
  total: number;
  error: number;
  warning: number;
  info: number;
}

/** Trust-free gate summary: actual lint/status/coverage results, no raw output. */
export interface ReceiptGate {
  exitCode: ExitCode;
  findingsCounts: ReceiptFindingsCounts;
  /** Sorted unique finding codes observed in the gate. */
  findingCodes: string[];
  status: StatusSnapshot | null;
  coverage: CoverageReport;
}

export interface ReceiptErrorSummary {
  code: string;
  message: string;
}

/** One executed check: command text, result, duration, error summary and output digest only. */
export interface ReceiptCheckResult {
  index: number;
  command: string;
  ok: boolean;
  durationMs: number;
  outputSha256: string;
  error?: ReceiptErrorSummary;
}

/** One module's tests result (raw output omitted; SHA-256 of captured output stored). */
export interface ReceiptTestResult {
  module: string;
  ok: boolean;
  source: string | null;
  files: string[];
  commands: string[];
  checks: ReceiptCheckResult[];
  durationMs?: number;
  error?: ReceiptErrorSummary;
  outputSha256: string;
}

export interface ReceiptTests {
  requested: boolean;
  modules: number;
  passed: number;
  failed: number;
  refused: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  results: ReceiptTestResult[];
}

/** One thing this receipt did not check, stated explicitly instead of hidden. */
export interface NotCheckedItem {
  code: string;
  detail: string;
}

export interface ReceiptResult {
  exitCode: ExitCode;
  ok: boolean;
}

/** Receipt JSON document (version 1). Raw stdout/stderr and env are never included. */
export interface Receipt {
  version: typeof RECEIPT_VERSION;
  kind: typeof RECEIPT_KIND;
  generatedAt: string;
  mygraceVersion: string;
  root: string;
  /** Project-relative path where this receipt was/will be written. */
  path: string;
  result: ReceiptResult;
  authorization: ReceiptAuthorization;
  gate: ReceiptGate;
  tests: ReceiptTests;
  mutationProofs: MutationStatusSummary;
  notChecked: NotCheckedItem[];
}

export interface ReceiptBuildResult {
  receipt: Receipt;
  exitCode: ExitCode;
  /** Gate findings plus test findings, mutation-gap errors (tests mode) and refusals. */
  findings: Finding[];
  /** Set when the command is refused for trust/policy reasons (exit 2). */
  error?: MyGraceError;
}

export interface ReceiptRunResult extends ReceiptBuildResult {
  receiptPath: string;
}

interface ReceiptAssembly extends ReceiptBuildResult {
  /** Absolute target path (validated to be inside the project). */
  absolutePath: string;
}

interface ReceiptTarget {
  absolute: string;
  relative: string;
}

interface InternalState {
  findings: Finding[];
  mutationGap: boolean;
  testsAuthorized: boolean;
  testsRequested: boolean;
  batchFailed: number;
  batchRefused: number;
  refusalError?: MyGraceError;
  authorization: ReceiptAuthorizationTests;
  tests: ReceiptTests;
}
// END_BLOCK_TYPES

// START_BLOCK_PATHS
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function emptyTests(requested: boolean): ReceiptTests {
  return {
    requested,
    modules: 0,
    passed: 0,
    failed: 0,
    refused: 0,
    checksTotal: 0,
    checksPassed: 0,
    checksFailed: 0,
    results: [],
  };
}

/** Read the MyGRACE version from the package next to this module (fallback "unknown"). */
function readMygraceVersion(): string {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf-8"));
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      const version = (parsed as { version?: unknown }).version;
      if (typeof version === "string" && version.trim() !== "") return version;
    }
  } catch {
    // Missing/unreadable package.json keeps the receipt usable with an honest fallback.
  }
  return "unknown";
}

/** Project-relative, filesystem-safe timestamp used for the default receipt filename. */
function safeTimestamp(generatedAt: string): string {
  return generatedAt.replace(/[:.]/g, "-");
}

function receiptOutInvalidError(candidate: string, detail: string): MyGraceError {
  return new MyGraceError("RECEIPT_OUT_INVALID", `Refusing receipt --out path "${candidate}": ${detail}`, {
    exitCode: EXIT.USAGE,
    hint:
      "Pass a safe path relative to the project root (no absolute path, no '..' traversal, no NUL); " +
      "the default is .mygrace/receipts/receipt-TIMESTAMP.json.",
  });
}

/** Validate `--out` as a safe project-relative file path (no absolute, no `..`, no NUL). */
function canonicalReceiptOutPath(out: string): string {
  let safe: string;
  try {
    safe = assertSafeRelativePath(out, "receipt --out path");
  } catch (error) {
    throw receiptOutInvalidError(out, messageOf(error));
  }
  if (/[\\/]$/.test(safe)) {
    throw receiptOutInvalidError(out, "the path must name a file, not a directory.");
  }
  const segments = safe.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0) {
    throw receiptOutInvalidError(out, "the path must name a file inside the project.");
  }
  return segments.join("/");
}

/**
 * Prove the target's nearest existing ancestor resolves inside the project, so
 * a symlinked directory cannot redirect the receipt write outside the root.
 */
function assertReceiptTargetContained(projectRoot: string, absolute: string, candidate: string): void {
  let realRoot: string;
  try {
    realRoot = realpathSync(projectRoot);
  } catch {
    return; // a missing root is reported by the gate/config layer
  }
  let cursor = absolute;
  for (;;) {
    try {
      const real = realpathSync(cursor);
      if (!isWithin(realRoot, real)) {
        throw receiptOutInvalidError(candidate, "the path resolves outside the project through a symbolic link.");
      }
      return;
    } catch (error) {
      if (error instanceof MyGraceError) throw error;
      const parent = dirname(cursor);
      if (parent === cursor) return;
      cursor = parent;
    }
  }
}

function resolveReceiptTarget(projectRoot: string, out: string | undefined, generatedAt: string): ReceiptTarget {
  const safe =
    out === undefined
      ? `${RECEIPT_DIR}/receipt-${safeTimestamp(generatedAt)}.json`
      : canonicalReceiptOutPath(out);
  let absolute: string;
  try {
    absolute = resolveWithin(projectRoot, safe, "receipt path");
  } catch (error) {
    throw receiptOutInvalidError(out ?? safe, messageOf(error));
  }
  if (absolute === resolve(projectRoot)) {
    throw receiptOutInvalidError(out ?? safe, "the path must name a file inside the project.");
  }
  assertReceiptTargetContained(projectRoot, absolute, out ?? safe);
  const relativePath = relative(projectRoot, absolute).split(sep).join("/");
  if (relativePath === "" || relativePath.startsWith("../") || isAbsolute(relativePath)) {
    throw receiptOutInvalidError(out ?? safe, "the path escapes the project.");
  }
  return { absolute, relative: relativePath };
}
// END_BLOCK_PATHS

// START_BLOCK_RECEIPT
function summarizeGateFindings(findings: readonly Finding[]): { counts: ReceiptFindingsCounts; codes: string[] } {
  const counts: ReceiptFindingsCounts = { total: findings.length, error: 0, warning: 0, info: 0 };
  const codes = new Set<string>();
  for (const item of findings) {
    counts[item.severity] += 1;
    codes.add(item.code);
  }
  return { counts, codes: [...codes].sort() };
}

function mapTestResult(result: ModuleTestResult): ReceiptTestResult {
  const commands = result.commands ?? (result.command === undefined ? [] : [result.command]);
  const checks: ReceiptCheckResult[] = (result.checks ?? []).map((check) => ({
    index: check.index,
    command: check.command,
    ok: check.ok,
    durationMs: check.durationMs,
    // Hash the raw (uncompacted) stream when available, else the compact output; never store it.
    outputSha256: sha256Hex(check.rawOutput ?? check.output),
    ...(check.error === undefined ? {} : { error: { code: check.error.code, message: check.error.message } }),
  }));
  return {
    module: result.module,
    ok: result.ok,
    source: result.source ?? null,
    files: [...result.files],
    commands: [...commands],
    checks,
    ...(result.durationMs === undefined ? {} : { durationMs: result.durationMs }),
    ...(result.error === undefined
      ? {}
      : { error: { code: result.error.code, message: result.error.message } }),
    // Digest of the captured module output (compact form for multi-check modules); raw text is omitted.
    outputSha256: sha256Hex(result.output),
  };
}

/**
 * A mutation gap is an invalid ledger or a ledger whose declared proofs do not
 * all hold (stale/unproven/survived/error > 0). A missing/empty ledger has no
 * proofs to hold and is reported in `notChecked` instead (`MUTATION_PROOFS_NONE`).
 */
function mutationGapExists(summary: MutationStatusSummary): boolean {
  if (!summary.exists) return false;
  if (!summary.valid) return true;
  return summary.total > 0 && summary.hold !== summary.total;
}

function mutationGapFindings(summary: MutationStatusSummary): Finding[] {
  if (!summary.exists) return [];
  if (!summary.valid) {
    return [
      finding(
        "error",
        "MUTATION_LEDGER_INVALID",
        `Mutation-proof ledger is invalid: ${summary.errorMessage ?? "unknown ledger error"}`,
        {
          file: summary.file,
          hint: "Fix docs/verification/mutation-proofs.json; see `mygrace mutation status`.",
        }
      ),
    ];
  }
  if (summary.total === 0 || summary.hold === summary.total) return [];
  return [
    finding(
      "error",
      "MUTATION_PROOFS_NOT_HOLD",
      `Mutation proofs do not hold: ${summary.total} declared — hold ${summary.hold}, stale ${summary.stale}, ` +
        `unproven ${summary.unproven}, survived ${summary.survived}, error ${summary.error}.`,
      {
        file: summary.file,
        hint: "Run `mygrace mutation status` and `mygrace mutation run` (trust-gated) to re-establish red proofs.",
      }
    ),
  ];
}

function mutationNotChecked(summary: MutationStatusSummary): NotCheckedItem[] {
  if (!summary.valid) {
    return [
      {
        code: "MUTATION_LEDGER_INVALID",
        detail: `${summary.file} is invalid: ${summary.errorMessage ?? "unknown ledger error"}`,
      },
    ];
  }
  if (!summary.exists) {
    return [
      {
        code: "MUTATION_PROOFS_NONE",
        detail: `No mutation-proof ledger at ${summary.file} (no proofs declared).`,
      },
    ];
  }
  if (summary.total === 0) {
    return [{ code: "MUTATION_PROOFS_NONE", detail: `No mutation proofs declared in ${summary.file}.` }];
  }
  if (summary.hold === summary.total) return [];
  return [
    {
      code: "MUTATION_PROOFS_NOT_HOLD",
      detail:
        `${summary.file}: total ${summary.total}, hold ${summary.hold}, stale ${summary.stale}, ` +
        `unproven ${summary.unproven}, survived ${summary.survived}, error ${summary.error}`,
    },
  ];
}

const COVERAGE_GAP_FIELDS: ReadonlyArray<{ field: keyof CoverageReport; code: string }> = [
  { field: "withoutVerification", code: "COVERAGE_WITHOUT_VERIFICATION" },
  { field: "testFilesMissing", code: "COVERAGE_TEST_FILES_MISSING" },
  { field: "testFilesPlanned", code: "COVERAGE_TEST_FILES_PLANNED" },
  { field: "modulesWithoutTestFiles", code: "COVERAGE_MODULES_WITHOUT_TEST_FILES" },
  { field: "modulesWithPlannedTests", code: "COVERAGE_MODULES_WITH_PLANNED_TESTS" },
  { field: "modulesWithoutDeclaredCommand", code: "COVERAGE_MODULES_WITHOUT_DECLARED_COMMAND" },
];

function coverageNotChecked(coverage: CoverageReport): NotCheckedItem[] {
  const items: NotCheckedItem[] = [];
  for (const { field, code } of COVERAGE_GAP_FIELDS) {
    const list = coverage[field];
    if (Array.isArray(list) && list.length > 0) {
      items.push({ code, detail: `${String(field)}: ${list.join(", ")}` });
    }
  }
  return items;
}

function assembleReceipt(projectRootInput: string, options: ReceiptOptions = {}): ReceiptAssembly {
  const projectRoot = resolve(projectRootInput);
  const generatedAt = new Date().toISOString();

  // Validate every argument/path before any gate/test work: an unsafe --out or
  // malformed module id must not run commands or leave partial state.
  const target = resolveReceiptTarget(projectRoot, options.out, generatedAt);
  if (options.module !== undefined) assertEntityId("module", options.module);

  const gateResult = runCiGate(projectRoot, { tests: false });
  const gateSummary = summarizeGateFindings(gateResult.findings);
  const findings: Finding[] = [...gateResult.findings];

  const testsRequested = options.noTests !== true;
  let testsAuthorized = false;
  let authorization: ReceiptAuthorizationTests;
  let tests = emptyTests(testsRequested);
  let refusalError: MyGraceError | undefined;
  let batchFailed = 0;
  let batchRefused = 0;

  if (!testsRequested) {
    authorization = { requested: false, executed: false, authorized: false };
  } else {
    const config = loadConfig(projectRoot).config;
    const decision = authorizeCommands(projectRoot, config, options.allowCommands === true);
    testsAuthorized = decision.authorized;
    if (!decision.authorized) {
      const refusal = trustRefusalHint(projectRoot, decision);
      authorization = { requested: true, executed: false, authorized: false, refusal };
      findings.push(
        finding(
          "error",
          "UNTRUSTED_PROJECT",
          "Project-declared test commands were not executed: no valid trust record or opt-in.",
          {
            file: ".mygrace/trust.json",
            hint: "Review the commands with `mygrace trust --path .` (or pass --allow-commands), then re-run `mygrace receipt`.",
          }
        )
      );
      refusalError = new TrustError(projectRoot, "trust-gated verification tests (receipt)", {
        hint:
          `Review the commands in docs/verification/V-M-XXX.xml, then run \`mygrace trust --path ${projectRoot}\` ` +
          "or pass --allow-commands.",
      });
    } else {
      const modules = resolveModuleIds(projectRoot, options.module, undefined, "receipt");
      const plans = planAllModules(projectRoot, modules, config);
      const batch = runModulePlans(projectRoot, plans, decision, true, options.allowUnsafeCommands === true);
      findings.push(...batch.findings);
      batchFailed = batch.failed;
      batchRefused = batch.refused;
      authorization = {
        requested: true,
        executed: true,
        authorized: true,
        ...(decision.via === null ? {} : { via: decision.via }),
      };
      tests = {
        requested: true,
        modules: batch.results.length,
        passed: batch.results.filter((result) => result.ok).length,
        failed: batch.failed,
        refused: batch.refused,
        checksTotal: batch.checksTotal,
        checksPassed: batch.checksOk,
        checksFailed: batch.checksFailed,
        results: batch.results.map(mapTestResult),
      };
      if (batch.refused > 0) {
        refusalError = new MyGraceError(
          "COMMAND_REFUSED",
          `${batch.refused} module check(s) were refused before execution (policy or shell opt-in); nothing from those modules ran.`,
          {
            exitCode: EXIT.USAGE,
            hint:
              "Review the commands; pass --allow-commands for shell-style checks and " +
              "--allow-unsafe-commands only for intentional deny-listed commands.",
          }
        );
      }
    }
  }

  // Mutation ledger classification is read-only and never throws (invalid ledger is a finding).
  const mutationProofs = readMutationStatus(projectRoot);
  const mutationGap = testsRequested && testsAuthorized && mutationGapExists(mutationProofs);
  if (mutationGap) findings.push(...mutationGapFindings(mutationProofs));

  let exitCode: ExitCode;
  if (!testsRequested) {
    // Scenario: --no-tests is explicit read-only gate evidence; exit follows the gate exactly.
    exitCode = gateResult.exitCode;
  } else if (!testsAuthorized) {
    exitCode = EXIT.USAGE;
  } else if (batchRefused > 0) {
    exitCode = EXIT.USAGE;
  } else if (gateResult.exitCode !== EXIT.OK || batchFailed > 0 || mutationGap) {
    exitCode = EXIT.FINDINGS;
  } else {
    exitCode = EXIT.OK;
  }

  const notChecked: NotCheckedItem[] = [];
  if (!testsRequested) {
    notChecked.push({
      code: "TESTS_SKIPPED",
      detail: "Tests were not requested (--no-tests); module checks were not executed.",
    });
  } else if (!testsAuthorized) {
    notChecked.push({
      code: "TESTS_REFUSED",
      detail: `Tests were requested but not executed: ${authorization.refusal ?? "no valid trust record or opt-in"}`,
    });
  } else if (batchRefused > 0) {
    notChecked.push({
      code: "TESTS_REFUSED",
      detail: `${batchRefused} module check(s) were refused before execution (policy or shell opt-in); see tests.results.`,
    });
  }
  notChecked.push(...coverageNotChecked(gateResult.coverage));
  notChecked.push(...mutationNotChecked(mutationProofs));
  notChecked.push(RECEIPT_STATIC_LIMIT);

  const receipt: Receipt = {
    version: RECEIPT_VERSION,
    kind: RECEIPT_KIND,
    generatedAt,
    mygraceVersion: readMygraceVersion(),
    root: projectRoot,
    path: target.relative,
    result: { exitCode, ok: exitCode === EXIT.OK },
    authorization: { tests: authorization },
    gate: {
      exitCode: gateResult.exitCode,
      findingsCounts: gateSummary.counts,
      findingCodes: gateSummary.codes,
      status: gateResult.status,
      coverage: gateResult.coverage,
    },
    tests,
    mutationProofs,
    notChecked,
  };

  return {
    receipt,
    exitCode,
    findings,
    ...(refusalError === undefined ? {} : { error: refusalError }),
    absolutePath: target.absolute,
  };
}

/**
 * Assemble the receipt without writing anything or executing test commands
 * unless a valid trust record / config opt-in / explicit `allowCommands` is
 * present. Throws typed errors for invalid `--out` (`RECEIPT_OUT_INVALID`, exit
 * 2) or invalid module ids (exit 2); everything else is recorded in the receipt.
 */
export function buildReceipt(root: string, options: ReceiptOptions = {}): ReceiptBuildResult {
  const assembled = assembleReceipt(root, options);
  const { receipt, exitCode, findings, ...rest } = assembled;
  return { receipt, exitCode, findings, ...(rest.error === undefined ? {} : { error: rest.error }) };
}

/**
 * Build the receipt and write it atomically to the confined target path
 * (default `.mygrace/receipts/receipt-TIMESTAMP.json`, or `options.out`).
 * Write failures throw `RECEIPT_WRITE_FAILED` (exit 1); they never claim success.
 */
export function runReceipt(root: string, options: ReceiptOptions = {}): ReceiptRunResult {
  const assembled = assembleReceipt(root, options);
  const projectRoot = resolve(root);
  if (!isWithin(projectRoot, assembled.absolutePath)) {
    throw receiptOutInvalidError(assembled.receipt.path, "the resolved target escapes the project.");
  }
  const temporary = `${assembled.absolutePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    mkdirSync(dirname(assembled.absolutePath), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(assembled.receipt, null, 2)}\n`, "utf-8");
    renameSync(temporary, assembled.absolutePath);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // temp file was never created or is already gone
    }
    throw new MyGraceError("RECEIPT_WRITE_FAILED", `Cannot write receipt to ${assembled.receipt.path}: ${messageOf(error)}`, {
      exitCode: EXIT.FINDINGS,
      file: assembled.receipt.path,
      hint: "Check that the target directory is writable and --out names a file inside the project.",
    });
  }
  return {
    receipt: assembled.receipt,
    exitCode: assembled.exitCode,
    findings: assembled.findings,
    ...(assembled.error === undefined ? {} : { error: assembled.error }),
    receiptPath: assembled.receipt.path,
  };
}
// END_BLOCK_RECEIPT

// START_BLOCK_OUTPUT
interface ReceiptCommandData {
  receipt: Receipt;
  receiptPath: string;
}

function formatReceiptText(result: ReceiptRunResult): string {
  const receipt = result.receipt;
  const gateCounts = receipt.gate.findingsCounts;
  const coverage = receipt.gate.coverage;
  const tests = receipt.tests;
  const authorization = receipt.authorization.tests;
  const mutation = receipt.mutationProofs;

  const statusLabel =
    receipt.result.exitCode === EXIT.OK ? "PASS" : receipt.result.exitCode === EXIT.USAGE ? "REFUSED" : "FAIL";

  let testsLine: string;
  if (!tests.requested) testsLine = "not requested (--no-tests)";
  else if (!authorization.authorized) testsLine = "refused (not executed; no valid trust record or opt-in)";
  else
    testsLine =
      `${tests.modules} module(s): ${tests.passed} passed, ${tests.failed} failed, ${tests.refused} refused; ` +
      `checks ${tests.checksPassed} ok, ${tests.checksFailed} failed`;

  let mutationLine: string;
  if (!mutation.exists) mutationLine = `${mutation.file}: not found (no mutation proofs declared)`;
  else if (!mutation.valid) mutationLine = `${mutation.file}: invalid — ${mutation.errorMessage ?? "invalid ledger"}`;
  else if (mutation.total === 0) mutationLine = `${mutation.file}: no mutation proofs declared`;
  else
    mutationLine =
      `${mutation.file}: ${mutation.total} proof(s) — hold ${mutation.hold}, stale ${mutation.stale}, ` +
      `unproven ${mutation.unproven}, survived ${mutation.survived}, error ${mutation.error}`;

  const lines: string[] = [
    "MyGRACE receipt",
    "===============",
    `Project:  ${receipt.root}`,
    `Result:   ${statusLabel} (exit ${receipt.result.exitCode})`,
    `Gate:     ${gateCounts.error} errors, ${gateCounts.warning} warnings, ${gateCounts.info} info` +
      (receipt.gate.findingCodes.length > 0 ? ` — codes: ${receipt.gate.findingCodes.join(", ")}` : ""),
    `Coverage: ${coverage.withVerification}/${coverage.modules} modules covered; ` +
      `${coverage.testFilesDeclared} test files declared, ${coverage.testFilesPlanned.length} planned, ` +
      `${coverage.testFilesMissing.length} missing`,
    `Tests:    ${testsLine}`,
    `Mutation: ${mutationLine}`,
    "Not checked:",
  ];
  for (const item of receipt.notChecked) lines.push(`  - [${item.code}] ${item.detail}`);
  lines.push(`Receipt:  ${result.receiptPath}`);

  return `${lines.join("\n")}\n`;
}
// END_BLOCK_OUTPUT

// START_BLOCK_COMMAND
export const receiptCommand = defineCommand({
  meta: {
    name: "receipt",
    description:
      "Write a deterministic evidence receipt from the trust-free gate, trust-gated module checks and mutation ledger " +
      "(raw output omitted; --no-tests skips execution; default .mygrace/receipts/receipt-TIMESTAMP.json)",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
    module: { type: "string", description: "Limit the tests stage to one module id (e.g. M-AUTH)" },
    // Declared under its documented kebab-case name so help and doc validation
    // see `--no-tests`. citty also intercepts any `--no-<name>` token as a
    // negated boolean (`args.tests === false` at runtime), which `run` checks
    // alongside this flag so the documented CLI form works.
    "no-tests": {
      type: "boolean",
      default: false,
      description: "Skip trust-gated test execution and record TESTS_SKIPPED (gate-only receipt, exits gate.exitCode)",
    },
    out: {
      type: "string",
      description: "Project-relative receipt JSON path (default .mygrace/receipts/receipt-TIMESTAMP.json)",
    },
    allowCommands: {
      type: "boolean",
      default: false,
      description: "Explicitly allow project-declared commands for this run (trust opt-in; enables shell-style checks)",
    },
    allowUnsafeCommands: {
      type: "boolean",
      default: false,
      description: "One-off opt-in for deny-listed dangerous command patterns",
    },
  },
  run: async ({ args }) => {
    const format: OutputFormat = parseOutputFormat(args.format);
    await runCommandOutcome<ReceiptCommandData>(format, { command: "receipt" }, (): CommandOutcome<ReceiptCommandData> => {
      const root = findProjectRoot(typeof args.path === "string" ? args.path : ".");
      const rawArgs = args as unknown as { tests?: unknown; noTests?: unknown };
      const noTests = args["no-tests"] === true || rawArgs.tests === false || rawArgs.noTests === true;
      const result = runReceipt(root, {
        ...(typeof args.module === "string" ? { module: args.module } : {}),
        noTests,
        ...(typeof args.out === "string" ? { out: args.out } : {}),
        allowCommands: args.allowCommands === true,
        allowUnsafeCommands: args.allowUnsafeCommands === true,
      });

      const data: ReceiptCommandData = { receipt: result.receipt, receiptPath: result.receiptPath };
      const envelope = createEnvelope({
        data,
        findings: result.findings,
        ...(result.error === undefined ? {} : { error: result.error }),
        strict: true,
        meta: { command: "receipt", root },
      });
      // The receipt's own result.exitCode is authoritative (strict gate, test/policy
      // refusal and mutation-gap logic above); keep the envelope and file in lockstep.
      envelope.exitCode = result.exitCode;
      envelope.ok = result.exitCode === EXIT.OK;

      return { envelope, print: () => process.stdout.write(formatReceiptText(result)) };
    });
  },
});
// END_BLOCK_COMMAND
