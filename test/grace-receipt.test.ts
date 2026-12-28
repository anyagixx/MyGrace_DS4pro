import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { runCommand } from "citty";
import { buildReceipt, receiptCommand, runReceipt } from "../src/grace-receipt";
import type { Receipt } from "../src/grace-receipt";
import { MyGraceError } from "../src/grace-errors";
import { readMutationStatus, runMutationProofs } from "../src/grace-mutation";
import { writeTrustRecord } from "../src/grace-test";

setDefaultTimeout(30_000);

const REPO_ROOT = join(import.meta.dirname, "..");
const PACKAGE_VERSION = (JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf-8")) as { version: string }).version;
const SECRET = "RECEIPT_SECRET_RAW_OUTPUT";
const FAIL_SECRET = "RECEIPT_SECRET_FAILURE_OUTPUT";
const MUTATION_LEDGER_RELATIVE = "docs/verification/mutation-proofs.json";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface FixtureOptions {
  verificationRef?: string | null;
  testFiles?: string[];
  testFileExists?: boolean;
  verificationFile?: boolean;
  /** Default "bun test/check.ts"; null = declare no <module-checks>. */
  command?: string | null;
  verificationStatus?: "pending" | "done";
  plannedTestFiles?: string[];
}

const CHECK_SCRIPT = [
  'import { writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'import { value } from "../src/a.ts";',
  'writeFileSync(join(import.meta.dirname, "receipt-check-ran.marker"), "ran\\n");',
  `console.log("${SECRET}");`,
  "if (value !== 1) {",
  '  console.error("mutated value");',
  "  process.exit(1);",
  "}",
  "",
].join("\n");

const BUN_TEST_SCRIPT = [
  'import { expect, test } from "bun:test";',
  'import { writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'import { value } from "../src/a.ts";',
  'test("fixture bun test check", () => {',
  `  console.log("${SECRET}");`,
  '  writeFileSync(join(import.meta.dirname, "receipt-bun-test-ran.marker"), "ran\\n");',
  "  expect(value).toBe(1);",
  "});",
  "",
].join("\n");

const FAIL_SCRIPT = [`console.log("${SECRET}");`, `console.error("${FAIL_SECRET}");`, "process.exit(1);", ""].join("\n");

/** Build a minimal, budget-relaxed MyGRACE project with a real bun check script. */
function makeProject(options: FixtureOptions = {}): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-receipt-"));
  created.push(root);
  mkdirSync(join(root, "docs", "modules"), { recursive: true });
  mkdirSync(join(root, "docs", "plans"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "test"), { recursive: true });

  writeFileSync(
    join(root, "mygrace.config.json"),
    JSON.stringify({ sizeBudgets: { module: [1, 400], phase: [1, 400], verification: [1, 400] } }, null, 2)
  );

  const ref = options.verificationRef === undefined ? "V-M-A" : options.verificationRef;
  const status = options.verificationStatus ?? "done";
  const refAttr = ref === null ? "" : ` VERIFICATION_REF="${ref}"`;
  writeFileSync(
    join(root, "docs", "graph-index.xml"),
    `<GraphIndex project="ReceiptFixture" version="1.0.0">\n` +
      `  <M-A NAME="A" TYPE="UTILITY" STATUS="${status}" PATH="src/a.ts" DEPENDS=""${refAttr} />\n` +
      `</GraphIndex>\n`
  );
  writeFileSync(join(root, "docs", "plan-index.xml"), `<PlanIndex project="ReceiptFixture" version="1.0.0">\n</PlanIndex>\n`);
  writeFileSync(
    join(root, "docs", "modules", "M-A.xml"),
    `<M-A NAME="A" TYPE="UTILITY" STATUS="${status}" PATH="src/a.ts">\n` +
      `  <contract><purpose>fixture</purpose><path>src/a.ts</path><depends></depends><verification-ref>${ref ?? ""}</verification-ref></contract>\n` +
      `</M-A>\n`
  );
  writeFileSync(join(root, "src", "a.ts"), "export const value = 1;\n");
  writeFileSync(join(root, "test", "check.ts"), CHECK_SCRIPT);
  writeFileSync(join(root, "test", "a.test.ts"), BUN_TEST_SCRIPT);
  writeFileSync(join(root, "test", "fail.ts"), FAIL_SCRIPT);

  const testFiles = options.testFiles ?? ["test/check.ts"];
  if (options.verificationFile !== false && ref !== null) {
    const planned = new Set(options.plannedTestFiles ?? []);
    const allFiles = [...new Set([...testFiles, ...(options.plannedTestFiles ?? [])])];
    const files = allFiles.map((file) => `    <file${planned.has(file) ? ' planned="true"' : ""}>${file}</file>`).join("\n");
    const command = options.command === undefined ? "bun test/check.ts" : options.command;
    const checks = command === null ? "" : `  <module-checks><check-1>${command}</check-1></module-checks>\n`;
    writeFileSync(
      join(root, "docs", "verification", `${ref}.xml`),
      `<${ref} MODULE="M-A" PRIORITY="medium" STATUS="${status}">\n` +
        `  <test-files>\n${files}\n  </test-files>\n` +
        checks +
        `  <scenarios><scenario-1 kind="success">fixture check</scenario-1></scenarios>\n` +
        `</${ref}>\n`
    );
    writeFileSync(
      join(root, "docs", "verification-index.xml"),
      `<VerificationIndex project="ReceiptFixture" version="1.0.0">\n  <${ref} MODULE="M-A" PRIORITY="medium" STATUS="${status}" />\n</VerificationIndex>\n`
    );
  } else {
    writeFileSync(
      join(root, "docs", "verification-index.xml"),
      `<VerificationIndex project="ReceiptFixture" version="1.0.0">\n</VerificationIndex>\n`
    );
  }

  if (options.testFileExists !== false) {
    for (const file of testFiles) {
      if (file.startsWith("..") || file.startsWith("/")) continue;
      const absolute = join(root, file);
      if (existsSync(absolute)) continue;
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, "// fixture test file\n");
    }
  }
  return root;
}

