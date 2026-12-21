#!/usr/bin/env bun
/**
 * MyGRACE — Archify adapter contract smoke test (release gate G14, ADR-9).
 *
 * Proves the real `mygrace diagram --format html` path against a real Archify
 * CLI: IR validation, HTML delivery, receipt contents and the `--check` gate on
 * the committed IR. When the binary sits in an Archify skill layout its
 * package.json version is checked against the tested `>=3.4 <4` range (the
 * pinned pack ships 3.4.0); the child-env update-check opt-out is verified too.
 * Without `MYGRACE_ARCHIFY_BIN` (or an `archify` executable on PATH) the script
 * prints a skip notice and exits 0, so it stays optional.
 *
 * Usage:
 *   MYGRACE_ARCHIFY_BIN=/path/to/archify/bin/archify.mjs bun run test:integrations:archify
 *   MYGRACE_ARCHIFY_BIN=… bun run test:integrations:archify --json
 */

import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  findExecutableOnPath,
  integrationChildEnv,
  parseVersionText,
  versionSatisfies,
} from "../src/grace-integrations";

const ROOT = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const wantsJson = args.includes("--json");
const KINDS = ["architecture", "tree", "workflow"] as const;

function report(ok: boolean, message: string, data: Record<string, unknown> = {}): never {
  cleanup();
  if (wantsJson) console.log(JSON.stringify({ ok, message, ...data }, null, 2));
  else console.log(`${ok ? "✓" : "✗"} ${message}`);
  process.exit(ok ? 0 : 1);
}

function smokeBase(kind: string): string {
  return `docs/diagrams/smoke-${kind}`;
}

function cleanup(): void {
  for (const kind of KINDS) {
    for (const suffix of [".json", ".html", ".receipt.json", ".delivery.json"]) {
      rmSync(join(ROOT, `${smokeBase(kind)}${suffix}`), { force: true });
    }
  }
}

function archifyPackageVersion(binPath: string): string | null {
  const candidates = [resolve(dirname(binPath), "..", "package.json"), resolve(dirname(binPath), "package.json")];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf-8")) as { name?: unknown; version?: unknown };
      if (parsed !== null && typeof parsed === "object" && parsed.name === "archify" && typeof parsed.version === "string") {
        return parsed.version.trim();
      }
    } catch {
      // Unreadable package.json: fall back to the CLI contract checks below.
    }
  }
  return null;
}

const configured = process.env.MYGRACE_ARCHIFY_BIN?.trim();
const bin = configured !== undefined && configured !== "" ? configured : findExecutableOnPath("archify");
if (bin === null) {
  report(true, "SKIP: Archify is not configured; set MYGRACE_ARCHIFY_BIN to run the smoke.", { skipped: true });
}
const archifyVersion = archifyPackageVersion(bin);
if (archifyVersion !== null) {
  const parsed = parseVersionText(archifyVersion);
  if (parsed === null || !versionSatisfies(parsed, ">=3.4 <4")) {
    report(false, `Archify ${archifyVersion} at ${bin} is outside the tested range >=3.4 <4; run the smoke with the pinned 3.4.0 pack.`, {
      bin,
      archifyVersion,
    });
  }
}
const updateCheckEnv = integrationChildEnv({ ARCHIFY_UPDATE_CHECK_DISABLED: "0" }, process.env);
if (updateCheckEnv.ARCHIFY_UPDATE_CHECK_DISABLED !== "1") {
  report(false, "MyGRACE child env does not force ARCHIFY_UPDATE_CHECK_DISABLED=1.", { bin });
}

function runCli(argv: string[]): { exit: number; stdout: string; stderr: string } {
  const result = Bun.spawnSync(["bun", "run", join(ROOT, "src", "grace.ts"), ...argv], {
    cwd: ROOT,
    env: { ...process.env, MYGRACE_ARCHIFY_BIN: bin as string, ARCHIFY_UPDATE_CHECK_DISABLED: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exit: result.exitCode ?? 1,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

cleanup();
try {
  const receipts: Record<string, unknown> = {};
  for (const kind of KINDS) {
    const base = smokeBase(kind);
    const render = runCli(["diagram", "--kind", kind, "--format", "html", "--out", `${base}.html`]);
    if (render.exit !== 0) {
      report(false, `diagram --kind ${kind} --format html failed against Archify: ${render.stderr.trim() || render.stdout.trim()}`, { bin, kind });
    }
    const missing = [".json", ".html", ".receipt.json"].filter((suffix) => !existsSync(join(ROOT, `${base}${suffix}`)));
    if (missing.length > 0) report(false, `${kind}: missing artifacts: ${missing.join(", ")}`, { bin, kind });
    const receipt = JSON.parse(readFileSync(join(ROOT, `${base}.receipt.json`), "utf-8")) as {
      kind?: string;
      graph?: { modules?: number };
      archify?: { validation?: string };
    };
    if (receipt.kind !== kind) report(false, `${kind}: receipt kind mismatch (${String(receipt.kind)})`, { bin });
    if (receipt.archify?.validation !== "passed") report(false, `${kind}: receipt does not record a passed Archify validation`, { bin, kind });
    receipts[kind] = { kind: receipt.kind, graph: receipt.graph, validation: receipt.archify?.validation };
  }

  const committedCheck = runCli(["diagram", "--check"]);
  if (committedCheck.exit !== 0) {
    report(false, `committed diagram IRs are stale; run the matching \`mygrace diagram --kind <kind> --format html\`:\n${committedCheck.stdout}`, { bin });
  }

  report(
    true,
    `Archify adapter smoke passed for architecture/tree/workflow (validate → deliver → receipts → committed IRs current) with Archify ${archifyVersion ?? "version unknown"}.`,
    {
      bin,
      archifyVersion,
      updateCheckDisabled: true,
      receipts,
    }
  );
} finally {
  cleanup();
}
