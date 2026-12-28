import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MUTATION_LEDGER_RELATIVE,
  mutationCommand,
  mutationRunCommand,
  mutationStatusCommand,
  readMutationStatus,
  runMutationProofs,
} from "../src/grace-mutation";
import type { MutationProofEntry, MutationProofResult } from "../src/grace-mutation";
import { MyGraceError } from "../src/grace-errors";
import { writeTrustRecord } from "../src/grace-test";

setDefaultTimeout(30_000);

const FIXTURE_PREFIX = "mygrace-mut-fixture-";
const TEMP_PREFIX = "mygrace-mutation-";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GRAPH_INDEX = `<GraphIndex project="MutationFixture" version="1.0.0">\n  <M-A NAME="Add" TYPE="CORE_LOGIC" STATUS="done" />\n</GraphIndex>\n`;
const MODULE_A = `<M-A NAME="Add" TYPE="CORE_LOGIC" STATUS="done">\n  <purpose>Add two numbers.</purpose>\n  <path>src/add.js</path>\n</M-A>\n`;
const VERIFICATION_A = `<V-M-A MODULE="M-A" PRIORITY="high" STATUS="done">\n  <test-files><file>test/add.test.js</file></test-files>\n  <module-checks><check-1>bun test test/add.test.js</check-1></module-checks>\n</V-M-A>\n`;
const SOURCE_ADD = `export function add(a, b) {\n  return a + b;\n}\n`;
const TEST_ADD = `import { expect, test } from "bun:test";\nimport { add } from "../src/add.js";\nimport { magic } from "fake-lib";\n\ntest("adds two numbers", () => {\n  console.log("MUTATION_SECRET_OUTPUT");\n  expect(add(2, 3)).toBe(5);\n  expect(magic()).toBe(42);\n});\n`;

function sourcePath(root: string): string {
  return join(root, "src", "add.js");
}

function ledgerPath(root: string): string {
  return join(root, ...MUTATION_LEDGER_RELATIVE.split("/"));
}

function makeProject(): string {
  const root = mkdtempSync(join(tmpdir(), FIXTURE_PREFIX));
  created.push(root);
  mkdirSync(join(root, "docs", "modules"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "test"), { recursive: true });
  mkdirSync(join(root, "node_modules", "fake-lib"), { recursive: true });
  writeFileSync(join(root, "docs", "graph-index.xml"), GRAPH_INDEX);
  writeFileSync(join(root, "docs", "modules", "M-A.xml"), MODULE_A);
  writeFileSync(join(root, "docs", "verification", "V-M-A.xml"), VERIFICATION_A);
  writeFileSync(sourcePath(root), SOURCE_ADD);
  writeFileSync(join(root, "src", "extra.js"), "export const extra = 1;\n");
  writeFileSync(join(root, "src", "uncovered.js"), "export const uncovered = 1;\n");
  writeFileSync(join(root, "test", "add.test.js"), TEST_ADD);
  writeFileSync(
    join(root, "node_modules", "fake-lib", "package.json"),
    `${JSON.stringify({ name: "fake-lib", version: "1.0.0", main: "index.js", type: "module" })}\n`
  );
  writeFileSync(join(root, "node_modules", "fake-lib", "index.js"), "export function magic() {\n  return 42;\n}\n");
  return root;
}

function addModule(root: string, id: string, verificationXml: string): void {
  writeFileSync(
    join(root, "docs", "modules", `${id}.xml`),
    `<${id} NAME="${id}" TYPE="CORE_LOGIC" STATUS="done"></${id}>\n`
  );
  writeFileSync(join(root, "docs", "verification", `V-${id}.xml`), verificationXml);
}

function spec(overrides: Partial<MutationProofEntry> = {}): MutationProofEntry {
  return {
    id: "red-proof",
    module: "M-A",
    file: "src/add.js",
    find: "return a + b;",
    replace: "return a - b;",
    ...overrides,
  };
}

function writeLedger(root: string, proofs: unknown[]): void {
  writeFileSync(ledgerPath(root), `${JSON.stringify({ version: 1, proofs }, null, 2)}\n`);
}

