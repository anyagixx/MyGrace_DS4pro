#!/usr/bin/env bun
/**
 * MyGRACE — Mutation-proof ledger (M-MUTATION, Phase-13).
 *
 * A check only counts as evidence when a declared single-edit mutation makes
 * it fail (a "red" proof). Proofs live in a tracked ledger
 * (`docs/verification/mutation-proofs.json`), carry hashes of the mutation spec
 * and of the covered files, and go stale when either changes.
 *
 * Safety boundaries:
 *   - Specs are repository data, never shell commands. They only point at a
 *     project-relative file and a literal find/replace; the module's existing
 *     trust-gated `<module-checks>` (via M-TEST) are the only commands executed.
 *   - Specs may not target command-declaring files (docs/modules,
 *     docs/verification, mygrace.config.json), so a mutation cannot introduce
 *     or rewrite commands.
 *   - Every proof runs in a fresh temp copy of the project (node_modules is
 *     symlinked, `.git`/`.mygrace`/build dirs are excluded). The original tree
 *     is never modified except for the ledger's proof result, written
 *     atomically. Temp copies are removed in `finally`.
 *   - `readMutationStatus` is read-only and never throws (receipts use it);
 *     `runMutationProofs` refuses without trust (exit 2) before any execution.
 *
 * The concept is adapted (not code) from DeadInternetStudios/100x-engineer-skill
 * (MIT): a proof is evidence for a reader, not a signature.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Mutation-proof ledger: validate declared single-edit mutation specs, classify recorded red
//            proofs by current spec/covers hashes, and run proofs in temp project copies through M-TEST's
//            trust-gated module checks.
//   SCOPE: docs/verification/mutation-proofs.json read/write, temp project copy, hash comparison,
//          `mygrace mutation status|run`; never edits original source files; never builds shell commands.
//   DEPENDS: grace-errors, grace-paths, grace-common, grace-config, grace-test, citty, node:fs/crypto/os/path
//   LINKS: docs/modules/M-MUTATION.xml, docs/verification/V-M-MUTATION.xml, ROADMAP ADR-1/ADR-3/ADR-4/ADR-8
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   MUTATION_LEDGER_RELATIVE — tracked docs/verification/mutation-proofs.json path
//   MutationProofSpec/Entry/Result/Ledger — ledger schema v1 types
//   MutationStatusSummary    — file/exists/valid/total + hold/stale/unproven/survived/error counts
//   readMutationStatus()     — read-only classification; never executes, never throws
//   runMutationProofs()      — trust-gated runner in temp copies; updates ledger atomically; returns exit code
//   mutationStatusCommand    — `mygrace mutation status [--path] [--format]`
//   mutationRunCommand       — `mygrace mutation run [--id] [--allow-commands] [--allow-unsafe-commands]`
//   mutationCommand          — `mygrace mutation` group
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   2026-12-29 (Phase-13, M-MUTATION) — introduced the mutation-proof ledger:
//   schema validation, spec/covers hashing, read-only status classification,
//   temp-copy mutation runner over trust-gated M-TEST checks, atomic ledger
//   updates, and the mutation status/run CLI commands.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findProjectRoot } from "./grace-common";
import { loadConfig } from "./grace-config";
import { EXIT, MyGraceError, createEnvelope, finding, isMyGraceError } from "./grace-errors";
import type { ExitCode, Finding } from "./grace-errors";
import { assertEntityId, assertSafeRelativePath, isWithin } from "./grace-paths";
import {
  authorizeCommands,
  parseOutputFormat,
  runCommandOutcome,
  runModuleTests,
  trustRefusalHint,
} from "./grace-test";
import type { CommandOutcome, ModuleTestResult } from "./grace-test";

// START_BLOCK_CONSTANTS
/** Tracked ledger path, relative to the project root. */
export const MUTATION_LEDGER_RELATIVE = "docs/verification/mutation-proofs.json";
/** Ledger schema version understood by this module. */
export const MUTATION_LEDGER_VERSION = 1;
/** Proof id grammar: lowercase kebab-case, 2-64 characters. */
export const MUTATION_PROOF_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;

const TEMP_PREFIX = "mygrace-mutation-";

/** Directory names never copied into a mutation temp project. */
const EXCLUDED_COPY_DIRS = new Set([".git", ".mygrace", "node_modules", "dist", "coverage"]);

/** Names at the project root that declare executable checks (never mutation targets). */
const COMMAND_SOURCE_FILES = new Set(["mygrace.config.json"]);

/** Files/directories whose mutations could introduce commands (never mutation targets). */
const COMMAND_SOURCE_SEGMENTS = new Set(["docs/modules", "docs/verification"]);

/** Maximum characters kept from the first line of an error message. */
const MAX_ERROR_CHARS = 200;
// END_BLOCK_CONSTANTS

// START_BLOCK_TYPES
export type MutationProofStatus = "red" | "survived" | "error";

