/**
 * MyGRACE — `mygrace diagram` tests (W5 / v1.5, ADR-9).
 *
 * Covers the deterministic architecture IR from the docs graph (components,
 * boundaries, primary-dependency backbone, full-edge JSON/Mermaid output), the
 * optional Archify validate/deliver path through a fake CLI, graceful
 * degradation without Archify, `--check` staleness and usage errors.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloneDefault } from "../src/grace-config";
import type { MyGraceConfig } from "../src/grace-config";
import {
  DIAGRAM_FINDING_CODES,
  buildArchitectureDiagram,
  buildDiagram,
  diagramCommand,
  renderMermaid,
} from "../src/grace-diagram";
import type { DiagramKind } from "../src/grace-diagram";
import { findExecutableOnPath } from "../src/grace-integrations";
import { makeFakeArchify } from "./fixtures/archify/fake-archify";

const POSIX_ONLY = process.platform !== "win32";
const INTEGRATIONS_DISABLED_BY_ENV = ["off", "0", "false", "disabled"].includes(
  (process.env.MYGRACE_INTEGRATIONS ?? "").trim().toLowerCase()
);
/** Fake-Archify tests need a POSIX shell wrapper and enabled integrations (G13). */
const runtimeTest = test.skipIf(!POSIX_ONLY || INTEGRATIONS_DISABLED_BY_ENV);

const GRAPH_INDEX = `<GraphIndex project="DiagramFixture" version="2.0.0">
  <M-A NAME="Alpha module" TYPE="FOUNDATION" STATUS="done" PATH="src/a.ts" DEPENDS="" VERIFICATION_REF="V-M-A" />
  <M-B NAME="Beta module" TYPE="CORE_LOGIC" STATUS="done" PATH="src/b.ts" DEPENDS="M-A" VERIFICATION_REF="V-M-B" />
  <M-C NAME="Gamma module" TYPE="INTEGRATION" STATUS="wip" PATH="src/c.ts" DEPENDS="M-A,M-B" VERIFICATION_REF="V-M-C" />
  <M-D NAME="Delta module" TYPE="UTILITY" STATUS="done" PATH="src/d.ts" DEPENDS="M-B" VERIFICATION_REF="" />
</GraphIndex>
`;

const PLAN_INDEX = `<PlanIndex project="DiagramFixture" version="2.0.0">
  <Phase-1 name="Foundation" status="done" steps="1" />
  <Phase-2 name="Delivery" status="wip" steps="1" />
</PlanIndex>
`;

function verificationFile(id: string, testFile: string): string {
  return `<${id} MODULE="${id.replace("V-", "")}" PRIORITY="high" STATUS="done">
  <test-files><file>${testFile}</file></test-files>
</${id}>
`;
}

function makeProject(): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-diagram-"));
  mkdirSync(join(root, "docs", "modules"), { recursive: true });
  mkdirSync(join(root, "docs", "plans"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "docs", "graph-index.xml"), GRAPH_INDEX);
  writeFileSync(join(root, "docs", "plan-index.xml"), PLAN_INDEX);
  writeFileSync(
    join(root, "docs", "plans", "Phase-1.xml"),
    `<Phase-1 name="Foundation" status="done">
  <step-1 module="M-A" description="Write the contract" status="done" />
  <step-2 module="M-B" description="Implement the core" status="done" />
</Phase-1>
`
  );
  writeFileSync(
    join(root, "docs", "plans", "Phase-2.xml"),
    `<Phase-2 name="Delivery" status="wip">
  <step-1 module="M-C" description="Wire the integration" status="wip" />
</Phase-2>
`
  );
  writeFileSync(
    join(root, "docs", "verification-index.xml"),
    `<VerificationIndex project="DiagramFixture">
  <V-M-A MODULE="M-A" PRIORITY="high" STATUS="done" />
  <V-M-B MODULE="M-B" PRIORITY="high" STATUS="done" />
  <V-M-C MODULE="M-C" PRIORITY="medium" STATUS="done" />
</VerificationIndex>
`
  );
  for (const [id, testFile] of [
    ["V-M-A", "src/a.test.ts"],
    ["V-M-B", "src/b.test.ts"],
    ["V-M-C", "src/c.test.ts"],
  ] as const) {
    writeFileSync(join(root, "docs", "verification", `${id}.xml`), verificationFile(id, testFile));
  }
  for (const file of ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"]) {
    writeFileSync(join(root, file), "export const fixture = true;\n");
  }
  return root;
}