function writeRawLedger(root: string, content: string): void {
  writeFileSync(ledgerPath(root), content);
}

function readLedger(root: string): { version: number; proofs: MutationProofEntry[] } {
  return JSON.parse(readFileSync(ledgerPath(root), "utf-8")) as { version: number; proofs: MutationProofEntry[] };
}

function readProof(root: string, id: string): MutationProofResult | undefined {
  return readLedger(root).proofs.find((entry) => entry.id === id)?.proof;
}

function tempCopies(): Set<string> {
  return new Set(readdirSync(tmpdir()).filter((name) => name.startsWith(TEMP_PREFIX)));
}

function leakedSince(before: Set<string>): string[] {
  return readdirSync(tmpdir()).filter((name) => name.startsWith(TEMP_PREFIX) && !before.has(name));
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

class ExitSignal extends Error {}

interface Captured {
  stdout: string;
  exit: number;
  thrown: unknown;
}

/** Run a citty command body, capturing stdout/console and process.exit. */
async function capture(fn: () => Promise<unknown>): Promise<Captured> {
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

async function runCli(
  command: RunnableCommand,
  args: Record<string, unknown>
): Promise<Captured & { json?: Record<string, any> }> {
  const captured = await capture(async () => {
    await command.run!({ args } as never);
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(captured.stdout);
  } catch {
    parsed = undefined;
  }
  return {
    ...captured,
    ...(parsed === null || typeof parsed !== "object" || Array.isArray(parsed) ? {} : { json: parsed as Record<string, any> }),
  };
}

describe("mutation ledger validation and readMutationStatus", () => {
  test("missing ledger: read-only status is valid/empty and never throws", () => {
    const root = makeProject();
    const status = readMutationStatus(root);
    expect(status).toEqual({
      file: MUTATION_LEDGER_RELATIVE,
      exists: false,
      valid: true,
      total: 0,
      hold: 0,
      stale: 0,
      unproven: 0,
      survived: 0,
      error: 0,
    });
    expect(existsSync(ledgerPath(root))).toBe(false);
  });

  test("unproven proof is valid and counted without execution", () => {
    const root = makeProject();
    writeLedger(root, [spec()]);
    const original = readFileSync(sourcePath(root), "utf-8");
    const status = readMutationStatus(root);
    expect(status).toMatchObject({
      exists: true,
      valid: true,
      total: 1,
      unproven: 1,
      hold: 0,
      stale: 0,
      survived: 0,
      error: 0,
    });
    expect(readFileSync(sourcePath(root), "utf-8")).toBe(original);
  });

  test("invalid ledger reports valid=false with counts 0 and errorMessage (no throw)", () => {
    const root = makeProject();
    const cases: Array<{ name: string; content: string; expect: RegExp }> = [
      { name: "malformed JSON", content: "{ definitely not json", expect: /Invalid JSON/ },
      { name: "wrong version", content: JSON.stringify({ version: 2, proofs: [] }), expect: /version/ },
      { name: "proofs not array", content: JSON.stringify({ version: 1, proofs: {} }), expect: /proofs/ },
      { name: "duplicate id", content: JSON.stringify({ version: 1, proofs: [spec(), spec()] }), expect: /Duplicate/ },
      { name: "bad id", content: JSON.stringify({ version: 1, proofs: [spec({ id: "Bad_Id" })] }), expect: /id/ },
      {
        name: "missing find",
        content: JSON.stringify({ version: 1, proofs: [{ id: "red-proof", module: "M-A", file: "src/add.js", replace: "x" }] }),
        expect: /find/,
      },
      { name: "replace wrong type", content: JSON.stringify({ version: 1, proofs: [{ ...spec(), replace: 7 }] }), expect: /replace/ },
      { name: "covers wrong type", content: JSON.stringify({ version: 1, proofs: [{ ...spec(), covers: "src/add.js" }] }), expect: /covers/ },
      {
        name: "proof missing exitCode",
        content: JSON.stringify({ version: 1, proofs: [{ ...spec(), proof: { status: "red" } }] }),
        expect: /exitCode/,
      },
      { name: "empty find", content: JSON.stringify({ version: 1, proofs: [spec({ find: "" })] }), expect: /MUTATION_SPEC_INVALID/ },
      { name: "unsafe file", content: JSON.stringify({ version: 1, proofs: [spec({ file: "../escape.js" })] }), expect: /MUTATION_SPEC_INVALID/ },
      {
        name: "unsafe covers",
        content: JSON.stringify({ version: 1, proofs: [spec({ covers: ["../secret"] })] }),
        expect: /MUTATION_SPEC_INVALID/,
      },
      {
        name: "invalid module",
        content: JSON.stringify({ version: 1, proofs: [spec({ module: "../../etc/passwd" })] }),
        expect: /MUTATION_SPEC_INVALID/,
      },
      {
        name: "command-source target",
        content: JSON.stringify({ version: 1, proofs: [spec({ file: "docs/verification/V-M-A.xml" })] }),
        expect: /MUTATION_SPEC_INVALID/,
      },
      {
        name: "excluded-directory target",
        content: JSON.stringify({ version: 1, proofs: [spec({ file: "node_modules/fake-lib/index.js" })] }),
        expect: /MUTATION_SPEC_INVALID/,
      },
    ];
    for (const testCase of cases) {
      writeRawLedger(root, testCase.content);
      const status = readMutationStatus(root);
      expect(status.valid, testCase.name).toBe(false);
      expect(status.exists, testCase.name).toBe(true);
      expect(status.total, testCase.name).toBe(0);
      expect(status.hold + status.stale + status.unproven + status.survived + status.error, testCase.name).toBe(0);
      expect(status.errorMessage ?? "", testCase.name).toMatch(testCase.expect);
    }
  });

  test("runMutationProofs throws coded errors for invalid ledger/spec, missing or ambiguous find, and unknown id", () => {
    const root = makeProject();
    writeFileSync(join(root, "src", "dup.js"), "const marker = 1;\nconst marker = 1;\n");
    const beforeTemps = tempCopies();

    writeRawLedger(root, "{oops");
    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_LEDGER_INVALID");

    writeLedger(root, [spec({ find: "" })]);
    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");

    for (const bad of [
      spec({ file: "../outside.js" }),
      spec({ covers: ["../outside.js"] }),
      spec({ module: "../M-A" }),
      spec({ file: "mygrace.config.json" }),
      spec({ file: "node_modules/fake-lib/index.js" }),
    ]) {
      writeLedger(root, [bad]);
      expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");
    }

    writeLedger(root, [spec({ find: "this text is not in the file" })]);
    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");

    writeLedger(root, [spec({ file: "src/dup.js", find: "const marker = 1;" })]);
    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");

    writeLedger(root, [spec({ file: "src/missing.js" })]);
    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");

    writeLedger(root, [spec()]);
    expectCodedError(
      () => runMutationProofs(root, { id: "missing-proof", allowCommands: true }),
      "MUTATION_NOT_FOUND"
    );

    // Nothing ran and nothing was written.
    expect(readProof(root, "red-proof")).toBeUndefined();
    expect(existsSync(join(root, ".mygrace"))).toBe(false);
    expect(leakedSince(beforeTemps)).toEqual([]);
  });
});

describe("runMutationProofs: red, survived, error", () => {
  test("trusted red proof records red hashes/commands in the original ledger and leaves the original tree untouched", () => {
    const root = makeProject();
    writeLedger(root, [spec()]);
    writeTrustRecord(root);
    const originalSource = readFileSync(sourcePath(root), "utf-8");
    const originalTest = readFileSync(join(root, "test", "add.test.js"), "utf-8");
    const beforeTemps = tempCopies();

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.findings.filter((item) => item.severity === "error")).toEqual([]);
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0]).toMatchObject({
      id: "red-proof",
      module: "M-A",
      file: "src/add.js",
      status: "red",
      exitCode: 1,
      commands: ["bun test test/add.test.js"],
    });
    expect(outcome.summary).toMatchObject({
      exists: true,
      valid: true,
      total: 1,
      hold: 1,
      stale: 0,
      unproven: 0,
      survived: 0,
      error: 0,
    });

    const proof = readProof(root, "red-proof");
    expect(proof).toBeDefined();
    expect(proof?.status).toBe("red");
    expect(proof?.exitCode).toBe(1);
    expect(proof?.commands).toEqual(["bun test test/add.test.js"]);
    expect(proof?.specHash).toMatch(/^[0-9a-f]{64}$/);
    expect(proof?.coversHash).toMatch(/^[0-9a-f]{64}$/);
    expect(Number.isNaN(Date.parse(proof?.observedAt ?? ""))).toBe(false);
    expect(proof?.durationMs).toBeGreaterThanOrEqual(0);
    expect(proof).not.toHaveProperty("output");
    expect(proof).not.toHaveProperty("rawOutput");
    expect(JSON.stringify(readLedger(root))).not.toContain("MUTATION_SECRET_OUTPUT");

    expect(readFileSync(sourcePath(root), "utf-8")).toBe(originalSource);
    expect(readFileSync(join(root, "test", "add.test.js"), "utf-8")).toBe(originalTest);
    expect(existsSync(join(root, "node_modules", "fake-lib", "index.js"))).toBe(true);
    expect(readdirSync(join(root, "docs", "verification")).filter((name) => name.includes(".tmp-"))).toEqual([]);
    expect(leakedSince(beforeTemps)).toEqual([]);
    expect(readMutationStatus(root)).toMatchObject({ hold: 1, stale: 0, valid: true });
  });

  test("survived proof exits 1 and records survived; the temp copy resolves node_modules via the link", () => {
    const root = makeProject();
    writeLedger(root, [spec({ replace: "return a + b; // no-op mutation" })]);
    writeTrustRecord(root);

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results[0]?.status).toBe("survived");
    expect(
      outcome.findings.some((item) => item.code === "MUTATION_PROOF_SURVIVED" && item.severity === "error")
    ).toBe(true);
    const proof = readProof(root, "red-proof");
    expect(proof?.status).toBe("survived");
    expect(proof?.exitCode).toBe(0);
    expect(proof?.error).toBeUndefined();
    expect(readMutationStatus(root)).toMatchObject({ survived: 1, hold: 0, stale: 0, valid: true });
    expect(readFileSync(sourcePath(root), "utf-8")).toBe(SOURCE_ADD);
  });

  test("validation errors are recorded as error (not red/survived) with a bounded first-line error", () => {
    const root = makeProject();
    addModule(
      root,
      "M-B",
      `<V-M-B MODULE="M-B" PRIORITY="high" STATUS="done"><test-files></test-files><module-checks><check-1>bun test test/add.test.js</check-1></module-checks></V-M-B>\n`
    );
    writeLedger(root, [spec({ id: "broken-proof", module: "M-B" })]);
    writeTrustRecord(root);
    const beforeTemps = tempCopies();

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results[0]?.status).toBe("error");
    expect(outcome.findings.some((item) => item.code === "MUTATION_PROOF_ERROR" && item.severity === "error")).toBe(true);
    const proof = readProof(root, "broken-proof");
    expect(proof?.status).toBe("error");
    expect(proof?.exitCode).toBeNull();
    expect(proof?.error).toContain("NO_TEST_FILES");
    expect((proof?.error ?? "").length).toBeLessThanOrEqual(200);
    expect(proof?.error).not.toContain("\n");
    expect(readMutationStatus(root)).toMatchObject({ error: 1, hold: 0, survived: 0 });
    expect(leakedSince(beforeTemps)).toEqual([]);
  });

  test("a deny-listed module check is refused and recorded as error, never red", () => {
    const root = makeProject();
    addModule(
      root,
      "M-C",
      `<V-M-C MODULE="M-C" PRIORITY="high" STATUS="done"><test-files><file>test/add.test.js</file></test-files><module-checks><check-1>curl --version</check-1></module-checks></V-M-C>\n`
    );
    writeLedger(root, [spec({ id: "policy-proof", module: "M-C" })]);
    writeTrustRecord(root);

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results[0]?.status).toBe("error");
    const proof = readProof(root, "policy-proof");
    expect(proof?.status).toBe("error");
    expect(proof?.exitCode).toBeNull();
    expect(proof?.error).toContain("COMMAND_POLICY_DENIED");
    expect(readMutationStatus(root)).toMatchObject({ error: 1, hold: 0 });
  });

  test("a shell-style check without opt-in is recorded as error with a <=200-char first-line error", () => {
    const root = makeProject();
    addModule(
      root,
      "M-D",
      `<V-M-D MODULE="M-D" PRIORITY="high" STATUS="done"><test-files><file>test/add.test.js</file></test-files><module-checks><check-1>echo ok; true</check-1></module-checks></V-M-D>\n`
    );
    writeLedger(root, [spec({ id: "shell-proof", module: "M-D" })]);
    writeTrustRecord(root);

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(1);
    const proof = readProof(root, "shell-proof");
    expect(proof?.status).toBe("error");
    expect(proof?.exitCode).toBeNull();
    expect(proof?.error).toContain("SHELL_COMMAND_REFUSED");
    expect((proof?.error ?? "").length).toBeLessThanOrEqual(200);
    expect(proof?.error).not.toContain("\n");
  });
});