/** One declared mutation: repository data, never a shell command. */
export interface MutationProofSpec {
  id: string;
  module: string;
  file: string;
  find: string;
  replace: string;
  covers?: string[];
}

/** Last recorded proof run for a spec. */
export interface MutationProofResult {
  status: MutationProofStatus;
  exitCode: number | null;
  commands?: string[];
  observedAt?: string;
  specHash?: string;
  coversHash?: string;
  durationMs?: number;
  error?: string;
}

/** A ledger entry: the spec plus its optional recorded proof. */
export interface MutationProofEntry extends MutationProofSpec {
  proof?: MutationProofResult;
}

export interface MutationLedger {
  version: typeof MUTATION_LEDGER_VERSION;
  proofs: MutationProofEntry[];
}

/** Classification of one ledger entry against the current tree. */
export type MutationProofCategory = "hold" | "stale" | "unproven" | "survived" | "error";

/** Read-only status summary consumed by `mutation status` and receipts. */
export interface MutationStatusSummary {
  file: string;
  exists: boolean;
  valid: boolean;
  total: number;
  hold: number;
  stale: number;
  unproven: number;
  survived: number;
  error: number;
  errorMessage?: string;
}

/** One proof execution result returned by {@link runMutationProofs}. */
export interface MutationRunResult {
  id: string;
  module: string;
  file: string;
  status: MutationProofStatus;
  exitCode: number | null;
  commands: string[];
  observedAt: string;
  specHash: string;
  coversHash: string;
  durationMs: number;
  error?: string;
}

export interface RunMutationProofsOptions {
  id?: string;
  allowCommands?: boolean;
  allowUnsafeCommands?: boolean;
}

export interface MutationRunOutcome {
  exitCode: ExitCode;
  findings: Finding[];
  results: MutationRunResult[];
  summary: MutationStatusSummary;
}

interface ClassifiedMutationProof {
  entry: MutationProofEntry;
  category: MutationProofCategory;
  specHash: string;
  coversHash: string;
}

interface MutationTarget {
  absolutePath: string;
  content: string;
  index: number;
}
// END_BLOCK_TYPES

// START_BLOCK_ERRORS
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstLineMax(value: string, max = MAX_ERROR_CHARS): string {
  const line = value.split(/\r?\n/).map((part) => part.trim()).find((part) => part !== "") ?? "";
  return line.length <= max ? line : line.slice(0, max);
}

function invalidLedgerError(message: string, hint?: string): MyGraceError {
  return new MyGraceError("MUTATION_LEDGER_INVALID", message, {
    exitCode: EXIT.USAGE,
    file: MUTATION_LEDGER_RELATIVE,
    ...(hint === undefined ? {} : { hint }),
  });
}

function invalidSpecError(proofId: string, message: string): MyGraceError {
  return new MyGraceError("MUTATION_SPEC_INVALID", `Mutation proof "${proofId}": ${message}`, {
    exitCode: EXIT.USAGE,
    file: MUTATION_LEDGER_RELATIVE,
    hint:
      "Fix the proof spec in docs/verification/mutation-proofs.json: file/covers must be safe " +
      "project-relative paths, module must be a module id, and find must occur exactly once in the target file.",
  });
}

function notFoundError(id: string): MyGraceError {
  return new MyGraceError("MUTATION_NOT_FOUND", `No mutation proof with id "${id}" in ${MUTATION_LEDGER_RELATIVE}.`, {
    exitCode: EXIT.USAGE,
    file: MUTATION_LEDGER_RELATIVE,
    hint: "Run `mygrace mutation status` to list declared proof ids, or add the proof to the ledger.",
  });
}
// END_BLOCK_ERRORS

// START_BLOCK_PATHS
function canonicalPathSegments(value: string): string[] {
  return value.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
}

function canonicalRelativePath(value: string): string {
  return canonicalPathSegments(value).join("/");
}

function resolveProjectRelative(root: string, value: string): string {
  return join(root, ...canonicalPathSegments(value));
}

function mutationLedgerPath(root: string): string {
  return join(root, ...MUTATION_LEDGER_RELATIVE.split("/"));
}

function validateSpecPath(proofId: string, value: string, label: string): string {
  try {
    return assertSafeRelativePath(value, label);
  } catch (error) {
    throw invalidSpecError(proofId, messageOf(error));
  }
}

/**
 * A mutation target must stay inside the temp copy and must not be a
 * command-declaring file or under a directory excluded from the copy.
 */