function writeConfig(root: string, archifyBin: string | null, extra: Record<string, unknown> = {}): void {
  writeFileSync(
    join(root, "mygrace.config.json"),
    JSON.stringify({ integrations: { archify: { bin: archifyBin, ...extra } } })
  );
}

function diagramConfig(root: string | null = null): MyGraceConfig {
  const config = cloneDefault();
  if (root !== null) config.integrations.archify.outputDir = join(root, "docs", "diagrams");
  return config;
}

class ExitSignal extends Error {}

async function capture(fn: () => Promise<unknown>): Promise<{ stdout: string; exit: number }> {
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  const originalLog = console.log;
  const originalError = console.error;
  const originalExit = process.exit;
  let exit: number | undefined;
  process.stdout.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  console.log = ((...values: unknown[]) => {
    chunks.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.log;
  console.error = ((...values: unknown[]) => {
    chunks.push(`${values.map((value) => String(value)).join(" ")}\n`);
  }) as typeof console.error;
  process.exit = ((code?: number) => {
    exit = code ?? 0;
    throw new ExitSignal(`exit:${code ?? 0}`);
  }) as never;
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof ExitSignal)) throw error;
  } finally {
    process.stdout.write = originalWrite;
    console.log = originalLog;
    console.error = originalError;
    process.exit = originalExit;
  }
  return { stdout: chunks.join(""), exit: exit ?? 0 };
}