describe("covers and staleness", () => {
  test("red proof holds until a covered file or the spec changes; uncovered changes keep it holding", () => {
    const root = makeProject();
    writeLedger(root, [spec({ covers: ["src/add.js", "src/extra.js"] })]);
    writeTrustRecord(root);

    expect(runMutationProofs(root).exitCode).toBe(0);
    expect(readMutationStatus(root)).toMatchObject({ total: 1, hold: 1, stale: 0 });

    appendFileSync(join(root, "src", "uncovered.js"), "// changed but not covered\n");
    expect(readMutationStatus(root)).toMatchObject({ valid: true, hold: 1, stale: 0 });

    appendFileSync(join(root, "src", "extra.js"), "// covered change\n");
    expect(readMutationStatus(root)).toMatchObject({ valid: true, total: 1, hold: 0, stale: 1 });

    // Re-running the proof refreshes the recorded hashes -> hold again.
    expect(runMutationProofs(root).exitCode).toBe(0);
    expect(readMutationStatus(root)).toMatchObject({ hold: 1, stale: 0 });

    // A spec change alone (same file bytes) stales the recorded proof.
    const ledger = readLedger(root);
    const first = ledger.proofs[0];
    expect(first).toBeDefined();
    first!.replace = "return a * b;";
    writeFileSync(ledgerPath(root), `${JSON.stringify(ledger, null, 2)}\n`);
    expect(readMutationStatus(root)).toMatchObject({ valid: true, hold: 0, stale: 1 });
  });

  test("default covers is [file]: changing the mutated file stales the proof", () => {
    const root = makeProject();
    writeLedger(root, [spec()]);
    writeTrustRecord(root);

    expect(runMutationProofs(root).exitCode).toBe(0);
    expect(readMutationStatus(root)).toMatchObject({ hold: 1, stale: 0 });

    appendFileSync(sourcePath(root), "// changed\n");
    expect(readMutationStatus(root)).toMatchObject({ valid: true, total: 1, hold: 0, stale: 1 });
  });
});