function validateMutationTarget(proofId: string, spec: MutationProofSpec): void {
  const normalized = canonicalRelativePath(spec.file);
  if (normalized === "") {
    throw invalidSpecError(proofId, "file must name a project-relative file.");
  }
  const isCommandSource =
    COMMAND_SOURCE_FILES.has(normalized) ||
    [...COMMAND_SOURCE_SEGMENTS].some((base) => normalized === base || normalized.startsWith(`${base}/`));
  if (isCommandSource) {
    throw invalidSpecError(
      proofId,
      `file "${spec.file}" is a command-declaring file; mutation specs may not change docs/modules, docs/verification or mygrace.config.json.`
    );
  }
  const directorySegments = canonicalPathSegments(spec.file).slice(0, -1);
  if (directorySegments.some((segment) => EXCLUDED_COPY_DIRS.has(segment))) {
    throw invalidSpecError(
      proofId,
      `file "${spec.file}" lives under an excluded directory (${[...EXCLUDED_COPY_DIRS].join(", ")}) that is not copied into the mutation temp project.`
    );
  }
}
// END_BLOCK_PATHS

// START_BLOCK_LEDGER
function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function validateProofResult(proofId: string, value: unknown, label: string): MutationProofResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidLedgerError(`${label}.proof must be an object.`);
  }
  const proof = value as Record<string, unknown>;
  if (proof.status !== "red" && proof.status !== "survived" && proof.status !== "error") {
    throw invalidLedgerError(`${label}.proof.status must be "red", "survived" or "error" (proof "${proofId}").`);
  }
  if (proof.exitCode === undefined || (proof.exitCode !== null && typeof proof.exitCode !== "number")) {
    throw invalidLedgerError(`${label}.proof.exitCode must be a number or null (proof "${proofId}").`);
  }
  if (typeof proof.exitCode === "number" && !Number.isFinite(proof.exitCode)) {
    throw invalidLedgerError(`${label}.proof.exitCode must be a finite number or null (proof "${proofId}").`);
  }
  if (proof.commands !== undefined && (!Array.isArray(proof.commands) || proof.commands.some((command) => typeof command !== "string"))) {
    throw invalidLedgerError(`${label}.proof.commands must be an array of strings (proof "${proofId}").`);
  }
  for (const field of ["observedAt", "specHash", "coversHash", "error"] as const) {
    if (proof[field] !== undefined && typeof proof[field] !== "string") {
      throw invalidLedgerError(`${label}.proof.${field} must be a string when present (proof "${proofId}").`);
    }
  }
  if (
    proof.durationMs !== undefined &&
    (typeof proof.durationMs !== "number" || !Number.isFinite(proof.durationMs) || proof.durationMs < 0)
  ) {
    throw invalidLedgerError(`${label}.proof.durationMs must be a non-negative number when present (proof "${proofId}").`);
  }
  return proof as unknown as MutationProofResult;
}

/**
 * Read and validate the ledger. Returns `null` when the file is absent.
 * Any parse/schema/spec problem throws a coded `MyGraceError` (exit 2).
 */
function loadMutationLedger(root: string): { raw: Record<string, unknown>; ledger: MutationLedger } | null {
  const path = mutationLedgerPath(root);
  if (!existsSync(path)) return null;

  let content: string;
  try {
    content = readFileSync(path, "utf-8");
  } catch (error) {
    throw invalidLedgerError(`Cannot read ${MUTATION_LEDGER_RELATIVE}: ${messageOf(error)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw invalidLedgerError(`Invalid JSON in ${MUTATION_LEDGER_RELATIVE}: ${messageOf(error)}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw invalidLedgerError(`${MUTATION_LEDGER_RELATIVE} must contain a JSON object.`);
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.version !== MUTATION_LEDGER_VERSION) {
    throw invalidLedgerError(
      `Unsupported ledger version ${JSON.stringify(raw.version)} in ${MUTATION_LEDGER_RELATIVE} (expected ${MUTATION_LEDGER_VERSION}).`
    );
  }
  if (!Array.isArray(raw.proofs)) {
    throw invalidLedgerError(`"proofs" must be an array in ${MUTATION_LEDGER_RELATIVE}.`);
  }

  const seenIds = new Set<string>();
  const proofs: MutationProofEntry[] = [];
  raw.proofs.forEach((item, index) => {
    const label = `proofs[${index}]`;
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw invalidLedgerError(`${label} must be an object.`);
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== "string" || !MUTATION_PROOF_ID_PATTERN.test(entry.id)) {
      throw invalidLedgerError(
        `${label}.id must match ${MUTATION_PROOF_ID_PATTERN.source} (got ${JSON.stringify(entry.id)}).`
      );
    }
    const id = entry.id;
    if (seenIds.has(id)) throw invalidLedgerError(`Duplicate mutation proof id "${id}".`);
    seenIds.add(id);

    if (typeof entry.module !== "string") {
      throw invalidLedgerError(`${label}.module must be a string.`);
    }
    try {
      assertEntityId("module", entry.module);
    } catch (error) {
      throw invalidSpecError(id, messageOf(error));
    }

    if (typeof entry.file !== "string") throw invalidLedgerError(`${label}.file must be a string.`);
    const file = validateSpecPath(id, entry.file, "file");

    if (typeof entry.find !== "string") throw invalidLedgerError(`${label}.find must be a string.`);
    if (entry.find.length === 0) throw invalidSpecError(id, "find must not be empty.");
    if (typeof entry.replace !== "string") throw invalidLedgerError(`${label}.replace must be a string.`);

    let covers: string[] | undefined;
    if (entry.covers !== undefined) {
      if (!Array.isArray(entry.covers) || entry.covers.some((cover) => typeof cover !== "string")) {
        throw invalidLedgerError(`${label}.covers must be an array of strings.`);
      }
      covers = (entry.covers as string[]).map((cover) => validateSpecPath(id, cover, "cover"));
    }

    const spec: MutationProofSpec = {
      id,
      module: entry.module,
      file,
      find: entry.find,
      replace: entry.replace,
      ...(covers === undefined ? {} : { covers }),
    };
    validateMutationTarget(id, spec);

    if (entry.proof !== undefined) validateProofResult(id, entry.proof, label);
    proofs.push(entry as unknown as MutationProofEntry);
  });

  const ledger: MutationLedger = {
    ...(raw as unknown as MutationLedger),
    version: MUTATION_LEDGER_VERSION,
    proofs,
  };
  return { raw, ledger };
}

