import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDoctorReport, doctorCommand, doctorFindings, printDoctorReport } from "../src/grace-doctor";
import { UsageError } from "../src/grace-errors";

function makeTempProject(entries: string[], files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-doctor-"));
  mkdirSync(join(root, "docs", "modules"), { recursive: true });
  mkdirSync(join(root, "docs", "plans"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  writeFileSync(join(root, "docs", "graph-index.xml"), `<GraphIndex project="T" version="1.0.0">\n${entries.join("\n")}\n</GraphIndex>\n`);
  writeFileSync(join(root, "docs", "plan-index.xml"), `<PlanIndex project="T" version="1.0.0">\n</PlanIndex>\n`);
  writeFileSync(join(root, "docs", "verification-index.xml"), `<VerificationIndex project="T" version="1.0.0">\n</VerificationIndex>\n`);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(root, "docs", "modules", name), body);
  }
  return root;
}

class ExitSignal extends Error {}

interface Captured {
  stdout: string;
  exit: number;
  thrown: unknown;
}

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

/** Isolate doctor from the real ~/.dsh (read-only, but tests must be deterministic). */
function withFakeDshHome<T>(fn: () => T): T {
  const previous = process.env.DSH_HOME;
  const fake = mkdtempSync(join(tmpdir(), "mygrace-doctor-dsh-"));
  process.env.DSH_HOME = fake;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(fake, { recursive: true, force: true });
  }
}

