/**
 * Module/phase lifecycle commands (v3.10.0): one call updates entity + indexes.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moduleLifecycleCommand, phaseLifecycleCommand } from "../src/grace-module";

function project(): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-lifecycle-"));
  for (const dir of ["docs/modules", "docs/plans", "docs/verification", "src"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(
    join(root, "docs", "graph-index.xml"),
    `<GraphIndex project="T" version="1.0.0">\n  <M-A NAME="A" TYPE="CORE_LOGIC" STATUS="wip" PATH="src/a.ts" VERIFICATION_REF="V-M-A" />\n</GraphIndex>\n`
  );
  writeFileSync(
    join(root, "docs", "plan-index.xml"),
    `<PlanIndex project="T" version="1.0.0">\n  <Phase-1 name="P" status="wip" steps="1" />\n</PlanIndex>\n`
  );
  writeFileSync(
    join(root, "docs", "verification-index.xml"),
    `<VerificationIndex project="T" version="1.0.0">\n  <V-M-A MODULE="M-A" PRIORITY="high" STATUS="wip" />\n</VerificationIndex>\n`
  );
  writeFileSync(
    join(root, "docs", "modules", "M-A.xml"),
    `<M-A NAME="A" TYPE="CORE_LOGIC" STATUS="wip"><path>src/a.ts</path><verification-ref>V-M-A</verification-ref></M-A>\n`
  );
  writeFileSync(
    join(root, "docs", "verification", "V-M-A.xml"),
    `<V-M-A MODULE="M-A" PRIORITY="high" STATUS="wip"><test-files><file>src/a.ts</file></test-files><module-checks><check-1>true</check-1></module-checks></V-M-A>\n`
  );
  writeFileSync(
    join(root, "docs", "plans", "Phase-1.xml"),
    `<Phase-1 name="P" status="wip">\n  <step-1 module="M-A" description="A" status="wip" />\n</Phase-1>\n`
  );
  return root;
}

type Command = { run?: (context: unknown) => Promise<void> | void };

function commandOf(group: unknown, name: string): Command {
  const subCommands = (group as { subCommands?: Record<string, Command> }).subCommands;
  const command = subCommands?.[name];
  if (command === undefined) throw new Error(`missing subcommand ${name}`);
  return command;
}

async function run(command: Command, args: Record<string, unknown>): Promise<void> {
  await command.run!({ args } as never);
}

function statusOf(file: string, tag: string): string {
  const content = readFileSync(file, "utf-8");
  const tagText = new RegExp(`<${tag}\\b[^>]*>`, "u").exec(content)?.[0] ?? "";
  return /STATUS="([^"]*)"/u.exec(tagText)?.[1] ?? "";
}

describe("module/phase lifecycle", () => {
  test("module close updates module, verification and both indexes", async () => {
    const root = project();
    try {
      await run(commandOf(moduleLifecycleCommand, "close"), { id: "M-A", path: root });
      expect(statusOf(join(root, "docs/modules/M-A.xml"), "M-A")).toBe("done");
      expect(statusOf(join(root, "docs/verification/V-M-A.xml"), "V-M-A")).toBe("done");
      expect(statusOf(join(root, "docs/graph-index.xml"), "M-A")).toBe("done");
      expect(statusOf(join(root, "docs/verification-index.xml"), "V-M-A")).toBe("done");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("module open is idempotent and returns to wip", async () => {
    const root = project();
    try {
      await run(commandOf(moduleLifecycleCommand, "close"), { id: "M-A", path: root });
      await run(commandOf(moduleLifecycleCommand, "open"), { id: "M-A", path: root });
      await run(commandOf(moduleLifecycleCommand, "open"), { id: "M-A", path: root });
      expect(statusOf(join(root, "docs/modules/M-A.xml"), "M-A")).toBe("wip");
      expect(statusOf(join(root, "docs/verification/V-M-A.xml"), "V-M-A")).toBe("wip");
      expect(statusOf(join(root, "docs/graph-index.xml"), "M-A")).toBe("wip");
      expect(statusOf(join(root, "docs/verification-index.xml"), "V-M-A")).toBe("wip");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("phase close updates lowercase status in the phase file and plan index without adding STATUS", async () => {
    const root = project();
    try {
      await run(commandOf(phaseLifecycleCommand, "close"), { id: "Phase-1", path: root });
      const phase = readFileSync(join(root, "docs/plans/Phase-1.xml"), "utf-8");
      const index = readFileSync(join(root, "docs/plan-index.xml"), "utf-8");
      expect(phase).toContain('<Phase-1 name="P" status="done">');
      expect(phase).not.toContain("STATUS=");
      expect(index).toContain('<Phase-1 name="P" status="done" steps="1" />');
      expect(index).not.toContain("STATUS=");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("phase open is idempotent and keeps a single lowercase status attribute", async () => {
    const root = project();
    try {
      await run(commandOf(phaseLifecycleCommand, "close"), { id: "Phase-1", path: root });
      await run(commandOf(phaseLifecycleCommand, "open"), { id: "Phase-1", path: root });
      const phase = readFileSync(join(root, "docs/plans/Phase-1.xml"), "utf-8");
      const index = readFileSync(join(root, "docs/plan-index.xml"), "utf-8");
      const phaseRoot = /<Phase-1\b[^>]*>/u.exec(phase)?.[0] ?? "";
      const indexRoot = /<Phase-1\b[^>]*>/u.exec(index)?.[0] ?? "";
      expect(phaseRoot.match(/status="/gu)?.length).toBe(1);
      expect(phaseRoot).toContain('status="wip"');
      expect(indexRoot.match(/status="/gu)?.length).toBe(1);
      expect(indexRoot).toContain('status="wip"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("unknown entity is a usage error, not a partial write", async () => {
    const root = project();
    try {
      await expect(run(commandOf(moduleLifecycleCommand, "close"), { id: "M-GHOST", path: root })).rejects.toThrow();
      expect(statusOf(join(root, "docs/modules/M-A.xml"), "M-A")).toBe("wip");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