function mutationSpecHash(spec: MutationProofSpec): string {
  const canonical = JSON.stringify({
    id: spec.id,
    module: spec.module,
    file: spec.file,
    find: spec.find,
    replace: spec.replace,
    covers: spec.covers ?? [],
  });
  return sha256Hex(canonical);
}

/** Hash of the sorted `{path, sha256}` entries of the covered files (default: [file]). */
function mutationCoversHash(root: string, spec: MutationProofSpec): string {
  const covers = spec.covers !== undefined && spec.covers.length > 0 ? spec.covers : [spec.file];
  const entries = covers
    .map((cover) => {
      const key = canonicalRelativePath(cover);
      const path = resolveProjectRelative(root, cover);
      let digest = "missing";
      try {
        const stats = lstatSync(path);
        if (stats.isFile()) digest = sha256Hex(readFileSync(path));
      } catch {
        // Missing/unreadable covered files keep a deterministic marker so the hash still changes when they appear.
      }
      return { path: key, sha256: digest };
    })
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return sha256Hex(JSON.stringify(entries));
}

function classifyMutationProof(root: string, entry: MutationProofEntry): ClassifiedMutationProof {
  const specHash = mutationSpecHash(entry);
  const coversHash = mutationCoversHash(root, entry);
  const proof = entry.proof;
  let category: MutationProofCategory;
  if (proof === undefined) category = "unproven";
  else if (proof.status === "survived") category = "survived";
  else if (proof.status === "error") category = "error";
  else category = proof.specHash === specHash && proof.coversHash === coversHash ? "hold" : "stale";
  return { entry, category, specHash, coversHash };
}

function emptyStatusSummary(exists: boolean): MutationStatusSummary {
  return {
    file: MUTATION_LEDGER_RELATIVE,
    exists,
    valid: true,
    total: 0,
    hold: 0,
    stale: 0,
    unproven: 0,
    survived: 0,
    error: 0,
  };
}

/** Load + classify the ledger; throws coded errors for invalid ledgers (missing is empty/valid). */
function inspectMutationLedger(root: string): { summary: MutationStatusSummary; entries: ClassifiedMutationProof[] } {
  const document = loadMutationLedger(root);
  if (document === null) return { summary: emptyStatusSummary(false), entries: [] };
  const entries = document.ledger.proofs.map((entry) => classifyMutationProof(root, entry));
  const summary = emptyStatusSummary(true);
  summary.total = entries.length;
  for (const item of entries) summary[item.category] += 1;
  return { summary, entries };
}

/**
 * Read the ledger and classify every proof without executing anything or
 * throwing: missing ledger is valid/empty; invalid ledger reports counts 0 with
 * `errorMessage` so receipts can surface the gap honestly.
 */
export function readMutationStatus(root: string): MutationStatusSummary {
  try {
    return inspectMutationLedger(root).summary;
  } catch (error) {
    const summary = emptyStatusSummary(existsSync(mutationLedgerPath(root)));
    summary.valid = false;
    summary.errorMessage = isMyGraceError(error) ? `${error.code}: ${error.message}` : messageOf(error);
    return summary;
  }
}
// END_BLOCK_LEDGER

// START_BLOCK_TEMP_PROJECT
function cleanupTempProject(tempRoot: string | undefined): void {
  if (tempRoot === undefined) return;
  try {
    // Remove a node_modules symlink first so repository cleanup can never walk into the original tree.
    const linkPath = join(tempRoot, "node_modules");
    try {
      if (lstatSync(linkPath).isSymbolicLink()) unlinkSync(linkPath);
    } catch {
      // no node_modules link created
    }
    rmSync(tempRoot, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup; never mask the proof result.
  }
}

function copyDirectoryForMutation(sourceDir: string, destinationDir: string): void {
  mkdirSync(destinationDir, { recursive: true });
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDED_COPY_DIRS.has(entry.name)) continue;
      copyDirectoryForMutation(join(sourceDir, entry.name), join(destinationDir, entry.name));
      continue;
    }
    if (!entry.isFile()) continue; // symlinks and special files are never followed or copied
    const source = join(sourceDir, entry.name);
    const destination = join(destinationDir, entry.name);
    const stats = lstatSync(source);
    copyFileSync(source, destination);
    try {
      chmodSync(destination, stats.mode & 0o777);
    } catch {
      // Mode preservation is best effort (e.g. filesystems without POSIX permissions).
    }
  }
}

