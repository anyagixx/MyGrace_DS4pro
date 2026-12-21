/**
 * MyGRACE — Diagram exporter (ROADMAP ADR-9, Wave 5 / v1.5).
 *
 * The docs graph is already a typed model (modules, declared dependencies,
 * verifications, phases). This module renders it deterministically:
 *
 *   docs/ ──► Archify architecture IR ──► (optional) archify validate/deliver
 *                                        ──► standalone HTML + JSON IR + receipt
 *
 * JSON and Mermaid output work without Archify; HTML requires the optional
 * Archify CLI (ADR-9: detected, version-pinned, scrubbed child env, untrusted
 * output parsed as data). Nothing runs during `lint`/`ci`.
 */

// START_MODULE_CONTRACT
//   PURPOSE: Export the MyGRACE docs graph as a deterministic Archify architecture IR, Mermaid diagram or standalone HTML built by the optional Archify CLI.
//   SCOPE: Reads docs/graph-index.xml, plan-index.xml, verification-index.xml and verification files; writes only explicit diagram artifacts (IR/HTML/receipt) under the configured output directory.
//   DEPENDS: grace-common (findProjectRoot/readIndexFileSafe), grace-config, grace-errors, grace-integrations (ADR-9 registry), grace-shard, grace-lint, grace-test, grace-xml, node:child_process, node:crypto, node:fs, node:os, node:path
//   LINKS: ROADMAP.md (ADR-9, Wave 5), INTEGRATION-PLAN.md §4, docs/modules/M-DIAGRAM.xml
// END_MODULE_CONTRACT

// START_MODULE_MAP
//   DIAGRAM_FINDING_CODES   — DIAGRAM_STALE / DIAGRAM_VALIDATION_FAILED / DIAGRAM_DELIVERY_FAILED / INTEGRATION_* reuse
//   DiagramIr               — Archify architecture JSON (schema_version 1, components, boundaries, connections, cards)
//   DiagramSummary          — deterministic counts used in text/JSON output and receipts
//   buildArchitectureDiagram() — docs graph → IR + summary + graph sha256
//   renderMermaid()         — dependency-free flowchart fallback
//   runArchifyValidate()    — optional `archify validate architecture … --json`
//   runArchifyDeliver()     — optional `archify deliver architecture … --json`
//   diagramCommand          — `mygrace diagram [--kind architecture] [--format text|json|html|mermaid] [--out] [--quality] [--check] [--check-artifacts]`
// END_MODULE_MAP

// START_CHANGE_SUMMARY
//   v1.5.0 — introduced: deterministic architecture IR from the docs graph,
//   Mermaid fallback, optional Archify validate/deliver with a machine receipt,
//   `--check` staleness gate and the `mygrace diagram` command.
//   v4.28.0 (Phase-8) — workflow IR emits schema_version 2 (required by Archify
//   3.4.0 readable layout); `--check-artifacts` verifies gitignored local HTML
//   and receipts against the current graph/receipt hashes; Archify version range
//   is enforced before validate/deliver.
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { findProjectRoot, readIndexFileSafe } from "./grace-common";
import { loadConfig } from "./grace-config";
import type { MyGraceConfig } from "./grace-config";
import { createEnvelope, finding, UsageError } from "./grace-errors";
import type { Finding } from "./grace-errors";
import { findExecutableOnPath, integrationChildEnv, resolveIntegration } from "./grace-integrations";
import type { IntegrationStatus } from "./grace-integrations";
import { collectLintIssues } from "./grace-lint";
import { loadGraphIndexStrict } from "./grace-shard";
import { runCommandOutcome } from "./grace-test";
import type { CommandOutcome } from "./grace-test";
import { tryParseXml } from "./grace-xml";
import type { XmlElement } from "./grace-xml";

// START_BLOCK_TYPES
/** Stable finding codes emitted by `mygrace diagram`. */
export const DIAGRAM_FINDING_CODES = {
  stale: "DIAGRAM_STALE",
  validationFailed: "DIAGRAM_VALIDATION_FAILED",
  deliveryFailed: "DIAGRAM_DELIVERY_FAILED",
} as const;

/** Archify architecture IR (subset emitted by MyGRACE; valid for schema_version 1). */
export type ArchifyComponentType = "frontend" | "backend" | "database" | "cloud" | "security" | "messagebus" | "external";
export type ArchifyDot = "cyan" | "emerald" | "violet" | "amber" | "rose" | "orange" | "slate";

export interface DiagramComponent {
  id: string;
  type: ArchifyComponentType;
  label: string;
  sublabel: string;
  tag: string;
  pos: [number, number];
  size: [number, number];
}

export interface DiagramConnection {
  id: string;
  from: string;
  to: string;
}

export interface DiagramBoundary {
  kind: "region";
  label: string;
  wraps: string[];
}

export interface DiagramCard {
  dot: ArchifyDot;
  title: string;
  items: string[];
}

export interface DiagramMeta {
  title: string;
  subtitle: string;
  output: string;
  quality_profile: "standard" | "showcase";
}

export interface DiagramIr {
  schema_version: 1;
  diagram_type: "architecture";
  meta: DiagramMeta;
  components: DiagramComponent[];
  boundaries: DiagramBoundary[];
  connections: DiagramConnection[];
  cards: DiagramCard[];
}

export interface DiagramSummary {
  modules: number;
  /** All declared DEPENDS edges between indexed modules. */
  dependencies: number;
  /** Legible primary-dependency backbone rendered in the Archify IR. */
  depictedDependencies: number;
  boundaries: number;
  phases: number;
  verifications: number;
  testFiles: number;
  verifiedModules: number;
  lintErrors: number;
  lintWarnings: number;
}

export interface DiagramBuildResult {
  ir: DiagramIr;
  irText: string;
  summary: DiagramSummary;
  /** Every declared module dependency (full fidelity; Mermaid/json output uses it). */
  fullConnections: DiagramConnection[];
  /** sha256 of the canonical graph input (not of the rendered text). */
  graphSha256: string;
}

/** Minimal meta accepted by both workflow and tree Archify schemas. */
export interface DiagramMetaLite {
  title: string;
  subtitle: string;
  output: string;
}

export interface WorkflowLane {
  id: string;
  label: string;
}

export interface WorkflowNode {
  id: string;
  lane: string;
  col: number;
  type: ArchifyComponentType;
  label: string;
  sublabel?: string;
  width?: number;
}

export interface WorkflowEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: "left" | "right" | "top" | "bottom";
  toSide?: "left" | "right" | "top" | "bottom";
}