describe("trust and authorization", () => {
  test("untrusted project: run refuses with exit 2 (UNTRUSTED_PROJECT), executes nothing and leaves the ledger unproven", () => {
    const root = makeProject();
    writeLedger(root, [spec()]);
    const original = readFileSync(sourcePath(root), "utf-8");
    const beforeTemps = tempCopies();

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.results).toEqual([]);
    expect(outcome.findings).toHaveLength(1);
    expect(outcome.findings[0]).toMatchObject({ severity: "error", code: "UNTRUSTED_PROJECT" });
    expect(outcome.findings[0]?.message).toContain("Refusing to execute project command");
    expect(outcome.summary).toMatchObject({ exists: true, valid: true, total: 1, unproven: 1 });
    expect(readProof(root, "red-proof")).toBeUndefined();
    expect(readFileSync(sourcePath(root), "utf-8")).toBe(original);
    expect(leakedSince(beforeTemps)).toEqual([]);
    expect(existsSync(join(root, ".mygrace"))).toBe(false);
  });

  test("allowCommands option runs an untrusted project and updates the ledger", () => {
    const root = makeProject();
    writeLedger(root, [spec()]);

    const outcome = runMutationProofs(root, { allowCommands: true });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.results[0]?.status).toBe("red");
    expect(readProof(root, "red-proof")?.status).toBe("red");
    expect(readMutationStatus(root)).toMatchObject({ hold: 1 });
    expect(existsSync(join(root, ".mygrace"))).toBe(false);
  });

  test("config.allowCommands:true authorizes without a trust record", () => {
    const root = makeProject();
    writeFileSync(join(root, "mygrace.config.json"), `${JSON.stringify({ allowCommands: true })}\n`);
    writeLedger(root, [spec()]);

    const outcome = runMutationProofs(root);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.results[0]?.status).toBe("red");
  });

  test("id filter runs only the selected proof and leaves the others unproven", () => {
    const root = makeProject();
    writeLedger(root, [
      spec({ id: "red-proof" }),
      spec({ id: "survive-proof", replace: "return a + b; // no-op" }),
    ]);
    writeTrustRecord(root);

    const outcome = runMutationProofs(root, { id: "red-proof" });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.results.map((result) => result.id)).toEqual(["red-proof"]);
    expect(readProof(root, "red-proof")?.status).toBe("red");
    expect(readProof(root, "survive-proof")).toBeUndefined();
    expect(readMutationStatus(root)).toMatchObject({ total: 2, hold: 1, unproven: 1 });
  });

  test("an invalid spec later in the selection aborts before any earlier proof runs or the ledger changes", () => {
    const root = makeProject();
    writeFileSync(join(root, "src", "dup.js"), "const marker = 1;\nconst marker = 1;\n");
    writeLedger(root, [
      spec({ id: "first-proof" }),
      spec({ id: "bad-proof", file: "src/dup.js", find: "const marker = 1;" }),
    ]);
    const before = readFileSync(ledgerPath(root), "utf-8");
    const beforeTemps = tempCopies();

    expectCodedError(() => runMutationProofs(root, { allowCommands: true }), "MUTATION_SPEC_INVALID");
    expect(readFileSync(ledgerPath(root), "utf-8")).toBe(before);
    expect(readProof(root, "first-proof")).toBeUndefined();
    expect(leakedSince(beforeTemps)).toEqual([]);
  });
});