/** Create a fresh temp copy of the project, excluding local/build dirs and linking node_modules. */
function copyProjectToTemp(root: string): string {
  const tempRoot = mkdtempSync(join(tmpdir(), TEMP_PREFIX));
  try {
    copyDirectoryForMutation(root, tempRoot);
    const nodeModules = join(root, "node_modules");
    if (existsSync(nodeModules) && statSync(nodeModules).isDirectory()) {
      symlinkSync(nodeModules, join(tempRoot, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    }
  } catch (error) {
    cleanupTempProject(tempRoot);
    throw new MyGraceError(
      "MUTATION_TEMP_COPY_FAILED",
      `Cannot copy the project into a temporary directory: ${messageOf(error)}`,
      {
        exitCode: EXIT.FINDINGS,
        hint: "Check that the project files are readable and the system temp directory is writable.",
      }
    );
  }
  return tempRoot;
}
// END_BLOCK_TEMP_PROJECT

// START_BLOCK_MUTATION_APPLY
function countOccurrences(content: string, find: string): number {
  if (find.length === 0) return 0;
  let count = 0;
  let index = content.indexOf(find);
  while (index !== -1) {
    count += 1;
    if (count > 1) return count;
    index = content.indexOf(find, index + find.length);
  }
  return count;
}

/**
 * Validate a target file inside `root` and locate the single `find`
 * occurrence. Never follows a path outside the root or edits a non-regular file.
 */
function inspectMutationTarget(root: string, spec: MutationProofSpec): MutationTarget {
  validateMutationTarget(spec.id, spec);
  try {
    assertSafeRelativePath(spec.file, "file");
  } catch (error) {
    throw invalidSpecError(spec.id, messageOf(error));
  }
  const absolutePath = resolveProjectRelative(root, spec.file);
  if (!isWithin(root, absolutePath)) {
    throw invalidSpecError(spec.id, `file "${spec.file}" resolves outside the project root.`);
  }

  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = realpathSync(root);
    realTarget = realpathSync(absolutePath);
  } catch {
    throw invalidSpecError(spec.id, `file "${spec.file}" does not exist or is not readable in the project.`);
  }
  if (!isWithin(realRoot, realTarget)) {
    throw invalidSpecError(spec.id, `file "${spec.file}" resolves outside the project root.`);
  }
  let stats;
  try {
    stats = lstatSync(absolutePath);
  } catch {
    throw invalidSpecError(spec.id, `file "${spec.file}" does not exist or is not readable in the project.`);
  }
  if (!stats.isFile()) {
    throw invalidSpecError(spec.id, `file "${spec.file}" is not a regular file.`);
  }
  let content: string;
  try {
    content = readFileSync(absolutePath, "utf-8");
  } catch (error) {
    throw invalidSpecError(spec.id, `cannot read file "${spec.file}": ${messageOf(error)}`);
  }
  const occurrences = countOccurrences(content, spec.find);
  if (occurrences !== 1) {
    const found = occurrences === 0 ? "0 occurrences" : "multiple occurrences";
    throw invalidSpecError(spec.id, `find text must occur exactly once in "${spec.file}" (found ${found}).`);
  }
  return { absolutePath, content, index: content.indexOf(spec.find) };
}

/** Apply the single literal find/replace inside the temp copy (never the original tree). */
function applyMutationInTemp(tempRoot: string, spec: MutationProofSpec): void {
  const target = inspectMutationTarget(tempRoot, spec);
  const mutated = `${target.content.slice(0, target.index)}${spec.replace}${target.content.slice(target.index + spec.find.length)}`;
  try {
    writeFileSync(target.absolutePath, mutated, "utf-8");
  } catch (error) {
    throw invalidSpecError(spec.id, `cannot write the mutated file "${spec.file}" in the temp project: ${messageOf(error)}`);
  }
}
// END_BLOCK_MUTATION_APPLY

// START_BLOCK_RUNNER
function writeMutationLedgerAtomic(root: string, raw: Record<string, unknown>): void {
  const target = mutationLedgerPath(root);
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(raw, null, 2)}\n`, "utf-8");
    renameSync(temporary, target);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // temp file was never created or is already gone
    }
    throw new MyGraceError(
      "MUTATION_LEDGER_WRITE_FAILED",
      `Cannot write ${MUTATION_LEDGER_RELATIVE}: ${messageOf(error)}`,
      {
        exitCode: EXIT.FINDINGS,
        file: MUTATION_LEDGER_RELATIVE,
        hint: "Check that docs/verification is writable.",
      }
    );
  }
}

function declaredCommands(result: ModuleTestResult): string[] {
  if (result.commands !== undefined && result.commands.length > 0) return [...result.commands];
  return result.command !== undefined ? [result.command] : [];
}

function classifyRunResult(result: ModuleTestResult): {
  status: MutationProofStatus;
  exitCode: number | null;
  error?: string;
} {
  if (result.ok) return { status: "survived", exitCode: 0 };
  if (result.refused !== true && result.error === undefined) {
    // Real check failure: M-TEST exposes per-check `ok` but not the raw process
    // status, so record a truthful numeric marker (1 = failed check run).
    return { status: "red", exitCode: 1 };
  }
  const code = result.error?.code;
  const message = result.error?.message ?? "module checks could not run";
  const error = firstLineMax(code === undefined ? message : `${code}: ${message}`, MAX_ERROR_CHARS);
  return { status: "error", exitCode: null, error: error === "" ? "module checks could not run" : error };
}

/**
 * Run selected mutation proofs in temp project copies and record the results.
 *
 * Authorization is computed on the original project and passed to M-TEST; if
 * the project is untrusted and proofs exist, this returns exit 2 with an
 * `UNTRUSTED_PROJECT` finding without executing anything. Invalid
 * ledger/spec/id problems throw coded `MyGraceError`s (exit 2).
 */
export function runMutationProofs(root: string, options: RunMutationProofsOptions = {}): MutationRunOutcome {
  const config = loadConfig(root).config;
  const authorization = authorizeCommands(root, config, options.allowCommands === true);
  const document = loadMutationLedger(root);
  const proofs = document?.ledger.proofs ?? [];

  if (!authorization.authorized && proofs.length > 0) {
    const message = trustRefusalHint(root, authorization);
    const findings = [
      finding("error", "UNTRUSTED_PROJECT", message, {
        file: MUTATION_LEDGER_RELATIVE,
        hint:
          `Review the module checks in docs/verification/V-M-XXX.xml, then run \`mygrace trust --path ${root}\` ` +
          "or pass --allow-commands for a one-off run.",
      }),
    ];
    return { exitCode: EXIT.USAGE, findings, results: [], summary: readMutationStatus(root) };
  }

  let selected: MutationProofEntry[];
  if (options.id !== undefined) {
    const match = proofs.find((entry) => entry.id === options.id);
    if (match === undefined) throw notFoundError(options.id);
    selected = [match];
  } else {
    selected = proofs;
  }

  if (selected.length === 0) {
    const missing = document === null;
    const message = missing
      ? `No mutation-proof ledger at ${MUTATION_LEDGER_RELATIVE} — nothing to run.`
      : `No mutation proofs declared in ${MUTATION_LEDGER_RELATIVE} — nothing to run.`;
    const findings = [
      finding("info", missing ? "MUTATION_LEDGER_MISSING" : "MUTATION_NO_PROOFS", message, {
        file: MUTATION_LEDGER_RELATIVE,
        hint: "Add at least one proof spec {id,module,file,find,replace} to docs/verification/mutation-proofs.json, then run `mygrace mutation run`.",
      }),
    ];
    return { exitCode: EXIT.OK, findings, results: [], summary: readMutationStatus(root) };
  }

  // Validate every selected target/find in the original tree before any copy,
  // check execution or ledger write (a bad spec must not cause a partial run).
  for (const entry of selected) inspectMutationTarget(root, entry);

  const findings: Finding[] = [];
  const results: MutationRunResult[] = [];

  for (const entry of selected) {
    const specHash = mutationSpecHash(entry);
    const coversHash = mutationCoversHash(root, entry);

    let tempRoot: string | undefined;
    let moduleResult: ModuleTestResult;
    let durationMs = 0;
    try {
      tempRoot = copyProjectToTemp(root);
      applyMutationInTemp(tempRoot, entry);
      const startedAt = Date.now();
      moduleResult = runModuleTests(tempRoot, entry.module, {
        config,
        authorization,
        compact: true,
        allowUnsafeCommands: options.allowUnsafeCommands === true,
      });
      durationMs = Date.now() - startedAt;
    } finally {
      cleanupTempProject(tempRoot);
    }

    const { status, exitCode, error } = classifyRunResult(moduleResult);
    const commands = declaredCommands(moduleResult);
    const observedAt = new Date().toISOString();
    const proofResult: MutationProofResult = {
      status,
      exitCode,
      commands,
      observedAt,
      specHash,
      coversHash,
      durationMs,
      ...(error === undefined ? {} : { error }),
    };
    // Entry objects are shared with document.raw.proofs, so the atomic write
    // below persists this run while preserving every other proof and extra key.
    (entry as MutationProofEntry).proof = proofResult;

    results.push({
      id: entry.id,
      module: entry.module,
      file: entry.file,
      status,
      exitCode,
      commands,
      observedAt,
      specHash,
      coversHash,
      durationMs,
      ...(error === undefined ? {} : { error }),
    });

    if (status === "survived") {
      findings.push(
        finding(
          "error",
          "MUTATION_PROOF_SURVIVED",
          `${entry.id} (${entry.module}): module checks still pass with the mutation in "${entry.file}" — the proof survived.`,
          {
            file: entry.file,
            hint: "Strengthen the module checks so the declared mutation makes them fail, or replace the proof spec.",
          }
        )
      );
    } else if (status === "error") {
      findings.push(
        finding("error", "MUTATION_PROOF_ERROR", `${entry.id} (${entry.module}): ${error ?? "module checks could not run"}.`, {
          file: entry.file,
          hint: "Fix the module checks/spec; an error is not a red proof.",
        })
      );
    }

    if (document !== null) writeMutationLedgerAtomic(root, document.raw);
  }

  const summary = readMutationStatus(root);
  const allRed = results.every((result) => result.status === "red");
  return { exitCode: allRed ? EXIT.OK : EXIT.FINDINGS, findings, results, summary };
}
// END_BLOCK_RUNNER