export interface WorkflowIr {
  schema_version: 2;
  diagram_type: "workflow";
  meta: DiagramMetaLite;
  lanes: WorkflowLane[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  cards: DiagramCard[];
}

export interface TreeNode {
  id: string;
  label: string;
  parent?: string;
  sublabel?: string;
}

export interface TreeIr {
  schema_version: 1;
  diagram_type: "tree";
  meta: DiagramMetaLite;
  layout: { direction: "down" | "right"; gapX: number; gapY: number; nodeW: number };
  nodes: TreeNode[];
  cards: DiagramCard[];
}

export type AnyDiagramIr = DiagramIr | WorkflowIr | TreeIr;

export interface AnyDiagramBuildResult {
  ir: AnyDiagramIr;
  irText: string;
  summary: DiagramSummary;
  /** Every declared module dependency (architecture output only; empty otherwise). */
  fullConnections: DiagramConnection[];
  graphSha256: string;
}

export interface ArchifyRun {
  ok: boolean;
  payload: Record<string, unknown> | null;
  error: string | null;
}

export type DiagramOutputFormat = "text" | "json" | "html" | "mermaid";

type ArtifactCheckStatus = "fresh" | "stale" | "skipped";

interface ArtifactCheckResult {
  kind: DiagramKind;
  /** Project-relative path of the expected local HTML artifact. */
  html: string;
  /** Project-relative path of the expected local receipt. */
  receipt: string;
  status: ArtifactCheckStatus;
  stale: boolean;
  reason: string | null;
  expectedGraphSha256: string;
  receiptGraphSha256: string | null;
  receiptArtifactSha256: string | null;
  actualHtmlSha256: string | null;
}
// END_BLOCK_TYPES

// START_BLOCK_MAPPING
export const DIAGRAM_KINDS = ["architecture", "workflow", "tree"] as const;
export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

const GROUP_LABELS: Record<string, string> = {
  FOUNDATION: "Foundation",
  CORE_LOGIC: "Core logic",
  ORCHESTRATOR: "Orchestration",
  UTILITY: "Utilities",
  INTEGRATION: "Integrations",
  ENTRY_POINT: "Entry point",
};

const ARCHIFY_TYPES: Record<string, ArchifyComponentType> = {
  FOUNDATION: "backend",
  CORE_LOGIC: "backend",
  ORCHESTRATOR: "backend",
  UTILITY: "backend",
  INTEGRATION: "external",
  ENTRY_POINT: "backend",
};

interface DiagramModule {
  id: string;
  name: string;
  type: string;
  status: string;
  path: string;
  verificationRef: string;
  depends: string[];
}

function graphModules(root: string, config: MyGraceConfig): DiagramModule[] {
  const graph = loadGraphIndexStrict(root, config);
  const modules: DiagramModule[] = [];
  for (const entry of graph.entries) {
    if (!/^M-[A-Za-z0-9][A-Za-z0-9_-]*$/.test(entry.tag)) continue;
    const path = (entry.attrs.PATH ?? "").trim().replace(/\\/g, "/");
    modules.push({
      id: entry.tag,
      name: (entry.attrs.NAME ?? entry.tag).trim(),
      type: (entry.attrs.TYPE ?? "CORE_LOGIC").trim().toUpperCase(),
      status: (entry.attrs.STATUS ?? entry.attrs.status ?? "").trim().toLowerCase(),
      path,
      verificationRef: (entry.attrs.VERIFICATION_REF ?? "").trim(),
      depends: (entry.attrs.DEPENDS ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item !== ""),
    });
  }
  return modules.sort((left, right) => left.id.localeCompare(right.id));
}

function projectNameOf(root: string): string {
  try {
    const parsed = tryParseXml(readFileSync(join(root, "docs", "graph-index.xml"), "utf-8"));
    if (parsed.ok) {
      const project = (parsed.document.root.attrs.project ?? "").trim();
      if (project !== "") return project;
    }
  } catch {
    // Fall through to the directory name.
  }
  return basename(root) || "MyGRACE project";
}

function portableOutputName(outHtml: string): string {
  const name = basename(outHtml).replace(/[\\<>:"|?*\u0000-\u001F\u007F-\u009F]/g, "-");
  const withHtml = /\.html$/i.test(name) ? name : `${name}.html`;
  return withHtml.replace(/^[. ]+/, "diagram-");
}

function countTestFiles(root: string): number {
  const verificationIndex = readIndexFileSafe(join(root, "docs", "verification-index.xml"));
  let files = 0;
  for (const entry of verificationIndex.entries) {
    if (!/^V-M-[A-Za-z0-9][A-Za-z0-9_-]*$/.test(entry.tag)) continue;
    const file = join(root, "docs", "verification", `${entry.tag}.xml`);
    if (!existsSync(file)) continue;
    try {
      const parsed = tryParseXml(readFileSync(file, "utf-8"), file);
      if (!parsed.ok) continue;
      files += parsed.document.elements.filter((element: XmlElement) => element.tag === "file").length;
    } catch {
      // An unreadable verification file is not a diagram failure.
    }
  }
  return files;
}

/**
 * Dependency-depth layering (longest path over the full declared graph).
 *
 * Archify validates "clean flow": edges may not pass through unrelated nodes.
 * A dense module graph cannot satisfy that, so the HTML view shows a legible
 * primary-dependency backbone (one edge per module) placed by dependency depth;
 * the complete edge list stays available in JSON/Mermaid output and receipts.
 */
function dependencyLayers(modules: DiagramModule[], connections: DiagramConnection[]): Map<string, number> {
  const deps = new Map<string, string[]>(modules.map((module) => [module.id, []]));
  for (const connection of connections) deps.get(connection.from)?.push(connection.to);
  const layers = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    const known = layers.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // defensive for accidental cycles
    visiting.add(id);
    let value = 0;
    for (const dependency of deps.get(id) ?? []) value = Math.max(value, depth(dependency) + 1);
    visiting.delete(id);
    layers.set(id, value);
    return value;
  };
  for (const module of modules) depth(module.id);
  return layers;
}

/** One primary dependency per module — the edge that best explains its depth. */
function primaryBackbone(
  modules: DiagramModule[],
  connections: DiagramConnection[],
  layers: ReadonlyMap<string, number>
): DiagramConnection[] {
  const candidates = new Map<string, string[]>();
  for (const connection of connections) {
    candidates.set(connection.from, [...(candidates.get(connection.from) ?? []), connection.to]);
  }
  const backbone: DiagramConnection[] = [];
  for (const module of modules) {
    const deps = candidates.get(module.id);
    if (deps === undefined || deps.length === 0) continue;
    const sorted = [...deps].sort(
      (left, right) => (layers.get(right) ?? 0) - (layers.get(left) ?? 0) || left.localeCompare(right)
    );
    const chosen = sorted[0];
    if (chosen === undefined) continue;
    backbone.push({ id: `${module.id}-to-${chosen}`, from: module.id, to: chosen });
  }
  backbone.sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to));
  return backbone;
}