/** Add a second module (M-B) with its own check script and verification file. */
function addSecondModule(root: string): void {
  const graphPath = join(root, "docs", "graph-index.xml");
  const graph = readFileSync(graphPath, "utf-8");
  writeFileSync(
    graphPath,
    graph.replace(
      "</GraphIndex>",
      `  <M-B NAME="B" TYPE="UTILITY" STATUS="done" PATH="src/b.ts" DEPENDS="" VERIFICATION_REF="V-M-B" />\n</GraphIndex>`
    )
  );
  writeFileSync(
    join(root, "docs", "modules", "M-B.xml"),
    `<M-B NAME="B" TYPE="UTILITY" STATUS="done" PATH="src/b.ts">\n` +
      `  <contract><purpose>second fixture</purpose><path>src/b.ts</path><depends></depends><verification-ref>V-M-B</verification-ref></contract>\n` +
      `</M-B>\n`
  );
  writeFileSync(
    join(root, "docs", "verification", "V-M-B.xml"),
    `<V-M-B MODULE="M-B" PRIORITY="medium" STATUS="done">\n` +
      `  <test-files>\n    <file>test/b-check.ts</file>\n  </test-files>\n` +
      `  <module-checks><check-1>bun test/b-check.ts</check-1></module-checks>\n` +
      `  <scenarios><scenario-1 kind="success">b works</scenario-1></scenarios>\n` +
      `</V-M-B>\n`
  );
  const vIndexPath = join(root, "docs", "verification-index.xml");
  const vIndex = readFileSync(vIndexPath, "utf-8");
  writeFileSync(
    vIndexPath,
    vIndex.replace("</VerificationIndex>", `  <V-M-B MODULE="M-B" PRIORITY="medium" STATUS="done" />\n</VerificationIndex>`)
  );
  writeFileSync(join(root, "src", "b.ts"), "export const value = 2;\n");
  writeFileSync(
    join(root, "test", "b-check.ts"),
    [
      'import { writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'writeFileSync(join(import.meta.dirname, "receipt-b-ran.marker"), "ran\\n");',
      'console.log("B_CHECK_OUTPUT");',
      "",
    ].join("\n")
  );
}

function expectCodedError(fn: () => unknown, code: string): MyGraceError {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(MyGraceError);
  const typed = caught as MyGraceError;
  expect(typed.code).toBe(code);
  expect(typed.exitCode).toBe(2);
  return typed;
}

/** Every key name anywhere in a JSON-like value (used to prove raw-output fields are absent). */
function keyNames(value: unknown, found = new Set<string>()): Set<string> {
  if (value === null || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) keyNames(item, found);
    return found;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    found.add(key);
    keyNames(child, found);
  }
  return found;
}

function assertNoRawOutput(value: unknown, extraSecrets: string[] = []): void {
  const serialized = JSON.stringify(value);
  expect(serialized).not.toContain(SECRET);
  for (const secret of extraSecrets) expect(serialized).not.toContain(secret);
  const keys = keyNames(value);
  for (const forbidden of ["output", "rawOutput", "stdout", "stderr", "env"]) {
    expect(keys.has(forbidden), `receipt must not contain a "${forbidden}" field`).toBe(false);
  }
}

function stripVolatile(receipt: Receipt): Record<string, unknown> {
  return { ...receipt, generatedAt: "<normalized>" };
}