// START_BLOCK_COMMAND
interface MutationStatusData extends MutationStatusSummary {
  root: string;
  proofs: Array<{
    id: string;
    module: string;
    file: string;
    category: MutationProofCategory;
    status: MutationProofStatus | null;
    exitCode: number | null;
    observedAt: string | null;
    specHash: string;
    coversHash: string;
    error?: string;
  }>;
}

interface MutationRunData extends MutationStatusSummary {
  root: string;
  results: MutationRunResult[];
}

function printFindings(lines: string[], findings: readonly Finding[]): void {
  for (const item of findings) {
    const marker = item.severity === "error" ? "✗" : item.severity === "warning" ? "⚠" : "ℹ";
    lines.push(`${marker} [${item.code}] ${item.message}`);
  }
}

export const mutationStatusCommand = defineCommand({
  meta: {
    name: "status",
    description:
      "Show mutation-proof ledger status (hold/stale/unproven/survived/error) without executing anything; exit 1 unless every proof holds",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    await runCommandOutcome<MutationStatusData>(format, { command: "mutation" }, (): CommandOutcome<MutationStatusData> => {
      const root = findProjectRoot(typeof args.path === "string" ? args.path : ".");
      const { summary, entries } = inspectMutationLedger(root);
      const findings: Finding[] = [];

      if (!summary.exists) {
        findings.push(
          finding("info", "MUTATION_LEDGER_MISSING", `No mutation-proof ledger at ${MUTATION_LEDGER_RELATIVE} (no proofs declared).`, {
            file: MUTATION_LEDGER_RELATIVE,
            hint: "Add proof specs to docs/verification/mutation-proofs.json, then run `mygrace mutation run`.",
          })
        );
      } else if (summary.total === 0) {
        findings.push(
          finding("info", "MUTATION_NO_PROOFS", `No mutation proofs declared in ${MUTATION_LEDGER_RELATIVE}.`, {
            file: MUTATION_LEDGER_RELATIVE,
            hint: "Add proof specs to docs/verification/mutation-proofs.json, then run `mygrace mutation run`.",
          })
        );
      } else {
        for (const item of entries) {
          const label = `${item.entry.id} (${item.entry.module})`;
          if (item.category === "unproven") {
            findings.push(
              finding("error", "MUTATION_PROOF_UNPROVEN", `${label}: no recorded proof — run \`mygrace mutation run --id ${item.entry.id}\`.`, {
                file: item.entry.file,
                hint: "Run the proof so the ledger records a red result.",
              })
            );
          } else if (item.category === "stale") {
            findings.push(
              finding(
                "error",
                "MUTATION_PROOF_STALE",
                `${label}: proof is stale (spec or covered files changed) — re-run \`mygrace mutation run --id ${item.entry.id}\`.`,
                { file: item.entry.file, hint: "Re-run the proof after reviewing the change; stale proofs are not evidence." }
              )
            );
          } else if (item.category === "survived") {
            findings.push(
              finding("error", "MUTATION_PROOF_SURVIVED", `${label}: recorded proof survived — module checks did not fail on the mutation.`, {
                file: item.entry.file,
                hint: "Strengthen the checks or replace the proof spec, then re-run.",
              })
            );
          } else if (item.category === "error") {
            findings.push(
              finding(
                "error",
                "MUTATION_PROOF_ERROR",
                `${label}: recorded proof error — ${item.entry.proof?.error ?? "module checks could not run"}.`,
                { file: item.entry.file, hint: "Fix the spec/module checks, then re-run the proof." }
              )
            );
          }
        }
      }

      const data: MutationStatusData = {
        ...summary,
        root,
        proofs: entries.map((item) => ({
          id: item.entry.id,
          module: item.entry.module,
          file: item.entry.file,
          category: item.category,
          status: item.entry.proof?.status ?? null,
          exitCode: item.entry.proof?.exitCode ?? null,
          observedAt: item.entry.proof?.observedAt ?? null,
          specHash: item.specHash,
          coversHash: item.coversHash,
          ...(item.entry.proof?.error === undefined ? {} : { error: item.entry.proof.error }),
        })),
      };

      const lines = ["MyGRACE mutation status", "======================="];
      lines.push(
        summary.exists
          ? `Ledger: ${MUTATION_LEDGER_RELATIVE} (valid)`
          : `Ledger: ${MUTATION_LEDGER_RELATIVE} (not found)`
      );
      if (summary.total === 0) {
        lines.push("No mutation proofs declared.");
      } else {
        lines.push(
          `Proofs: ${summary.total} — hold ${summary.hold}, stale ${summary.stale}, unproven ${summary.unproven}, survived ${summary.survived}, error ${summary.error}`
        );
        for (const item of entries) {
          lines.push(`  - ${item.entry.id} [${item.entry.module}] ${item.entry.file}: ${item.category}`);
        }
      }
      printFindings(lines, findings);

      const envelope = createEnvelope({ data, findings, meta: { command: "mutation", root } });
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
    });
  },
});