/** Layered deterministic layout: uniform cells sized by the widest label. */
function layoutComponents(
  modules: DiagramModule[],
  layers: ReadonlyMap<string, number>
): DiagramComponent[] {
  const widest = modules.reduce((max, module) => Math.max(max, module.name.length), 0);
  const cellW = Math.max(180, Math.ceil(widest * 7.5) + 40);
  const byLayer = new Map<number, DiagramModule[]>();
  for (const module of modules) {
    const layer = layers.get(module.id) ?? 0;
    byLayer.set(layer, [...(byLayer.get(layer) ?? []), module]);
  }
  const positions = new Map<string, [number, number]>();
  for (const [layer, layerModules] of [...byLayer.entries()].sort((left, right) => left[0] - right[0])) {
    layerModules.sort((left, right) => left.id.localeCompare(right.id));
    layerModules.forEach((module, index) => {
      positions.set(module.id, [160 + layer * (cellW + 120), 180 + index * 152]);
    });
  }
  return modules.map((module) => {
    const position = positions.get(module.id) ?? [160, 180];
    return {
      id: module.id,
      type: ARCHIFY_TYPES[module.type] ?? "backend",
      label: module.name,
      sublabel: `${module.type}${module.status === "" ? "" : ` · ${module.status}`}`,
      tag: module.verificationRef === "" ? module.id : module.verificationRef,
      pos: position,
      size: [cellW, 72] as [number, number],
    };
  });
}

/**
 * Build the deterministic architecture IR for a project.
 *
 * `outputHtml` only influences `meta.output` (a portable relative HTML name), so
 * the graph part stays stable across hosts and output choices.
 */
