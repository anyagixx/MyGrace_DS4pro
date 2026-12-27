/**
 * MyGRACE — feature-map lint path containment tests.
 *
 * Feature maps are repository-controlled Markdown. Their scenario references
 * must stay inside the project root before lint probes them for existence.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintFeatureMaps } from "../src/grace-lint";

function makeFeatureProject(scenarios: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), "mygrace-lint-feature-map-"));
  const mapDir = join(root, "docs", "verification", "features", "checkout", "feature-map");
  mkdirSync(mapDir, { recursive: true });
  writeFileSync(join(root, "docs", "verification", "features", "README.md"), "# Features\n");
  const criteria = scenarios.map(
    (scenario, index) => `- \`checkout.submit#${index + 1}\` — works; scenario: \`${scenario}\``
  );
  writeFileSync(
    join(mapDir, "checkout.md"),
    [
      "# Map: checkout",
      "",
      "## Sub-features",
      "",
      "### cli",
      ...criteria,
      "",
      "## Not covered",
      "- none",
      "",
    ].join("\n")
  );
  return root;
}

describe("lintFeatureMaps path containment", () => {
  test("flags traversal and absolute scenario paths as PATH_UNSAFE", () => {
    const outside = join(tmpdir(), `mygrace-lint-scenario-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
    writeFileSync(outside, "// outside\n");
    const relativeEscape = `../${outside.split(/[\\/]/).pop()}`;
    const safeAbsolute = join(tmpdir(), "mygrace-lint-absolute-scenario.mjs");
    writeFileSync(safeAbsolute, "// absolute\n");
    const root = makeFeatureProject([relativeEscape, safeAbsolute]);
    try {
      const issues = lintFeatureMaps(root);
      const unsafe = issues.filter((issue) => issue.code === "PATH_UNSAFE");
      expect(unsafe).toHaveLength(2);
      expect(unsafe.every((issue) => issue.severity === "error")).toBe(true);
      expect(issues.some((issue) => issue.code === "FEATURE_MAP_SCENARIO_MISSING")).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { force: true });
      rmSync(safeAbsolute, { force: true });
    }
  });

  test("keeps safe existing and missing scenario checks unchanged", () => {
    const root = makeFeatureProject([
      "docs/verification/scenarios/checkout/ok.mjs",
      "docs/verification/scenarios/checkout/missing.mjs",
    ]);
    try {
      mkdirSync(join(root, "docs", "verification", "scenarios", "checkout"), { recursive: true });
      writeFileSync(join(root, "docs", "verification", "scenarios", "checkout", "ok.mjs"), "// ok\n");
      const issues = lintFeatureMaps(root);
      expect(issues.some((issue) => issue.code === "PATH_UNSAFE")).toBe(false);
      const missing = issues.filter((issue) => issue.code === "FEATURE_MAP_SCENARIO_MISSING");
      expect(missing).toHaveLength(1);
      expect(missing[0]?.message).toContain("docs/verification/scenarios/checkout/missing.mjs");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