export const mutationRunCommand = defineCommand({
  meta: {
    name: "run",
    description:
      "Apply declared single-edit mutations in temp project copies and run trust-gated module checks; records red/survived/error (exit 0 only when every selected proof is red)",
  },
  args: {
    id: { type: "string", description: "Mutation proof id to run (omit = every proof in the ledger)" },
    path: { type: "string", default: ".", description: "Project root" },
    format: { type: "string", default: "text", description: "Output format: text or json" },
    allowCommands: {
      type: "boolean",
      default: false,
      description: "Execute project-declared module checks for this run without a trust record (also enables shell-style checks; opt-in only)",
    },
    allowUnsafeCommands: {
      type: "boolean",
      default: false,
      description: "One-off opt-in for deny-listed dangerous command patterns (privilege escalation, network tools, destructive commands)",
    },
  },
  run: async ({ args }) => {
    const format = parseOutputFormat(args.format);
    await runCommandOutcome<MutationRunData>(format, { command: "mutation" }, (): CommandOutcome<MutationRunData> => {
      const root = findProjectRoot(typeof args.path === "string" ? args.path : ".");
      const outcome = runMutationProofs(root, {
        ...(typeof args.id === "string" && args.id !== "" ? { id: args.id } : {}),
        allowCommands: args.allowCommands === true,
        allowUnsafeCommands: args.allowUnsafeCommands === true,
      });

      const lines: string[] = [];
      if (outcome.exitCode === EXIT.USAGE) {
        lines.push("MyGRACE refused to run mutation checks (no trust).");
        for (const item of outcome.findings) {
          lines.push(`mygrace: [${item.code}] ${item.message}`);
          if (item.hint !== undefined) lines.push(`  → ${item.hint}`);
        }
      } else {
        lines.push("MyGRACE mutation run", "====================");
        for (const result of outcome.results) {
          const detail =
            result.status === "red"
              ? "module checks failed as required"
              : result.status === "survived"
                ? "module checks still pass"
                : (result.error ?? "module checks could not run");
          lines.push(
            `  - ${result.id} [${result.module}] ${result.file}: ${result.status.toUpperCase()} (${detail}) — ${result.durationMs}ms`
          );
        }
        if (outcome.results.length === 0) {
          lines.push("No mutation proofs to run.");
        } else {
          const red = outcome.results.filter((result) => result.status === "red").length;
          const survived = outcome.results.filter((result) => result.status === "survived").length;
          const errored = outcome.results.filter((result) => result.status === "error").length;
          lines.push(`Summary: ${outcome.results.length} proof(s) — ${red} red, ${survived} survived, ${errored} error`);
        }
        printFindings(lines, outcome.findings);
      }

      let refusal: MyGraceError | undefined;
      if (outcome.exitCode === EXIT.USAGE) {
        const first = outcome.findings.find((item) => item.severity === "error");
        if (first !== undefined) {
          refusal = new MyGraceError(first.code, first.message, {
            exitCode: EXIT.USAGE,
            ...(first.hint === undefined ? {} : { hint: first.hint }),
            ...(first.file === undefined ? {} : { file: first.file }),
          });
        }
      }
      const data: MutationRunData = { ...outcome.summary, root, results: outcome.results };
      const envelope = createEnvelope({
        data,
        findings: outcome.findings,
        ...(refusal === undefined ? {} : { error: refusal }),
        meta: { command: "mutation", root },
      });
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
    });
  },
});

export const mutationCommand = defineCommand({
  meta: {
    name: "mutation",
    description:
      "Mutation-proof ledger: record red proofs in temp project copies via trust-gated module checks and detect stale/survived proofs",
  },
  subCommands: {
    status: mutationStatusCommand,
    run: mutationRunCommand,
  },
});
// END_BLOCK_COMMAND