function writeMutationLedger(root: string, content: unknown): void {
  writeFileSync(
    join(root, ...MUTATION_LEDGER_RELATIVE.split("/")),
    typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`
  );
}

class ExitSignal extends Error {}

interface Captured {
  stdout: string;
  exit: number;
  thrown: unknown;
}

/** Run a citty command body, capturing stdout/console.log and process.exit. */
async function capture(fn: () => Promise<unknown> | unknown): Promise<Captured> {
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  const originalLog = console.log;
  const originalExit = process.exit;
  let exit: number | undefined;
  let thrown: unknown;

  process.stdout.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  console.log = ((...values: unknown[]) => {
    chunks.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.log;
  process.exit = ((code?: number) => {
    exit = code ?? 0;
    throw new ExitSignal(`exit:${code ?? 0}`);
  }) as never;

  try {
    await fn();
  } catch (error) {
    if (!(error instanceof ExitSignal)) thrown = error;
  } finally {
    process.stdout.write = originalWrite;
    console.log = originalLog;
    process.exit = originalExit;
  }
  return { stdout: chunks.join(""), exit: exit ?? 0, thrown };
}

interface RunnableCommand {
  run?: (context: never) => unknown;
}

async function runReceiptCommand(
  args: Record<string, unknown>
): Promise<Captured & { json?: Record<string, any> }> {
  const command = receiptCommand as unknown as RunnableCommand;
  // Mirror the declared `--no-tests` flag for direct command-body calls; the
  // real citty parse path is covered by the `runCommand` regression test below.
  const parsedArgs = { ...args };
  if (parsedArgs.noTests === true) {
    parsedArgs["no-tests"] = true;
    delete parsedArgs.noTests;
  }
  const captured = await capture(async () => {
    await command.run!({ args: parsedArgs } as never);
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(captured.stdout);
  } catch {
    parsed = undefined;
  }
  return {
    ...captured,
    ...(parsed === null || typeof parsed !== "object" || Array.isArray(parsed)
      ? {}
      : { json: parsed as Record<string, any> }),
  };
}

describe("receipt clean project and default receipt file (--no-tests)", () => {
  test("--no-tests clean project: exit 0, receipt written under .mygrace/receipts, stable fields", () => {
    const root = makeProject();
    const resolvedRoot = resolve(root);

    // buildReceipt is evidence-only: it must not write the receipt file.
    const built = buildReceipt(root, { noTests: true });
    expect(built.exitCode).toBe(0);
    expect(built.receipt.path).toMatch(/^\.mygrace\/receipts\/receipt-[0-9A-Za-z-]+\.json$/);
    expect(existsSync(join(root, ".mygrace"))).toBe(false);

    const result = runReceipt(root, { noTests: true });
    const receipt = result.receipt;
    expect(result.exitCode).toBe(0);
    expect(result.receiptPath).toBe(receipt.path);
    expect(result.error).toBeUndefined();
    expect(result.findings).toEqual([]);

    expect(receipt.version).toBe(1);
    expect(receipt.kind).toBe("mygrace-receipt");
    expect(Number.isNaN(Date.parse(receipt.generatedAt))).toBe(false);
    expect(receipt.generatedAt.endsWith("Z")).toBe(true);
    expect(receipt.path).toBe(`.mygrace/receipts/receipt-${receipt.generatedAt.replace(/[:.]/g, "-")}.json`);
    expect(receipt.mygraceVersion).toBe(PACKAGE_VERSION);
    expect(receipt.root).toBe(resolvedRoot);
    expect(receipt.result).toEqual({ exitCode: 0, ok: true });
    expect(receipt.authorization).toEqual({ tests: { requested: false, executed: false, authorized: false } });
    expect(receipt.gate.exitCode).toBe(0);
    expect(receipt.gate.findingsCounts).toEqual({ total: 0, error: 0, warning: 0, info: 0 });
    expect(receipt.gate.findingCodes).toEqual([]);
    expect(receipt.gate.coverage.modules).toBe(1);
    expect(receipt.gate.coverage.withVerification).toBe(1);
    expect(receipt.gate.coverage.testFilesDeclared).toBe(1);
    expect(receipt.gate.coverage.testFilesMissing).toEqual([]);
    expect(receipt.gate.status?.modules.total).toBe(1);
    expect(receipt.tests).toEqual({
      requested: false,
      modules: 0,
      passed: 0,
      failed: 0,
      refused: 0,
      checksTotal: 0,
      checksPassed: 0,
      checksFailed: 0,
      results: [],
    });
    expect(receipt.mutationProofs).toEqual(readMutationStatus(root));
    expect(receipt.mutationProofs).toMatchObject({ exists: false, valid: true, total: 0 });

    expect(receipt.notChecked.map((item) => item.code)).toEqual([
      "TESTS_SKIPPED",
      "MUTATION_PROOFS_NONE",
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
    const staticLimit = receipt.notChecked.find((item) => item.code === "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED");
    expect(staticLimit?.detail).toMatch(/human review/i);
    expect(staticLimit?.detail).toMatch(/penetration test/i);
    expect(staticLimit?.detail).toMatch(/dynamic verification/i);
    expect(staticLimit?.detail).toMatch(/external adoption/i);
    expect(staticLimit?.detail).toMatch(/other-OS/i);

    const filePath = join(root, receipt.path);
    expect(existsSync(filePath)).toBe(true);
    const rawFile = readFileSync(filePath, "utf-8");
    expect(rawFile.endsWith("\n")).toBe(true);
    expect(JSON.parse(rawFile)).toEqual(receipt);
    assertNoRawOutput(receipt);
    expect(rawFile).not.toContain(SECRET);

    // --no-tests must not execute project commands or write audit state.
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
    expect(existsSync(join(root, ".mygrace", "audit.log"))).toBe(false);
  });

  test("receipt structure is deterministic apart from generatedAt; JSON/text CLI output includes the receipt path", async () => {
    const root = makeProject();
    const first = buildReceipt(root, { noTests: true, out: "reports/receipt.json" });
    const second = buildReceipt(root, { noTests: true, out: "reports/receipt.json" });
    expect(first.receipt.path).toBe("reports/receipt.json");
    expect(second.receipt.path).toBe("reports/receipt.json");
    expect(stripVolatile(second.receipt)).toEqual(stripVolatile(first.receipt));
    expect(existsSync(join(root, "reports", "receipt.json"))).toBe(false);

    const jsonRun = await runReceiptCommand({ path: root, format: "json", noTests: true, out: "reports/receipt.json" });
    expect(jsonRun.exit).toBe(0);
    expect(jsonRun.thrown).toBeUndefined();
    const envelope = jsonRun.json!;
    expect(envelope.ok).toBe(true);
    expect(envelope.exitCode).toBe(0);
    expect(envelope.findings).toEqual([]);
    expect(envelope.meta.command).toBe("receipt");
    expect(envelope.meta.root).toBe(resolve(root));
    expect(envelope.data.receiptPath).toBe("reports/receipt.json");
    expect(envelope.data.receipt.path).toBe("reports/receipt.json");
    const written = JSON.parse(readFileSync(join(root, "reports", "receipt.json"), "utf-8")) as Receipt;
    expect(written).toEqual(envelope.data.receipt);
    assertNoRawOutput(envelope.data);

    const textRun = await runReceiptCommand({ path: root, format: "text", noTests: true, out: "reports/second.json" });
    expect(textRun.exit).toBe(0);
    expect(textRun.thrown).toBeUndefined();
    expect(textRun.stdout).toContain("MyGRACE receipt");
    expect(textRun.stdout).toContain("PASS (exit 0)");
    expect(textRun.stdout).toContain("Tests:    not requested (--no-tests)");
    expect(textRun.stdout).toContain("Coverage: 1/1 modules covered");
    expect(textRun.stdout).toContain("Not checked:");
    expect(textRun.stdout).toContain("[TESTS_SKIPPED]");
    expect(textRun.stdout).toContain("[HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED]");
    expect(textRun.stdout).toContain("Receipt:  reports/second.json");
    expect(existsSync(join(root, "reports", "second.json"))).toBe(true);
  });

  test("receiptCommand exposes the documented options and metadata", () => {
    const command = receiptCommand as unknown as { meta?: { name?: string; description?: string }; args?: Record<string, unknown> };
    expect(command.meta?.name).toBe("receipt");
    expect(command.meta?.description).toContain("receipt");
    for (const name of ["path", "format", "module", "no-tests", "out", "allowCommands", "allowUnsafeCommands"]) {
      expect(command.args?.[name], name).toBeDefined();
    }
    const noTestsArg = command.args?.["no-tests"] as { type?: string; default?: unknown } | undefined;
    expect(noTestsArg?.type).toBe("boolean");
    expect(noTestsArg?.default).toBe(false);
  });

  test("real citty parsing: --no-tests skips execution and records TESTS_SKIPPED", async () => {
    const root = makeProject();
    writeTrustRecord(root);
    const run = await capture(async () => {
      await runCommand(receiptCommand, {
        rawArgs: ["--path", root, "--format", "json", "--out", "reports/no-tests.json", "--no-tests"],
      });
    });
    expect(run.exit).toBe(0);
    expect(run.thrown).toBeUndefined();
    const envelope = JSON.parse(run.stdout) as Record<string, any>;
    expect(envelope.ok).toBe(true);
    expect(envelope.data.receipt.authorization.tests).toEqual({ requested: false, executed: false, authorized: false });
    expect(
      (envelope.data.receipt.notChecked as Array<{ code: string }>).some((item) => item.code === "TESTS_SKIPPED")
    ).toBe(true);
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
    expect(existsSync(join(root, "reports", "no-tests.json"))).toBe(true);
  });
});

describe("--out confinement", () => {
  test("unsafe --out paths are refused with RECEIPT_OUT_INVALID before any test executes", () => {
    const root = makeProject();
    writeTrustRecord(root);
    const parent = dirname(root);
    const escapeName = `${basename(root)}-escape.json`;
    const outsideAbsolute = join(tmpdir(), "mygrace-receipt-escape.json");
    const unsafe = [
      outsideAbsolute,
      `../${escapeName}`,
      `..\\${escapeName}`,
      `nested/../../${escapeName}`,
      "C:\\mygrace-receipt-escape.json",
      ".",
      "",
      "reports/",
    ];
    for (const out of unsafe) {
      expectCodedError(() => runReceipt(root, { out, noTests: true }), "RECEIPT_OUT_INVALID");
    }
    expect(existsSync(join(parent, escapeName))).toBe(false);
    expect(existsSync(outsideAbsolute)).toBe(false);
    expect(existsSync(join(root, ".mygrace", "receipts"))).toBe(false);

    // Even on a trusted project with tests requested, an unsafe --out refuses before execution.
    expectCodedError(() => runReceipt(root, { out: `../${escapeName}` }), "RECEIPT_OUT_INVALID");
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
    expect(existsSync(join(root, ".mygrace", "audit.log"))).toBe(false);

    // A safe custom path (Windows-style separators normalized) is confined and written.
    const safe = runReceipt(root, { noTests: true, out: "reports\\custom.json" });
    expect(safe.receipt.path).toBe("reports/custom.json");
    expect(safe.receiptPath).toBe("reports/custom.json");
    expect(existsSync(join(root, "reports", "custom.json"))).toBe(true);
    expect(existsSync(join(root, ".mygrace", "receipts"))).toBe(false);
  });

  test("CLI JSON mode reports RECEIPT_OUT_INVALID with exit 2 and writes nothing", async () => {
    const root = makeProject();
    writeTrustRecord(root);
    const run = await runReceiptCommand({ path: root, format: "json", noTests: true, out: "../escape.json" });
    expect(run.exit).toBe(2);
    expect(run.thrown).toBeUndefined();
    const envelope = run.json!;
    expect(envelope.ok).toBe(false);
    expect(envelope.exitCode).toBe(2);
    expect(envelope.error?.code).toBe("RECEIPT_OUT_INVALID");
    expect(envelope.data).toBeUndefined();
    expect(existsSync(join(dirname(root), "escape.json"))).toBe(false);
    expect(existsSync(join(root, ".mygrace", "receipts"))).toBe(false);
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
  });
});

describe("trust refusal (default tests)", () => {
  test("without trust: tests are not executed, receipt records refusal/TESTS_REFUSED, exit 2", async () => {
    const root = makeProject();
    const sourceBefore = readFileSync(join(root, "src", "a.ts"), "utf-8");
    const result = runReceipt(root);
    expect(result.exitCode).toBe(2);
    expect(result.error).toBeInstanceOf(MyGraceError);
    expect(result.error?.code).toBe("UNTRUSTED_PROJECT");
    expect(result.error?.exitCode).toBe(2);
    expect(result.findings.some((item) => item.code === "UNTRUSTED_PROJECT" && item.severity === "error")).toBe(true);

    const receipt = result.receipt;
    expect(receipt.result).toEqual({ exitCode: 2, ok: false });
    expect(receipt.authorization.tests).toMatchObject({ requested: true, executed: false, authorized: false });
    expect(typeof receipt.authorization.tests.refusal).toBe("string");
    expect(receipt.authorization.tests.refusal?.length).toBeGreaterThan(0);
    expect(receipt.authorization.tests.refusal).toMatch(/trust/i);
    expect(receipt.tests).toEqual({
      requested: true,
      modules: 0,
      passed: 0,
      failed: 0,
      refused: 0,
      checksTotal: 0,
      checksPassed: 0,
      checksFailed: 0,
      results: [],
    });
    expect(receipt.mutationProofs).toEqual(readMutationStatus(root));
    expect(receipt.notChecked.map((item) => item.code)).toEqual([
      "TESTS_REFUSED",
      "MUTATION_PROOFS_NONE",
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
    expect(receipt.notChecked[0]?.detail).toMatch(/trust/i);

    // Nothing was executed and no audit trail exists; only local receipt state was written.
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
    expect(existsSync(join(root, ".mygrace", "audit.log"))).toBe(false);
    expect(readFileSync(join(root, "src", "a.ts"), "utf-8")).toBe(sourceBefore);
    expect(existsSync(join(root, receipt.path))).toBe(true);
    expect(readFileSync(join(root, receipt.path), "utf-8")).not.toContain(SECRET);
    assertNoRawOutput(receipt);

    const run = await runReceiptCommand({ path: root, format: "json" });
    expect(run.exit).toBe(2);
    expect(run.thrown).toBeUndefined();
    const envelope = run.json!;
    expect(envelope.ok).toBe(false);
    expect(envelope.exitCode).toBe(2);
    expect(envelope.error?.code).toBe("UNTRUSTED_PROJECT");
    expect(envelope.data.receipt.result).toEqual({ exitCode: 2, ok: false });
    expect(envelope.data.receipt.authorization.tests.authorized).toBe(false);
    expect(
      (envelope.data.receipt.notChecked as Array<{ code: string }>).some((item) => item.code === "TESTS_REFUSED")
    ).toBe(true);
    expect(run.stdout).not.toContain(SECRET);
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
  });
});

describe("--no-tests", () => {
  test("skips execution even when trusted, records TESTS_SKIPPED, exits gate.exitCode", () => {
    const root = makeProject();
    writeTrustRecord(root);
    const trusted = runReceipt(root, { noTests: true });
    expect(trusted.exitCode).toBe(0);
    expect(trusted.receipt.result).toEqual({ exitCode: 0, ok: true });
    expect(trusted.receipt.authorization.tests).toEqual({ requested: false, executed: false, authorized: false });
    expect(trusted.receipt.tests.requested).toBe(false);
    expect(trusted.receipt.tests.results).toEqual([]);
    expect(trusted.receipt.notChecked.map((item) => item.code)).toContain("TESTS_SKIPPED");
    expect(trusted.receipt.notChecked.map((item) => item.code)).not.toContain("TESTS_REFUSED");
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
    expect(existsSync(join(root, ".mygrace", "audit.log"))).toBe(false);

    // Untrusted clean project: --no-tests is gate evidence only, so it does not refuse.
    const untrustedRoot = makeProject();
    const untrusted = runReceipt(untrustedRoot, { noTests: true });
    expect(untrusted.exitCode).toBe(0);
    expect(untrusted.receipt.authorization.tests.authorized).toBe(false);
    expect(untrusted.receipt.notChecked.map((item) => item.code)).toContain("TESTS_SKIPPED");
    expect(untrusted.receipt.notChecked.map((item) => item.code)).not.toContain("TESTS_REFUSED");
    expect(existsSync(join(untrustedRoot, "test", "receipt-check-ran.marker"))).toBe(false);
  });

  test("exits gate.exitCode: a gate with errors exits 1 and records coverage gaps", () => {
    const root = makeProject({ verificationRef: null, verificationFile: false });
    const result = runReceipt(root, { noTests: true });
    expect(result.exitCode).toBe(1);
    expect(result.receipt.result).toEqual({ exitCode: 1, ok: false });
    expect(result.receipt.gate.exitCode).toBe(1);
    expect(result.receipt.gate.findingsCounts.error).toBeGreaterThan(0);
    expect(result.receipt.gate.findingCodes).toContain("MODULE_WITHOUT_VERIFICATION");
    expect(result.receipt.notChecked.map((item) => item.code)).toContain("COVERAGE_WITHOUT_VERIFICATION");
    expect(result.error).toBeUndefined();
  });
});

describe("trust-gated tests (trusted project)", () => {
  test("runs the bun check, records module/check/commands/output SHA-256, omits raw output, exit 0", () => {
    const root = makeProject();
    writeTrustRecord(root);
    const result = runReceipt(root);
    expect(result.exitCode).toBe(0);
    expect(result.error).toBeUndefined();
    expect(result.findings).toEqual([]);

    const receipt = result.receipt;
    expect(receipt.result).toEqual({ exitCode: 0, ok: true });
    expect(receipt.authorization.tests).toEqual({ requested: true, executed: true, authorized: true, via: "trust" });
    expect(receipt.tests.requested).toBe(true);
    expect(receipt.tests.modules).toBe(1);
    expect(receipt.tests.passed).toBe(1);
    expect(receipt.tests.failed).toBe(0);
    expect(receipt.tests.refused).toBe(0);
    expect(receipt.tests.checksTotal).toBe(1);
    expect(receipt.tests.checksPassed).toBe(1);
    expect(receipt.tests.checksFailed).toBe(0);
    expect(receipt.tests.results).toHaveLength(1);

    const entry = receipt.tests.results[0]!;
    expect(entry.module).toBe("M-A");
    expect(entry.ok).toBe(true);
    expect(entry.source).toBe("verification");
    expect(entry.files).toEqual(["test/check.ts"]);
    expect(entry.commands).toEqual(["bun test/check.ts"]);
    expect(typeof entry.durationMs).toBe("number");
    expect(entry.durationMs!).toBeGreaterThanOrEqual(0);
    expect(entry.error).toBeUndefined();
    expect(entry.checks).toHaveLength(1);
    const check = entry.checks[0]!;
    expect(check.index).toBe(0);
    expect(check.command).toBe("bun test/check.ts");
    expect(check.ok).toBe(true);
    expect(check.durationMs).toBeGreaterThanOrEqual(0);
    expect(check.error).toBeUndefined();

    const expectedHash = sha256(SECRET);
    expect(entry.outputSha256).toBe(expectedHash);
    expect(check.outputSha256).toBe(expectedHash);

    const serialized = JSON.stringify(receipt);
    expect(serialized).not.toContain(SECRET);
    assertNoRawOutput(receipt);
    expect(readFileSync(join(root, receipt.path), "utf-8")).not.toContain(SECRET);

    // The check really executed; only the digest is stored.
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(true);
    expect(receipt.notChecked.map((item) => item.code)).toEqual([
      "MUTATION_PROOFS_NONE",
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
  });

  test("trusted run with a real bun test check records the summary hash and keeps raw output out", () => {
    const root = makeProject({ testFiles: ["test/a.test.ts"], command: "bun test test/a.test.ts" });
    writeTrustRecord(root);
    const result = runReceipt(root);
    expect(result.exitCode).toBe(0);
    expect(result.receipt.authorization.tests).toEqual({
      requested: true,
      executed: true,
      authorized: true,
      via: "trust",
    });
    const tests = result.receipt.tests;
    expect(tests.modules).toBe(1);
    expect(tests.passed).toBe(1);
    expect(tests.failed).toBe(0);
    expect(tests.checksTotal).toBe(1);
    expect(tests.checksPassed).toBe(1);
    const entry = tests.results[0]!;
    expect(entry.commands).toEqual(["bun test test/a.test.ts"]);
    expect(entry.files).toEqual(["test/a.test.ts"]);
    expect(entry.checks[0]!.ok).toBe(true);
    expect(entry.checks[0]!.outputSha256).toMatch(/^[0-9a-f]{64}$/);
    // compactOutput keeps only the pass/fail summary lines for a passing bun test run.
    expect(entry.outputSha256).toBe(sha256("1 pass\n0 fail"));
    assertNoRawOutput(result.receipt);
    expect(readFileSync(join(root, result.receipt.path), "utf-8")).not.toContain(SECRET);
    expect(existsSync(join(root, "test", "receipt-bun-test-ran.marker"))).toBe(true);
    expect(result.receipt.notChecked.map((item) => item.code)).toEqual([
      "MUTATION_PROOFS_NONE",
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
  });

  test("a failing trusted check is recorded with counts/hashes and exit 1, without raw output", () => {
    const root = makeProject({ testFiles: ["test/fail.ts"], command: "bun test/fail.ts" });
    writeTrustRecord(root);
    const result = runReceipt(root);
    expect(result.exitCode).toBe(1);
    expect(result.receipt.result).toEqual({ exitCode: 1, ok: false });
    expect(result.findings.some((item) => item.severity === "error" && item.code === "MODULE_TESTS_FAILED")).toBe(true);

    const tests = result.receipt.tests;
    expect(tests.requested).toBe(true);
    expect(tests.modules).toBe(1);
    expect(tests.passed).toBe(0);
    expect(tests.failed).toBe(1);
    expect(tests.refused).toBe(0);
    expect(tests.checksTotal).toBe(1);
    expect(tests.checksPassed).toBe(0);
    expect(tests.checksFailed).toBe(1);
    const entry = tests.results[0]!;
    expect(entry.ok).toBe(false);
    expect(entry.error).toBeUndefined(); // a non-zero check is a test failure, not a spawn error
    expect(entry.checks[0]!.ok).toBe(false);
    const expectedRaw = `${SECRET}\n${FAIL_SECRET}`;
    expect(entry.outputSha256).toBe(sha256(expectedRaw));
    expect(entry.checks[0]!.outputSha256).toBe(sha256(expectedRaw));

    const serialized = JSON.stringify(result.receipt);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain(FAIL_SECRET);
    assertNoRawOutput(result.receipt, [FAIL_SECRET]);
    expect(readFileSync(join(root, result.receipt.path), "utf-8")).not.toContain(SECRET);
    expect(result.receipt.notChecked.map((item) => item.code)).toEqual([
      "MUTATION_PROOFS_NONE",
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
  });

  test("--allow-commands authorizes a one-off run via flag", () => {
    const root = makeProject();
    // No trust record: the explicit flag is the opt-in.
    const result = runReceipt(root, { allowCommands: true });
    expect(result.exitCode).toBe(0);
    expect(result.receipt.authorization.tests).toEqual({
      requested: true,
      executed: true,
      authorized: true,
      via: "flag",
    });
    expect(result.receipt.tests.passed).toBe(1);
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(true);
    expect(result.receipt.notChecked.map((item) => item.code)).not.toContain("TESTS_REFUSED");
  });

  test("a shell-style check without the shell opt-in is refused: exit 2, TESTS_REFUSED recorded", () => {
    const root = makeProject({ command: "bun test/check.ts; true" });
    writeTrustRecord(root);
    const result = runReceipt(root);
    expect(result.exitCode).toBe(2);
    expect(result.error?.code).toBe("COMMAND_REFUSED");
    expect(result.receipt.result).toEqual({ exitCode: 2, ok: false });
    expect(result.receipt.authorization.tests).toEqual({
      requested: true,
      executed: true,
      authorized: true,
      via: "trust",
    });
    expect(result.receipt.tests.modules).toBe(1);
    expect(result.receipt.tests.passed).toBe(0);
    expect(result.receipt.tests.failed).toBe(0);
    expect(result.receipt.tests.refused).toBe(1);
    // M-TEST counts a refused module as one failed check slot (no check ran; checks = []).
    expect(result.receipt.tests.checksTotal).toBe(1);
    expect(result.receipt.tests.checksPassed).toBe(0);
    expect(result.receipt.tests.checksFailed).toBe(1);
    const entry = result.receipt.tests.results[0]!;
    expect(entry.ok).toBe(false);
    expect(entry.error?.code).toBe("SHELL_COMMAND_REFUSED");
    expect(entry.checks).toEqual([]);
    expect(entry.outputSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.receipt.notChecked.map((item) => item.code)).toContain("TESTS_REFUSED");
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(false);
  });
});

describe("--module scope", () => {
  test("runs only the selected module and rejects unsafe module ids", () => {
    const root = makeProject();
    addSecondModule(root);
    writeTrustRecord(root);

    const scopedA = runReceipt(root, { module: "M-A" });
    expect(scopedA.exitCode).toBe(0);
    expect(scopedA.receipt.tests.modules).toBe(1);
    expect(scopedA.receipt.tests.results.map((entry) => entry.module)).toEqual(["M-A"]);
    expect(existsSync(join(root, "test", "receipt-check-ran.marker"))).toBe(true);
    expect(existsSync(join(root, "test", "receipt-b-ran.marker"))).toBe(false);

    const scopedB = runReceipt(root, { module: "M-B" });
    expect(scopedB.exitCode).toBe(0);
    expect(scopedB.receipt.tests.modules).toBe(1);
    expect(scopedB.receipt.tests.results.map((entry) => entry.module)).toEqual(["M-B"]);
    expect(scopedB.receipt.tests.results[0]!.commands).toEqual(["bun test/b-check.ts"]);
    expect(existsSync(join(root, "test", "receipt-b-ran.marker"))).toBe(true);

    expectCodedError(() => runReceipt(root, { module: "../etc/passwd", noTests: true }), "USAGE");
  });
});

describe("notChecked coverage gaps", () => {
  test("missing test file and missing declared command are listed with concrete paths/modules", () => {
    const root = makeProject({ testFiles: ["test/ghost.test.ts"], testFileExists: false, command: null });
    const result = runReceipt(root, { noTests: true });
    expect(result.exitCode).toBe(1);
    expect(result.receipt.gate.coverage.testFilesMissing).toEqual(["test/ghost.test.ts"]);
    expect(result.receipt.gate.coverage.modulesWithoutDeclaredCommand).toEqual(["M-A"]);
    expect(result.receipt.gate.findingCodes).toContain("TEST_FILE_MISSING");
    const byCode = new Map(result.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(byCode.get("COVERAGE_TEST_FILES_MISSING")).toContain("test/ghost.test.ts");
    expect(byCode.get("COVERAGE_MODULES_WITHOUT_DECLARED_COMMAND")).toContain("M-A");
  });

  test("planned test files and pending verification are listed as gaps without failing the gate", () => {
    const root = makeProject({
      verificationStatus: "pending",
      testFiles: ["test/check.ts"],
      plannedTestFiles: ["test/planned.test.ts"],
    });
    const result = runReceipt(root, { noTests: true });
    expect(result.exitCode).toBe(0);
    expect(result.receipt.gate.coverage.testFilesPlanned).toEqual(["test/planned.test.ts"]);
    expect(result.receipt.gate.coverage.modulesWithPlannedTests).toEqual(["M-A"]);
    const byCode = new Map(result.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(byCode.get("COVERAGE_TEST_FILES_PLANNED")).toContain("test/planned.test.ts");
    expect(byCode.get("COVERAGE_MODULES_WITH_PLANNED_TESTS")).toContain("M-A");
  });

  test("modules without verification and modules without test files are listed", () => {
    const noVerification = makeProject({ verificationRef: null, verificationFile: false });
    const first = runReceipt(noVerification, { noTests: true });
    expect(first.exitCode).toBe(1);
    expect(first.receipt.gate.coverage.withoutVerification).toEqual(["M-A"]);
    const firstByCode = new Map(first.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(firstByCode.get("COVERAGE_WITHOUT_VERIFICATION")).toContain("M-A");

    const noTestFiles = makeProject({ testFiles: [] });
    const second = runReceipt(noTestFiles, { noTests: true });
    expect(second.exitCode).toBe(1);
    expect(second.receipt.gate.coverage.modulesWithoutTestFiles).toEqual(["M-A"]);
    const secondByCode = new Map(second.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(secondByCode.get("COVERAGE_MODULES_WITHOUT_TEST_FILES")).toContain("M-A");
  });
});

describe("mutation-proof status and gaps", () => {
  const unprovenLedger = {
    version: 1,
    proofs: [{ id: "red-proof", module: "M-A", file: "src/a.ts", find: "value = 1", replace: "value = 2" }],
  };

  test("unproven proof: recorded in receipt and notChecked; --no-tests follows gate, default tests exit 1", () => {
    const root = makeProject();
    writeMutationLedger(root, unprovenLedger);
    writeTrustRecord(root);

    const gateOnly = runReceipt(root, { noTests: true });
    expect(gateOnly.exitCode).toBe(0);
    expect(gateOnly.receipt.mutationProofs).toEqual(readMutationStatus(root));
    expect(gateOnly.receipt.mutationProofs).toMatchObject({
      exists: true,
      valid: true,
      total: 1,
      hold: 0,
      unproven: 1,
    });
    const gateNotChecked = new Map(gateOnly.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(gateNotChecked.get("MUTATION_PROOFS_NOT_HOLD")).toContain("unproven 1");
    expect(gateNotChecked.has("MUTATION_PROOFS_NONE")).toBe(false);

    const withTests = runReceipt(root);
    expect(withTests.exitCode).toBe(1);
    expect(withTests.receipt.result).toEqual({ exitCode: 1, ok: false });
    expect(withTests.receipt.tests.passed).toBe(1); // the module check itself passed
    expect(withTests.findings.some((item) => item.code === "MUTATION_PROOFS_NOT_HOLD" && item.severity === "error")).toBe(
      true
    );
    const testNotChecked = new Map(withTests.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(testNotChecked.get("MUTATION_PROOFS_NOT_HOLD")).toContain("unproven 1");
  });

  test("invalid ledger is recorded without throwing; a real red proof clears mutation gaps", () => {
    const invalidRoot = makeProject();
    writeMutationLedger(invalidRoot, "{ invalid json");
    writeTrustRecord(invalidRoot);
    const invalid = runReceipt(invalidRoot, { noTests: true });
    expect(invalid.exitCode).toBe(0);
    expect(invalid.receipt.mutationProofs.exists).toBe(true);
    expect(invalid.receipt.mutationProofs.valid).toBe(false);
    const invalidNotChecked = new Map(invalid.receipt.notChecked.map((item) => [item.code, item.detail]));
    expect(invalidNotChecked.has("MUTATION_LEDGER_INVALID")).toBe(true);
    expect(invalidNotChecked.get("MUTATION_LEDGER_INVALID")).toMatch(/Invalid JSON/i);

    // A real red proof (spec/covers hashes recorded by the mutation runner) makes the ledger hold.
    const holdRoot = makeProject();
    writeMutationLedger(holdRoot, unprovenLedger);
    writeTrustRecord(holdRoot);
    const run = runMutationProofs(holdRoot);
    expect(run.exitCode).toBe(0);
    expect(readMutationStatus(holdRoot)).toMatchObject({
      exists: true,
      valid: true,
      total: 1,
      hold: 1,
      unproven: 0,
    });

    const held = runReceipt(holdRoot);
    expect(held.exitCode).toBe(0);
    expect(held.receipt.result).toEqual({ exitCode: 0, ok: true });
    expect(held.receipt.mutationProofs).toMatchObject({ exists: true, valid: true, total: 1, hold: 1 });
    expect(held.receipt.tests.passed).toBe(1);
    expect(held.receipt.notChecked.map((item) => item.code)).toEqual([
      "HUMAN_AND_DYNAMIC_VERIFICATION_NOT_PERFORMED",
    ]);
    expect(held.findings).toEqual([]);
  });
});

describe("receipt write failures", () => {
  test("an unwritable target is reported as RECEIPT_WRITE_FAILED (exit 1), never as success", () => {
    const root = makeProject();
    let caught: unknown;
    try {
      runReceipt(root, { noTests: true, out: "docs" }); // existing directory, not a file
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(MyGraceError);
    const typed = caught as MyGraceError;
    expect(typed.code).toBe("RECEIPT_WRITE_FAILED");
    expect(typed.exitCode).toBe(1);
    expect(existsSync(join(root, "docs", "graph-index.xml"))).toBe(true);
    expect(existsSync(join(root, ".mygrace", "receipts"))).toBe(false);
  });
});