function runDiagram(args: Record<string, unknown>) {
  return capture(() => diagramCommand.run!({ args } as never));
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface ArtifactCheckJson {
  kind: string;
  html: string;
  receipt: string;
  status: string;
  stale: boolean;
  reason: string | null;
  expectedGraphSha256: string;
  receiptGraphSha256: string | null;
  receiptArtifactSha256: string | null;
  actualHtmlSha256: string | null;
}

interface CheckEnvelope {
  ok: boolean;
  exitCode: number;
  findings: Array<{ code: string; severity: string; message: string }>;
  data: {
    artifactCheck?: ArtifactCheckJson[];
    check?: Array<{ kind: string; ir: string; stale: boolean }>;
  };
}

function writeLocalArtifacts(
  root: string,
  kind: DiagramKind = "architecture",
  options: {
    outputDir?: string;
    graphSha256?: string;
    html?: string;
    validation?: string;
    artifactSha256?: string;
    skipHtml?: boolean;
    skipReceipt?: boolean;
  } = {}
): { htmlPath: string; receiptPath: string; html: string; receipt: Record<string, unknown> } {
  const outputDir = options.outputDir ?? join("docs", "diagrams");
  const built = buildDiagram(root, cloneDefault(), kind, {
    outputHtml: join(root, outputDir, `${kind}.html`),
  });
  const dir = join(root, outputDir);
  mkdirSync(dir, { recursive: true });
  const html = options.html ?? `<!doctype html><title>local ${kind}</title>\n`;
  const htmlPath = join(dir, `${kind}.html`);
  const receiptPath = join(dir, `${kind}.receipt.json`);
  const relBase = outputDir.replace(/\\/g, "/");
  const receipt = {
    schemaVersion: 1,
    kind,
    quality: "standard",
    graph: { sha256: options.graphSha256 ?? built.graphSha256, modules: built.summary.modules },
    archify: {
      validation: options.validation ?? "passed",
      delivery: {
        schemaVersion: 1,
        receiptId: "test-receipt",
        artifact: {
          sha256: options.artifactSha256 ?? sha256(html),
          bytes: Buffer.byteLength(html),
        },
      },
    },
    outputs: {
      ir: `${relBase}/${kind}.json`,
      html: `${relBase}/${kind}.html`,
      receipt: `${relBase}/${kind}.receipt.json`,
    },
  };
  if (!options.skipHtml) writeFileSync(htmlPath, html);
  if (!options.skipReceipt) writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  return { htmlPath, receiptPath, html, receipt };
}

// ─── Deterministic IR from the docs graph ──────────────────────────────

describe("buildArchitectureDiagram", () => {
  test("is deterministic and keeps the graph hash stable across calls", () => {
    const root = makeProject();
    try {
      const config = diagramConfig(root);
      const first = buildArchitectureDiagram(root, config, { outputHtml: join(root, "docs", "diagrams", "architecture.html") });
      const second = buildArchitectureDiagram(root, config, { outputHtml: join(root, "docs", "diagrams", "architecture.html") });
      expect(second.irText).toBe(first.irText);
      expect(second.graphSha256).toBe(first.graphSha256);
      expect(first.summary).toEqual({
        modules: 4,
        dependencies: 4,
        depictedDependencies: 3,
        boundaries: 4,
        phases: 2,
        verifications: 3,
        testFiles: 3,
        verifiedModules: 3,
        lintErrors: expect.any(Number),
        lintWarnings: expect.any(Number),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("maps modules, Archify types, boundaries and cards deterministically", () => {
    const root = makeProject();
    try {
      const built = buildArchitectureDiagram(root, diagramConfig(), { outputHtml: "architecture.html" });
      const ir = built.ir;
      expect(ir.schema_version).toBe(1);
      expect(ir.diagram_type).toBe("architecture");
      expect(ir.meta.title).toBe("MyGRACE — DiagramFixture");
      expect(ir.meta.output).toBe("architecture.html");
      expect(ir.meta.quality_profile).toBe("standard");
      expect(ir.components.map((component) => component.id)).toEqual(["M-A", "M-B", "M-C", "M-D"]);
      expect(ir.components.map((component) => component.type)).toEqual(["backend", "backend", "external", "backend"]);
      expect(ir.components[0]).toMatchObject({ label: "Alpha module", sublabel: "FOUNDATION · done", tag: "V-M-A" });
      expect(ir.boundaries.map((boundary) => boundary.label)).toEqual([
        "Core logic",
        "Foundation",
        "Integrations",
        "Utilities",
      ]);
      expect(ir.boundaries.map((boundary) => boundary.wraps)).toEqual([["M-B"], ["M-A"], ["M-C"], ["M-D"]]);
      expect(ir.connections).toEqual([
        { id: "M-B-to-M-A", from: "M-B", to: "M-A" },
        { id: "M-C-to-M-B", from: "M-C", to: "M-B" },
        { id: "M-D-to-M-B", from: "M-D", to: "M-B" },
      ]);
      expect(ir.cards).toHaveLength(3);
      expect(ir.cards[0]?.items[0]).toBe("4 modules · 4 declared dependencies");
      expect(ir.cards[0]?.items[1]).toContain("3 primary edges drawn");
      expect(built.fullConnections).toHaveLength(4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("renderMermaid covers every declared dependency (not only the backbone)", () => {
    const root = makeProject();
    try {
      const built = buildArchitectureDiagram(root, diagramConfig(), { outputHtml: "architecture.html" });
      const mermaid = renderMermaid(built.ir, built.fullConnections);
      expect(mermaid.startsWith("flowchart LR")).toBe(true);
      expect(mermaid).toContain('subgraph Core_logic["Core logic"]');
      expect(mermaid).toContain('M_B["Beta module"]');
      expect(mermaid.match(/-->/g)?.length).toBe(4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ─── Command contract ──────────────────────────────────────────────────

describe("diagramCommand", () => {
  test("--format json returns the IR, the full dependency list and exit 0", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const result = await runDiagram({ path: root, format: "json" });
      expect(result.exit).toBe(0);
      const envelope = JSON.parse(result.stdout) as {
        ok: boolean;
        data: { ir: { components: unknown[] }; dependencies: unknown[]; summary: { depictedDependencies: number } };
      };
      expect(envelope.ok).toBe(true);
      expect(envelope.data.ir.components).toHaveLength(4);
      expect(envelope.data.dependencies).toHaveLength(4);
      expect(envelope.data.summary.depictedDependencies).toBe(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--format json with --out refreshes the committed IR without Archify", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null, { enabled: false });
      const result = await runDiagram({ path: root, format: "json", out: "docs/diagrams/architecture.html" });
      expect(result.exit).toBe(0);
      expect(existsSync(join(root, "docs", "diagrams", "architecture.json"))).toBe(true);
      const check = await runDiagram({ path: root, check: true });
      expect(check.exit).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--format html fails honestly when Archify is disabled", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null, { enabled: false });
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(1);
      expect(result.stdout).toContain("Archify is required for --format html");
      expect(existsSync(join(root, "docs", "diagrams", "architecture.json"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  runtimeTest("--format html delivers IR + HTML + receipt through Archify", async () => {
    const fake = makeFakeArchify({ mode: "ok" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(0);
      const files = ["architecture.json", "architecture.html", "architecture.receipt.json", "architecture.delivery.json"];
      for (const file of files) {
        expect(existsSync(join(root, "docs", "diagrams", file))).toBe(true);
      }
      const receipt = JSON.parse(readFileSync(join(root, "docs", "diagrams", "architecture.receipt.json"), "utf-8")) as {
        graph: { sha256: string; modules: number; dependencies: { declared: number; depicted: number } };
        archify: { validation: string; version: string | null; delivery: { receiptId?: string; artifact?: { sha256?: string } } | null };
        outputs: { html: string; ir: string };
      };
      expect(receipt.graph.modules).toBe(4);
      expect(receipt.graph.dependencies).toEqual({ declared: 4, depicted: 3 });
      expect(receipt.archify.validation).toBe("passed");
      expect(receipt.archify.version).toBe("3.4.0");
      expect(receipt.archify.delivery?.artifact?.sha256).toBe(
        sha256(readFileSync(join(root, "docs", "diagrams", "architecture.html"), "utf-8"))
      );
      expect(receipt.outputs.html).toBe("docs/diagrams/architecture.html");
      expect(readFileSync(join(root, "docs", "diagrams", "architecture.html"), "utf-8")).toContain("fake archify");
      expect(result.stdout).toContain("Diagram delivered (architecture, standard)");
      expect(result.stdout).toContain("docs/diagrams/architecture.html");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  runtimeTest("a schema rejection is an error and writes no artifacts", async () => {
    const fake = makeFakeArchify({ mode: "invalid" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(1);
      expect(result.stdout).toContain("Archify rejected the generated");
      expect(existsSync(join(root, "docs", "diagrams", "architecture.json"))).toBe(false);
      expect(existsSync(join(root, "docs", "diagrams", "architecture.html"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  runtimeTest("a delivery failure keeps the refreshed IR but exits 1", async () => {
    const fake = makeFakeArchify({ mode: "deliver-fail" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(1);
      expect(result.stdout).toContain("Archify delivery failed");
      expect(existsSync(join(root, "docs", "diagrams", "architecture.json"))).toBe(true);
      expect(existsSync(join(root, "docs", "diagrams", "architecture.html"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  runtimeTest("non-JSON Archify output is a validation error, not a crash", async () => {
    const fake = makeFakeArchify({ mode: "crash" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(1);
      expect(result.stdout).toContain("Archify rejected the generated");
      expect(result.stdout).toContain("fake archify internal error");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  runtimeTest("--check fails on missing/stale IR and passes on a current artifact", async () => {
    const fake = makeFakeArchify({ mode: "ok" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const missing = await runDiagram({ path: root, check: true });
      expect(missing.exit).toBe(1);
      expect(missing.stdout).toContain("STALE");

      const generated = await runDiagram({ path: root, format: "html" });
      expect(generated.exit).toBe(0);
      const current = await runDiagram({ path: root, check: true });
      expect(current.exit).toBe(0);
      expect(current.stdout).toContain("up to date");

      const irPath = join(root, "docs", "diagrams", "architecture.json");
      writeFileSync(irPath, readFileSync(irPath, "utf-8").replace('"title": "MyGRACE — DiagramFixture"', '"title": "tampered"'));
      const stale = await runDiagram({ path: root, check: true });
      expect(stale.exit).toBe(1);
      expect(stale.stdout).toContain("STALE");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  async function usageError(args: Record<string, unknown>): Promise<number> {
    try {
      await diagramCommand.run!({ args } as never);
    } catch (error) {
      const exitCode = (error as { exitCode?: number }).exitCode;
      if (exitCode !== undefined) return exitCode;
      throw error;
    }
    throw new Error("expected a typed UsageError");
  }

  test("--out stays inside the project root and must be HTML", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      expect(await usageError({ path: root, format: "html", out: "../escape.html" })).toBe(2);
      expect(await usageError({ path: root, format: "html", out: "docs/diagrams/architecture.png" })).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("invalid format and unsupported kinds are usage errors (exit 2)", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      expect(await usageError({ path: root, format: "svg" })).toBe(2);
      expect(await usageError({ path: root, kind: "sequence" })).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--kind tree emits a deterministic hierarchy with parent links", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const result = await runDiagram({ path: root, kind: "tree", format: "json" });
      expect(result.exit).toBe(0);
      const envelope = JSON.parse(result.stdout) as {
        data: { kind: string; ir: { schema_version: number; diagram_type: string; nodes: Array<{ id: string; parent?: string }> } };
      };
      expect(envelope.data.kind).toBe("tree");
      expect(envelope.data.ir.schema_version).toBe(1);
      expect(envelope.data.ir.diagram_type).toBe("tree");
      const nodes = envelope.data.ir.nodes;
      expect(nodes[0]?.id).toBe("root");
      expect(nodes.find((node) => node.id === "group-core-logic")?.parent).toBe("root");
      expect(nodes.find((node) => node.id === "M-B")?.parent).toBe("group-core-logic");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(!POSIX_ONLY || INTEGRATIONS_DISABLED_BY_ENV)("--kind tree --format html delivers through Archify", async () => {
    const fake = makeFakeArchify({ mode: "ok" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, kind: "tree", format: "html" });
      expect(result.exit).toBe(0);
      expect(existsSync(join(root, "docs", "diagrams", "tree.html"))).toBe(true);
      const receipt = JSON.parse(readFileSync(join(root, "docs", "diagrams", "tree.receipt.json"), "utf-8")) as { kind: string; archify: { validation: string } };
      expect(receipt.kind).toBe("tree");
      expect(receipt.archify.validation).toBe("passed");
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("--kind workflow maps plan phases to lanes and sequential nodes", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const result = await runDiagram({ path: root, kind: "workflow", format: "json" });
      expect(result.exit).toBe(0);
      const envelope = JSON.parse(result.stdout) as {
        data: {
          kind: string;
          ir: {
            schema_version: number;
            title?: string;
            lanes: Array<{ id: string; label: string }>;
            nodes: Array<{ id: string; lane: string; col: number }>;
            edges: Array<{ id: string; from: string; to: string; fromSide?: string; toSide?: string }>;
          };
        };
      };
      expect(envelope.data.kind).toBe("workflow");
      expect(envelope.data.ir.schema_version).toBe(2);
      expect(envelope.data.ir.lanes.map((lane) => lane.id)).toEqual(["phase-1", "phase-2"]);
      expect(envelope.data.ir.nodes.map((node) => node.col)).toEqual([1, 2]);
      expect(envelope.data.ir.edges).toEqual([
        { id: "edge-1", from: "node-phase-1", to: "node-phase-2", fromSide: "bottom", toSide: "top" },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(!POSIX_ONLY || INTEGRATIONS_DISABLED_BY_ENV)("--kind workflow --format html delivers through Archify", async () => {
    const fake = makeFakeArchify({ mode: "ok" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, kind: "workflow", format: "html" });
      expect(result.exit).toBe(0);
      expect(existsSync(join(root, "docs", "diagrams", "workflow.html"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });

  test("--check covers every committed kind and reports the stale one", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      for (const kind of ["architecture", "tree", "workflow"]) {
        const refresh = await runDiagram({ path: root, kind, format: "json", out: `docs/diagrams/${kind}.html` });
        expect(refresh.exit).toBe(0);
      }
      const current = await runDiagram({ path: root, check: true });
      expect(current.exit).toBe(0);
      expect(current.stdout).toContain("up to date (3 kind(s))");

      const workflowIr = join(root, "docs", "diagrams", "workflow.json");
      writeFileSync(workflowIr, readFileSync(workflowIr, "utf-8").replace('"title": "MyGRACE — DiagramFixture delivery plan"', '"title": "tampered"'));
      const stale = await runDiagram({ path: root, check: true });
      expect(stale.exit).toBe(1);
      expect(stale.stdout).toContain("STALE");
      expect(stale.stdout).toContain("workflow");
      const single = await runDiagram({ path: root, kind: "tree", check: true });
      expect(single.exit).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("Mermaid output is architecture-only", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      expect(await usageError({ path: root, kind: "tree", format: "mermaid" })).toBe(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(!POSIX_ONLY || INTEGRATIONS_DISABLED_BY_ENV)("a Node-script Archify entry (.mjs) runs through the node runner", async () => {
    if (findExecutableOnPath("node") === null) return;
    const fake = makeFakeArchify({ mode: "ok" });
    const root = makeProject();
    try {
      writeConfig(root, fake.mjs);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(0);
      expect(existsSync(join(root, "docs", "diagrams", "architecture.html"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });
});

// ─── Local artifact freshness (--check-artifacts, Phase-8) ────────────

describe("diagramCommand --check-artifacts", () => {
  test("skips every kind and exits 0 when local HTML/receipt artifacts are absent", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const text = await runDiagram({ path: root, checkArtifacts: true });
      expect(text.exit).toBe(0);
      expect(text.stdout).toContain("Diagram artifacts: up to date");
      expect(text.stdout).toContain("skipped");

      const json = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(json.exit).toBe(0);
      const envelope = JSON.parse(json.stdout) as CheckEnvelope;
      expect(envelope.ok).toBe(true);
      expect(envelope.findings).toEqual([]);
      expect(envelope.data.check).toBeUndefined();
      expect(envelope.data.artifactCheck?.map((item) => item.kind)).toEqual(["architecture", "workflow", "tree"]);
      expect(envelope.data.artifactCheck?.every((item) => item.status === "skipped" && item.stale === false)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("passes with fresh local HTML and receipt matching the current graph", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const written = (["architecture", "workflow", "tree"] as const).map((kind) => writeLocalArtifacts(root, kind));
      const text = await runDiagram({ path: root, checkArtifacts: true });
      expect(text.exit).toBe(0);
      expect(text.stdout).toContain("Diagram artifacts: up to date (3 fresh, 0 stale, 0 skipped)");
      expect(text.stdout).toContain("✓ architecture: docs/diagrams/architecture.html");

      const json = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(json.exit).toBe(0);
      const envelope = JSON.parse(json.stdout) as CheckEnvelope;
      expect(envelope.findings).toEqual([]);
      const results = envelope.data.artifactCheck ?? [];
      expect(results.map((item) => item.kind)).toEqual(["architecture", "workflow", "tree"]);
      expect(results.every((item) => item.status === "fresh" && !item.stale && item.reason === null)).toBe(true);
      const architecture = results.find((item) => item.kind === "architecture");
      expect(architecture?.actualHtmlSha256).toBe(sha256(written[0]?.html ?? ""));
      expect(architecture?.receiptArtifactSha256).toBe(sha256(written[0]?.html ?? ""));
      expect(architecture?.expectedGraphSha256 ?? null).toBe(architecture?.receiptGraphSha256 ?? null);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reports DIAGRAM_STALE when the graph changed after the receipt was written", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      writeLocalArtifacts(root, "architecture");
      writeFileSync(join(root, "docs", "graph-index.xml"), GRAPH_INDEX.replace("Alpha module", "Alpha renamed"));

      const json = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(json.exit).toBe(1);
      const envelope = JSON.parse(json.stdout) as CheckEnvelope;
      expect(envelope.ok).toBe(false);
      expect(envelope.data.artifactCheck?.[0]?.status).toBe("stale");
      expect(envelope.data.artifactCheck?.[0]?.reason).toContain("graph sha256");
      expect(envelope.findings.map((item) => item.code)).toContain(DIAGRAM_FINDING_CODES.stale);

      const text = await runDiagram({ path: root, checkArtifacts: true });
      expect(text.exit).toBe(1);
      expect(text.stdout).toContain("STALE");
      expect(text.stdout).toContain("DIAGRAM_STALE");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reports DIAGRAM_STALE when HTML is missing, tampered, or has no receipt", async () => {
    const cases: Array<{ name: string; setup: (root: string) => void; reason: string }> = [
      {
        name: "missing HTML",
        setup: (root) => {
          const { htmlPath } = writeLocalArtifacts(root, "architecture");
          rmSync(htmlPath, { force: true });
        },
        reason: "HTML artifact is missing",
      },
      {
        name: "tampered HTML",
        setup: (root) => {
          const { htmlPath } = writeLocalArtifacts(root, "architecture");
          writeFileSync(htmlPath, `${readFileSync(htmlPath, "utf-8")}tampered\n`);
        },
        reason: "local HTML sha256 does not match",
      },
      {
        name: "HTML without receipt",
        setup: (root) => {
          writeLocalArtifacts(root, "architecture", { skipReceipt: true });
        },
        reason: "HTML exists without a receipt",
      },
      {
        name: "receipt without HTML",
        setup: (root) => {
          writeLocalArtifacts(root, "architecture", { skipHtml: true });
        },
        reason: "HTML artifact is missing",
      },
    ];
    for (const item of cases) {
      const root = makeProject();
      try {
        writeConfig(root, null);
        item.setup(root);
        const result = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
        expect(result.exit, item.name).toBe(1);
        const envelope = JSON.parse(result.stdout) as CheckEnvelope;
        expect(envelope.data.artifactCheck?.[0]?.stale, item.name).toBe(true);
        expect(envelope.data.artifactCheck?.[0]?.reason, item.name).toContain(item.reason);
        expect(envelope.findings.map((finding) => finding.code), item.name).toContain(DIAGRAM_FINDING_CODES.stale);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("reports DIAGRAM_STALE for failed validation, missing delivery hash, and invalid receipt JSON", async () => {
    const cases: Array<{ name: string; setup: (root: string) => void; reason: string }> = [
      {
        name: "failed validation",
        setup: (root) => {
          writeLocalArtifacts(root, "architecture", { validation: "failed" });
        },
        reason: "expected \"passed\"",
      },
      {
        name: "missing delivery hash",
        setup: (root) => {
          const { receiptPath, receipt } = writeLocalArtifacts(root, "architecture");
          (receipt.archify as { delivery: unknown }).delivery = null;
          writeFileSync(receiptPath, JSON.stringify(receipt));
        },
        reason: "no archify.delivery.artifact.sha256",
      },
      {
        name: "invalid receipt JSON",
        setup: (root) => {
          const { receiptPath } = writeLocalArtifacts(root, "architecture");
          writeFileSync(receiptPath, "{not json");
        },
        reason: "not valid JSON",
      },
    ];
    for (const item of cases) {
      const root = makeProject();
      try {
        writeConfig(root, null);
        item.setup(root);
        const result = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
        expect(result.exit, item.name).toBe(1);
        const envelope = JSON.parse(result.stdout) as CheckEnvelope;
        expect(envelope.data.artifactCheck?.[0]?.reason, item.name).toContain(item.reason);
        expect(envelope.findings.map((finding) => finding.code), item.name).toContain(DIAGRAM_FINDING_CODES.stale);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("uses integrations.archify.outputDir for local artifact paths", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null, { outputDir: "artifacts/diagrams" });
      writeLocalArtifacts(root, "architecture", { outputDir: "artifacts/diagrams" });
      const fresh = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(fresh.exit).toBe(0);
      const envelope = JSON.parse(fresh.stdout) as CheckEnvelope;
      expect(envelope.data.artifactCheck?.[0]?.html).toBe("artifacts/diagrams/architecture.html");
      expect(envelope.data.artifactCheck?.[0]?.status).toBe("fresh");

      writeFileSync(join(root, "artifacts", "diagrams", "architecture.html"), "tampered\n");
      const stale = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(stale.exit).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--kind limits --check-artifacts to that kind", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const { htmlPath } = writeLocalArtifacts(root, "architecture");
      writeFileSync(htmlPath, "tampered\n");
      const all = await runDiagram({ path: root, checkArtifacts: true, format: "json" });
      expect(all.exit).toBe(1);

      const onlyTree = await runDiagram({ path: root, kind: "tree", checkArtifacts: true, format: "json" });
      expect(onlyTree.exit).toBe(0);
      const envelope = JSON.parse(onlyTree.stdout) as CheckEnvelope;
      expect(envelope.data.artifactCheck).toHaveLength(1);
      expect(envelope.data.artifactCheck?.[0]?.kind).toBe("tree");
      expect(envelope.data.artifactCheck?.[0]?.status).toBe("skipped");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--check stays IR-only and ignores local artifacts", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      const refresh = await runDiagram({ path: root, format: "json", out: "docs/diagrams/architecture.html" });
      expect(refresh.exit).toBe(0);
      const { htmlPath } = writeLocalArtifacts(root, "architecture");
      const fresh = await runDiagram({ path: root, check: true });
      expect(fresh.exit).toBe(0);
      expect(fresh.stdout).toContain("Diagram check: up to date");
      expect(fresh.stdout).not.toContain("Diagram artifacts");

      writeFileSync(htmlPath, "tampered local artifact\n");
      const afterTamper = await runDiagram({ path: root, check: true });
      expect(afterTamper.exit).toBe(0);
      expect(afterTamper.stdout).not.toContain("Diagram artifacts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("--check and --check-artifacts combine in one report and JSON envelope", async () => {
    const root = makeProject();
    try {
      writeConfig(root, null);
      for (const kind of ["architecture", "workflow", "tree"] as const) {
        const refresh = await runDiagram({ path: root, kind, format: "json", out: `docs/diagrams/${kind}.html` });
        expect(refresh.exit).toBe(0);
        writeLocalArtifacts(root, kind);
      }
      const combined = await runDiagram({ path: root, check: true, checkArtifacts: true, format: "json" });
      expect(combined.exit).toBe(0);
      const envelope = JSON.parse(combined.stdout) as CheckEnvelope;
      expect(envelope.data.check).toHaveLength(3);
      expect(envelope.data.check?.every((item) => !item.stale)).toBe(true);
      expect(envelope.data.artifactCheck).toHaveLength(3);
      expect(envelope.data.artifactCheck?.every((item) => item.status === "fresh")).toBe(true);

      const text = await runDiagram({ path: root, check: true, checkArtifacts: true });
      expect(text.exit).toBe(0);
      expect(text.stdout).toContain("Diagram check: up to date (3 kind(s))");
      expect(text.stdout).toContain("Diagram artifacts: up to date (3 fresh, 0 stale, 0 skipped)");

      writeFileSync(join(root, "docs", "diagrams", "workflow.html"), "tampered\n");
      const staleArtifact = await runDiagram({ path: root, check: true, checkArtifacts: true, format: "json" });
      expect(staleArtifact.exit).toBe(1);
      const staleEnvelope = JSON.parse(staleArtifact.stdout) as CheckEnvelope;
      expect(staleEnvelope.data.check?.every((item) => !item.stale)).toBe(true);
      expect(staleEnvelope.data.artifactCheck?.find((item) => item.kind === "workflow")?.stale).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses an out-of-range Archify package version before spawning", async () => {
    const fake = makeFakeArchify({ mode: "ok", version: "3.3.5" });
    const root = makeProject();
    try {
      writeConfig(root, fake.bin);
      const result = await runDiagram({ path: root, format: "html" });
      expect(result.exit).toBe(1);
      expect(result.stdout).toContain("outside the tested range");
      expect(result.stdout).toContain(">=3.4 <4");
      expect(existsSync(join(root, "docs", "diagrams", "architecture.html"))).toBe(false);
      expect(existsSync(join(root, "docs", "diagrams", "architecture.json"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      fake.cleanup();
    }
  });
});