export function buildArchitectureDiagram(
  root: string,
  config: MyGraceConfig,
  options: { outputHtml: string; quality?: "standard" | "showcase" }
): DiagramBuildResult {
  const modules = graphModules(root, config);
  const byId = new Map(modules.map((module) => [module.id, module]));
  const fullConnections: DiagramConnection[] = [];
  const seen = new Set<string>();
  for (const module of modules) {
    for (const dependency of module.depends) {
      if (!byId.has(dependency) || dependency === module.id) continue;
      const key = `${module.id}\u0000${dependency}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fullConnections.push({ id: `${module.id}-to-${dependency}`, from: module.id, to: dependency });
    }
  }
  fullConnections.sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to));
  const layers = dependencyLayers(modules, fullConnections);
  const connections = primaryBackbone(modules, fullConnections, layers);

  const boundaries: DiagramBoundary[] = [];
  const groups = new Map<string, string[]>();
  for (const module of modules) {
    const label = GROUP_LABELS[module.type] ?? module.type;
    const bucket = groups.get(label) ?? [];
    bucket.push(module.id);
    groups.set(label, bucket);
  }
  for (const [label, wraps] of [...groups.entries()].sort((left, right) => left[0].localeCompare(right[0]))) {
    boundaries.push({ kind: "region", label, wraps: [...wraps].sort((a, b) => a.localeCompare(b)) });
  }

  const phases = readIndexFileSafe(join(root, "docs", "plan-index.xml")).entries.length;
  const verifications = readIndexFileSafe(join(root, "docs", "verification-index.xml")).entries.length;
  const testFiles = countTestFiles(root);
  const verifiedModules = modules.filter((module) => module.verificationRef !== "").length;
  let lintErrors = 0;
  let lintWarnings = 0;
  try {
    const issues = collectLintIssues(root, false, config);
    lintErrors = issues.filter((issue) => issue.severity === "error").length;
    lintWarnings = issues.filter((issue) => issue.severity === "warning").length;
  } catch {
    // Lint is a nice card, not a diagram precondition.
  }

  const summary: DiagramSummary = {
    modules: modules.length,
    dependencies: fullConnections.length,
    depictedDependencies: connections.length,
    boundaries: boundaries.length,
    phases,
    verifications,
    testFiles,
    verifiedModules,
    lintErrors,
    lintWarnings,
  };

  const cards: DiagramCard[] = [
    {
      dot: "cyan",
      title: "Graph",
      items: [
        `${summary.modules} modules · ${summary.dependencies} declared dependencies`,
        `${summary.depictedDependencies} primary edges drawn · ${summary.phases} phases · ${summary.verifications} verifications`,
      ],
    },
    {
      dot: summary.verifiedModules === summary.modules ? "emerald" : "amber",
      title: "Verification",
      items: [
        `${summary.verifiedModules}/${summary.modules} modules reference a verification file`,
        `${summary.testFiles} declared test files`,
      ],
    },
    {
      dot: summary.lintErrors > 0 ? "rose" : summary.lintWarnings > 0 ? "amber" : "emerald",
      title: "Gates",
      items: [`lint: ${summary.lintErrors} errors, ${summary.lintWarnings} warnings`],
    },
  ];

  const ir: DiagramIr = {
    schema_version: 1,
    diagram_type: "architecture",
    meta: {
      title: `MyGRACE — ${projectNameOf(root)}`,
      subtitle: `${summary.modules} modules · ${summary.dependencies} dependencies · ${summary.verifications} verifications`,
      output: portableOutputName(options.outputHtml),
      quality_profile: options.quality ?? "standard",
    },
    components: layoutComponents(modules, layers),
    boundaries,
    connections,
    cards,
  };

  const graphInput = {
    modules: modules.map((module) => ({
      id: module.id,
      name: module.name,
      type: module.type,
      status: module.status,
      path: module.path,
      verificationRef: module.verificationRef,
      depends: [...module.depends].sort((a, b) => a.localeCompare(b)),
    })),
    connections: fullConnections,
    phases,
    verifications,
    testFiles,
    lintErrors,
    lintWarnings,
  };
  const graphSha256 = createHash("sha256").update(JSON.stringify(graphInput)).digest("hex");

  return { ir, irText: `${JSON.stringify(ir, null, 2)}\n`, summary, fullConnections, graphSha256 };
}

interface PhaseStep {
  n: number;
  module: string;
  status: string;
  description: string;
}

interface ProjectPhase {
  id: string;
  name: string;
  status: string;
  steps: PhaseStep[];
}

/** Read plan-index + phase files into a deterministic phase/step model. */
function projectPhases(root: string): ProjectPhase[] {
  const phases: ProjectPhase[] = [];
  let indexText = "";
  try {
    indexText = readFileSync(join(root, "docs", "plan-index.xml"), "utf-8");
  } catch {
    return phases;
  }
  const parsed = tryParseXml(indexText);
  if (!parsed.ok) return phases;
  for (const child of parsed.document.root.children) {
    if (typeof child === "string" || !/^Phase-[0-9]+[A-Za-z]?$/.test(child.tag)) continue;
    const file = join(root, "docs", "plans", `${child.tag}.xml`);
    if (!existsSync(file)) continue;
    let parsedPhase: ReturnType<typeof tryParseXml>;
    try {
      parsedPhase = tryParseXml(readFileSync(file, "utf-8"), file);
    } catch {
      continue;
    }
    if (!parsedPhase.ok) continue;
    const steps: PhaseStep[] = [];
    for (const element of parsedPhase.document.elements) {
      const match = /^step-([0-9]+)$/.exec(element.tag);
      if (match === null) continue;
      steps.push({
        n: Number(match[1]),
        module: String(element.attrs.module ?? element.attrs.MODULE ?? "").trim(),
        status: String(element.attrs.status ?? element.attrs.STATUS ?? "").trim(),
        description: String(element.attrs.description ?? element.attrs.DESCRIPTION ?? "").trim(),
      });
    }
    steps.sort((left, right) => left.n - right.n);
    phases.push({
      id: child.tag,
      name: String(child.attrs.name ?? child.tag).trim() || child.tag,
      status: String(child.attrs.status ?? child.attrs.STATUS ?? "").trim(),
      steps,
    });
  }
  phases.sort((left, right) => left.id.localeCompare(right.id));
  return phases;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "item";
}

/** Build the hierarchy tree IR: project → capability groups (TYPE) → modules. */
export function buildTreeDiagram(
  root: string,
  config: MyGraceConfig,
  options: { outputHtml: string; quality?: "standard" | "showcase" }
): AnyDiagramBuildResult {
  const modules = graphModules(root, config);
  const groups = [...new Set(modules.map((module) => module.type))].sort();
  const nodes: TreeNode[] = [
    { id: "root", label: projectNameOf(root), sublabel: `${modules.length} modules` },
    ...groups.map((type) => ({
      id: `group-${slug(type)}`,
      label: GROUP_LABELS[type] ?? type,
      parent: "root",
      sublabel: `${modules.filter((module) => module.type === type).length} modules`,
    })),
    ...modules.map((module) => ({
      id: module.id,
      label: module.name,
      parent: `group-${slug(module.type)}`,
      sublabel: `${module.id} · ${module.path}`,
    })),
  ];
  const verifications = readIndexFileSafe(join(root, "docs", "verification-index.xml")).entries.length;
  const testFiles = countTestFiles(root);
  const verifiedModules = modules.filter((module) => module.verificationRef !== "").length;
  const summary: DiagramSummary = {
    modules: modules.length,
    dependencies: 0,
    depictedDependencies: 0,
    boundaries: groups.length,
    phases: readIndexFileSafe(join(root, "docs", "plan-index.xml")).entries.length,
    verifications,
    testFiles,
    verifiedModules,
    lintErrors: 0,
    lintWarnings: 0,
  };
  const ir: TreeIr = {
    schema_version: 1,
    diagram_type: "tree",
    meta: {
      title: `MyGRACE — ${projectNameOf(root)} module tree`,
      subtitle: `${modules.length} modules · ${groups.length} capability groups`,
      output: portableOutputName(options.outputHtml),
    },
    layout: { direction: "down", gapX: 40, gapY: 28, nodeW: 220 },
    nodes,
    cards: [
      {
        dot: "cyan",
        title: "Tree",
        items: [`${groups.length} capability groups`, `${modules.length} modules`],
      },
      {
        dot: verifiedModules === modules.length ? "emerald" : "amber",
        title: "Verification",
        items: [`${verifiedModules}/${modules.length} modules verified`, `${testFiles} declared test files`],
      },
    ],
  };
  const graphInput = {
    modules: modules.map((module) => ({ id: module.id, name: module.name, type: module.type, path: module.path })),
    groups,
  };
  const graphSha256 = createHash("sha256").update(JSON.stringify(graphInput)).digest("hex");
  return { ir, irText: `${JSON.stringify(ir, null, 2)}\n`, summary, fullConnections: [], graphSha256 };
}

/** Build the delivery workflow IR: one swimlane per plan phase, sequential columns. */
export function buildWorkflowDiagram(
  root: string,
  config: MyGraceConfig,
  options: { outputHtml: string; quality?: "standard" | "showcase" }
): AnyDiagramBuildResult {
  const phases = projectPhases(root);
  const modules = graphModules(root, config);
  const display = phases.slice(0, 5);
  const aggregated = phases.length > display.length ? phases.slice(display.length) : [];
  const lanes: WorkflowLane[] = display.map((phase) => ({ id: slug(phase.id), label: `${phase.id} · ${phase.name}` }));
  const nodes: WorkflowNode[] = display.map((phase, index) => {
    const steps = phase.steps.length;
    const state = phase.status === "" ? "" : ` · ${phase.status}`;
    return {
      id: `node-${slug(phase.id)}`,
      lane: slug(phase.id),
      col: index + 1,
      type: "backend",
      label: phase.name,
      sublabel: `${steps} step${steps === 1 ? "" : "s"}${state}`,
      width: 300,
    };
  });
  if (aggregated.length > 0) {
    const id = `node-${slug(aggregated[0]?.id ?? "more")}-more`;
    lanes.push({ id: slug(aggregated[0]?.id ?? "more"), label: `${aggregated.length} more phases` });
    nodes.push({
      id,
      lane: slug(aggregated[0]?.id ?? "more"),
      col: 5,
      type: "backend",
      label: `${aggregated.length} more phase${aggregated.length === 1 ? "" : "s"}`,
      sublabel: aggregated.map((phase) => phase.id).join(", "),
      width: 300,
    });
  }
  if (nodes.length === 0) {
    lanes.push({ id: "project", label: "Project" });
    nodes.push({ id: "node-project", lane: "project", col: 1, type: "backend", label: projectNameOf(root), sublabel: "no plan phases", width: 300 });
  }
  const edges: WorkflowEdge[] = [];
  for (let index = 0; index + 1 < nodes.length; index += 1) {
    const from = nodes[index];
    const to = nodes[index + 1];
    if (from === undefined || to === undefined) continue;
    edges.push({ id: `edge-${index + 1}`, from: from.id, to: to.id, fromSide: "bottom", toSide: "top" });
  }
  const summary: DiagramSummary = {
    modules: modules.length,
    dependencies: 0,
    depictedDependencies: edges.length,
    boundaries: lanes.length,
    phases: phases.length,
    verifications: readIndexFileSafe(join(root, "docs", "verification-index.xml")).entries.length,
    testFiles: countTestFiles(root),
    verifiedModules: modules.filter((module) => module.verificationRef !== "").length,
    lintErrors: 0,
    lintWarnings: 0,
  };
  const totalSteps = phases.reduce((total, phase) => total + phase.steps.length, 0);
  const ir: WorkflowIr = {
    // Archify 3.4.0 readable-v2 layout: fixed-v1 rejects the 300px nodes in
    // columns 5 on a 640px lane; schema v2 keeps the same lanes/nodes/edges
    // while measuring the lane geometry from the document.
    schema_version: 2,
    diagram_type: "workflow",
    meta: {
      title: `MyGRACE — ${projectNameOf(root)} delivery plan`,
      subtitle: `${phases.length} phases · ${totalSteps} steps`,
      output: portableOutputName(options.outputHtml),
    },
    lanes,
    nodes,
    edges,
    cards: [
      {
        dot: "cyan",
        title: "Plan",
        items: [
          `${phases.length} phases · ${totalSteps} steps`,
          ...(aggregated.length === 0 ? [] : [`${aggregated.length} phases aggregated into the last node`]),
        ],
      },
      {
        dot: phases.every((phase) => /done|✅/i.test(phase.status)) ? "emerald" : "amber",
        title: "Status",
        items: phases.map((phase) => `${phase.id}: ${phase.status === "" ? "unknown" : phase.status}`),
      },
    ],
  };
  const graphInput = {
    phases: phases.map((phase) => ({
      id: phase.id,
      name: phase.name,
      status: phase.status,
      steps: phase.steps.map((step) => ({ n: step.n, module: step.module, status: step.status, description: step.description })),
    })),
  };
  const graphSha256 = createHash("sha256").update(JSON.stringify(graphInput)).digest("hex");
  return { ir, irText: `${JSON.stringify(ir, null, 2)}\n`, summary, fullConnections: [], graphSha256 };
}

/** Build the requested diagram kind (architecture default). */
export function buildDiagram(
  root: string,
  config: MyGraceConfig,
  kind: DiagramKind,
  options: { outputHtml: string; quality?: "standard" | "showcase" }
): AnyDiagramBuildResult {
  if (kind === "tree") return buildTreeDiagram(root, config, options);
  if (kind === "workflow") return buildWorkflowDiagram(root, config, options);
  return buildArchitectureDiagram(root, config, options);
}

/** Dependency-free Mermaid flowchart (used when Archify is not installed). */
export function renderMermaid(ir: DiagramIr, connections: readonly DiagramConnection[] = ir.connections): string {
  const lines: string[] = ["flowchart LR"];
  for (const boundary of ir.boundaries) {
    lines.push(`  subgraph ${mermaidId(boundary.label)}["${escapeMermaidLabel(boundary.label)}"]`);
    for (const id of boundary.wraps) {
      const component = ir.components.find((candidate) => candidate.id === id);
      if (component === undefined) continue;
      lines.push(`    ${mermaidId(component.id)}["${escapeMermaidLabel(component.label)}"]`);
    }
    lines.push("  end");
  }
  for (const connection of connections) {
    lines.push(`  ${mermaidId(connection.from)} --> ${mermaidId(connection.to)}`);
  }
  return `${lines.join("\n")}\n`;
}

function mermaidId(value: string): string {
  const sanitized = value.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[0-9]/.test(sanitized) ? `n_${sanitized}` : sanitized;
}

function escapeMermaidLabel(value: string): string {
  return value.replace(/["\\]/g, " ");
}
// END_BLOCK_MAPPING

// START_BLOCK_ARCHIFY
function isNodeScript(bin: string): boolean {
  return /\.(?:mjs|cjs|js)$/i.test(bin);
}

function tail(text: string, limit = 320): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit)}…`;
}

/** Run one Archify CLI call with ADR-9 process rules; output is untrusted data. */
function spawnArchify(
  root: string,
  config: MyGraceConfig,
  bin: string,
  nodeRunner: string | null,
  args: string[]
): ArchifyRun {
  const timeout = config.integrations.archify.timeoutMs;
  const command = nodeRunner ?? bin;
  const argv = nodeRunner === null ? args : [bin, ...args];
  const result = spawnSync(command, argv, {
    cwd: root,
    encoding: "utf-8",
    timeout,
    shell: false,
    env: integrationChildEnv(),
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    const timedOut = result.error.message.includes("ETIMEDOUT") || result.error.message.includes("timed out");
    return { ok: false, payload: null, error: timedOut ? `archify timed out after ${timeout} ms` : `archify failed: ${result.error.message}` };
  }
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (typeof result.status === "number" && result.status !== 0 && stdout.trim() === "") {
    return { ok: false, payload: null, error: `archify exited ${result.status}: ${tail(stderr)}` };
  }
  try {
    const payload = JSON.parse(stdout.trim()) as Record<string, unknown>;
    return { ok: true, payload, error: null };
  } catch {
    return { ok: false, payload: null, error: `archify returned non-JSON output: ${tail(stderr === "" ? stdout : stderr)}` };
  }
}

function payloadOk(run: ArchifyRun): boolean {
  return run.ok && run.payload !== null && run.payload.ok === true;
}

function payloadError(run: ArchifyRun): string {
  if (run.error !== null) return run.error;
  if (run.payload === null) return "archify returned no payload";
  const error = run.payload.error;
  return typeof error === "string" && error !== "" ? tail(error, 500) : "archify reported ok=false";
}

/** Resolve the Archify CLI (config → env → PATH) and the Node runner for .mjs entries. */
function archifyExecutable(
  root: string,
  config: MyGraceConfig
): { status: IntegrationStatus; bin: string; nodeRunner: string | null } | { error: string; hint?: string } {
  const status = resolveIntegration("archify", config, root);
  if (!status.available || status.bin === null) {
    return { error: "Archify is required for --format html but was not found.", hint: status.hint ?? undefined };
  }
  if (!status.supported) {
    return {
      error: `Archify ${status.version ?? "(unknown version)"} is outside the tested range ${status.expectedRange}.`,
      hint:
        status.hint ??
        `Install a supported Archify (${status.expectedRange}) with \`mygrace setup install --archify\`; see docs/harness/archify-bridge.md.`,
    };
  }
  if (isNodeScript(status.bin)) {
    const node = findExecutableOnPath("node");
    if (node === null) {
      return {
        error: "Archify is a Node script, but `node` was not found on PATH.",
        hint: "Install Node >= 18 (Archify requirement) or point MYGRACE_ARCHIFY_BIN at an executable wrapper.",
      };
    }
    return { status, bin: status.bin, nodeRunner: node };
  }
  return { status, bin: status.bin, nodeRunner: null };
}

function readJsonIfExists(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

interface DeliveredArchitecture {
  status: IntegrationStatus;
  validation: Record<string, unknown> | null;
  delivery: Record<string, unknown> | null;
}
// END_BLOCK_ARCHIFY

// START_BLOCK_COMMAND
function parseDiagramFormat(value: string): DiagramOutputFormat {
  if (value === "text" || value === "json" || value === "html" || value === "mermaid") return value;
  throw new UsageError(`Invalid --format "${value}" for diagram — expected text, json, html or mermaid.`, {
    hint: "text prints a summary; json returns the IR envelope; html renders through Archify; mermaid prints a flowchart.",
  });
}

function parseDiagramKind(value: string): DiagramKind {
  if ((DIAGRAM_KINDS as readonly string[]).includes(value)) return value as DiagramKind;
  throw new UsageError(`Unsupported diagram kind "${value}" — expected one of: ${DIAGRAM_KINDS.join(", ")}.`, {
    hint: "architecture renders the module graph, workflow renders the plan phases, tree renders the capability hierarchy.",
  });
}

function relativeToRoot(root: string, absolute: string): string {
  const rel = relative(root, absolute).replace(/\\/g, "/");
  return rel === "" ? "." : rel;
}

function resolveOutputPath(root: string, config: MyGraceConfig, requested: string | undefined, kind: DiagramKind): string {
  const defaultPath = join(root, config.integrations.archify.outputDir, `${kind}.html`);
  if (requested === undefined || requested.trim() === "") return defaultPath;
  const value = requested.trim();
  if (!/\.html$/i.test(value)) {
    throw new UsageError(`--out must end with .html (got "${value}").`, {
      hint: `Example: mygrace diagram --kind ${kind} --format html --out docs/diagrams/${kind}.html`,
    });
  }
  const absolute = isAbsolute(value) ? resolve(value) : resolve(root, value);
  const rel = relative(root, absolute);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new UsageError("--out must stay inside the project root.", {
      hint: `Pass a project-relative path such as docs/diagrams/${kind}.html.`,
    });
  }
  return absolute;
}

function irPathFor(root: string, config: MyGraceConfig, kind: DiagramKind): string {
  return join(root, config.integrations.archify.outputDir, `${kind}.json`);
}

function ensureDirectory(path: string): void {
  const parent = dirname(path);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  else if (!statSync(parent).isDirectory()) {
    throw new UsageError(`Diagram output parent is not a directory: ${parent}`);
  }
}

interface DiagramData {
  kind: DiagramKind;
  format: DiagramOutputFormat;
  summary: DiagramSummary;
  graphSha256: string;
  ir?: AnyDiagramIr;
  dependencies?: DiagramConnection[];
  mermaid?: string;
  artifacts?: { ir: string; html: string; receipt: string };
  archify?: { bin: string; source: string | null; quality: string; validation: string };
  check?: Array<{ kind: DiagramKind; ir: string; stale: boolean; expectedSha256: string; actualSha256: string | null }>;
  artifactCheck?: ArtifactCheckResult[];
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256OfText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function sha256OfFile(path: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

function artifactPathsFor(root: string, config: MyGraceConfig, kind: DiagramKind): { html: string; receipt: string } {
  const base = join(root, config.integrations.archify.outputDir);
  return {
    html: join(base, `${kind}.html`),
    receipt: join(base, `${kind}.receipt.json`),
  };
}

/** Read one local HTML/receipt pair; absent pairs are skipped, any mismatch is stale. */
function inspectDiagramArtifact(
  root: string,
  config: MyGraceConfig,
  kind: DiagramKind,
  expectedGraphSha256: string
): ArtifactCheckResult {
  const paths = artifactPathsFor(root, config, kind);
  const result: ArtifactCheckResult = {
    kind,
    html: relativeToRoot(root, paths.html),
    receipt: relativeToRoot(root, paths.receipt),
    status: "skipped",
    stale: false,
    reason: null,
    expectedGraphSha256,
    receiptGraphSha256: null,
    receiptArtifactSha256: null,
    actualHtmlSha256: null,
  };
  const htmlExists = existsSync(paths.html);
  const receiptExists = existsSync(paths.receipt);
  if (!htmlExists && !receiptExists) return result;
  if (!receiptExists) {
    return { ...result, status: "stale", stale: true, reason: "local HTML exists without a receipt" };
  }

  let receipt: unknown;
  try {
    receipt = JSON.parse(readFileSync(paths.receipt, "utf-8"));
  } catch {
    return { ...result, status: "stale", stale: true, reason: "receipt is not valid JSON" };
  }
  if (!isJsonObject(receipt)) {
    return { ...result, status: "stale", stale: true, reason: "receipt is not a JSON object" };
  }
  const graph = isJsonObject(receipt.graph) ? receipt.graph : null;
  const receiptGraphSha256 = typeof graph?.sha256 === "string" ? graph.sha256 : null;
  const archify = isJsonObject(receipt.archify) ? receipt.archify : null;
  const validation = typeof archify?.validation === "string" ? archify.validation : null;
  const delivery = isJsonObject(archify?.delivery) ? archify.delivery : null;
  const artifact = isJsonObject(delivery?.artifact) ? delivery.artifact : null;
  const receiptArtifactSha256 = typeof artifact?.sha256 === "string" ? artifact.sha256 : null;
  const actualHtmlSha256 = htmlExists ? sha256OfFile(paths.html) : null;
  const base: ArtifactCheckResult = {
    ...result,
    receiptGraphSha256,
    receiptArtifactSha256,
    actualHtmlSha256,
  };
  const stale = (reason: string): ArtifactCheckResult => ({ ...base, status: "stale", stale: true, reason });

  if (!htmlExists || actualHtmlSha256 === null) return stale("HTML artifact is missing");
  if (validation !== "passed") {
    return stale(`receipt archify.validation is ${validation === null ? "missing" : `"${validation}"`}, expected "passed"`);
  }
  if (receiptGraphSha256 !== expectedGraphSha256) {
    return stale("receipt graph sha256 does not match the current graph");
  }
  if (receiptArtifactSha256 === null) {
    return stale("receipt has no archify.delivery.artifact.sha256");
  }
  if (receiptArtifactSha256 !== actualHtmlSha256) {
    return stale("local HTML sha256 does not match the receipt delivery artifact");
  }
  return { ...base, status: "fresh", stale: false, reason: null };
}

function checkDiagramArtifacts(
  root: string,
  config: MyGraceConfig,
  kinds: readonly DiagramKind[],
  quality: "standard" | "showcase"
): { results: ArtifactCheckResult[]; findings: Finding[] } {
  const results = kinds.map((kind) => {
    const built = buildDiagram(root, config, kind, {
      outputHtml: join(root, config.integrations.archify.outputDir, `${kind}.html`),
      quality,
    });
    return inspectDiagramArtifact(root, config, kind, built.graphSha256);
  });
  const findings = results
    .filter((result) => result.stale)
    .map((result) =>
      finding(
        "error",
        DIAGRAM_FINDING_CODES.stale,
        `Diagram artifacts are stale for ${result.kind}: ${result.reason ?? "unknown reason"}.`,
        { hint: `Run \`mygrace diagram --kind ${result.kind} --format html\` to refresh ${result.html} and its receipt.` }
      )
    );
  return { results, findings };
}

function artifactReportLines(results: readonly ArtifactCheckResult[]): string[] {
  const fresh = results.filter((result) => result.status === "fresh").length;
  const stale = results.filter((result) => result.status === "stale").length;
  const skipped = results.filter((result) => result.status === "skipped").length;
  const lines = [
    `Diagram artifacts: ${stale > 0 ? "STALE" : "up to date"} (${fresh} fresh, ${stale} stale, ${skipped} skipped)`,
    ...results.map((result) =>
      result.status === "skipped"
        ? `  - ${result.kind}: skipped (no local HTML/receipt at ${result.html})`
        : result.status === "fresh"
          ? `  ✓ ${result.kind}: ${result.html}`
          : `  ✗ ${result.kind}: ${result.reason ?? "stale"} [${DIAGRAM_FINDING_CODES.stale}]`
    ),
  ];
  for (const result of results) {
    if (!result.stale) continue;
    lines.push(
      `      expected graph sha256: ${result.expectedGraphSha256}`,
      `      receipt graph sha256:  ${result.receiptGraphSha256 ?? "(missing)"}`,
      `      html sha256:           ${result.actualHtmlSha256 ?? "(missing)"}`
    );
  }
  return lines;
}

function textSummaryLines(kind: DiagramKind, built: AnyDiagramBuildResult): string[] {
  const summary = built.summary;
  if (kind === "tree") {
    return [
      `Tree: ${summary.modules} modules · ${summary.boundaries} capability groups`,
      `  phases:        ${summary.phases}`,
      `  verifications: ${summary.verifications} (${summary.testFiles} declared test files)`,
      `  verified:      ${summary.verifiedModules}/${summary.modules} modules`,
      `  graph sha256:  ${built.graphSha256}`,
    ];
  }
  if (kind === "workflow") {
    return [
      `Workflow: ${summary.phases} phases · ${summary.verifiedModules}/${summary.modules} verified modules`,
      `  lanes:         ${summary.boundaries}`,
      `  edges:         ${summary.depictedDependencies}`,
      `  graph sha256:  ${built.graphSha256}`,
    ];
  }
  return [
    `Diagram (architecture): ${summary.modules} modules · ${summary.dependencies} declared dependencies · ${summary.boundaries} boundaries`,
    `  primary edges: ${summary.depictedDependencies} drawn (Archify clean-flow backbone)`,
    `  phases:        ${summary.phases}`,
    `  verifications: ${summary.verifications} (${summary.testFiles} declared test files)`,
    `  verified:      ${summary.verifiedModules}/${summary.modules} modules`,
    `  lint:          ${summary.lintErrors} errors, ${summary.lintWarnings} warnings`,
    `  graph sha256:  ${built.graphSha256}`,
  ];
}

function computeDiagram(rootInput: string, args: Record<string, unknown>): CommandOutcome<DiagramData> | Promise<CommandOutcome<DiagramData>> {
  const root = findProjectRoot(typeof args.path === "string" ? args.path : ".");
  const config = loadConfig(root).config;
  const explicitKind = typeof args.kind === "string" && args.kind.trim() !== "";
  const kind: DiagramKind = explicitKind ? parseDiagramKind(String(args.kind)) : "architecture";
  const format = parseDiagramFormat(typeof args.format === "string" ? args.format : "text");
  const quality = args.quality === "showcase" ? "showcase" : "standard";

  const wantsCheck = args.check === true;
  const wantsArtifactCheck = args.checkArtifacts === true;
  if (wantsCheck || wantsArtifactCheck) {
    const architecture = buildArchitectureDiagram(root, config, {
      outputHtml: join(root, config.integrations.archify.outputDir, "architecture.html"),
      quality,
    });
    const data: DiagramData = { kind, format, summary: architecture.summary, graphSha256: architecture.graphSha256 };
    const findings: Finding[] = [];
    const lines: string[] = [];

    if (wantsCheck) {
      const kindsToCheck: DiagramKind[] = explicitKind
        ? [kind]
        : DIAGRAM_KINDS.filter((candidate) => existsSync(irPathFor(root, config, candidate)));
      if (kindsToCheck.length === 0) kindsToCheck.push("architecture");
      const results = kindsToCheck.map((candidateKind) => {
        const irPath = irPathFor(root, config, candidateKind);
        const expected = buildDiagram(root, config, candidateKind, {
          outputHtml: join(root, config.integrations.archify.outputDir, `${candidateKind}.html`),
          quality,
        });
        const expectedSha256 = sha256OfText(expected.irText);
        const actualText = existsSync(irPath) ? readFileSync(irPath, "utf-8") : null;
        const actualSha256 = actualText === null ? null : sha256OfText(actualText);
        return {
          kind: candidateKind,
          ir: relativeToRoot(root, irPath),
          stale: actualSha256 !== expectedSha256,
          expectedSha256,
          actualSha256,
        };
      });
      data.check = results;
      findings.push(
        ...results
          .filter((result) => result.stale)
          .map((result) =>
            finding(
              "error",
              DIAGRAM_FINDING_CODES.stale,
              result.actualSha256 === null ? `Diagram IR is missing at ${result.ir}.` : `Diagram IR is stale at ${result.ir}.`,
              { hint: `Run \`mygrace diagram --kind ${result.kind} --format html\` (or \`--format json --out\`) and commit the refreshed IR.` }
            )
          )
      );
      lines.push(
        `Diagram check: ${results.some((result) => result.stale) ? "STALE" : "up to date"} (${results.length} kind(s))`,
        ...results.map((result) => `  ${result.stale ? "✗" : "✓"} ${result.kind}: ${result.ir}`),
        ...results.flatMap((result) =>
          result.stale
            ? [`      expected sha256: ${result.expectedSha256}`, `      actual sha256:   ${result.actualSha256 ?? "(missing)"}`]
            : []
        )
      );
    }

    if (wantsArtifactCheck) {
      const artifactKinds: DiagramKind[] = explicitKind ? [kind] : [...DIAGRAM_KINDS];
      const artifact = checkDiagramArtifacts(root, config, artifactKinds, quality);
      data.artifactCheck = artifact.results;
      findings.push(...artifact.findings);
      if (lines.length > 0) lines.push("");
      lines.push(...artifactReportLines(artifact.results));
    }

    const envelope = createEnvelope({ data, findings, meta: { command: "diagram", root } });
    return { envelope, print: () => lines.forEach((line) => console.log(line)) };
  }

  const outHtml = resolveOutputPath(root, config, typeof args.out === "string" ? args.out : undefined, kind);
  const built = buildDiagram(root, config, kind, { outputHtml: outHtml, quality });
  const irPath = outHtml.replace(/\.html$/i, ".json");
  const receiptPath = outHtml.replace(/\.html$/i, ".receipt.json");

  if (format === "mermaid") {
    if (kind !== "architecture") {
      throw new UsageError(`Mermaid output is available for --kind architecture only (got "${kind}").`, {
        hint: kind === "tree" ? "Use --format json or --format html for the tree." : "Use --format json or --format html for the workflow.",
      });
    }
    const architecture = built as DiagramBuildResult;
    const mermaid = renderMermaid(architecture.ir, architecture.fullConnections);
    const data: DiagramData = { kind, format, summary: built.summary, graphSha256: built.graphSha256, mermaid };
    const envelope = createEnvelope({ data, findings: [], meta: { command: "diagram", root } });
    return { envelope, print: () => console.log(mermaid.trimEnd()) };
  }

  if (format === "json") {
    const outRequested = typeof args.out === "string" && args.out.trim() !== "";
    const data: DiagramData = {
      kind,
      format,
      summary: built.summary,
      graphSha256: built.graphSha256,
      ir: built.ir,
      ...(kind === "architecture" ? { dependencies: built.fullConnections } : {}),
      ...(outRequested ? { artifacts: { ir: relativeToRoot(root, irPath), html: "", receipt: "" } } : {}),
    };
    if (outRequested) {
      ensureDirectory(irPath);
      writeFileSync(irPath, built.irText);
    }
    const envelope = createEnvelope({ data, findings: [], meta: { command: "diagram", root } });
    return {
      envelope,
      print: () => {
        console.log(`Diagram (${kind}) · graph sha256 ${built.graphSha256.slice(0, 12)}…`);
        for (const line of textSummaryLines(kind, built)) console.log(line);
        if (outRequested) console.log(`IR refreshed: ${relativeToRoot(root, irPath)} (run --check to verify)`);
        else console.log("IR is available under data.ir in `--format json` output.");
      },
    };
  }

  if (format === "html") {
    const resolved = archifyExecutable(root, config);
    if ("error" in resolved) {
      const findings = [
        finding("error", "INTEGRATION_UNAVAILABLE", resolved.error, resolved.hint === undefined ? {} : { hint: resolved.hint }),
      ];
      const envelope = createEnvelope({
        data: { kind, format, summary: built.summary, graphSha256: built.graphSha256 },
        findings,
        meta: { command: "diagram", root },
      });
      return { envelope, print: () => console.error(`✗ ${resolved.error}${resolved.hint === undefined ? "" : `\n  → ${resolved.hint}`}`) };
    }
    ensureDirectory(outHtml);
    const tempDir = mkdtempSync(join(tmpdir(), "mygrace-diagram-"));
    const tempIr = join(tempDir, `${kind}.json`);
    writeFileSync(tempIr, built.irText);
    try {
      const validateRun = spawnArchify(root, config, resolved.bin, resolved.nodeRunner, [
        "validate",
        kind,
        tempIr,
        "--json",
        "--quality",
        quality,
      ]);
      if (!payloadOk(validateRun)) {
        const message = payloadError(validateRun);
        const findings = [
          finding("error", DIAGRAM_FINDING_CODES.validationFailed, `Archify rejected the generated ${kind} IR: ${message}`, {
            hint: "This is a MyGRACE bug or an Archify schema/version mismatch; run `mygrace integrations status` and report it.",
          }),
        ];
        const envelope = createEnvelope({
          data: { kind, format, summary: built.summary, graphSha256: built.graphSha256 },
          findings,
          meta: { command: "diagram", root },
        });
        return { envelope, print: () => console.error(`✗ Archify rejected the generated ${kind} IR: ${message}`) };
      }

      writeFileSync(irPath, built.irText);
      const deliverRun = spawnArchify(root, config, resolved.bin, resolved.nodeRunner, [
        "deliver",
        kind,
        tempIr,
        outHtml,
        "--json",
        "--quality",
        quality,
      ]);
      if (!payloadOk(deliverRun)) {
        const message = payloadError(deliverRun);
        const findings = [
          finding("error", DIAGRAM_FINDING_CODES.deliveryFailed, `Archify could not deliver ${relativeToRoot(root, outHtml)}: ${message}`, {
            hint: "The IR was refreshed; check the Archify installation/version and re-run.",
          }),
        ];
        const envelope = createEnvelope({
          data: {
            kind,
            format,
            summary: built.summary,
            graphSha256: built.graphSha256,
            artifacts: { ir: relativeToRoot(root, irPath), html: relativeToRoot(root, outHtml), receipt: relativeToRoot(root, receiptPath) },
          },
          findings,
          meta: { command: "diagram", root },
        });
        return { envelope, print: () => console.error(`✗ Archify delivery failed: ${message}`) };
      }

      const deliverySidecar = readJsonIfExists(outHtml.replace(/\.html$/i, ".delivery.json"));
      const receipt = {
        schemaVersion: 1,
        kind,
        quality,
        graph: {
          sha256: built.graphSha256,
          modules: built.summary.modules,
          dependencies: kind === "architecture"
            ? { declared: built.summary.dependencies, depicted: built.summary.depictedDependencies }
            : built.summary.dependencies,
          boundaries: built.summary.boundaries,
          phases: built.summary.phases,
          verifications: built.summary.verifications,
          testFiles: built.summary.testFiles,
          verifiedModules: built.summary.verifiedModules,
          lintErrors: built.summary.lintErrors,
          lintWarnings: built.summary.lintWarnings,
        },
        archify: {
          bin: resolved.bin,
          source: resolved.status.source,
          version: resolved.status.version,
          quality,
          validation: "passed",
          delivery: deliverySidecar,
        },
        outputs: {
          ir: relativeToRoot(root, irPath),
          html: relativeToRoot(root, outHtml),
          receipt: relativeToRoot(root, receiptPath),
        },
        generatedAt: new Date().toISOString(),
      };
      writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);

      const data: DiagramData = {
        kind,
        format,
        summary: built.summary,
        graphSha256: built.graphSha256,
        artifacts: { ir: relativeToRoot(root, irPath), html: relativeToRoot(root, outHtml), receipt: relativeToRoot(root, receiptPath) },
        archify: {
          bin: resolved.bin,
          source: resolved.status.source,
          quality,
          validation: payloadOk(validateRun) ? "passed" : "failed",
        },
      };
      const envelope = createEnvelope({ data, findings: [], meta: { command: "diagram", root } });
      const lines = [
        `Diagram delivered (${kind}, ${quality})`,
        ...textSummaryLines(kind, built),
        `  IR:           ${relativeToRoot(root, irPath)}`,
        `  HTML:         ${relativeToRoot(root, outHtml)}`,
        `  receipt:      ${relativeToRoot(root, receiptPath)}`,
      ];
      return { envelope, print: () => lines.forEach((line) => console.log(line)) };
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  const data: DiagramData = { kind, format, summary: built.summary, graphSha256: built.graphSha256 };
  const envelope = createEnvelope({ data, findings: [], meta: { command: "diagram", root } });
  const lines = [
    ...textSummaryLines(kind, built),
    "",
    "Use --format mermaid (architecture only), --format html (Archify validate/deliver), or --format json for the IR.",
  ];
  return { envelope, print: () => lines.forEach((line) => console.log(line)) };
}

export const diagramCommand = defineCommand({
  meta: {
    name: "diagram",
    description:
      "Export the docs graph as deterministic Archify IR (architecture | workflow | tree): text summary, JSON IR, Mermaid (architecture), or standalone HTML rendered by the optional Archify CLI (ADR-9); --check guards the committed IRs and --check-artifacts guards local HTML/receipts",
  },
  args: {
    path: { type: "string", default: ".", description: "Project root" },
    kind: { type: "string", description: "Diagram kind: architecture, workflow or tree (default architecture; workflow/tree render plan phases and capability hierarchy)" },
    format: { type: "string", default: "text", description: "Output format: text, json, html or mermaid" },
    out: { type: "string", description: "HTML output path (project-relative; defaults to integrations.archify.outputDir/architecture.html)" },
    quality: { type: "string", default: "standard", description: "Archify quality profile: standard or showcase" },
    check: { type: "boolean", default: false, description: "Only verify that committed IRs match the current docs graph (all existing kinds, or just --kind)" },
    checkArtifacts: {
      type: "boolean",
      default: false,
      description:
        "Verify local HTML/receipt artifacts against the current graph and receipt hashes (skips kinds with no local artifacts; combines with --check)",
    },
  },
  run: async ({ args }) => {
    const format = parseDiagramFormat(typeof args.format === "string" ? args.format : "text");
    const envelopeFormat = format === "json" ? "json" : "text";
    await runCommandOutcome<DiagramData>(envelopeFormat, { command: "diagram" }, () =>
      computeDiagram(typeof args.path === "string" ? args.path : ".", args as unknown as Record<string, unknown>)
    );
  },
});
// END_BLOCK_COMMAND

// Re-exported for callers that need the format parser without importing the command.
export { parseDiagramFormat };