describe("mutation CLI", () => {
  test("mutationCommand exposes status and run with the documented options", () => {
    const metaName = (command: unknown): string | undefined =>
      (command as { meta?: { name?: string } }).meta?.name;
    expect(metaName(mutationCommand)).toBe("mutation");
    const subCommands = mutationCommand.subCommands as Record<string, unknown>;
    expect(Object.keys(subCommands).sort()).toEqual(["run", "status"]);
    expect(metaName(mutationStatusCommand)).toBe("status");
    expect(metaName(mutationRunCommand)).toBe("run");
    const args = mutationRunCommand.args as Record<string, unknown>;
    for (const name of ["id", "path", "format", "allowCommands", "allowUnsafeCommands"]) {
      expect(args).toHaveProperty(name);
    }
  });

  test("mutation status CLI: missing ledger exits 0 with info; unproven exits 1; invalid exits 2", async () => {
    const root = makeProject();

    const missing = await runCli(mutationStatusCommand, { path: root, format: "json" });
    expect(missing.exit).toBe(0);
    expect(missing.json?.ok).toBe(true);
    expect(missing.json?.meta?.command).toBe("mutation");
    expect(missing.json?.data).toMatchObject({
      file: MUTATION_LEDGER_RELATIVE,
      exists: false,
      valid: true,
      total: 0,
    });
    expect(missing.json?.findings).toEqual([
      expect.objectContaining({ severity: "info", code: "MUTATION_LEDGER_MISSING" }),
    ]);

    writeLedger(root, [spec()]);
    const unprovenText = await runCli(mutationStatusCommand, { path: root, format: "text" });
    expect(unprovenText.exit).toBe(1);
    expect(unprovenText.stdout).toContain("unproven");
    expect(unprovenText.stdout).toContain("MUTATION_PROOF_UNPROVEN");

    const unprovenJson = await runCli(mutationStatusCommand, { path: root, format: "json" });
    expect(unprovenJson.exit).toBe(1);
    expect(unprovenJson.json?.exitCode).toBe(1);
    expect(unprovenJson.json?.data).toMatchObject({ total: 1, unproven: 1, hold: 0 });

    writeRawLedger(root, "{broken");
    const invalidJson = await runCli(mutationStatusCommand, { path: root, format: "json" });
    expect(invalidJson.exit).toBe(2);
    expect(invalidJson.json?.ok).toBe(false);
    expect(invalidJson.json?.error?.code).toBe("MUTATION_LEDGER_INVALID");

    const invalidText = await runCli(mutationStatusCommand, { path: root, format: "text" });
    expect(invalidText.thrown).toBeInstanceOf(MyGraceError);
    expect((invalidText.thrown as MyGraceError).code).toBe("MUTATION_LEDGER_INVALID");
    expect((invalidText.thrown as MyGraceError).exitCode).toBe(2);
  });

  test("mutation run CLI: untrusted refusal exits 2; --allow-commands records red; status then exits 0", async () => {
    const root = makeProject();
    writeLedger(root, [spec()]);

    const refusedText = await runCli(mutationRunCommand, { path: root, format: "text" });
    expect(refusedText.exit).toBe(2);
    expect(refusedText.stdout).toContain("UNTRUSTED_PROJECT");
    expect(readProof(root, "red-proof")).toBeUndefined();
    expect(existsSync(join(root, ".mygrace"))).toBe(false);

    const refusedJson = await runCli(mutationRunCommand, { path: root, format: "json" });
    expect(refusedJson.exit).toBe(2);
    expect(refusedJson.json?.ok).toBe(false);
    expect(refusedJson.json?.error?.code).toBe("UNTRUSTED_PROJECT");
    expect(refusedJson.json?.findings).toEqual([
      expect.objectContaining({ severity: "error", code: "UNTRUSTED_PROJECT" }),
    ]);

    const ran = await runCli(mutationRunCommand, { path: root, format: "json", allowCommands: true });
    expect(ran.exit).toBe(0);
    expect(ran.json?.ok).toBe(true);
    expect(ran.json?.exitCode).toBe(0);
    expect(ran.json?.data?.results?.[0]).toMatchObject({ id: "red-proof", status: "red" });
    expect(ran.json?.data).toMatchObject({ total: 1, hold: 1, valid: true });
    expect(readProof(root, "red-proof")?.status).toBe("red");

    const status = await runCli(mutationStatusCommand, { path: root, format: "json" });
    expect(status.exit).toBe(0);
    expect(status.json?.data).toMatchObject({ total: 1, hold: 1 });

    const unknown = await runCli(mutationRunCommand, {
      path: root,
      format: "json",
      id: "nope",
      allowCommands: true,
    });
    expect(unknown.exit).toBe(2);
    expect(unknown.json?.error?.code).toBe("MUTATION_NOT_FOUND");
  });

  test("mutation run CLI text mode prints red and exits 0; stale status exits 1", async () => {
    const root = makeProject();
    writeLedger(root, [spec()]);

    const ran = await runCli(mutationRunCommand, { path: root, format: "text", allowCommands: true });
    expect(ran.exit).toBe(0);
    expect(ran.stdout).toContain("RED");
    expect(ran.stdout).toContain("Summary: 1 proof(s) — 1 red");

    appendFileSync(sourcePath(root), "// drift\n");
    const stale = await runCli(mutationStatusCommand, { path: root, format: "text" });
    expect(stale.exit).toBe(1);
    expect(stale.stdout).toContain("stale");
    expect(stale.stdout).toContain("MUTATION_PROOF_STALE");
  });
});