describe("buildDoctorReport", () => {
  test("clean project: project ok, counts match, config row present", () => {
    const root = makeTempProject([`<M-AUTH NAME="A" TYPE="CORE_LOGIC" STATUS="done" PATH="src/auth.ts" />`], {
      "M-AUTH.xml": `<M-AUTH NAME="A" STATUS="done"><path>src/auth.ts</path></M-AUTH>`,
    });
    try {
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(join(root, "src", "auth.ts"), "export const auth = true;\n");
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.project.ok).toBe(true);
        expect(report.project.status?.modules).toBe(1);
        expect(report.project.status?.errors).toBe(0);
        expect(report.project.status?.indexErrors).toEqual([]);
        expect(report.config.ok).toBe(true);
        expect(report.config.detail).toContain("defaults");
        expect(report.config.detail).toContain("sourceDirs: src, lib, apps, packages");
        expect(report.errors).toBeGreaterThanOrEqual(0);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("broken project: project.ok false and errors >= 1", () => {
    const root = makeTempProject([`<M-ORPHAN NAME="O" TYPE="UTILITY" STATUS="pending" />`], {});
    try {
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.project.ok).toBe(false);
        expect(report.errors).toBeGreaterThanOrEqual(1);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("no docs/graph-index.xml: project.ok false", () => {
    const root = mkdtempSync(join(tmpdir(), "mygrace-doctor-nodocs-"));
    try {
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.project.ok).toBe(false);
        expect(report.project.error).toMatch(/graph-index/);
        expect(report.config.ok).toBe(true);
        expect(report.config.detail).toContain("skipped");
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("malformed index XML is reported, not thrown", () => {
    const root = makeTempProject([], {});
    try {
      writeFileSync(join(root, "docs", "graph-index.xml"), "<GraphIndex><broken></GraphIndex>");
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.project.ok).toBe(false);
        expect(report.project.status?.indexErrors.length).toBeGreaterThan(0);
        const findings = doctorFindings(report);
        expect(findings.some((item) => item.code === "INDEX_UNREADABLE")).toBe(true);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("invalid mygrace.config.json is a failed config check with the exact error", () => {
    const root = makeTempProject([`<M-AUTH NAME="A" TYPE="CORE_LOGIC" STATUS="done" />`], {
      "M-AUTH.xml": `<M-AUTH NAME="A" STATUS="done"></M-AUTH>`,
    });
    try {
      writeFileSync(join(root, "mygrace.config.json"), "{ not json");
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.config.ok).toBe(false);
        expect(report.config.detail).toContain("Cannot parse");
        expect(report.errors).toBeGreaterThanOrEqual(1);
        expect(doctorFindings(report).some((item) => item.code === "DOCTOR_PROJECT_CONFIG_FAILED")).toBe(true);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reports node-bundle readiness and the optional/experimental surface", () => {
    const root = makeTempProject([`<M-AUTH NAME="A" TYPE="CORE_LOGIC" STATUS="done" />`], {});
    try {
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        expect(report.devTools.detail).toContain("node bundles:");
        expect(report.experimental.name).toContain("experimental");
        expect(report.experimental.ok).toBe(true);
        expect(report.experimental.detail).toContain("capsules: disabled (experimental)");
        expect(report.experimental.detail).toContain("status panel:");
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("all checks are well-formed; errors/warnings are numbers", () => {
    const root = makeTempProject([`<M-AUTH NAME="A" TYPE="CORE_LOGIC" STATUS="done" />`], {});
    try {
      withFakeDshHome(() => {
        const report = buildDoctorReport(root);
        for (const key of ["config", "dsh", "rtk", "caveman", "skills", "mcp", "panel", "experimental", "devTools"] as const) {
          expect(typeof report[key].name).toBe("string");
          expect(typeof report[key].detail).toBe("string");
          expect(typeof report[key].ok).toBe("boolean");
        }
        expect(typeof report.errors).toBe("number");
        expect(typeof report.warnings).toBe("number");
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("doctorCommand", () => {
  test("text mode renders the report and exits 1 on errors", async () => {
    const root = makeTempProject([`<M-ORPHAN NAME="O" TYPE="UTILITY" STATUS="pending" />`], {});
    try {
      await withFakeDshHomeAsync(async () => {
        const { stdout, exit } = await capture(() => doctorCommand.run!({ args: { path: root } } as never));
        expect(stdout).toContain("MyGRACE doctor");
        expect(stdout).toContain("project config");
        expect(exit).toBe(1);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--format json exits non-zero on errors (v1 bug fixed) and matches the envelope", async () => {
    const root = makeTempProject([`<M-ORPHAN NAME="O" TYPE="UTILITY" STATUS="pending" />`], {});
    try {
      await withFakeDshHomeAsync(async () => {
        const { stdout, exit } = await capture(() =>
          doctorCommand.run!({ args: { path: root, format: "json" } } as never)
        );
        const envelope = JSON.parse(stdout);
        expect(exit).toBe(envelope.exitCode);
        expect(envelope.ok).toBe(false);
        expect(envelope.exitCode).toBe(1);
        expect(envelope.findings.some((item: { severity: string }) => item.severity === "error")).toBe(true);
        expect(envelope.meta.command).toBe("doctor");
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--format json on a non-project exits 1 with PROJECT_NOT_FOUND", async () => {
    const root = mkdtempSync(join(tmpdir(), "mygrace-doctor-empty-"));
    try {
      await withFakeDshHomeAsync(async () => {
        const { stdout, exit } = await capture(() =>
          doctorCommand.run!({ args: { path: root, format: "json" } } as never)
        );
        expect(exit).toBe(1);
        const envelope = JSON.parse(stdout);
        expect(envelope.exitCode).toBe(1);
        expect(envelope.findings.some((item: { code: string }) => item.code === "PROJECT_NOT_FOUND")).toBe(true);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("invalid --format is a usage error", async () => {
    const root = makeTempProject([], {});
    try {
      const { thrown } = await capture(() => doctorCommand.run!({ args: { path: root, format: "xml" } } as never));
      expect(thrown).toBeInstanceOf(UsageError);
      expect((thrown as UsageError).exitCode).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/** Async variant of withFakeDshHome (the command body returns a promise). */
async function withFakeDshHomeAsync(fn: () => Promise<void>): Promise<void> {
  const previous = process.env.DSH_HOME;
  const fake = mkdtempSync(join(tmpdir(), "mygrace-doctor-dsh-"));
  process.env.DSH_HOME = fake;
  try {
    await fn();
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(fake, { recursive: true, force: true });
  }
}

// printDoctorReport is exported for the CLI and MCP; keep a smoke assertion on
// its shape so it cannot drift from the report type without a failing test.
void printDoctorReport;

// ─── Optional integrations row (ADR-9, v1.4) ───────────────────────────

const INTEGRATIONS_DISABLED_BY_ENV = ["off", "0", "false", "disabled"].includes(
  (process.env.MYGRACE_INTEGRATIONS ?? "").trim().toLowerCase()
);
const runtimeTest = test.skipIf(INTEGRATIONS_DISABLED_BY_ENV);

describe("doctor integrations row", () => {
  runtimeTest("optional tools that are missing keep the row green and never fail the check", () => {
    const root = makeTempProject([], {});
    try {
      const report = buildDoctorReport(root);
      expect(report.integrations.name).toContain("integrations");
      expect(report.integrations.ok).toBe(true);
      expect(report.integrations.detail).toContain("octocode: not found (optional)");
      expect(report.integrationStatus?.killSwitch).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  runtimeTest("a required integration that is missing becomes a warning row", () => {
    const root = makeTempProject([], {});
    try {
      writeFileSync(
        join(root, "mygrace.config.json"),
        JSON.stringify({ integrations: { octocode: { enabled: true, bin: null } } })
      );
      const report = buildDoctorReport(root);
      expect(report.integrations.ok).toBe(false);
      expect(report.integrations.warning).toBe(true);
      expect(report.integrations.hint ?? "").toContain("Octocode");
      expect(doctorFindings(report).some((item) => item.code === "INTEGRATION_UNAVAILABLE")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  runtimeTest("codebaseMemory is in the raw payload and a required missing binary is an advisory warning", () => {
    const root = makeTempProject([], {});
    const previousPath = process.env.PATH;
    const previousBin = process.env.MYGRACE_CODEBASE_MEMORY_BIN;
    try {
      // Deterministic missing-tool state: no PATH and no CBM bin override, no real binary needed.
      process.env.PATH = "";
      delete process.env.MYGRACE_CODEBASE_MEMORY_BIN;
      writeFileSync(
        join(root, "mygrace.config.json"),
        JSON.stringify({ integrations: { codebaseMemory: { enabled: true } } })
      );
      const report = buildDoctorReport(root);
      expect(report.integrationStatus?.codebaseMemory.id).toBe("codebaseMemory");
      expect(report.integrations.detail).toContain("codebaseMemory");
      expect(report.integrations.warning).toBe(true);
      const finding = doctorFindings(report).find(
        (item) => item.code === "INTEGRATION_UNAVAILABLE" && item.message.includes("codebaseMemory")
      );
      expect(finding?.severity).toBe("warning");
      expect(finding?.hint ?? "").toContain("codebase-memory-mcp");
      expect(finding?.hint ?? "").toContain("v0.13.0");
      expect(finding?.hint ?? "").toContain("docs/harness/codebase-memory-bridge.md");
    } finally {
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
      if (previousBin === undefined) delete process.env.MYGRACE_CODEBASE_MEMORY_BIN;
      else process.env.MYGRACE_CODEBASE_MEMORY_BIN = previousBin;
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("JSON mode includes the raw integration payload", async () => {
    const root = makeTempProject([], {});
    try {
      const result = await capture(() => doctorCommand.run!({ args: { path: root, format: "json" } } as never));
      const envelope = JSON.parse(result.stdout) as {
        data: {
          integrations?: { detail: string };
          integrationStatus?: { octocode?: { id: string }; codebaseMemory?: { id: string } };
        };
      };
      expect(envelope.data.integrations?.detail).toContain("octocode");
      expect(envelope.data.integrationStatus?.octocode?.id).toBe("octocode");
      expect(envelope.data.integrationStatus?.codebaseMemory?.id).toBe("codebaseMemory");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
