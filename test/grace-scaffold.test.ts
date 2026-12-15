/** Scaffold commands (v3.11.0): create docs entities/index rows; never write source code. */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moduleLifecycleCommand, phaseLifecycleCommand, verificationScaffoldGroup } from "../src/grace-module";

type Command = { run?: (context: unknown) => Promise<void> | void };

function commandOf(group: unknown, name: string): Command {
  const command = (group as { subCommands?: Record<string, Command> }).subCommands?.[name];
  if (command === undefined) throw new Error(`missing subcommand ${name}`);
  return command;
}

async function run(command: Command, args: Record<string, unknown>): Promise<void> {
  await command.run!({ args } as never);
}

function baseProject(): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-scaffold-"));
  for (const dir of ["docs/modules", "docs/plans", "docs/verification", "src", "test"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "test", "a.test.ts"), "test('a', () => expect(1).toBe(1));\n");
  writeFileSync(join(root, "docs", "graph-index.xml"), `<GraphIndex project="T" version="1.0.0">\n</GraphIndex>\n`);
  writeFileSync(join(root, "docs", "plan-index.xml"), `<PlanIndex project="T" version="1.0.0">\n  <Phase-1 name="P" status="pending" steps="0" />\n</PlanIndex>\n`);
  writeFileSync(join(root, "docs", "verification-index.xml"), `<VerificationIndex project="T" version="1.0.0">\n</VerificationIndex>\n`);
  writeFileSync(
    join(root, "docs", "plans", "Phase-1.xml"),
    `<Phase-1 name="P" status="pending">\n  <description>Phase one.</description>\n  ${Array.from({ length: 40 }, (_, index) => `<note-${index + 1}>Placeholder phase note ${index + 1}.</note-${index + 1}>`).join("\n  ")}\n</Phase-1>\n`
  );
  return root;
}

describe("scaffold commands", () => {
  test("module new creates module + verification + both indexes + phase step", async () => {
    const root = baseProject();
    try {
      await run(commandOf(moduleLifecycleCommand, "new"), {
        id: "M-A", name: "Alpha", type: "CORE_LOGIC", path: "src/a.ts", depends: "",
        phase: "Phase-1", priority: "high", test: "test/a.test.ts", command: "bun test test/a.test.ts", root,
      });
      expect(existsSync(join(root, "docs/modules/M-A.xml"))).toBe(true);
      expect(existsSync(join(root, "docs/verification/V-M-A.xml"))).toBe(true);
      expect(readFileSync(join(root, "docs/graph-index.xml"), "utf-8")).toContain("M-A");
      expect(readFileSync(join(root, "docs/verification-index.xml"), "utf-8")).toContain("V-M-A");
      expect(readFileSync(join(root, "docs/plans/Phase-1.xml"), "utf-8")).toContain('module="M-A"');
      expect(readFileSync(join(root, "docs/plan-index.xml"), "utf-8")).toContain('steps="1"');
      expect(readFileSync(join(root, "docs/verification/V-M-A.xml"), "utf-8")).toContain("bun test test/a.test.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("module new rejects an existing source/test path and writes nothing", async () => {
    const root = baseProject();
    try {
      await expect(
        run(commandOf(moduleLifecycleCommand, "new"), {
          id: "M-A", name: "Alpha", path: "missing.ts", test: "test/a.test.ts", root,
        })
      ).rejects.toThrow();
      expect(existsSync(join(root, "docs/modules/M-A.xml"))).toBe(false);
      expect(readFileSync(join(root, "docs/graph-index.xml"), "utf-8")).not.toContain("M-A");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("module new with a missing phase does not leave partial docs", async () => {
    const root = baseProject();
    try {
      await expect(
        run(commandOf(moduleLifecycleCommand, "new"), {
          id: "M-A", name: "Alpha", path: "src/a.ts", test: "test/a.test.ts", phase: "Phase-9", root,
        })
      ).rejects.toThrow();
      expect(existsSync(join(root, "docs/modules/M-A.xml"))).toBe(false);
      expect(existsSync(join(root, "docs/verification/V-M-A.xml"))).toBe(false);
      expect(readFileSync(join(root, "docs/graph-index.xml"), "utf-8")).not.toContain("M-A");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("module new without --test creates a pending verification with a planned test placeholder", async () => {
    const root = baseProject();
    try {
      writeFileSync(join(root, "src", "b.ts"), "export const b = 2;\n");
      await run(commandOf(moduleLifecycleCommand, "new"), {
        id: "M-B", name: "Beta", type: "CORE_LOGIC", path: "src/b.ts", depends: "", root,
      });
      const v = readFileSync(join(root, "docs/verification/V-M-B.xml"), "utf-8");
      expect(v).toContain('STATUS="pending"');
      expect(v).toContain('<file planned="true">test/b.test.ts</file>');
      expect(v).toContain("bun test test/b.test.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("phase new creates a phase file and plan-index row", async () => {
    const root = baseProject();
    try {
      await run(commandOf(phaseLifecycleCommand, "new"), { id: "Phase-2", name: "Second", root });
      expect(existsSync(join(root, "docs/plans/Phase-2.xml"))).toBe(true);
      expect(readFileSync(join(root, "docs/plan-index.xml"), "utf-8")).toContain("Phase-2");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("verification scaffold creates a V-file for an existing indexed module", async () => {
    const root = baseProject();
    try {
      writeFileSync(join(root, "docs/graph-index.xml"), `<GraphIndex project="T" version="1.0.0">\n  <M-B NAME="B" TYPE="UTILITY" STATUS="done" PATH="src/a.ts" VERIFICATION_REF="V-M-B" />\n</GraphIndex>\n`);
      writeFileSync(join(root, "docs/modules/M-B.xml"), `<M-B NAME="B" TYPE="UTILITY" STATUS="done"><path>src/a.ts</path></M-B>`);
      await run(commandOf(verificationScaffoldGroup, "scaffold"), {
        id: "M-B", test: "test/a.test.ts", command: "bun test test/a.test.ts", root,
      });
      expect(existsSync(join(root, "docs/verification/V-M-B.xml"))).toBe(true);
      expect(readFileSync(join(root, "docs/verification-index.xml"), "utf-8")).toContain("V-M-B");
      expect(readFileSync(join(root, "docs/verification/V-M-B.xml"), "utf-8")).not.toContain('planned="true"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("verification scaffold without --test creates a planned placeholder and stays lint-info", async () => {
    const root = baseProject();
    try {
      writeFileSync(join(root, "docs/graph-index.xml"), `<GraphIndex project="T" version="1.0.0">\n  <M-B NAME="B" TYPE="UTILITY" STATUS="pending" PATH="src/a.ts" VERIFICATION_REF="V-M-B" />\n</GraphIndex>\n`);
      writeFileSync(join(root, "docs/modules/M-B.xml"), `<M-B NAME="B" TYPE="UTILITY" STATUS="pending"><path>src/a.ts</path></M-B>`);
      await run(commandOf(verificationScaffoldGroup, "scaffold"), { id: "M-B", root });
      const v = readFileSync(join(root, "docs/verification/V-M-B.xml"), "utf-8");
      expect(v).toContain('<file planned="true">test/m-b.test.ts</file>');
      expect(v).toContain("bun test test/m-b.test.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
